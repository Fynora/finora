import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, User, Mail, CheckCircle2, ArrowRight } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { PasswordInput } from '../../components/PasswordInput';
import { SocialSignInButtons } from '../../components/SocialSignInButtons';
import { ReactivateAccountPrompt } from '../../components/ReactivateAccountPrompt';
import { SuspendedAccountScreen } from '../../components/SuspendedAccountScreen';
import { suspendedTokenFrom } from '../../lib/suspension';
import { AuthDivider } from './AuthDivider';
import { useStepFocus } from './useStepFocus';
import { AUTH_ACCOUNT_DEACTIVATED, AUTH_PHONE_ALREADY_REGISTERED } from '../../api/errorCodes';
import { EMAIL_PATTERN } from './identifierPatterns';
import { ConsentChoices } from '../../components/consent/ConsentChoices';
import { ConsentNotice } from '../../components/consent/ConsentNotice';
import { PASSWORD_HINT } from '../../lib/passwordHint';

function sanitizeLocalPhoneNumber(raw: string): string {
  return raw.replace(/[^0-9]/g, '').slice(0, 10);
}

function sanitizePastedPhoneNumber(raw: string): string {
  const digitsOnly = raw.replace(/[^0-9]/g, '');
  const local = digitsOnly.length > 10 && digitsOnly.startsWith('91') ? digitsOnly.slice(2) : digitsOnly;
  return local.slice(0, 10);
}

const PHONE_PATTERN = /^[6-9][0-9]{9}$/;
const FULL_NAME_PATTERN = /^[\p{L}][\p{L}\s.'-]{0,98}[\p{L}]$/u;

interface RegisterStepProps {
  prefill: { email?: string; phoneNumber?: string };
  referralCode: string | undefined;
  onSuccess: (phoneVerified: boolean) => void;
  onAccountExists: (identifier: string) => void;
  // Back to the first step, for someone who mistyped there or already has an account.
  onBack: () => void;
  // Set when this step replaced another one: the button that was pressed is gone, so focus moves
  // here instead of falling back to the top of the page.
  focusOnMount?: boolean;
}

export function RegisterStep({ prefill, referralCode, onSuccess, onAccountExists, onBack, focusOnMount = false }: RegisterStepProps) {
  const { register, loginWithGoogle, loginWithApple } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState(prefill.email ?? '');
  const [phoneNumber, setPhoneNumber] = useState(
    prefill.phoneNumber ? sanitizePastedPhoneNumber(prefill.phoneNumber) : '',
  );
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [reactivationToken, setReactivationToken] = useState<string | null>(null);
  // Privacy workstream 10: set when a Google/Apple sign-in is refused because the account is suspended.
  const [suspendedToken, setSuspendedToken] = useState<string | null>(null);
  // V302: neither box is ticked to start with. The required one gates Create account; the AI one
  // is the user's own choice and is sent as given.
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [aiEnabled, setAiEnabled] = useState(false);

  // The heading, not the first field: someone who typed a new email needs to hear that this is now
  // a sign-up form.
  const headingRef = useRef<HTMLHeadingElement>(null);
  useStepFocus(headingRef, focusOnMount, suspendedToken !== null || reactivationToken !== null);

  // This form is taller than a phone screen: the message is at the top and the button at the
  // bottom. Focusing the message scrolls it into view. Only after the person's own attempt: the
  // Google button failing to load sets a message too, and must not interrupt someone typing.
  const errorRef = useRef<HTMLParagraphElement>(null);
  const wasLoading = useRef(false);
  useEffect(() => {
    if (wasLoading.current && !loading && error) errorRef.current?.focus();
    wasLoading.current = loading;
  }, [loading, error]);

  const trimmedName = fullName.trim();
  const fullNameValid = trimmedName.length >= 2 && FULL_NAME_PATTERN.test(trimmedName);
  const emailValid = EMAIL_PATTERN.test(email.trim());
  const phoneValid = PHONE_PATTERN.test(phoneNumber);
  const passwordLongEnough = password.length >= 8;
  const passwordsMatch = confirmPassword.length > 0 && confirmPassword === password;

  const formValid =
    fullNameValid && emailValid && phoneValid && passwordLongEnough && passwordsMatch && termsAccepted;

  function markTouched(field: string) {
    setTouched((t) => ({ ...t, [field]: true }));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setTouched({ fullName: true, email: true, phoneNumber: true, password: true, confirmPassword: true });

    if (!fullNameValid) { setError('Enter your full name using letters, spaces, hyphens, or apostrophes only.'); return; }
    if (!emailValid) { setError('Enter a valid email address.'); return; }
    if (!phoneValid) { setError('Enter a valid 10-digit mobile number.'); return; }
    if (!passwordLongEnough) { setError('Password must be at least 8 characters.'); return; }
    if (!passwordsMatch) { setError("The passwords don't match."); return; }
    if (!termsAccepted) { setError('Please confirm you are 18 or older and agree to the Terms of Service and Privacy Policy.'); return; }

    setLoading(true);
    try {
      const { phoneVerified } = await register(email.trim(), password, trimmedName, `+91${phoneNumber}`, referralCode,
        { acceptedTerms: true, aiProcessingConsent: aiEnabled });
      onSuccess(phoneVerified);
    } catch (err: any) {
      setError(err.response?.data?.message ?? "We couldn't create your account. Please try again.");
      if (err.response?.status === 409) {
        // The email is new when it is the mobile number that has an account, so it cannot sign in.
        const phoneTaken = err.response?.data?.errorCode === AUTH_PHONE_ALREADY_REGISTERED;
        onAccountExists(phoneTaken ? `+91${phoneNumber}` : email.trim());
      }
    } finally {
      setLoading(false);
    }
  }

  // Same as PasswordStep/IdentifyStep's own OAuth error handling -- AuthService#loginWithOAuthIdentity
  // reports AUTH_ACCOUNT_DEACTIVATED (with a one-time reactivation token) whenever the Google/Apple
  // account's email matches an EXISTING but deactivated account, reachable here regardless of what
  // this form's own fields say since Google/Apple's returned email need not match them at all.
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
      return;
    }
    // Stay here with the server's own words. A 403 has several causes (an email waiting to be
    // verified, sign-ups paused, an account being deleted), and the message says what to do next.
    setError(err.response?.data?.message ?? fallbackMessage);
  }

  async function handleGoogleCredential(idToken: string) {
    setError(null);
    setLoading(true);
    try {
      // Same code the email form sends -- a Google/Apple sign-up here used to drop it.
      onSuccess(await loginWithGoogle(idToken, referralCode));
    } catch (err: any) {
      handleOAuthError(err, "We couldn't sign you in with Google. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleAppleCredential(idToken: string, fullNameFromApple: string | null) {
    setError(null);
    setLoading(true);
    try {
      onSuccess(await loginWithApple(idToken, fullNameFromApple, referralCode));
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
      <h2 ref={headingRef} tabIndex={-1} className="font-display text-2xl font-bold text-ink mb-1 focus:outline-none">Create your account</h2>
      <p className="text-sm text-muted mb-1">Understand where your money goes</p>
      <p className="text-sm text-muted mb-6">
        Already have an account?{' '}
        <button type="button" onClick={onBack} disabled={loading} className="text-primary font-medium disabled:opacity-50">Sign in</button>
      </p>

      {error && <p ref={errorRef} tabIndex={-1} role="alert" className="text-danger text-sm mb-4 scroll-mt-6 focus:outline-none">{error}</p>}

      <SocialSignInButtons
        googleText="signup_with"
        onGoogleCredential={handleGoogleCredential}
        onAppleCredential={handleAppleCredential}
        onError={setError}
      />

      <AuthDivider />

      <label htmlFor="register-fullname" className="block text-xs font-medium text-muted mb-1">Full name</label>
      <div className="relative mb-1">
        <User size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input
          id="register-fullname"
          autoComplete="name"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          onBlur={() => markTouched('fullName')}
          required
          placeholder="Enter your full name"
          className="w-full border border-border rounded-lg pl-9 pr-3 py-2.5 text-sm bg-card text-ink focus:outline-none focus:ring-2 focus:ring-primary/30"
        />
      </div>
      <p className="text-2xs mb-3 h-3.5" aria-live="polite">
        {touched.fullName && !fullNameValid && (
          <span className="text-danger">Use letters, spaces, hyphens and apostrophes only.</span>
        )}
      </p>

      <label htmlFor="register-email" className="block text-xs font-medium text-muted mb-1">Email</label>
      <div className="relative mb-1">
        <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input
          id="register-email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          onBlur={() => markTouched('email')}
          required
          placeholder="you@example.com"
          className="w-full border border-border rounded-lg pl-9 pr-9 py-2.5 text-sm bg-card text-ink focus:outline-none focus:ring-2 focus:ring-primary/30"
        />
        {emailValid && (
          <CheckCircle2 size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-success" />
        )}
      </div>
      <p className="text-2xs mb-3 h-3.5" aria-live="polite">
        {touched.email && !emailValid && <span className="text-danger">Enter a valid email address.</span>}
      </p>

      <label htmlFor="register-phone" className="block text-xs font-medium text-muted mb-1">Mobile number</label>
      <div className="relative mb-1">
        <div className="absolute left-3 top-1/2 -translate-y-1/2 flex items-center gap-1.5 text-sm text-ink pointer-events-none select-none">
          <span aria-hidden="true">🇮🇳</span>
          <span>+91</span>
          <span className="w-px h-4 bg-border" />
        </div>
        <input
          id="register-phone"
          type="tel"
          autoComplete="tel-national"
          inputMode="numeric"
          value={phoneNumber}
          onChange={(e) => setPhoneNumber(sanitizeLocalPhoneNumber(e.target.value))}
          onPaste={(e) => {
            e.preventDefault();
            setPhoneNumber(sanitizePastedPhoneNumber(e.clipboardData.getData('text')));
          }}
          onBlur={() => markTouched('phoneNumber')}
          required
          placeholder="XXXXXXXXXX"
          maxLength={10}
          title="10-digit mobile number"
          className="w-full border border-border rounded-lg pl-[4.75rem] pr-3 py-2.5 text-sm bg-card text-ink focus:outline-none focus:ring-2 focus:ring-primary/30"
        />
      </div>
      <p className="text-2xs mb-3 h-3.5" aria-live="polite">
        {touched.phoneNumber && !phoneValid && (
          <span className="text-danger">Enter a 10-digit mobile number starting with 6, 7, 8 or 9.</span>
        )}
      </p>

      <label htmlFor="register-password" className="block text-xs font-medium text-muted mb-1">Password (at least 8 characters)</label>
      <PasswordInput
        id="register-password"
        autoComplete="new-password"
        value={password}
        onChange={setPassword}
        onBlur={() => markTouched('password')}
        required
        minLength={8}
        maxLength={72}
        aria-describedby="register-password-hint"
        className="w-full border border-border rounded-lg px-3 py-2.5 pr-10 text-sm bg-card text-ink focus:outline-none focus:ring-2 focus:ring-primary/30"
      />
      <p id="register-password-hint" className="text-2xs text-muted mt-1.5 mb-1">{PASSWORD_HINT}</p>
      <p className="text-2xs mb-3 h-3.5" aria-live="polite">
        {touched.password && !passwordLongEnough && password.length === 0 && (
          <span className="text-danger">Password is required.</span>
        )}
      </p>

      <label htmlFor="register-confirm-password" className="block text-xs font-medium text-muted mb-1">Confirm password</label>
      <PasswordInput
        id="register-confirm-password"
        autoComplete="new-password"
        value={confirmPassword}
        onChange={setConfirmPassword}
        onBlur={() => markTouched('confirmPassword')}
        required
        className="w-full border border-border rounded-lg px-3 py-2.5 pr-10 text-sm bg-card text-ink focus:outline-none focus:ring-2 focus:ring-primary/30"
      />
      <div aria-live="polite">
        {touched.confirmPassword && !passwordsMatch && (
          <p className="text-danger text-xs mt-1">The passwords don't match.</p>
        )}
      </div>

      {/* V302: the notice and an explicit, unticked box that gates Create account. The Google and
          Apple buttons above cannot carry it (their flows finish before this form sees anything),
          so an account they create has no acceptance yet and ConsentGate shows the same notice and
          box right after that first sign-in, before any other screen. */}
      <div className="border border-border rounded-lg p-3 mt-4 mb-4 bg-card max-h-56 overflow-y-auto">
        <ConsentNotice />
      </div>
      <div className="mb-4">
        <ConsentChoices
          idPrefix="register"
          showTermsBox
          termsAccepted={termsAccepted}
          onTermsAcceptedChange={setTermsAccepted}
          aiEnabled={aiEnabled}
          onAiEnabledChange={setAiEnabled}
        />
      </div>

      <div className="flex items-start gap-2.5 bg-primary-light rounded-lg p-3 mb-6">
        <ShieldCheck size={16} className="text-primary flex-shrink-0 mt-0.5" />
        <p className="text-xs text-ink">
          Statements you upload are stored encrypted. Your data is never sold.{' '}
          <Link to="/privacy" target="_blank" rel="noopener noreferrer" className="text-primary font-medium">Read our Privacy Policy</Link>
        </p>
      </div>

      <button
        type="submit"
        disabled={loading || !formValid}
        className="w-full bg-primary hover:bg-primary-dark active:scale-[0.98] transition-transform text-on-primary rounded-lg py-2.5 text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
      >
        {loading ? 'Creating account…' : 'Create account'}
        {!loading && <ArrowRight size={15} />}
      </button>
    </form>
  );
}
