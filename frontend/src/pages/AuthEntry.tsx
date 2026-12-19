import { useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams, useNavigate } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { AuthAssurances, AuthBrandPanel, AuthBrandStrip } from './auth-entry/AuthBrandPanel';
import { IdentifyStep } from './auth-entry/IdentifyStep';
import { PasswordStep } from './auth-entry/PasswordStep';
import { RegisterStep } from './auth-entry/RegisterStep';
import { returnToFromState } from '../lib/returnTo';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

type Step = 'identify' | 'password' | 'register';

interface DeepLinkState {
  identifier?: string;
  banner?: string;
  skipToPassword?: boolean;
  /** Set by ProtectedRoute: the /app page the user asked for before being sent here. */
  from?: string;
}

/**
 * Unified authentication entry page (auth/security review §2.2 / Phase 3, collapsed into a
 * single screen 2026-08-24 -- see docs/superpowers/specs/2026-08-24-unified-auth-entry-design.md).
 * /auth is the only route a user navigates to; /login and /register are redirects (App.tsx) kept
 * only for old bookmarks/links. Every transition below is UI-only -- see the spec's Security
 * boundaries section: `step` and `identifier` never substitute for a real backend call. Each step
 * component still posts to the real endpoint it always did (/auth/identify, /auth/login,
 * /auth/register, /auth/google, /auth/apple) and only advances on that call's own success.
 */
export default function AuthEntry() {
  useDocumentTitle('Sign in — Fynora');
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // D-28 PR4-C, unchanged from Register.tsx: a referral link's `?ref=` is only meaningful for the
  // signup this page load represents.
  const referralCode = searchParams.get('ref') ?? undefined;

  const deepLink = location.state as DeepLinkState | null;
  // Validated, never trusted as-is -- see lib/returnTo.ts. Null means "no return target": the
  // dashboard, same as before this existed.
  const returnTo = returnToFromState(deepLink);
  const [step, setStep] = useState<Step>(deepLink?.skipToPassword ? 'password' : 'identify');
  const [identifier, setIdentifier] = useState(deepLink?.identifier ?? '');
  const [banner, setBanner] = useState<string | null>(deepLink?.banner ?? null);
  const [registerPrefill, setRegisterPrefill] = useState<{ email?: string; phoneNumber?: string }>({});
  // True once the person has moved from one step to another. The button they pressed is gone by
  // then, so the new step takes focus. Never on a page load, including a deep link to the password
  // step, and not after a back/forward restore.
  const [stepChanged, setStepChanged] = useState(false);

  // Reset to a safe default on a back/forward-cache restore -- some browsers restore this exact
  // live component instance (not a fresh mount) when the user hits Forward after Back, which would
  // otherwise silently show whatever step/password/reactivation state was on screen when they left.
  // A genuine reload is unaffected: it always remounts from scratch, so `useState`'s initial values
  // (including the deep-link case above, which browsers persist across a reload of that same
  // history entry) already do the right thing without this handler.
  useEffect(() => {
    function handlePageShow(event: Event) {
      if ((event as PageTransitionEvent).persisted) {
        setStep('identify');
        setIdentifier('');
        setBanner(null);
        setRegisterPrefill({});
        setStepChanged(false);
      }
    }
    window.addEventListener('pageshow', handlePageShow);
    return () => window.removeEventListener('pageshow', handlePageShow);
  }, []);

  function afterAuthSuccess(phoneVerified: boolean) {
    if (phoneVerified) {
      void navigate(returnTo ?? '/app');
      return;
    }
    // Carried through phone verification too, which is where VerifyPhone sends the user next.
    void navigate('/verify-phone', { state: returnTo ? { fromLogin: true, from: returnTo } : { fromLogin: true } });
  }

  function handleExists(existingIdentifier: string) {
    setIdentifier(existingIdentifier);
    setBanner(null);
    setStep('password');
    setStepChanged(true);
  }

  function handleContinue(newIdentifier: string, prefill: { email?: string; phoneNumber?: string }) {
    setIdentifier(newIdentifier);
    setRegisterPrefill(prefill);
    setStep('register');
    setStepChanged(true);
  }

  // 409 from RegisterStep -- the DB unique constraint is the real authority here, not the earlier
  // /auth/identify CONTINUE (see the spec's "registration race" note). Replaces today's Register.tsx
  // "Continue to login" link with an in-place step switch.
  function handleAccountExists(existingIdentifier: string) {
    setIdentifier(existingIdentifier);
    setBanner('This email or mobile number already has an account — sign in below.');
    setStep('password');
    setStepChanged(true);
  }

  // Clears everything transient, not just the step -- identifier, and (by unmounting PasswordStep/
  // RegisterStep) their own local password/confirmPassword/error/reactivation-token/OAuth-in-flight
  // state along with them. Matters on shared computers.
  function handleNotYou() {
    setStep('identify');
    setIdentifier('');
    setBanner(null);
    setRegisterPrefill({});
    setStepChanged(true);
  }

  return (
    // No overflow-hidden here: it would stop AuthBrandPanel from staying in view while the long
    // register form scrolls.
    <div className="min-h-screen bg-bg flex flex-col lg:grid lg:grid-cols-[52fr_48fr]">
      <AuthBrandPanel />
      <AuthBrandStrip />

      {/* The form starts a fixed distance from the top on computers instead of being centred. The
          three steps differ in height, so centring would move the heading on every step. */}
      <main className="flex-1 flex flex-col px-5 sm:px-8 pt-6 pb-8 lg:pt-[clamp(3rem,14vh,9rem)]">
        {step === 'identify' && (
          <IdentifyStep onExists={handleExists} onContinue={handleContinue} onSuccess={afterAuthSuccess} referralCode={referralCode} focusOnMount={stepChanged} />
        )}
        {step === 'password' && (
          <PasswordStep identifier={identifier} banner={banner} onSuccess={afterAuthSuccess} onNotYou={handleNotYou} focusOnMount={stepChanged} />
        )}
        {step === 'register' && (
          <RegisterStep prefill={registerPrefill} referralCode={referralCode} onSuccess={afterAuthSuccess} onAccountExists={handleAccountExists} onBack={handleNotYou} focusOnMount={stepChanged} />
        )}

        {/* The same ticks the left side carries on computers. Below the form here, so they never
            push Continue down a phone screen. */}
        <AuthAssurances className="lg:hidden w-full max-w-[400px] mx-auto mt-8 text-muted" />

        <div className="mt-auto pt-8 flex flex-col items-center gap-4">
          <p className="text-xs text-muted flex items-center gap-2">
            <ShieldCheck size={13} className="shrink-0" aria-hidden="true" /> Statements are stored encrypted. Your data is never sold.
          </p>
          {/* This screen is the one place someone creating an account has no route to the legal
              pages at all -- PublicLayout (Terms.tsx/Privacy.tsx/About.tsx/...) carries this same
              copyright + link row, but AuthEntry doesn't use PublicLayout (it's a focused sign-in
              layout, not a full content page), so nothing here ever inherited it. Same wording/order
              as PublicLayout's own footer, kept minimal (no Refunds/Shipping/Contact/About -- those
              make sense browsing the site, not on the two-field screen someone's using to sign up). */}
          <p className="text-2xs text-muted flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
            <span>© {new Date().getFullYear()} Fynora Technovation LLP</span>
            <Link to="/terms" className="hover:text-ink">Terms</Link>
            <Link to="/privacy" className="hover:text-ink">Privacy</Link>
            <Link to="/trust" className="hover:text-ink">Trust &amp; Security</Link>
          </p>
        </div>
      </main>
    </div>
  );
}
