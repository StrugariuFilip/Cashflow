import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router";
import { toast } from "sonner";

import AuthLayout, { LockIcon } from "../components/AuthLayout";
import { API_URL } from "../lib/api";
import { getToken, saveToken } from "../lib/auth";

const LEAVE_ANIMATION_MS = 520;
const CARDS_ANIMATE_QUERY = "(min-width: 1100px) and (prefers-reduced-motion: no-preference)";

type FieldErrors = {
  firstName?: string;
  lastName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
};

function getApiErrorMessage(detail: unknown): string | null {
  if (typeof detail === "string") return detail;

  if (Array.isArray(detail)) {
    const messages = detail
      .map((item: unknown) => {
        if (typeof item !== "object" || item === null || !("msg" in item)) {
          return null;
        }

        return typeof item.msg === "string" ? item.msg : null;
      })
      .filter((message): message is string => message !== null);

    return messages.length > 0 ? messages.join(" ") : null;
  }

  return null;
}

export default function LoginPage() {
  const navigate = useNavigate();
  const [isRegistering, setIsRegistering] = useState(false);
  const [isResettingPassword, setIsResettingPassword] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [loading, setLoading] = useState(false);
  const [resetNotice, setResetNotice] = useState("");
  const [leaving, setLeaving] = useState(false);

  if (getToken()) return <Navigate to="/dashboard" replace />;

  function validateForm() {
    const errors: FieldErrors = {};

    if (isRegistering && !firstName.trim()) {
      errors.firstName = "Enter your first name.";
    } else if (isRegistering && firstName.trim().length > 50) {
      errors.firstName = "First name must be 50 characters or fewer.";
    }

    if (isRegistering && !lastName.trim()) {
      errors.lastName = "Enter your last name.";
    } else if (isRegistering && lastName.trim().length > 50) {
      errors.lastName = "Last name must be 50 characters or fewer.";
    }

    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.email = "Enter a valid email address.";
    }

    if (!isResettingPassword) {
      if (!password) {
        errors.password = "Enter your password.";
      } else if (isRegistering && password.length < 8) {
        errors.password = "Password must be at least 8 characters long.";
      }
    }

    if (isRegistering && !confirmPassword) {
      errors.confirmPassword = "Confirm your password.";
    } else if (isRegistering && password !== confirmPassword) {
      errors.confirmPassword = "The passwords do not match.";
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function openDashboard(token: string, message: string) {
    if (window.matchMedia(CARDS_ANIMATE_QUERY).matches) {
      setLeaving(true);
      await new Promise((resolve) => window.setTimeout(resolve, LEAVE_ANIMATION_MS));
    }

    saveToken(token);
    toast.success(message);
    navigate("/dashboard");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!validateForm()) {
      toast.error("Please check the highlighted fields.");
      return;
    }

    setLoading(true);

    try {
      if (isResettingPassword) {
        const response = await fetch(
          `${API_URL}/api/v1/auth/password-reset/request`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: email.trim() }),
          },
        );
        const data = await response.json();
        if (!response.ok) {
          throw new Error(
            getApiErrorMessage(data.detail) ?? "Could not request a password reset.",
          );
        }

        const message =
          typeof data.message === "string"
            ? data.message
            : "If an account exists for that email, password reset instructions will be sent shortly.";
        setResetNotice(message);
        toast.success("Password reset instructions are on their way.");
        return;
      }

      const endpoint = isRegistering ? "register" : "login";
      const response = await fetch(`${API_URL}/api/v1/auth/${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isRegistering
            ? {
                first_name: firstName.trim(),
                last_name: lastName.trim(),
                email: email.trim(),
                password,
              }
            : { email: email.trim(), password },
        ),
      });

      const data = await response.json();

      if (!response.ok) {
        if (response.status === 409) {
          throw new Error("An account with this email address already exists.");
        }

        if (response.status === 401) {
          throw new Error("The email or password is incorrect.");
        }

        throw new Error(
          getApiErrorMessage(data.detail) ??
            "Could not process the request. Please check the information you entered.",
        );
      }

      if (isRegistering) {
        const loginResponse = await fetch(`${API_URL}/api/v1/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: email.trim(), password }),
        });
        const loginData = await loginResponse.json();

        if (!loginResponse.ok || typeof loginData.access_token !== "string") {
          throw new Error(
            "Your account was created, but automatic log in failed. Please log in manually.",
          );
        }

        await openDashboard(loginData.access_token, "Your account is ready. You are now logged in.");
        return;
      }

      await openDashboard(data.access_token, "You are now logged in.");
    } catch (err) {
      setLeaving(false);
      toast.error(err instanceof Error ? err.message : "A connection error occurred.");
    } finally {
      setLoading(false);
    }
  }

  function switchMode() {
    setIsRegistering((current) => !current);
    setIsResettingPassword(false);
    setFieldErrors({});
    setResetNotice("");
    setPassword("");
    setConfirmPassword("");
    setShowPassword(false);
    setShowConfirmPassword(false);
  }

  function openPasswordReset() {
    setIsRegistering(false);
    setIsResettingPassword(true);
    setFieldErrors({});
    setResetNotice("");
    setPassword("");
    setConfirmPassword("");
    setShowPassword(false);
    setShowConfirmPassword(false);
  }

  function returnToLogin() {
    setIsResettingPassword(false);
    setFieldErrors({});
    setResetNotice("");
    setShowPassword(false);
  }

  return (
    <AuthLayout leaving={leaving}>
      <h1 className={`text-3xl leading-tight tracking-tight ${isResettingPassword || isRegistering ? "sm:text-4xl" : "sm:text-[42px]"}`}>
        {isResettingPassword ? "Reset your password" : isRegistering ? "Create your account" : "Welcome back"}
      </h1>
      <p className="mt-2 text-sm leading-6 text-muted">
        {isResettingPassword
          ? "Enter your account email to get help recovering access."
          : isRegistering
            ? "Start organizing your finances in one place."
            : "Log in to see where your month stands."}
      </p>
      <form noValidate onSubmit={submit}>
        {isRegistering && (
          <div className="mt-7 grid grid-cols-2 gap-3">
            <div>
              <label className="mb-2 block text-sm font-medium" htmlFor="first-name">
                First name
              </label>
              <input
                className="auth-input px-4"
                id="first-name"
                name="first_name"
                type="text"
                autoComplete="given-name"
                placeholder="First name"
                maxLength={50}
                required
                value={firstName}
                aria-invalid={Boolean(fieldErrors.firstName)}
                onChange={(event) => {
                  setFirstName(event.target.value);
                  setFieldErrors((current) => ({ ...current, firstName: undefined }));
                }}
              />
              {fieldErrors.firstName && <p className="mt-1 text-xs text-danger">{fieldErrors.firstName}</p>}
            </div>
            <div>
              <label className="mb-2 block text-sm font-medium" htmlFor="last-name">
                Last name
              </label>
              <input
                className="auth-input px-4"
                id="last-name"
                name="last_name"
                type="text"
                autoComplete="family-name"
                placeholder="Last name"
                maxLength={50}
                required
                value={lastName}
                aria-invalid={Boolean(fieldErrors.lastName)}
                onChange={(event) => {
                  setLastName(event.target.value);
                  setFieldErrors((current) => ({ ...current, lastName: undefined }));
                }}
              />
              {fieldErrors.lastName && <p className="mt-1 text-xs text-danger">{fieldErrors.lastName}</p>}
            </div>
          </div>
        )}

        <label className="mb-2 mt-7 block text-sm font-medium" htmlFor="email">
          Email address
        </label>
        <div className="relative">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            className="pointer-events-none absolute left-4 top-1/2 size-[18px] -translate-y-1/2 text-muted"
          >
            <rect
              x="3.5"
              y="5.5"
              width="17"
              height="13"
              rx="3"
              stroke="currentColor"
              strokeWidth="1.6"
            />
            <path
              d="m5 7 7 5.5L19 7"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <input
            className="auth-input pl-11 pr-4"
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            spellCheck={false}
            placeholder="you@example.com"
            required
            value={email}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? "email-error" : undefined}
            onChange={(event) => {
              setEmail(event.target.value);
              setResetNotice("");
              setFieldErrors((current) => ({ ...current, email: undefined }));
            }}
          />
        </div>
        {fieldErrors.email && (
          <p id="email-error" className="mt-1 text-sm text-danger">
            {fieldErrors.email}
          </p>
        )}

        {!isResettingPassword && (
          <>
            <div className="mb-2 mt-5 flex items-center justify-between gap-3">
              <label className="text-sm font-medium" htmlFor="password">
                Password
              </label>
              {!isRegistering && (
                <button
                  type="button"
                  onClick={openPasswordReset}
                  className="auth-link py-1 text-xs"
                >
                  Forgot password?
                </button>
              )}
            </div>
            <div className="relative">
              <LockIcon />
              <input
                className="auth-input pl-11 pr-12"
                id="password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete={isRegistering ? "new-password" : "current-password"}
                placeholder={isRegistering ? "At least 8 characters" : "Your password"}
                minLength={isRegistering ? 8 : undefined}
                maxLength={128}
                required
                value={password}
                aria-invalid={Boolean(fieldErrors.password)}
                aria-describedby={[isRegistering && "password-hint", fieldErrors.password && "password-error"].filter(Boolean).join(" ") || undefined}
                onChange={(event) => {
                  setPassword(event.target.value);
                  setFieldErrors((current) => ({ ...current, password: undefined }));
                }}
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((visible) => !visible)}
                className="absolute right-0.5 top-1/2 flex size-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-muted transition-colors hover:text-text focus-visible:-outline-offset-4"
              >
                {showPassword ? (
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="size-[18px]">
                    <path d="M3 3 21 21" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                    <path d="M10.6 10.7a2 2 0 0 0 2.7 2.7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                    <path d="M2.5 12s3.4-6.5 9.5-6.5c1.5 0 2.8.4 4 1M21.5 12s-3.4 6.5-9.5 6.5c-1.5 0-2.8-.4-4-1" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                ) : (
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="size-[18px]">
                    <path d="M2 12c1.2-2.9 4.9-7 10-7s8.8 4.1 10 7c-1.2 2.9-4.9 7-10 7S3.2 14.9 2 12Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
                    <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.7" />
                  </svg>
                )}
              </button>
            </div>
            {isRegistering && (
              <p id="password-hint" className="mt-1.5 text-xs text-muted">
                Choose a password with at least 8 characters.
              </p>
            )}
            {fieldErrors.password && (
              <p id="password-error" className="mt-1 text-sm text-danger">
                {fieldErrors.password}
              </p>
            )}
            {isRegistering && (
              <div className="mt-5">
                <label className="mb-2 block text-sm font-medium" htmlFor="confirm-password">
                  Confirm password
                </label>
                <div className="relative">
                  <input
                    className="auth-input pl-4 pr-12"
                    id="confirm-password"
                    name="confirm_password"
                    type={showConfirmPassword ? "text" : "password"}
                    autoComplete="new-password"
                    placeholder="Enter your password again"
                    maxLength={128}
                    required
                    value={confirmPassword}
                    aria-invalid={Boolean(fieldErrors.confirmPassword)}
                    aria-describedby={fieldErrors.confirmPassword ? "confirm-password-hint confirm-password-error" : "confirm-password-hint"}
                    onChange={(event) => {
                      setConfirmPassword(event.target.value);
                      setFieldErrors((current) => ({ ...current, confirmPassword: undefined }));
                    }}
                  />
                  <button
                    type="button"
                    aria-label={showConfirmPassword ? "Hide confirmation password" : "Show confirmation password"}
                    aria-pressed={showConfirmPassword}
                    onClick={() => setShowConfirmPassword((visible) => !visible)}
                    className="absolute right-0.5 top-1/2 flex size-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-muted transition-colors hover:text-text focus-visible:-outline-offset-4"
                  >
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="size-[18px]">
                      <path d="M2 12c1.2-2.9 4.9-7 10-7s8.8 4.1 10 7c-1.2 2.9-4.9 7-10 7S3.2 14.9 2 12Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
                      <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.7" />
                    </svg>
                  </button>
                </div>
                <p id="confirm-password-hint" className="mt-1.5 text-xs text-muted">Enter the same password again.</p>
                {fieldErrors.confirmPassword && <p id="confirm-password-error" className="mt-1 text-sm text-danger">{fieldErrors.confirmPassword}</p>}
              </div>
            )}
          </>
        )}

        {isResettingPassword && (
          <p className="mt-3 text-sm leading-5 text-muted">
            If an account exists for this address, you will receive a one-time
            link that expires after 30 minutes.
          </p>
        )}
        {resetNotice && (
          <p className="mt-3 text-sm font-medium text-text" role="status">
            {resetNotice}
          </p>
        )}

        <button
          className="auth-submit mt-6"
          disabled={loading}
        >
          {loading
            ? "Processing..."
            : isResettingPassword
              ? "Request reset link"
              : isRegistering
                ? "Create account"
                : "Log in"}
        </button>

        <div className="mt-5 text-center text-sm text-muted">
          {isResettingPassword ? (
            <>
              Remembered your password?{" "}
              <button
                className="auth-link py-2"
                type="button"
                onClick={returnToLogin}
              >
                Back to log in
              </button>
            </>
          ) : (
            <>
              {isRegistering
                ? "Already have an account?"
                : "New to CashFlow?"}{" "}
              <button
                className="auth-link py-2"
                type="button"
                onClick={switchMode}
              >
                {isRegistering ? "Log in" : "Create an account"}
              </button>
            </>
          )}
        </div>
      </form>
    </AuthLayout>
  );
}
