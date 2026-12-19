import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { IdentifyStep } from './IdentifyStep';
import { AuthProvider } from '../../context/AuthContext';
import { authApi } from '../../api/endpoints';
import { isGoogleLoginConfigured, loadGoogleIdentityServices } from '../../lib/googleIdentity';

vi.mock('../../api/endpoints', () => ({
  authApi: { identify: vi.fn(), google: vi.fn(), apple: vi.fn(), logout: vi.fn() },
  userApi: { get: vi.fn(), update: vi.fn() },
}));

// Same wholesale mock GoogleSignInButton.test.tsx uses -- that file already covers the GIS
// script-loading/init mechanics in isolation. Mocking it here too lets this file test its own new
// responsibility: does a Google credential, once handed back, actually drive loginWithGoogle and
// onSuccess the way handleGoogleCredential is supposed to.
vi.mock('../../lib/googleIdentity', () => ({
  isGoogleLoginConfigured: vi.fn(),
  loadGoogleIdentityServices: vi.fn(),
}));

afterEach(() => {
  vi.unstubAllEnvs();
});

// No global beforeEach reset/clear here -- every test sets its own mock behavior explicitly, and
// a shared mockReset()/mockClear() running before a test whose mock throws asynchronously trips
// vitest 4's unhandled-rejection tracking (observed directly: removing it is what fixes the last
// test below). The one test that needs a clean call-count slate (checking
// authApi.identify was never called) clears it locally instead.

// useAuth() (needed for loginWithGoogle/loginWithApple) requires an AuthProvider ancestor -- same
// wrapper PasswordStep.test.tsx and RegisterStep.test.tsx already use for the same reason.
function renderStep(props: Partial<Parameters<typeof IdentifyStep>[0]> = {}) {
  const onExists = vi.fn();
  const onContinue = vi.fn();
  const onSuccess = vi.fn();
  render(
    <MemoryRouter>
      <AuthProvider>
        <IdentifyStep onExists={onExists} onContinue={onContinue} onSuccess={onSuccess} {...props} />
      </AuthProvider>
    </MemoryRouter>
  );
  return { onExists, onContinue, onSuccess };
}

describe('IdentifyStep', () => {
  it('calls onExists with the trimmed identifier when nextAction is EXISTS', async () => {
    vi.mocked(authApi.identify).mockResolvedValue({ nextAction: 'EXISTS' });
    const { onExists } = renderStep();

    await userEvent.type(screen.getByLabelText('Email or mobile number'), '  jane@example.com  ');
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));

    await waitFor(() => expect(onExists).toHaveBeenCalledWith('jane@example.com'));
  });

  it('calls onContinue with an email prefill when nextAction is CONTINUE and the identifier looks like an email', async () => {
    vi.mocked(authApi.identify).mockResolvedValue({ nextAction: 'CONTINUE' });
    const { onContinue } = renderStep();

    await userEvent.type(screen.getByLabelText('Email or mobile number'), 'new@example.com');
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));

    await waitFor(() => expect(onContinue).toHaveBeenCalledWith('new@example.com', { email: 'new@example.com' }));
  });

  it('calls onContinue with a phoneNumber prefill when the identifier looks like a phone number', async () => {
    vi.mocked(authApi.identify).mockResolvedValue({ nextAction: 'CONTINUE' });
    const { onContinue } = renderStep();

    await userEvent.type(screen.getByLabelText('Email or mobile number'), '+919876500011'); // synthetic-ok: fake sequential example number
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));

    await waitFor(() => expect(onContinue).toHaveBeenCalledWith('+919876500011', { phoneNumber: '+919876500011' })); // synthetic-ok
  });

  it('shows an error and calls neither callback when the identifier is blank', async () => {
    vi.mocked(authApi.identify).mockClear(); // clean call count for the assertion below
    const { onExists, onContinue } = renderStep();

    await userEvent.click(screen.getByRole('button', { name: /continue/i }));

    expect(await screen.findByText('Enter your email or mobile number.')).toBeInTheDocument();
    expect(onExists).not.toHaveBeenCalled();
    expect(onContinue).not.toHaveBeenCalled();
    expect(authApi.identify).not.toHaveBeenCalled();
  });

  // The reported bug: "123@" is non-blank, so the old `length > 0` gate let it straight through
  // to /auth/identify with zero feedback -- it isn't a real email (no "@domain.tld") and isn't a
  // real phone number either.
  it('shows an error and calls neither callback when the identifier looks like neither an email nor a phone number', async () => {
    vi.mocked(authApi.identify).mockClear();
    const { onExists, onContinue } = renderStep();

    await userEvent.type(screen.getByLabelText('Email or mobile number'), '123@');
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));

    expect(await screen.findByText('Enter a valid email address or 10-digit mobile number.')).toBeInTheDocument();
    expect(onExists).not.toHaveBeenCalled();
    expect(onContinue).not.toHaveBeenCalled();
    expect(authApi.identify).not.toHaveBeenCalled();
  });

  it('accepts a bare 10-digit mobile number with no +91 prefix', async () => {
    vi.mocked(authApi.identify).mockResolvedValue({ nextAction: 'CONTINUE' });
    const { onContinue } = renderStep();

    await userEvent.type(screen.getByLabelText('Email or mobile number'), '9876500011'); // synthetic-ok
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));

    await waitFor(() => expect(onContinue).toHaveBeenCalledWith('9876500011', { phoneNumber: '9876500011' })); // synthetic-ok
  });

  it('shows the backend error message and does not call either callback when identify() rejects', async () => {
    // Deliberately not mockRejectedValue -- that constructs the rejected Promise eagerly at mock
    // setup time, which vitest 4's stricter unhandled-rejection detection can flag as an uncaught
    // error before the component ever calls and awaits it. An async throw only creates the
    // rejection when actually invoked.
    vi.mocked(authApi.identify).mockImplementation(async () => {
      throw Object.assign(new Error('Too many attempts, try again later.'), {
        response: { data: { message: 'Too many attempts, try again later.' } },
      });
    });
    const { onExists, onContinue } = renderStep();

    await userEvent.type(screen.getByLabelText('Email or mobile number'), 'jane@example.com');
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));

    await waitFor(() => expect(screen.getByText('Too many attempts, try again later.')).toBeInTheDocument());
    expect(onExists).not.toHaveBeenCalled();
    expect(onContinue).not.toHaveBeenCalled();
  });

  it('signs in directly with Google, without ever calling /auth/identify', async () => {
    vi.mocked(authApi.identify).mockClear(); // clean call count for the assertion below
    vi.stubEnv('VITE_GOOGLE_LOGIN_CLIENT_ID', 'test-client-id.apps.googleusercontent.com');
    vi.mocked(isGoogleLoginConfigured).mockReturnValue(true);
    const initialize = vi.fn();
    vi.mocked(loadGoogleIdentityServices).mockResolvedValue({ initialize, renderButton: vi.fn() } as any);
    vi.mocked(authApi.google).mockResolvedValue({
      data: { token: 't', refreshToken: 'r', email: 'jane@example.com', fullName: 'Jane', phoneVerified: true },
    } as any);
    const { onSuccess, onExists, onContinue } = renderStep();

    await waitFor(() => expect(initialize).toHaveBeenCalled());
    const { callback } = initialize.mock.calls[0][0];
    callback({ credential: 'a-real-looking-jwt' });

    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(true));
    expect(authApi.identify).not.toHaveBeenCalled();
    expect(onExists).not.toHaveBeenCalled();
    expect(onContinue).not.toHaveBeenCalled();
  });

  // A ?ref= link lands on THIS step; its Google button creates the account, so the code must go
  // with it -- before, it was dropped and the friend's referral never counted.
  it("sends a friend's link code along with a Google sign-in", async () => {
    vi.stubEnv('VITE_GOOGLE_LOGIN_CLIENT_ID', 'test-client-id.apps.googleusercontent.com');
    vi.mocked(isGoogleLoginConfigured).mockReturnValue(true);
    const initialize = vi.fn();
    vi.mocked(loadGoogleIdentityServices).mockResolvedValue({ initialize, renderButton: vi.fn() } as any);
    vi.mocked(authApi.google).mockResolvedValue({
      data: { token: 't', refreshToken: 'r', email: 'jane@example.com', fullName: 'Jane', phoneVerified: true, accountCreated: true },
    } as any);
    const { onSuccess } = renderStep({ referralCode: 'ABCD1234' });

    await waitFor(() => expect(initialize).toHaveBeenCalled());
    const { callback } = initialize.mock.calls[initialize.mock.calls.length - 1][0];
    callback({ credential: 'a-real-looking-jwt' });

    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(true));
    // Third argument: the tab's signup attribution (lib/signupAttribution.ts), none in this test.
    expect(authApi.google).toHaveBeenLastCalledWith('a-real-looking-jwt', 'ABCD1234', undefined);
  });

  it('shows the backend error message and does not call onSuccess when Google sign-in fails', async () => {
    vi.stubEnv('VITE_GOOGLE_LOGIN_CLIENT_ID', 'test-client-id.apps.googleusercontent.com');
    vi.mocked(isGoogleLoginConfigured).mockReturnValue(true);
    const initialize = vi.fn();
    vi.mocked(loadGoogleIdentityServices).mockResolvedValue({ initialize, renderButton: vi.fn() } as any);
    vi.mocked(authApi.google).mockImplementation(async () => {
      throw Object.assign(new Error('New registrations are currently disabled.'), {
        response: { data: { message: 'New registrations are currently disabled.' } },
      });
    });
    const { onSuccess } = renderStep();

    await waitFor(() => expect(initialize).toHaveBeenCalled());
    const { callback } = initialize.mock.calls[0][0];
    callback({ credential: 'a-real-looking-jwt' });

    await waitFor(() => expect(screen.getByText('New registrations are currently disabled.')).toBeInTheDocument());
    expect(onSuccess).not.toHaveBeenCalled();
  });

  // Gap found on self-review: a deactivated account signing in via password already gets a
  // one-click reactivation prompt (PasswordStep.tsx's handleAuthError), because
  // AuthService#enforceAccountIsSignable throws AUTH_ACCOUNT_DEACTIVATED with a reactivation token
  // for ANY sign-in method, including loginWithOAuthIdentity (Google/Apple). Before this step could
  // trigger Google/Apple itself, that path was unreachable from here -- a deactivated user could
  // only reach Google/Apple via PasswordStep, which already handled it. Now that Google/Apple sign
  // in directly from IdentifyStep, the SAME deactivated-account response is reachable here too, and
  // dropping straight to a generic error message strands the user with no way to reactivate.
  it('shows the reactivation prompt, not a generic error, when Google sign-in reports a deactivated account', async () => {
    vi.stubEnv('VITE_GOOGLE_LOGIN_CLIENT_ID', 'test-client-id.apps.googleusercontent.com');
    vi.mocked(isGoogleLoginConfigured).mockReturnValue(true);
    const initialize = vi.fn();
    vi.mocked(loadGoogleIdentityServices).mockResolvedValue({ initialize, renderButton: vi.fn() } as any);
    vi.mocked(authApi.google).mockImplementation(async () => {
      throw Object.assign(new Error('This account is deactivated.'), {
        response: { data: { errorCode: 'AUTH_007', details: { reactivationToken: 'reactivate-me-token' } } },
      });
    });
    const { onSuccess } = renderStep();

    await waitFor(() => expect(initialize).toHaveBeenCalled());
    const { callback } = initialize.mock.calls[0][0];
    callback({ credential: 'a-real-looking-jwt' });

    expect(await screen.findByRole('button', { name: /reactivate my account/i })).toBeInTheDocument();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  // Google/Apple here create a brand-new account when the identity has none yet, so the Terms and
  // Privacy notice must be on this step too, not only on the register step.
  it('shows the Terms and Privacy notice beside the Google and Apple buttons', () => {
    renderStep();

    expect(screen.getByText(/continuing with google or apple creates your account/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('href', '/terms');
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy');
  });

  // Google's button reports 378px of content width for a button drawn 400px wide. The form used to
  // narrow itself to that number on every load, which rewrapped the text under the buttons and made
  // Google draw its button a second time.
  it('keeps the form width, and draws the Google button once, whatever width that button reports', async () => {
    vi.stubEnv('VITE_GOOGLE_LOGIN_CLIENT_ID', 'test-client-id.apps.googleusercontent.com');
    vi.mocked(isGoogleLoginConfigured).mockReturnValue(true);
    const observed = new Map<Element, ResizeObserverCallback>();
    vi.stubGlobal('ResizeObserver', class {
      constructor(private callback: ResizeObserverCallback) {}
      observe(el: Element) { observed.set(el, this.callback); }
      unobserve() {}
      disconnect() {}
    });
    const fireResize = (el: Element, width: number) => act(() => {
      observed.get(el)?.([{ contentRect: { width } } as ResizeObserverEntry], {} as ResizeObserver);
    });
    const renderButton = vi.fn((parent: HTMLElement) => {
      const button = document.createElement('div');
      button.setAttribute('role', 'button');
      parent.appendChild(button);
    });
    vi.mocked(loadGoogleIdentityServices).mockResolvedValue({ initialize: vi.fn(), renderButton } as any);

    try {
      renderStep();
      const form = screen.getByLabelText('Email or mobile number').closest('form')!;
      const box = form.querySelector('[aria-busy]')!;
      await waitFor(() => expect(observed.has(box)).toBe(true));
      const before = [form.className, form.style.cssText];

      fireResize(box, 400);
      fireResize(box.querySelector('[role="button"]')!, 378);

      expect([form.className, form.style.cssText]).toEqual(before);
      expect(form).toHaveClass('max-w-[400px]');
      expect(renderButton).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('announces an error', async () => {
    renderStep();
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter your email or mobile number.');
  });

  it('takes focus back when the reactivation prompt is closed', async () => {
    vi.stubEnv('VITE_GOOGLE_LOGIN_CLIENT_ID', 'test-client-id.apps.googleusercontent.com');
    vi.mocked(isGoogleLoginConfigured).mockReturnValue(true);
    const initialize = vi.fn();
    vi.mocked(loadGoogleIdentityServices).mockResolvedValue({ initialize, renderButton: vi.fn() } as any);
    vi.mocked(authApi.google).mockImplementation(async () => {
      throw Object.assign(new Error('This account is deactivated.'), {
        response: { data: { errorCode: 'AUTH_007', details: { reactivationToken: 'reactivate-me-token' } } },
      });
    });
    renderStep();

    await waitFor(() => expect(initialize).toHaveBeenCalled());
    initialize.mock.calls[0][0].callback({ credential: 'a-real-looking-jwt' });
    await userEvent.click(await screen.findByRole('button', { name: 'Not you? Go back' }));

    expect(screen.getByLabelText('Email or mobile number')).toHaveFocus();
  });

  it('gives focus back to Continue when the request fails', async () => {
    vi.mocked(authApi.identify).mockImplementation(async () => {
      // A browser drops focus from a button as soon as it is disabled; jsdom does not.
      await new Promise((resolve) => setTimeout(resolve, 0));
      (document.activeElement as HTMLElement).blur();
      throw Object.assign(new Error('x'), { response: { status: 500, data: { message: 'Please try again later.' } } });
    });
    renderStep();
    await userEvent.type(screen.getByLabelText('Email or mobile number'), 'jane@example.com');
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));

    await screen.findByText('Please try again later.');
    expect(screen.getByRole('button', { name: /continue/i })).toHaveFocus();
  });

  it.each(['+91 98765 00011', '98765-00011', ' 9876500011 '])('accepts a mobile number written as "%s"', async (typed) => { // synthetic-ok: fake sequential example number
    vi.mocked(authApi.identify).mockReset().mockResolvedValue({ nextAction: 'EXISTS' });
    const { onExists } = renderStep();
    await userEvent.type(screen.getByLabelText('Email or mobile number'), typed);
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(onExists).toHaveBeenCalledTimes(1));
    expect(vi.mocked(authApi.identify).mock.calls[0][0]).toMatch(/^(\+91)?9876500011$/); // synthetic-ok
  });
});
