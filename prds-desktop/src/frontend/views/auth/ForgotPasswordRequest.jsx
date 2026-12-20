import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Mail, CheckCircle2, Monitor } from "lucide-react";

import {
  checkPasswordResetCompleted,
  checkPasswordResetEligibility,
  getAuthErrorMessage,
  sendPasswordResetEmail,
} from "@backend/services/auth/authService";
import { isTauriEnvironment } from "@backend/database/sqliteClient";
import prdsEmblem from "@frontend/assets/prds-emblem.svg";

const RESET_LINK_LIFETIME_SECONDS = 120; // 2 minutes — matches Supabase Email OTP Expiration (120s)
const COOLDOWN_STORAGE_KEY = "prds_password_reset_cooldown";

const formatCountdown = (totalSeconds) => {
  const safe = Math.max(0, Math.ceil(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
};

const readStoredCooldown = () => {
  try {
    if (typeof window === "undefined") return null;
    const raw = window.localStorage.getItem(COOLDOWN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.expiresAt || !parsed?.email) return null;
    if (parsed.expiresAt <= Date.now()) {
      window.localStorage.removeItem(COOLDOWN_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
};

const writeStoredCooldown = (email, expiresAt, requestedAt) => {
  try {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(
      COOLDOWN_STORAGE_KEY,
      JSON.stringify({ email, expiresAt, requestedAt })
    );
  } catch {
    // ignore storage errors
  }
};

const clearStoredCooldown = () => {
  try {
    if (typeof window === "undefined") return;
    window.localStorage.removeItem(COOLDOWN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
};

export default function ForgotPasswordRequest() {
  const navigate = useNavigate();
  const isWebPortalOnly = !isTauriEnvironment() && !import.meta.env.DEV;

  const [initialCooldown] = useState(() => readStoredCooldown());
  const [identifier, setIdentifier] = useState(initialCooldown?.email || "");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [sentEmail, setSentEmail] = useState(initialCooldown?.email || "");
  const [requestedAtIso, setRequestedAtIso] = useState(
    initialCooldown?.requestedAt || ""
  );
  const [expiresAt, setExpiresAt] = useState(initialCooldown?.expiresAt || 0);
  const [isResetCompleted, setIsResetCompleted] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(() =>
    initialCooldown?.expiresAt
      ? Math.max(0, Math.ceil((initialCooldown.expiresAt - Date.now()) / 1000))
      : 0
  );

  // If URL has recovery tokens (from email link redirect), forward directly to /reset-password
  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      (window.location.hash.includes("access_token") ||
        window.location.search.includes("code") ||
        window.location.search.includes("token_hash"))
    ) {
      navigate(
        `/reset-password${window.location.search}${window.location.hash}`,
        { replace: true }
      );
    }
  }, [navigate]);

  // Exact wall-clock countdown synced to 2-minute (120s) Supabase link expiry
  useEffect(() => {
    if (!expiresAt || isResetCompleted) {
      return undefined;
    }

    const timer = setInterval(() => {
      const next = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
      setRemainingSeconds(next);
      if (next <= 0) {
        clearStoredCooldown();
      }
    }, 500);
    return () => clearInterval(timer);
  }, [expiresAt, isResetCompleted]);

  // Detect when the user completes the password reset in their external browser
  useEffect(() => {
    if (!sentEmail || !requestedAtIso || isResetCompleted) {
      return undefined;
    }

    let cancelled = false;
    let isChecking = false;

    const verifyCompletion = async () => {
      if (cancelled || isChecking) return;
      isChecking = true;
      try {
        const done = await checkPasswordResetCompleted(sentEmail, requestedAtIso);
        if (!cancelled && done) {
          clearStoredCooldown();
          setExpiresAt(0);
          setRemainingSeconds(0);
          setIsResetCompleted(true);
        }
      } finally {
        isChecking = false;
      }
    };

    const handleVisibilityOrFocus = () => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        void verifyCompletion();
      }
    };

    void verifyCompletion();
    const intervalId = window.setInterval(() => {
      void verifyCompletion();
    }, 4000);
    window.addEventListener("focus", handleVisibilityOrFocus);
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener("focus", handleVisibilityOrFocus);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
    };
  }, [sentEmail, requestedAtIso, isResetCompleted]);

  const startTwoMinuteWindow = (email, startedAtMs = Date.now()) => {
    const nextExpiresAt = startedAtMs + RESET_LINK_LIFETIME_SECONDS * 1000;
    const requestedIso = new Date(startedAtMs).toISOString();
    setIsResetCompleted(false);
    setSentEmail(email);
    setRequestedAtIso(requestedIso);
    setExpiresAt(nextExpiresAt);
    setRemainingSeconds(
      Math.max(0, Math.ceil((nextExpiresAt - Date.now()) / 1000))
    );
    writeStoredCooldown(email, nextExpiresAt, requestedIso);
  };

  // Production Website Guard: requesting reset links is only available in PRDS Desktop
  if (isWebPortalOnly) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-[#E5EFF1]/60 px-4 py-8 sm:px-6">
        <div className="w-full max-w-md rounded-2xl border border-[#CFDDE0] bg-[#F9FBFB] p-6 shadow-xl shadow-slate-200/50 sm:p-8 md:p-9 text-center">
          <img
            src={prdsEmblem}
            alt="PRDS Logo"
            className="mx-auto mb-3.5 h-8 sm:h-9 w-auto object-contain"
          />
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[#1F4E5A]/10 text-[#1F4E5A]">
            <Monitor className="h-6 w-6" />
          </div>
          <h2 className="text-2xl font-black tracking-tight text-[#1B2B30]">
            Request via PRDS Desktop
          </h2>
          <p className="mt-2 text-xs sm:text-sm text-[#5B7077] leading-relaxed">
            This web portal is only used to set a new password after opening a reset link from your Gmail.
          </p>

          <div className="mt-5 rounded-xl border border-[#CFDDE0] bg-[#F4F8F8] p-4 text-left text-xs sm:text-sm text-[#1B2B30] leading-relaxed">
            <p className="font-bold text-[#1F4E5A] mb-1.5">How to request a password reset link:</p>
            <ol className="list-decimal pl-4 space-y-1 text-[#5B7077] font-medium">
              <li>Open the <strong className="text-[#1B2B30]">PRDS Naga Desktop</strong> application on your computer.</li>
              <li>Click <strong className="text-[#1B2B30]">Forgot Password</strong> on the Log In screen.</li>
              <li>Enter your registered Gmail address and open the link within <strong className="text-[#1B2B30]">2 minutes</strong>.</li>
            </ol>
          </div>
        </div>
      </div>
    );
  }

  const handleSubmit = async (event) => {
    event.preventDefault();
    setErrorMessage("");

    const clean = identifier.trim().toLowerCase();
    if (!clean) {
      setErrorMessage("Please enter your registered Gmail address.");
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(clean)) {
      setErrorMessage("Please enter a valid Gmail / email address.");
      return;
    }

    if (remainingSeconds > 0 && sentEmail === clean) {
      setSentEmail(clean);
      return;
    }

    setIsSubmitting(true);
    const requestStartedAt = Date.now();
    try {
      const eligibility = await checkPasswordResetEligibility(clean);
      if (eligibility === "NOT_FOUND") {
        setErrorMessage(
          "No registered PRDS account was found for this Gmail address. Please check your spelling or register an account first."
        );
        return;
      }
      if (eligibility === "PENDING") {
        setErrorMessage(
          "This account is still pending CHO administrator approval and cannot reset its password yet."
        );
        return;
      }
      if (eligibility !== "ELIGIBLE") {
        setErrorMessage(
          "This account is currently inactive. Please contact the City Health Office administrator."
        );
        return;
      }

      await sendPasswordResetEmail(clean);
      startTwoMinuteWindow(clean, requestStartedAt);
    } catch (err) {
      setErrorMessage(getAuthErrorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendEmail = async () => {
    if (remainingSeconds > 0 || !sentEmail || isSubmitting) return;
    setIsSubmitting(true);
    setErrorMessage("");
    const requestStartedAt = Date.now();
    try {
      await sendPasswordResetEmail(sentEmail);
      startTwoMinuteWindow(sentEmail, requestStartedAt);
    } catch (err) {
      setErrorMessage(getAuthErrorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  // Case 0: Password Reset Completed in Browser
  if (isResetCompleted && sentEmail) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-[#E5EFF1]/60 px-4 py-8 sm:px-6">
        <div className="w-full max-w-md rounded-2xl border border-[#CFDDE0] bg-[#F9FBFB] p-6 shadow-xl shadow-slate-200/50 sm:p-8 md:p-9 text-center">
          <img
            src={prdsEmblem}
            alt="PRDS Logo"
            className="mx-auto mb-3.5 h-8 sm:h-9 w-auto object-contain"
          />
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
            <CheckCircle2 className="h-8 w-8 text-emerald-600" />
          </div>

          <h2 className="text-2xl font-black tracking-tight text-[#1B2B30]">
            Password Reset Successful
          </h2>

          <p className="mt-2 text-xs sm:text-sm text-[#5B7077] leading-relaxed">
            Your password for{" "}
            <strong className="font-bold text-[#1B2B30]">{sentEmail}</strong>{" "}
            has been updated. You can now sign in with your new password.
          </p>

          <div className="mt-6">
            <Link
              to="/"
              replace
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#1F4E5A] py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#173c46]"
            >
              Proceed to Log In
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Case 1: Email Reset Link Sent
  if (sentEmail) {
    const formattedTime = formatCountdown(remainingSeconds);

    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-[#E5EFF1]/60 px-4 py-8 sm:px-6">
        <div className="w-full max-w-md rounded-2xl border border-[#CFDDE0] bg-[#F9FBFB] p-6 shadow-xl shadow-slate-200/50 sm:p-8 md:p-9 text-center">
          <img
            src={prdsEmblem}
            alt="PRDS Logo"
            className="mx-auto mb-3.5 h-8 sm:h-9 w-auto object-contain"
          />
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
            <CheckCircle2 className="h-8 w-8 text-emerald-600" />
          </div>

          <h2 className="text-2xl font-black tracking-tight text-[#1B2B30]">
            Check your Gmail
          </h2>

          <p className="mt-2 text-xs sm:text-sm text-[#5B7077] leading-relaxed">
            We sent a password reset link to:
            <br />
            <strong className="font-bold text-[#1B2B30]">{sentEmail}</strong>
          </p>

          <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50/80 p-4 text-left text-xs sm:text-sm text-emerald-900 leading-relaxed font-medium">
            <p className="font-bold mb-1">Next steps:</p>
            <ol className="list-decimal pl-4 space-y-1">
              <li>Open your Gmail inbox in your browser (check <strong>Spam</strong> if not in Inbox).</li>
              <li>Click the password reset link within <strong>2 minutes</strong>.</li>
              <li>Create and confirm your new password in the browser window.</li>
            </ol>
          </div>

          {errorMessage && (
            <p className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs sm:text-sm font-semibold text-red-700">
              {errorMessage}
            </p>
          )}

          <div className="mt-6 flex flex-col gap-3">
            <button
              type="button"
              onClick={handleResendEmail}
              disabled={remainingSeconds > 0 || isSubmitting}
              className="w-full rounded-xl border border-[#1F4E5A] bg-transparent py-3 text-sm font-bold text-[#1F4E5A] transition hover:bg-[#1F4E5A]/5 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
            >
              {remainingSeconds > 0
                ? `Resend link in ${formattedTime}`
                : isSubmitting
                ? "Resending..."
                : "Resend reset link"}
            </button>

            <button
              type="button"
              onClick={() => {
                setSentEmail("");
                setRequestedAtIso("");
                setIsResetCompleted(false);
                setExpiresAt(0);
                setRemainingSeconds(0);
                clearStoredCooldown();
                setErrorMessage("");
              }}
              className="text-xs font-bold text-[#5B7077] transition hover:text-[#1B2B30] hover:underline cursor-pointer"
            >
              Use a different Gmail address
            </button>
          </div>

          <div className="mt-6 border-t border-gray-200 pt-4">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1F4E5A] transition hover:text-[#286575] hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Log In
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Default: Input form for Gmail (Desktop App)
  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-[#E5EFF1]/60 px-4 py-8 sm:px-6">
      <div className="w-full max-w-md rounded-2xl border border-[#CFDDE0] bg-[#F9FBFB] p-6 shadow-xl shadow-slate-200/50 sm:p-8 md:p-9">
        <div className="mb-6 text-center">
          <img
            src={prdsEmblem}
            alt="PRDS Logo"
            className="mx-auto mb-3.5 h-8 sm:h-9 w-auto object-contain"
          />
          <h2 className="text-2xl font-black tracking-tight text-[#1B2B30] sm:text-3xl">
            Forgot Password
          </h2>
          <p className="mt-1.5 text-xs text-[#5B7077] sm:text-sm">
            Enter your registered Gmail address to receive a secure password reset link.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="identifier"
              className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-[#5B7077]"
            >
              Gmail Address
            </label>
            <div className="relative flex items-center rounded-xl border border-[#CFDDE0] bg-[#F9FBFB] shadow-2xs transition-all focus-within:border-[#1F4E5A] focus-within:ring-2 focus-within:ring-[#1F4E5A]/20">
              <div className="pointer-events-none absolute left-3.5 flex items-center text-[#5B7077]">
                <Mail className="h-4 w-4" />
              </div>
              <input
                id="identifier"
                type="email"
                placeholder="name@gmail.com"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                disabled={isSubmitting}
                autoComplete="email"
                required
                className="w-full bg-transparent py-3 pl-10 pr-4 text-sm font-medium tracking-wide text-[#1B2B30] placeholder-[#5B7077]/60 focus:outline-none disabled:cursor-not-allowed disabled:bg-[#E5EFF1] disabled:text-[#5B7077]"
              />
            </div>
            <p className="mt-2 text-[11px] text-[#5B7077] leading-relaxed">
              A secure password reset link (valid for <strong>2 minutes</strong>) will be sent to your Gmail.
            </p>
          </div>

          {errorMessage && (
            <p
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold leading-6 text-red-700"
              role="alert"
            >
              {errorMessage}
            </p>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-linear-to-r from-[#1F4E5A] to-[#286575] border border-[#1F4E5A] px-4 py-3.5 text-sm font-bold tracking-wide text-white shadow-xs transition hover:brightness-105 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-70 cursor-pointer outline-none focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0"
          >
            <span>{isSubmitting ? "Processing..." : "Continue"}</span>
          </button>

          <div className="pt-2 text-center">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1F4E5A] transition hover:text-[#286575] hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Log In
            </Link>
          </div>
        </form>
      </div>
    </div>
  );
}
