"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertCircle, ArrowLeft, Eye, EyeOff, Loader2, Lock, Mail, ShieldCheck, User, X } from "lucide-react";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { getGoogleOAuthUrl } from "@/lib/api-client";
import { useAuthStore, type AuthModalMode } from "@/store/auth-store";

export interface AuthCardProps {
  mode: AuthModalMode;
  onModeChange: (nextMode: AuthModalMode) => void;
  onSuccess?: () => void;
  nextPath?: string;
  initialError?: string | null;
  onClose?: () => void;
  embedded?: boolean;
}

const OAUTH_ERROR_LABELS: Record<string, string> = {
  access_denied: "Google sign-in was cancelled.",
  INVALID_OAUTH_STATE: "Sign-in session expired. Please try again.",
  EMAIL_NOT_VERIFIED: "Your Google email address is not verified.",
  ACCOUNT_SUSPENDED: "This account has been suspended.",
  GOOGLE_OAUTH_NOT_CONFIGURED: "Google OAuth is not configured on this server.",
  OAUTH_TOKEN_ERROR: "Google sign-in could not be completed. Please try again.",
  OAUTH_USERINFO_ERROR: "Unable to read your Google profile. Please try again.",
  OAUTH_PROFILE_INCOMPLETE: "Google account did not return an email address.",
};

interface PasswordStrength {
  level: 0 | 1 | 2 | 3 | 4;
  label: "Weak" | "Fair" | "Good" | "Strong" | "";
  barColor: string;
  textColor: string;
}

function evaluatePasswordStrength(password: string): PasswordStrength {
  if (!password) {
    return { level: 0, label: "", barColor: "var(--border-subtle)", textColor: "var(--text-secondary)" };
  }

  let points = 0;
  if (password.length >= 8) points += 1;
  if (password.length >= 12) points += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) points += 1;
  if (/\d/.test(password) && /[^A-Za-z0-9]/.test(password)) {
    points += 1;
  } else if (/\d/.test(password) || /[^A-Za-z0-9]/.test(password)) {
    points += 0.5;
  }

  const level = Math.max(1, Math.min(4, Math.floor(points))) as 1 | 2 | 3 | 4;

  switch (level) {
    case 1:
      return { level: 1, label: "Weak", barColor: "var(--danger)", textColor: "var(--danger-soft-text)" };
    case 2:
      return { level: 2, label: "Fair", barColor: "var(--warning)", textColor: "var(--warning-soft-text)" };
    case 3:
      return { level: 3, label: "Good", barColor: "var(--info)", textColor: "var(--info-soft-text)" };
    case 4:
      return { level: 4, label: "Strong", barColor: "var(--success)", textColor: "var(--success-soft-text)" };
  }
}

export function AuthCard({
  mode,
  onModeChange,
  onSuccess,
  nextPath = "/",
  initialError = null,
  onClose,
  embedded = false,
}: AuthCardProps) {
  const login = useAuthStore((s) => s.login);
  const verifyMfa = useAuthStore((s) => s.verifyMfa);
  const clearMfaChallenge = useAuthStore((s) => s.clearMfaChallenge);
  const mfaChallengeToken = useAuthStore((s) => s.mfaChallengeToken);
  const mfaChallengeMessage = useAuthStore((s) => s.mfaChallengeMessage);
  const register = useAuthStore((s) => s.register);
  const loading = useAuthStore((s) => s.loading);
  const storeError = useAuthStore((s) => s.error);
  const googleOAuthEnabled = useAuthStore((s) => s.googleOAuthEnabled);
  const clearError = useAuthStore((s) => s.clearError);
  const hydrateAuth = useAuthStore((s) => s.hydrateAuth);
  const loaded = useAuthStore((s) => s.loaded);

  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!loaded) {
      void hydrateAuth();
    }
  }, [loaded, hydrateAuth]);

  useEffect(() => {
    setLocalError(null);
    setConfirmPassword("");
    setShowPassword(false);
    setShowConfirmPassword(false);
    clearError();
  }, [mode, clearError]);

  useEffect(() => {
    setMfaCode("");
    setLocalError(null);
  }, [mfaChallengeToken]);

  const strength = useMemo(() => evaluatePasswordStrength(password), [password]);

  const passwordsMismatch =
    mode === "register" && confirmPassword.length > 0 && password !== confirmPassword;

  const mappedInitialError =
    initialError && initialError.trim().length > 0
      ? Object.hasOwn(OAUTH_ERROR_LABELS, initialError)
        ? OAUTH_ERROR_LABELS[initialError]!
        : `Authentication failed (${initialError}).`
      : null;

  const displayedError = localError ?? storeError ?? mappedInitialError;

  const forgotPasswordHref = `/forgot-password${email.trim() ? `?email=${encodeURIComponent(email.trim())}` : ""}`;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (loading) return;
    setLocalError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setLocalError("Please enter your email address.");
      return;
    }
    if (mode === "register") {
      if (!displayName.trim()) {
        setLocalError("Please enter your display name.");
        return;
      }
      if (password.length < 8) {
        setLocalError("Password must be at least 8 characters.");
        return;
      }
      if (password !== confirmPassword) {
        setLocalError("Passwords do not match.");
        return;
      }
      const ok = await register(displayName.trim(), trimmedEmail, password);
      if (ok) {
        onSuccess?.();
      }
      return;
    }

    if (!password) {
      setLocalError("Please enter your password.");
      return;
    }
    const ok = await login(trimmedEmail, password);
    if (ok) {
      onSuccess?.();
    }
  };

  const handleMfaSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (loading) return;
    setLocalError(null);
    const trimmedCode = mfaCode.trim();
    if (trimmedCode.length < 6) {
      setLocalError("Please enter a 6-digit authenticator code or recovery code.");
      return;
    }
    const ok = await verifyMfa(trimmedCode);
    if (ok) {
      onSuccess?.();
    }
  };

  const inputBaseClass = embedded
    ? "h-[44px] w-full rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] transition-shadow focus:border-[#C8102E] focus:outline-none focus:ring-2 focus:ring-[#C8102E]/15"
    : "h-9 w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] pl-8 pr-3 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none";

  const passwordInputClass = embedded
    ? "h-[44px] w-full rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] pl-4 pr-11 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] transition-shadow focus:border-[#C8102E] focus:outline-none focus:ring-2 focus:ring-[#C8102E]/15"
    : "h-9 w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] pl-8 pr-9 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none";

  if (mfaChallengeToken) {
    return (
      <div
        className={
          embedded
            ? "w-full"
            : "w-full max-w-[400px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-7 shadow-[var(--shadow-xs)]"
        }
      >
        <div className="flex items-start justify-between gap-3">
          {embedded ? (
            <div className="space-y-1.5">
              <h1 className="text-[32px] font-bold leading-[1.15] tracking-[-0.03em] text-[var(--text-primary)]">
                Two-factor check
              </h1>
              <p className="text-[14px] font-medium text-[var(--text-secondary)]">
                {mfaChallengeMessage || "Enter your 6-digit authenticator code or a recovery code."}
              </p>
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <BrandLogo variant="mark" size="md" />
              <div>
                <h2 className="text-[17px] font-semibold leading-tight tracking-[-0.02em] text-[var(--text-primary)]">
                  Two-factor verification
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  {mfaChallengeMessage || "Enter a 6-digit code or recovery code"}
                </p>
              </div>
            </div>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close authentication dialog"
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" strokeWidth={1.75} />
            </button>
          )}
        </div>

        {displayedError && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--danger-soft-bg)] px-3.5 py-2.5 text-xs text-[var(--danger-soft-text)]"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{displayedError}</span>
          </div>
        )}

        <form onSubmit={handleMfaSubmit} className={embedded ? "mt-7 space-y-4" : "mt-5 space-y-3.5"}>
          <div>
            <label
              htmlFor="auth-mfa-code"
              className="mb-1.5 block text-[13px] font-medium text-[var(--text-primary)]"
            >
              Verification or recovery code
            </label>
            <div className="relative">
              {!embedded && (
                <ShieldCheck className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-secondary)]" />
              )}
              <input
                id="auth-mfa-code"
                type="text"
                autoComplete="one-time-code"
                autoFocus
                maxLength={32}
                value={mfaCode}
                onChange={(e) => {
                  setMfaCode(e.target.value);
                  setLocalError(null);
                }}
                placeholder="123456 or recovery code"
                className={`${inputBaseClass} font-mono-tabular`}
              />
            </div>
            <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
              Open your authenticator app or enter one of your 8 saved recovery codes.
            </p>
          </div>

          <button
            type="submit"
            disabled={loading}
            className={`mt-2 inline-flex w-full cursor-pointer items-center justify-center gap-2 bg-[#C8102E] px-4 font-semibold text-white transition-all hover:bg-[#A20D25] active:scale-[0.995] disabled:cursor-not-allowed disabled:opacity-60 ${
              embedded ? "h-[44px] rounded-full text-[14px]" : "h-9 rounded-lg text-[13px]"
            }`}
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>Verify &amp; log in</span>
          </button>
        </form>

        <div className={embedded ? "mt-6 text-[13px]" : "mt-4 border-t border-[var(--border-subtle)] pt-3 text-center text-xs"}>
          <button
            type="button"
            onClick={() => {
              setLocalError(null);
              setMfaCode("");
              clearMfaChallenge();
            }}
            className={`inline-flex cursor-pointer items-center gap-1.5 font-medium transition-opacity hover:opacity-75 ${
              embedded
                ? "text-[var(--text-primary)] underline underline-offset-4"
                : "text-[var(--accent-soft-text)] hover:underline"
            }`}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to sign in</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={
        embedded
          ? "w-full"
          : "w-full max-w-[400px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-7 shadow-[var(--shadow-xs)]"
      }
    >
      <div className="flex items-start justify-between gap-3">
        {embedded ? (
          <div className="space-y-1.5">
            <h1 className="text-[32px] font-bold leading-[1.15] tracking-[-0.03em] text-[var(--text-primary)]">
              {mode === "login" ? "Welcome back!" : "Create account"}
            </h1>
            <p className="text-[14px] font-medium text-[var(--text-primary)]">
              {mode === "login"
                ? "Sign in to TSPTW Studio"
                : "Start optimizing routes in seconds"}
            </p>
          </div>
        ) : (
          <div className="flex items-center gap-3">
            <BrandLogo variant="mark" size="md" />
            <div>
              <h2 className="text-[17px] font-semibold leading-tight tracking-[-0.02em] text-[var(--text-primary)]">
                {mode === "login" ? "Sign in" : "Create account"}
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                {mode === "login"
                  ? "Continue to TSPTW Studio"
                  : "Set up your TSPTW Studio account"}
              </p>
            </div>
          </div>
        )}
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close authentication dialog"
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        )}
      </div>

      {displayedError && (
        <div
          role="alert"
          className="mt-5 flex items-start gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--danger-soft-bg)] px-3.5 py-2.5 text-xs text-[var(--danger-soft-text)]"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{displayedError}</span>
        </div>
      )}

      {!embedded && loaded && googleOAuthEnabled && (
        <div className="mt-6">
          <a
            href={getGoogleOAuthUrl(nextPath)}
            className="flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-[13px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
          >
            <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
            <span>Continue with Google</span>
          </a>

          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-[var(--border-subtle)]" />
            <span className="text-xs text-[var(--text-secondary)]">or</span>
            <div className="h-px flex-1 bg-[var(--border-subtle)]" />
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className={embedded ? "mt-7 space-y-4" : "mt-5 space-y-3.5"}>
        {mode === "register" && (
          <div>
            <label
              htmlFor="auth-display-name"
              className="mb-1.5 block text-[13px] font-medium text-[var(--text-primary)]"
            >
              Display name
            </label>
            <div className="relative">
              {!embedded && (
                <User className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-secondary)]" />
              )}
              <input
                id="auth-display-name"
                type="text"
                autoComplete="name"
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Your name"
                className={inputBaseClass}
              />
            </div>
          </div>
        )}

        <div>
          <label
            htmlFor="auth-email"
            className="mb-1.5 block text-[13px] font-medium text-[var(--text-primary)]"
          >
            Email
          </label>
          <div className="relative">
            {!embedded && (
              <Mail className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-secondary)]" />
            )}
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              maxLength={160}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@email.com"
              className={inputBaseClass}
            />
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label
              htmlFor="auth-password"
              className="block text-[13px] font-medium text-[var(--text-primary)]"
            >
              Password
            </label>
            {!embedded && mode === "login" && (
              <Link
                href={forgotPasswordHref}
                className="text-xs font-medium text-[var(--accent-soft-text)] hover:underline"
              >
                Forgot password?
              </Link>
            )}
          </div>
          <div className="relative">
            {!embedded && (
              <Lock className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-secondary)]" />
            )}
            <input
              id="auth-password"
              type={showPassword ? "text" : "password"}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              maxLength={128}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === "register" ? "Minimum 8 characters" : "Enter password"}
              aria-describedby={mode === "register" ? "auth-password-strength" : undefined}
              className={passwordInputClass}
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className={`absolute top-1/2 inline-flex h-6 w-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] ${
                embedded ? "right-3.5" : "right-2.5"
              }`}
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>

          {mode === "register" && (
            <div id="auth-password-strength" className="mt-2 space-y-1" aria-live="polite">
              <div className="flex items-center gap-1.5" role="meter" aria-label="Password strength" aria-valuemin={0} aria-valuemax={4} aria-valuenow={strength.level} aria-valuetext={strength.label || "Empty"}>
                {[1, 2, 3, 4].map((segment) => {
                  const active = strength.level >= segment;
                  return (
                    <span
                      key={segment}
                      className="h-1 flex-1 rounded-full transition-colors"
                      style={{
                        backgroundColor: active ? strength.barColor : "var(--border-subtle)",
                      }}
                    />
                  );
                })}
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--text-secondary)]">
                  8+ chars with mixed case, numbers &amp; symbols
                </span>
                {strength.label && (
                  <span className="shrink-0 font-medium" style={{ color: strength.textColor }}>
                    {strength.label}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        {mode === "register" && (
          <div>
            <label
              htmlFor="auth-confirm-password"
              className="mb-1.5 block text-[13px] font-medium text-[var(--text-primary)]"
            >
              Confirm password
            </label>
            <div className="relative">
              {!embedded && (
                <Lock className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-secondary)]" />
              )}
              <input
                id="auth-confirm-password"
                type={showConfirmPassword ? "text" : "password"}
                autoComplete="new-password"
                maxLength={128}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter your password"
                aria-invalid={passwordsMismatch || undefined}
                aria-describedby={passwordsMismatch ? "auth-confirm-mismatch" : undefined}
                className={passwordInputClass}
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((prev) => !prev)}
                aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                className={`absolute top-1/2 inline-flex h-6 w-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] ${
                  embedded ? "right-3.5" : "right-2.5"
                }`}
              >
                {showConfirmPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
            {passwordsMismatch && (
              <p
                id="auth-confirm-mismatch"
                role="alert"
                className="mt-1 text-xs text-[var(--danger-soft-text)]"
              >
                Passwords do not match.
              </p>
            )}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className={`mt-2 inline-flex w-full cursor-pointer items-center justify-center gap-2 bg-[#C8102E] px-4 font-semibold text-white transition-all hover:bg-[#A20D25] active:scale-[0.995] disabled:cursor-not-allowed disabled:opacity-60 ${
            embedded ? "h-[44px] rounded-full text-[14px]" : "h-9 rounded-lg text-[13px]"
          }`}
        >
          {loading && <Loader2 className="h-4 w-4 animate-spin" />}
          <span>{mode === "login" ? "Log in" : "Create account"}</span>
        </button>
      </form>

      {embedded && loaded && googleOAuthEnabled && (
        <div className="mt-4">
          <div className="my-3.5 text-center text-xs font-medium text-[var(--text-secondary)]">
            OR
          </div>
          <a
            href={getGoogleOAuthUrl(nextPath)}
            className="flex h-[44px] w-full items-center justify-center gap-2.5 rounded-full border border-[var(--text-primary)] bg-[var(--bg-surface)] px-4 text-[14px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
          >
            <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
            <span>Log in with Google</span>
          </a>
        </div>
      )}

      {embedded ? (
        <div className="mt-6 space-y-2.5 text-[13px]">
          {mode === "login" && (
            <div>
              <Link
                href={forgotPasswordHref}
                className="font-medium text-[var(--text-primary)] underline underline-offset-4 transition-opacity hover:opacity-75"
              >
                Forgot my password
              </Link>
            </div>
          )}
          <div className="text-[var(--text-secondary)]">
            {mode === "login" ? (
              <>
                Don&apos;t have an account?{" "}
                <button
                  type="button"
                  onClick={() => onModeChange("register")}
                  className="cursor-pointer font-semibold text-[var(--text-primary)] underline underline-offset-4 transition-opacity hover:opacity-75"
                >
                  Sign up
                </button>
              </>
            ) : (
              <>
                Already have an account?{" "}
                <button
                  type="button"
                  onClick={() => onModeChange("login")}
                  className="cursor-pointer font-semibold text-[var(--text-primary)] underline underline-offset-4 transition-opacity hover:opacity-75"
                >
                  Log in
                </button>
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-4 border-t border-[var(--border-subtle)] pt-3 text-center text-xs text-[var(--text-secondary)]">
          {mode === "login" ? (
            <>
              Need an account?{" "}
              <button
                type="button"
                onClick={() => onModeChange("register")}
                className="cursor-pointer font-medium text-[var(--accent-soft-text)] hover:underline"
              >
                Create one
              </button>
            </>
          ) : (
            <>
              Already have an account?{" "}
              <button
                type="button"
                onClick={() => onModeChange("login")}
                className="cursor-pointer font-medium text-[var(--accent-soft-text)] hover:underline"
              >
                Sign in
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
