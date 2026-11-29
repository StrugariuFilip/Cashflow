import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";

import CashFlowMark from "../components/CashFlowMark";
import { API_URL } from "../lib/api";

function getError(detail: unknown): string | null {
  if (typeof detail === "string") return detail;
  if (!Array.isArray(detail)) return null;
  const messages = detail
    .map((item: unknown) =>
      typeof item === "object" && item !== null && "msg" in item && typeof item.msg === "string"
        ? item.msg
        : null,
    )
    .filter((message): message is string => message !== null);
  return messages.length ? messages.join(" ") : null;
}

export default function ResetPasswordPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const resetToken = searchParams.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (password.length < 8 || password.length > 128) {
      toast.error("Your new password must be between 8 and 128 characters.");
      return;
    }
    if (password !== confirmation) {
      toast.error("The passwords do not match.");
      return;
    }
    if (!resetToken) {
      toast.error("This reset link is missing its token. Request a new one.");
      return;
    }

    setLoading(true);
    try {
      const response = await fetch(`${API_URL}/api/v1/auth/password-reset/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: resetToken, new_password: password }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(getError(data.detail) ?? "Could not reset your password.");
      }

      toast.success("Password updated. Log in with your new password.");
      navigate("/login", { replace: true });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "A connection error occurred.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-4 py-10 text-text">
      <div aria-hidden="true" className="pointer-events-none absolute -left-40 -top-40 size-[30rem] rounded-full bg-accent/10 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-48 -right-32 size-[34rem] rounded-full bg-primary/10 blur-3xl" />

      <section className="relative w-full max-w-md">
        <form onSubmit={submit} className="rounded-[2rem] border border-border/70 bg-surface/95 p-6 shadow-2xl shadow-black/30 backdrop-blur-xl sm:p-9">
          <div className="flex items-center gap-3">
            <CashFlowMark size={38} />
            <div>
              <p className="text-sm font-bold tracking-[0.2em] text-primary">CASHFLOW</p>
              <p className="mt-0.5 text-[11px] text-muted">Secure account recovery</p>
            </div>
          </div>

          <h1 className="mt-8 text-3xl font-bold tracking-tight">Choose a new password</h1>
          <p className="mt-2 text-sm leading-6 text-muted">Use a new password with at least 8 characters. This link can only be used once.</p>

          {!resetToken ? (
            <div className="mt-6 rounded-2xl border border-danger/30 bg-danger/10 p-4 text-sm leading-6 text-text">
              This reset link is missing its token. <Link to="/login" className="font-semibold text-accent hover:text-primary">Request another link</Link> from the login page.
            </div>
          ) : (
            <>
              <label className="mb-2 mt-7 block text-sm font-medium" htmlFor="new-password">New password</label>
              <input
                id="new-password"
                name="new_password"
                type="password"
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="At least 8 characters"
                className="w-full rounded-xl border border-border bg-background px-4 py-3.5 text-text outline-none transition placeholder:text-muted/60 hover:border-accent/50 focus:border-accent focus:ring-2 focus:ring-accent/20"
              />

              <label className="mb-2 mt-5 block text-sm font-medium" htmlFor="confirm-new-password">Confirm new password</label>
              <input
                id="confirm-new-password"
                name="confirm_new_password"
                type="password"
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                required
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                placeholder="Enter the same password again"
                className="w-full rounded-xl border border-border bg-background px-4 py-3.5 text-text outline-none transition placeholder:text-muted/60 hover:border-accent/50 focus:border-accent focus:ring-2 focus:ring-accent/20"
              />

              <button type="submit" disabled={loading} className="mt-7 w-full cursor-pointer rounded-xl bg-primary px-4 py-3.5 font-semibold text-background shadow-lg shadow-primary/15 transition hover:-translate-y-0.5 hover:bg-primary-hover disabled:cursor-wait disabled:opacity-60">
                {loading ? "Updating password…" : "Update password"}
              </button>
            </>
          )}

          <p className="mt-6 border-t border-border/70 pt-5 text-center text-sm text-muted">
            Remembered your password? <Link to="/login" className="font-semibold text-primary transition hover:text-primary-hover">Back to log in</Link>
          </p>
        </form>
      </section>
    </main>
  );
}
