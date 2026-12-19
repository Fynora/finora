import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { useEffect } from 'react';
import AuthEntry from './AuthEntry';
import { AuthProvider } from '../context/AuthContext';
import { authApi } from '../api/endpoints';
import { SESSION_ENDED_REASON_KEY } from '../api/client';
import { safeStorage } from '../lib/safeStorage';

// The consent step (V302) is ConsentGate.test.tsx's to cover; these tests are about where sign-in lands.
vi.mock('../components/consent/ConsentGate', () => ({
  ConsentGate: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('../api/endpoints', () => ({
  authApi: { identify: vi.fn(), login: vi.fn(), register: vi.fn(), google: vi.fn(), apple: vi.fn(), logout: vi.fn() },
  userApi: { get: vi.fn(), update: vi.fn() },
}));

function AppStub() {
  return <div>App home</div>;
}

// Lets a test navigate to /auth WITH router state, the same way ResetPassword.tsx's deep link does.
function NavigateWithState({ state }: { state: unknown }) {
  const navigate = useNavigate();
  useEffect(() => { void navigate('/auth', { state, replace: true }); }, [navigate, state]);
  return null;
}

function renderAt(initialState: unknown = undefined) {
  render(
    <MemoryRouter initialEntries={initialState === undefined ? ['/auth'] : ['/start']}>
      <AuthProvider>
        <Routes>
          <Route path="/auth" element={<AuthEntry />} />
          <Route path="/app" element={<AppStub />} />
          <Route path="/verify-phone" element={<div>Verify phone</div>} />
          <Route path="/start" element={<NavigateWithState state={initialState} />} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>
  );
}

describe('AuthEntry orchestrator', () => {
  it('starts on the identify step by default', () => {
    renderAt();
    expect(screen.getByLabelText('Email or mobile number')).toBeInTheDocument();
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
  });

  it('has one main heading per width: the panel on computers, the strip below that', () => {
    renderAt();
    const [panel, strip] = screen.getAllByRole('heading', { level: 1 });
    expect(panel.closest('.hidden.lg\\:block')).not.toBeNull();
    expect(strip.closest('.lg\\:hidden')).not.toBeNull();
  });

  it('keeps the left side exactly the same when the step changes', async () => {
    vi.mocked(authApi.identify).mockResolvedValue({ nextAction: 'EXISTS' });
    renderAt();
    const panel = screen.getAllByRole('heading', { level: 1 })[0].closest('.hidden') as HTMLElement;
    const before = panel.innerHTML;

    await userEvent.type(screen.getByLabelText('Email or mobile number'), 'jane@example.com');
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));
    await screen.findByLabelText('Password');

    expect(panel.isConnected).toBe(true);
    expect(panel.innerHTML).toBe(before);
  });

  it('puts the form inside the main landmark', () => {
    renderAt();
    expect(within(screen.getByRole('main')).getByLabelText('Email or mobile number')).toBeInTheDocument();
  });

  // Bug fix: this was the one screen in the signup path with no route to the legal pages at all
  // -- PublicLayout's own footer (Terms.tsx/Privacy.tsx/...) never covers AuthEntry, since it
  // isn't a PublicLayout page. Same wording/order as that footer, not new copy.
  it('links to Terms, Privacy and Trust & Security, the same legal pages every other public page does', () => {
    renderAt();

    expect(screen.getByText(new RegExp(`© ${new Date().getFullYear()} Fynora Technovation LLP`))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms');
    expect(screen.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
    expect(screen.getByRole('link', { name: 'Trust & Security' })).toHaveAttribute('href', '/trust');
  });

  it('identify -> EXISTS -> password -> successful login -> /app, with no page navigation', async () => {
    vi.mocked(authApi.identify).mockResolvedValue({ nextAction: 'EXISTS' });
    vi.mocked(authApi.login).mockResolvedValue({
      data: { token: 't', refreshToken: 'r', email: 'jane@example.com', fullName: 'Jane', phoneVerified: true },
    } as any);
    renderAt();

    await userEvent.type(screen.getByLabelText('Email or mobile number'), 'jane@example.com');
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));

    const passwordField = await screen.findByLabelText('Password');
    await userEvent.type(passwordField, 'correct-password-1');
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => expect(screen.getByText('App home')).toBeInTheDocument());
  });

  it('identify -> CONTINUE -> register -> successful registration -> /verify-phone', async () => {
    vi.mocked(authApi.identify).mockResolvedValue({ nextAction: 'CONTINUE' });
    vi.mocked(authApi.register).mockResolvedValue({
      data: { token: 't', refreshToken: 'r', email: 'new@example.com', fullName: 'Jane Doe', phoneVerified: false },
    } as any);
    renderAt();

    await userEvent.type(screen.getByLabelText('Email or mobile number'), 'new@example.com');
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));

    expect(await screen.findByLabelText('Email')).toHaveValue('new@example.com');
    await userEvent.type(screen.getByLabelText('Full name'), 'Jane Doe');
    await userEvent.type(screen.getByLabelText('Mobile number'), '9876500011'); // synthetic-ok: fake sequential example number
    await userEvent.type(screen.getByLabelText('Password (at least 8 characters)'), 'correct-password-1');
    await userEvent.type(screen.getByLabelText('Confirm password'), 'correct-password-1');
    await userEvent.click(screen.getByLabelText(/I am 18 or older and agree/));
    await userEvent.click(screen.getByRole('button', { name: /create account/i }));

    await waitFor(() => expect(screen.getByText('Verify phone')).toBeInTheDocument());
  });

  it('register 409 switches to the password step with the identifier and a banner, not a page navigation', async () => {
    vi.mocked(authApi.identify).mockResolvedValue({ nextAction: 'CONTINUE' });
    vi.mocked(authApi.register).mockImplementation(async () => {
      throw Object.assign(new Error('Account already exists.'), {
        response: { status: 409, data: { message: 'Account already exists.' } },
      });
    });
    renderAt();

    await userEvent.type(screen.getByLabelText('Email or mobile number'), 'taken@example.com');
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));
    await userEvent.type(await screen.findByLabelText('Full name'), 'Jane Doe');
    await userEvent.type(screen.getByLabelText('Mobile number'), '9876500011'); // synthetic-ok: fake sequential example number
    await userEvent.type(screen.getByLabelText('Password (at least 8 characters)'), 'correct-password-1');
    await userEvent.type(screen.getByLabelText('Confirm password'), 'correct-password-1');
    await userEvent.click(screen.getByLabelText(/I am 18 or older and agree/));
    await userEvent.click(screen.getByRole('button', { name: /create account/i }));

    const passwordField = await screen.findByLabelText('Password');
    expect(screen.getByLabelText('Email or mobile number')).toHaveValue('taken@example.com');
    // The Create account button that had focus is gone. The field says why when it is read out.
    expect(passwordField).toHaveFocus();
    expect(passwordField).toHaveAccessibleDescription('This email or mobile number already has an account — sign in below.');
  });

  it('deep-link entry with skipToPassword starts directly on the password step, prefilled with a banner', async () => {
    renderAt({
      identifier: 'jane@example.com',
      banner: 'Password reset successfully. Please sign in using your new password.',
      skipToPassword: true,
    });

    expect(await screen.findByLabelText('Email or mobile number')).toHaveValue('jane@example.com');
    expect(screen.queryByRole('button', { name: /^continue$/i })).not.toBeInTheDocument();
    expect(screen.getByText('Password reset successfully. Please sign in using your new password.')).toBeInTheDocument();
    // A page load, not a step the person just took: focus stays where the browser put it.
    expect(document.body).toHaveFocus();
  });

  it('says why the session ended on the first screen, once', async () => {
    safeStorage.setItem(SESSION_ENDED_REASON_KEY, 'You were signed out after 15 minutes of inactivity.');
    vi.mocked(authApi.identify).mockResolvedValue({ nextAction: 'EXISTS' });
    renderAt();
    expect(screen.getByRole('status')).toHaveTextContent('You were signed out after 15 minutes of inactivity.');
    expect(safeStorage.getItem(SESSION_ENDED_REASON_KEY)).toBeNull();

    await userEvent.type(screen.getByLabelText('Email or mobile number'), 'jane@example.com');
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));
    await screen.findByLabelText('Password');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('goes back from the sign-up form to the first screen', async () => {
    vi.mocked(authApi.identify).mockResolvedValue({ nextAction: 'CONTINUE' });
    renderAt();
    await userEvent.type(screen.getByLabelText('Email or mobile number'), 'mistyped@example.com');
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));
    await screen.findByLabelText('Full name');

    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(screen.queryByLabelText('Full name')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Email or mobile number')).toHaveFocus();
  });

  it('"Not you?" returns to the identify step with a blank identifier and clears the password field', async () => {
    vi.mocked(authApi.identify).mockResolvedValue({ nextAction: 'EXISTS' });
    renderAt();

    await userEvent.type(screen.getByLabelText('Email or mobile number'), 'jane@example.com');
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));
    await userEvent.type(await screen.findByLabelText('Password'), 'some-password');
    await userEvent.click(screen.getByRole('button', { name: /not you/i }));

    expect(screen.getByLabelText('Email or mobile number')).toHaveValue('');
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();

    // Going through identify again proves the password field is genuinely gone, not just hidden.
    await userEvent.type(screen.getByLabelText('Email or mobile number'), 'jane@example.com');
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));
    expect(await screen.findByLabelText('Password')).toHaveValue('');
  });

  it('a bfcache restore (pageshow with persisted=true) resets to identify even mid-flow', async () => {
    vi.mocked(authApi.identify).mockResolvedValue({ nextAction: 'EXISTS' });
    renderAt();

    await userEvent.type(screen.getByLabelText('Email or mobile number'), 'jane@example.com');
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));
    await screen.findByLabelText('Password');

    const pageShowEvent = new Event('pageshow');
    Object.defineProperty(pageShowEvent, 'persisted', { value: true });
    fireEvent(window, pageShowEvent);

    await waitFor(() => expect(screen.queryByLabelText('Password')).not.toBeInTheDocument());
    expect(screen.getByLabelText('Email or mobile number')).toHaveValue('');
    expect(screen.getByLabelText('Email or mobile number')).not.toHaveFocus();
  });

  it('regression: rendering the password step alone never authenticates -- onSuccess only fires after a real login() resolution', async () => {
    vi.mocked(authApi.identify).mockResolvedValue({ nextAction: 'EXISTS' });
    vi.mocked(authApi.login).mockImplementation(async () => {
      throw Object.assign(new Error('Invalid credentials.'), {
        response: { data: { message: 'Invalid credentials.' } },
      });
    });
    renderAt();

    await userEvent.type(screen.getByLabelText('Email or mobile number'), 'jane@example.com');
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));
    await userEvent.type(await screen.findByLabelText('Password'), 'wrong-password');
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => expect(screen.getByText('Invalid credentials.')).toBeInTheDocument());
    expect(screen.queryByText('App home')).not.toBeInTheDocument();
  });

  // Each step replaces the button that was just pressed. Without this, focus falls back to the top
  // of the page and a keyboard or screen reader user has to find the new step from there.
  describe('focus follows the step', () => {
    async function continueWith(identifier: string) {
      await userEvent.type(screen.getByLabelText('Email or mobile number'), identifier);
      await userEvent.click(screen.getByRole('button', { name: /continue/i }));
    }

    it('takes no focus when the page first loads', () => {
      renderAt();
      expect(document.body).toHaveFocus();
    });

    it('moves to the password field for an existing account', async () => {
      vi.mocked(authApi.identify).mockResolvedValue({ nextAction: 'EXISTS' });
      renderAt();
      await continueWith('jane@example.com');
      expect(await screen.findByLabelText('Password')).toHaveFocus();
    });

    it('moves to the heading of the register form for a new one', async () => {
      vi.mocked(authApi.identify).mockResolvedValue({ nextAction: 'CONTINUE' });
      renderAt();
      await continueWith('new@example.com');
      expect(await screen.findByRole('heading', { name: 'Create your account' })).toHaveFocus();
    });

    it('moves to the email field after "Not you?"', async () => {
      vi.mocked(authApi.identify).mockResolvedValue({ nextAction: 'EXISTS' });
      renderAt();
      await continueWith('jane@example.com');
      await userEvent.click(await screen.findByRole('button', { name: /not you/i }));
      expect(screen.getByLabelText('Email or mobile number')).toHaveFocus();
    });

    // Someone on a short phone has scrolled down to Continue. Focus has to bring the new step into
    // view, which preventScroll would stop.
    it('lets the browser scroll the new step into view', async () => {
      vi.mocked(authApi.identify).mockResolvedValue({ nextAction: 'CONTINUE' });
      renderAt();
      await userEvent.type(screen.getByLabelText('Email or mobile number'), 'new@example.com');
      const focus = vi.spyOn(HTMLElement.prototype, 'focus');
      try {
        await userEvent.click(screen.getByRole('button', { name: /continue/i }));
        const heading = await screen.findByRole('heading', { name: 'Create your account' });
        const call = focus.mock.contexts.indexOf(heading);
        expect(call).toBeGreaterThanOrEqual(0);
        expect((focus.mock.calls[call][0] as FocusOptions | undefined)?.preventScroll ?? false).toBe(false);
      } finally {
        focus.mockRestore();
      }
    });
  });
});
