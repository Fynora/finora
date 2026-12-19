import { useRef, useState, type FormEvent } from 'react';
import { User } from 'lucide-react';
import { authApi } from '../../api/endpoints';
import { useAuth } from '../../context/AuthContext';
import { SocialSignInButtons } from '../../components/SocialSignInButtons';
import { ReactivateAccountPrompt } from '../../components/ReactivateAccountPrompt';
import { SuspendedAccountScreen } from '../../components/SuspendedAccountScreen';
import { suspendedTokenFrom } from '../../lib/suspension';
import { useRestoreFocus } from '../../lib/useRestoreFocus';
import { AuthDivider } from './AuthDivider';
import { useStepFocus } from './useStepFocus';
import { useSessionEndedReason } from './useSessionEndedReason';
import { SocialConsentNotice } from './SocialConsentNotice';
import { AUTH_ACCOUNT_DEACTIVATED } from '../../api/errorCodes';
import { EMAIL_PATTERN, looksLikeValidIdentifier, normalizeIdentifier } from './identifierPatterns';

interface IdentifyStepProps {
  onExists: (identifier: string) => void;
  onContinue: (identifier: string, prefill: { email?: string; phoneNumber?: string }) => void;
  // Google/Apple don't need the /auth/identify lookup this step otherwise exists to make -- the
  // provider already knows who the user is, and loginWithGoogle/loginWithApple transparently
  // sign in an existing account or provision a new one (AuthService#loginWithOAuthIdentity does
  // both server-side, same call PasswordStep and RegisterStep already make). So this step can
  // complete auth directly rather than only ever handing off to password/register.
  onSuccess: (phoneVerified: boolean) => void;
  // A friend's ?ref= code. This first step is where a referral link lands, and its Google/Apple
  // buttons can create the account -- before this was passed, tapping one dropped the code.
  referralCode?: string;
  // Set when this step replaced another one: the button that was pressed is gone, so focus moves
  // here instead of falling back to the top of the page.
  focusOnMount?: boolean;
}

export function IdentifyStep({ onExists, onContinue, onSuccess, referralCode, focusOnMount = false }: IdentifyStepProps) {
  const { loginWithGoogle, loginWithApple } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  useRestoreFocus(loading);
  const [reactivationToken, setReactivationToken] = useState<string | null>(null);
  // Privacy workstream 10: set when a Google/Apple sign-in is refused because the account is suspended.
  const [suspendedToken, setSuspendedToken] = useState<string | null>(null);

  const sessionEndedReason = useSessionEndedReason();

  const identifierValid = looksLikeValidIdentifier(identifier);

  const identifierRef = useRef<HTMLInputElement>(null);
  useStepFocus(identifierRef, focusOnMount, suspendedToken !== null || reactivationToken !== null);

  // Same as PasswordStep's own handleAuthError -- an OAuth credential proves identity exactly like
  // a verified password does, so AuthService#enforceAccountIsSignable's AUTH_ACCOUNT_DEACTIVATED
  // response (with its one-time reactivation token) is reachable from a Google/Apple sign-in here
  // exactly as it already is from PasswordStep, now that this step can complete auth directly.
  function handleOAuthError(err: any, fallbackMessage: string) {
    const suspended = suspendedTokenFrom(err);
    if (suspended) {
      setSuspendedToken(suspended);
      return;
    }
    const token = err.response?.data?.errorCode === AUTH_ACCOUNT_DEACTIVATED
      ? err.response?.data?.details?.reactivationToken
      : null;
    if (token) {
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
    setLoading(true);
    try {
      const normalized = normalizeIdentifier(identifier);
      const { nextAction } = await authApi.identify(normalized);
      if (nextAction === 'CONTINUE') {
        const isEmail = EMAIL_PATTERN.test(normalized);
        onContinue(normalized, isEmail ? { email: normalized } : { phoneNumber: normalized });
      } else {
        onExists(normalized);
      }
    } catch (err: any) {
      setError(err.response?.data?.message ?? 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleCredential(idToken: string) {
    setError(null);
    setLoading(true);
    try {
      onSuccess(await loginWithGoogle(idToken, referralCode));
    } catch (err: any) {
      handleOAuthError(err, "We couldn't sign you in with Google. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleAppleCredential(idToken: string, fullName: string | null) {
    setError(null);
    setLoading(true);
    try {
      onSuccess(await loginWithApple(idToken, fullName, referralCode));
    } catch (err: any) {
      handleOAuthError(err, "We couldn't sign you in with Apple. Please try again.");
    } finally {
      setLoading(false);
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
    <form onSubmit={handleSubmit} noValidate className="mx-auto max-w-[400px]">
      <h2 className="font-display text-2xl font-extrabold text-ink mb-1">Sign in or create an account</h2>
      <p className="text-sm text-muted mb-6">Enter your email or mobile number to continue</p>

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

      <label htmlFor="auth-entry-identifier" className="block text-xs font-medium text-muted mb-1">Email or mobile number</label>
      <div className="relative mb-6">
        <User size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input
          ref={identifierRef}
          id="auth-entry-identifier"
          type="text"
          required
          autoComplete="username"
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          placeholder="you@example.com or +91XXXXXXXXXX"
          className="w-full border border-border rounded-lg pl-9 pr-3 py-2.5 text-sm bg-card text-ink focus:outline-none focus:ring-2 focus:ring-primary/30"
        />
      </div>

      <button
        type="submit"
        disabled={loading}
        className="w-full bg-primary hover:bg-primary-dark active:scale-[0.98] transition-transform text-on-primary rounded-lg py-2.5 text-sm font-semibold disabled:opacity-50"
      >
        {loading ? 'Continuing…' : 'Continue'}
      </button>
    </form>
  );
}
