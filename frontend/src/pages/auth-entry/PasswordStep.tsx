import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import type { ConfirmationResult } from 'firebase/auth';
import { useAuth } from '../../context/AuthContext';
import { PasswordInput } from '../../components/PasswordInput';
import { ReactivateAccountPrompt } from '../../components/ReactivateAccountPrompt';
import { SuspendedAccountScreen } from '../../components/SuspendedAccountScreen';
import { suspendedTokenFrom } from '../../lib/suspension';
import { useRestoreFocus } from '../../lib/useRestoreFocus';
import { SocialSignInButtons } from '../../components/SocialSignInButtons';
import { AuthDivider } from './AuthDivider';
import { SocialConsentNotice } from './SocialConsentNotice';
import { AUTH_ACCOUNT_DEACTIVATED, AUTH_OTP_INVALID_OR_EXPIRED } from '../../api/errorCodes';
import { useSessionEndedReason } from './useSessionEndedReason';
import { looksLikeValidIdentifier, normalizeIdentifier, EMAIL_PATTERN } from './identifierPatterns';
import {
  sendPhoneVerificationCode,
  confirmPhoneVerificationCode,
  resetPhoneVerification,
  friendlySendError,
} from '../../lib/phoneAuth';

interface PasswordStepProps {
  identifier: string;
  banner: string | null;
  onSuccess: (phoneVerified: boolean) => void;
  onNotYou: () => void;
  // Set when this step replaced another one: the button that was pressed is gone, so focus moves
  // here instead of falling back to the top of the page.
  focusOnMount?: boolean;
}

// Same courtesy VerifyPhone.tsx's own RESEND_COOLDOWN_SECONDS is -- purely a client-side guard
// against accidental double-clicks; the backend's own 30s cooldown (email channel) and Firebase's
// own rate limiting (phone channel) are the real limits either way.
const OTP_RESEND_COOLDOWN_SECONDS = 30;
const OTP_RECAPTCHA_CONTAINER_ID = 'password-step-otp-recaptcha';

function friendlyFirebaseVerifyError(err: any): string {
  switch (err?.code) {
    case 'auth/invalid-verification-code':
      return 'That code is incorrect. Check it and try again.';
    case 'auth/code-expired':
      return 'This code has expired. Request a new one.';
    default:
      return "We couldn't verify the code. Please try again.";
  }
}

export function PasswordStep({ identifier: initialIdentifier, banner, onSuccess, onNotYou, focusOnMount = false }: PasswordStepProps) {
  const { login, loginWithGoogle, loginWithApple, loginWithEmailOtpRequest, loginWithEmailOtpVerify, loginWithPhoneOtp } = useAuth();
  // Editable, seeded from the orchestrator's identifier -- same UX as today's Login.tsx, which
  // lets the user correct a mistyped identifier without going all the way back to IDENTIFY.
  const [identifier, setIdentifier] = useState(initialIdentifier);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [reactivationToken, setReactivationToken] = useState<string | null>(null);
  // Privacy workstream 10: set when sign-in is refused because the account is suspended.
  const [suspendedToken, setSuspendedToken] = useState<string | null>(null);
  // Empty when IdentifyStep came first and has already shown it.
  const sessionEndedReason = useSessionEndedReason();

  // "Use a code instead" swaps the password field for a code flow, reusing whatever
  // identifier is already typed above rather than asking for it again.
  const [mode, setMode] = useState<'password' | 'otp'>('password');
  const [otpStage, setOtpStage] = useState<'request' | 'verify'>('request');
  const [otpCode, setOtpCode] = useState('');
  const [otpError, setOtpError] = useState<string | null>(null);
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  useRestoreFocus(loading || otpSending || otpVerifying);
  const [otpResendCooldown, setOtpResendCooldown] = useState(0);
  // Set once the phone channel's sendPhoneVerificationCode() succeeds -- its presence is what
  // distinguishes the phone branch from the email branch throughout the rest of this component,
  // the same way VerifyPhone.tsx's own `confirmation` state does.
  const [phoneConfirmation, setPhoneConfirmation] = useState<ConfirmationResult | null>(null);

  const identifierRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const sendCodeRef = useRef<HTMLButtonElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusOnMount) passwordRef.current?.focus();
  }, [focusOnMount]);

  // "Use a code instead", "Send code" and "Back to password" each remove the button that was just
  // pressed, and so does closing the suspended or reactivate screen ('replaced'). Compared with the
  // last view rather than skipping a first run: StrictMode runs effects twice in development, and
  // the second run would take focus on a page load.
  const replaced = suspendedToken !== null || reactivationToken !== null;
  const view = replaced ? 'replaced' : mode === 'password' ? 'password' : otpStage;
  const lastViewRef = useRef(view);
  useEffect(() => {
    if (lastViewRef.current === view) return;
    lastViewRef.current = view;
    if (view === 'password') passwordRef.current?.focus();
    // Not while the email is being edited, which is the other way back to 'request'.
    else if (view === 'request' && document.activeElement !== identifierRef.current) sendCodeRef.current?.focus();
    else if (view === 'verify') codeRef.current?.focus();
  }, [view]);

  const identifierValid = looksLikeValidIdentifier(identifier);
  const isEmailIdentifier = EMAIL_PATTERN.test(normalizeIdentifier(identifier));

  // Ticks the resend cooldown down to 0 once a second, same mechanism VerifyPhone.tsx's own
  // resendCooldown effect uses.
  useEffect(() => {
    if (otpResendCooldown <= 0) return;
    const id = setInterval(() => setOtpResendCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(id);
  }, [otpResendCooldown]);

  function handleAuthError(err: any, fallbackMessage: string) {
    const token = err.response?.data?.errorCode === AUTH_ACCOUNT_DEACTIVATED
      ? err.response?.data?.details?.reactivationToken
      : null;
    const suspended = suspendedTokenFrom(err);
    if (suspended) {
      setSuspendedToken(suspended);
    } else if (token) {
      setReactivationToken(token);
    } else {
      setError(err.response?.data?.message ?? fallbackMessage);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!identifier.trim()) { setError('Enter your email or mobile number.'); return; }
    if (!identifierValid) { setError('Enter a valid email address or 10-digit mobile number.'); return; }
    if (password.length === 0) { setError('Enter your password.'); return; }
    setLoading(true);
    try {
      onSuccess(await login(normalizeIdentifier(identifier), password));
    } catch (err: any) {
      handleAuthError(err, "We couldn't sign you in. Check your details and try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleCredential(idToken: string) {
    setError(null);
    setLoading(true);
    try {
      onSuccess(await loginWithGoogle(idToken));
    } catch (err: any) {
      handleAuthError(err, "We couldn't sign you in with Google. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleAppleCredential(idToken: string, fullName: string | null) {
    setError(null);
    setLoading(true);
    try {
      onSuccess(await loginWithApple(idToken, fullName));
    } catch (err: any) {
      handleAuthError(err, "We couldn't sign you in with Apple. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  function enterOtpMode() {
    setError(null);
    setOtpError(null);
    setOtpCode('');
    setOtpStage('request');
    setPhoneConfirmation(null);
    setMode('otp');
  }

  function backToPassword() {
    resetPhoneVerification();
    setOtpError(null);
    setMode('password');
  }

  // A code belongs to the address it was sent to, so changing that address means asking again.
  function handleIdentifierChange(next: string) {
    setIdentifier(next);
    if (mode !== 'otp' || otpStage !== 'verify') return;
    resetPhoneVerification();
    setPhoneConfirmation(null);
    setOtpCode('');
    setOtpError(null);
    setOtpStage('request');
  }

  function handleFormSubmit(e: FormEvent) {
    if (mode === 'password') return handleSubmit(e);
    if (otpStage === 'verify') return handleVerifyOtp(e);
    e.preventDefault();
    return handleRequestOtp(false);
  }

  async function handleRequestOtp(isResend = false) {
    if (!identifier.trim()) { setOtpError('Enter your email or mobile number.'); return; }
    if (!identifierValid) { setOtpError('Enter a valid email address or 10-digit mobile number.'); return; }
    setOtpError(null);
    setOtpSending(true);
    try {
      if (isEmailIdentifier) {
        await loginWithEmailOtpRequest(normalizeIdentifier(identifier));
      } else {
        // Firebase requires E.164 -- a bare 10-digit number (identifierPatterns' own
        // PHONE_LIKE_PATTERN accepts either shape) needs the +91 prefix added first.
        const number = normalizeIdentifier(identifier);
        const e164 = number.startsWith('+') ? number : `+91${number}`;
        const confirmation = await sendPhoneVerificationCode(e164, OTP_RECAPTCHA_CONTAINER_ID);
        setPhoneConfirmation(confirmation);
      }
      setOtpStage('verify');
      setOtpResendCooldown(OTP_RESEND_COOLDOWN_SECONDS);
    } catch (err: any) {
      if (isEmailIdentifier) {
        setOtpError(
          err.response?.data?.errorCode === AUTH_OTP_INVALID_OR_EXPIRED
            ? "We couldn't send a code to that address. Check the email and try again."
            : err.response?.data?.message ?? "We couldn't send a code right now. Please try again."
        );
      } else {
        resetPhoneVerification();
        setOtpError(friendlySendError(err));
        if (isResend) setOtpResendCooldown(OTP_RESEND_COOLDOWN_SECONDS);
      }
    } finally {
      setOtpSending(false);
    }
  }

  async function handleVerifyOtp(e: FormEvent) {
    e.preventDefault();
    setOtpError(null);
    setOtpVerifying(true);
    try {
      if (phoneConfirmation) {
        const idToken = await confirmPhoneVerificationCode(phoneConfirmation, otpCode);
        onSuccess(await loginWithPhoneOtp(idToken));
      } else {
        onSuccess(await loginWithEmailOtpVerify(normalizeIdentifier(identifier), otpCode));
      }
    } catch (err: any) {
      // A correct code still hits enforceAccountIsSignable -- a deactivated account needs the
      // same reactivation escape hatch handleAuthError already gives the password path, not a
      // dead-end "invalid or expired" message with no way forward.
      // Same for a suspended one: the code was right, so it gets the suspended screen.
      if (err.response?.data?.errorCode === AUTH_ACCOUNT_DEACTIVATED || suspendedTokenFrom(err)) {
        handleAuthError(err, "We couldn't sign you in. Check your details and try again.");
      } else if (phoneConfirmation) {
        // A wrong/expired SMS code is rejected by Firebase on-device, so there is no backend
        // response to read a message from -- map its error code, same wording VerifyPhone.tsx uses.
        setOtpError(err.response?.data?.message ?? friendlyFirebaseVerifyError(err));
      } else {
        setOtpError(err.response?.data?.message ?? "That code didn't work or has expired. Check it or request a new one.");
      }
    } finally {
      setOtpVerifying(false);
    }
  }

  if (suspendedToken) {
    return <SuspendedAccountScreen token={suspendedToken} onClose={() => setSuspendedToken(null)} />;
  }

  if (reactivationToken) {
    return (
      <ReactivateAccountPrompt
        token={reactivationToken}
        onCancel={() => setReactivationToken(null)}
        onReactivated={(phoneVerified) => onSuccess(phoneVerified)}
      />
    );
  }

  return (
    <form onSubmit={handleFormSubmit} noValidate className="mx-auto max-w-[400px]">
      <h2 className="font-display text-2xl font-bold text-ink mb-1">Welcome back</h2>
      <p className="text-sm text-muted mb-6">Enter your details to access your account</p>

      {banner && (
        <p id="password-step-banner" className="text-success text-sm bg-success-bg rounded-lg px-3 py-2 mb-4">{banner}</p>
      )}
      {sessionEndedReason && !error && (
        <p role="status" className="text-warning text-sm bg-warning-bg rounded-lg px-3 py-2 mb-4">{sessionEndedReason}</p>
      )}
      {error && <p role="alert" className="text-danger text-sm mb-4">{error}</p>}

      <SocialSignInButtons
        googleText="signin_with"
        onGoogleCredential={handleGoogleCredential}
        onAppleCredential={handleAppleCredential}
        onError={setError}
      />
      <SocialConsentNotice />

      <AuthDivider />

      <label htmlFor="password-step-identifier" className="block text-xs font-medium text-muted mb-1">Email or mobile number</label>
      <input
        ref={identifierRef}
        id="password-step-identifier"
        type="text"
        required
        autoComplete="username"
        value={identifier}
        onChange={(e) => handleIdentifierChange(e.target.value)}
        readOnly={loading || otpSending || otpVerifying}
        placeholder="you@example.com or +91XXXXXXXXXX"
        className="w-full border border-border rounded-lg px-3 py-2.5 mb-4 text-sm bg-card text-ink focus:outline-none focus:ring-2 focus:ring-primary/30"
      />

      {mode === 'password' ? (
        <>
          <label htmlFor="password-step-password" className="block text-xs font-medium text-muted mb-1">Password</label>
          <PasswordInput
            ref={passwordRef}
            id="password-step-password"
            aria-describedby={banner ? 'password-step-banner' : undefined}
            value={password}
            onChange={setPassword}
            required
            autoComplete="current-password"
            className="w-full border border-border rounded-lg px-3 py-2.5 pr-10 mb-2 text-sm bg-card text-ink focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
          <p className="text-right mb-2">
            <Link to="/forgot-password" className="text-xs text-primary font-medium">Forgot password?</Link>
          </p>
          <p className="text-right mb-6">
            <button type="button" onClick={enterOtpMode} disabled={loading} className="text-xs text-primary font-medium disabled:opacity-50">
              Use a code instead
            </button>
          </p>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-primary hover:bg-primary-dark active:scale-[0.98] transition-transform text-on-primary rounded-lg py-2.5 text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            {loading ? 'Signing in…' : 'Sign in'}
            {!loading && <ArrowRight size={15} />}
          </button>
        </>
      ) : otpStage === 'request' ? (
        <>
          {otpError && <p role="alert" className="text-danger text-sm mb-4">{otpError}</p>}
          <p className="text-sm text-muted mb-4">
            We'll send a one-time code to {isEmailIdentifier ? 'this email address' : 'this mobile number'}.
          </p>
          <button
            ref={sendCodeRef}
            type="submit"
            disabled={otpSending}
            className="w-full bg-primary hover:bg-primary-dark active:scale-[0.98] transition-transform text-on-primary rounded-lg py-2.5 text-sm font-semibold disabled:opacity-50"
          >
            {otpSending ? 'Sending…' : 'Send code'}
          </button>
          <p className="text-sm mt-4 text-center">
            <button type="button" onClick={backToPassword} disabled={otpSending} className="text-primary font-medium disabled:opacity-50">
              Back to password
            </button>
          </p>
        </>
      ) : (
        <>
          {otpError && <p role="alert" className="text-danger text-sm mb-4">{otpError}</p>}
          <label htmlFor="password-step-otp-code" className="block text-xs font-medium text-muted mb-1">Code</label>
          <input
            ref={codeRef}
            id="password-step-otp-code"
            value={otpCode}
            onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            required
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="123456"
            className="w-full border border-border rounded-lg px-3 py-2.5 mb-4 text-center text-lg tracking-[0.5em] font-mono bg-card text-ink focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
          <button
            type="submit"
            disabled={otpVerifying || otpCode.length !== 6}
            className="w-full bg-primary hover:bg-primary-dark active:scale-[0.98] transition-transform text-on-primary rounded-lg py-2.5 text-sm font-semibold disabled:opacity-50"
          >
            {otpVerifying ? 'Verifying…' : 'Verify'}
          </button>
          <button
            type="button"
            onClick={() => handleRequestOtp(true)}
            disabled={otpSending || otpResendCooldown > 0}
            className="w-full mt-3 text-xs text-primary font-medium text-center disabled:text-muted disabled:cursor-not-allowed"
          >
            {otpSending ? 'Sending…' : otpResendCooldown > 0 ? `Resend in ${otpResendCooldown}s` : "Didn't get a code? Resend"}
          </button>
          <p className="text-sm mt-2 text-center">
            <button type="button" onClick={backToPassword} disabled={otpSending || otpVerifying} className="text-primary font-medium disabled:opacity-50">
              Back to password
            </button>
          </p>
        </>
      )}

      <p className="text-sm mt-6 text-center text-muted">
        <button type="button" onClick={onNotYou} disabled={loading} className="text-primary font-medium disabled:opacity-50">Not you?</button>
      </p>

      {/* Anchor for Firebase's invisible reCAPTCHA (phone channel only) -- must exist in the DOM
          before sendPhoneVerificationCode() runs, same as VerifyPhone.tsx's own anchor. */}
      <div id={OTP_RECAPTCHA_CONTAINER_ID} />
    </form>
  );
}
