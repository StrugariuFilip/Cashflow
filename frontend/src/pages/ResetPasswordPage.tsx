import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";

import AuthLayout, { LockIcon } from "../components/AuthLayout";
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
    <AuthLayout>
      <h1 className="text-3xl leading-tight tracking-tight sm:text-4xl">Choose a new password</h1>
      <p className="mt-2 text-sm leading-6 text-muted">Use a new password with at least 8 characters. This link can only be used once.</p>
      <form onSubmit={submit}>
        {!resetToken ? (
          <div className="mt-6 rounded-xl border border-danger/30 bg-danger/5 p-4 text-sm leading-6 text-text">
            This reset link is missing its token. <Link to="/login" className="auth-link">Request another link</Link> from the login page.
          </div>
        ) : (
          <>
            <label className="mb-2 mt-7 block text-sm font-medium" htmlFor="new-password">New password</label>
            <div className="relative">
              <LockIcon />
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
                className="auth-input pl-11 pr-4"
              />
            </div>

            <label className="mb-2 mt-5 block text-sm font-medium" htmlFor="confirm-new-password">Confirm new password</label>
            <div className="relative">
              <LockIcon />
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
                className="auth-input pl-11 pr-4"
              />
            </div>

            <button type="submit" disabled={loading} className="auth-submit mt-6">
              {loading ? "Updating password…" : "Update password"}
            </button>
          </>
        )}

        <p className="mt-5 text-center text-sm text-muted">
          Remembered your password? <Link to="/login" className="auth-link">Back to log in</Link>
        </p>
      </form>
    </AuthLayout>
  );
}
