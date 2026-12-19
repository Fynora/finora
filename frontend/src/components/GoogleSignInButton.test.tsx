import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { GoogleSignInButton } from './GoogleSignInButton';
import { isGoogleLoginConfigured, loadGoogleIdentityServices } from '../lib/googleIdentity';

/**
 * Mocks lib/googleIdentity.ts wholesale rather than simulating a real <script> load -- that
 * module's own script-injection/caching/failure mechanics already have dedicated coverage in
 * googleIdentity.test.ts (including the module-scope caching that makes DOM-event simulation
 * order-sensitive across tests). This file's job is narrower: given whatever
 * loadGoogleIdentityServices resolves or rejects with, does the component wire it up correctly.
 */
vi.mock('../lib/googleIdentity', () => ({
  isGoogleLoginConfigured: vi.fn(),
  loadGoogleIdentityServices: vi.fn(),
}));

// jsdom implements neither ResizeObserver nor real layout, so a real one would never fire and
// getBoundingClientRect() would always read 0. This stub records the callback per observed
// element and lets each test fire it with whatever contentRect.width it wants to simulate --
// closest thing to controlling "what the browser measured" without a real layout engine.
//
// Keyed by [element, instance] rather than element alone, and disconnect() only drops THIS
// instance's own entries -- a real ResizeObserver.disconnect() only stops that one instance from
// observing, it doesn't affect other instances still watching other elements. A shared
// element-only map whose disconnect() cleared everything used to mask exactly this: the
// component's own renderedButtonResizeObserver disconnecting itself from inside its callback
// would, on the old stub, also silently wipe the unrelated outer `resizeObserver`'s registration
// on `target`, since both lived in the same map.
let resizeCallbacks: Map<Element, Set<ResizeObserverCallback>>;
function fireResize(el: Element, width: number) {
  resizeCallbacks.get(el)?.forEach((cb) => cb([{ contentRect: { width } } as ResizeObserverEntry], {} as ResizeObserver));
}

beforeEach(() => {
  vi.mocked(isGoogleLoginConfigured).mockReset();
  vi.mocked(loadGoogleIdentityServices).mockReset();
  resizeCallbacks = new Map();
  vi.stubGlobal('ResizeObserver', class {
    private observed = new Set<Element>();
    constructor(private callback: ResizeObserverCallback) {}
    observe(el: Element) {
      this.observed.add(el);
      if (!resizeCallbacks.has(el)) resizeCallbacks.set(el, new Set());
      resizeCallbacks.get(el)!.add(this.callback);
    }
    unobserve(el: Element) {
      this.observed.delete(el);
      resizeCallbacks.get(el)?.delete(this.callback);
    }
    disconnect() {
      this.observed.forEach((el) => resizeCallbacks.get(el)?.delete(this.callback));
      this.observed.clear();
    }
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('GoogleSignInButton', () => {
  it('renders nothing and never loads the script when unconfigured', () => {
    vi.mocked(isGoogleLoginConfigured).mockReturnValue(false);

    const { container } = render(
      <GoogleSignInButton text="signin_with" onCredential={vi.fn()} onError={vi.fn()} />
    );

    expect(container).toBeEmptyDOMElement();
    expect(loadGoogleIdentityServices).not.toHaveBeenCalled();
  });

  it('initializes GIS with the configured client id and renders the button at the observed width', async () => {
    vi.stubEnv('VITE_GOOGLE_LOGIN_CLIENT_ID', 'test-client-id.apps.googleusercontent.com');
    vi.mocked(isGoogleLoginConfigured).mockReturnValue(true);
    const initialize = vi.fn();
    const renderButton = vi.fn();
    vi.mocked(loadGoogleIdentityServices).mockResolvedValue({ initialize, renderButton } as any);

    const { container } = render(<GoogleSignInButton text="signup_with" onCredential={vi.fn()} onError={vi.fn()} />);

    await waitFor(() => expect(initialize).toHaveBeenCalledWith(
      expect.objectContaining({ client_id: 'test-client-id.apps.googleusercontent.com' })
    ));

    // Real ResizeObserver fires once as soon as observe() is called, reporting whatever width the
    // browser actually settled on -- this simulates that first callback.
    fireResize(container.querySelector('[aria-busy]')!, 288);

    expect(renderButton).toHaveBeenCalledWith(
      expect.any(HTMLElement),
      expect.objectContaining({ text: 'signup_with', theme: 'outline', width: '288', logo_alignment: 'center' }),
    );
  });

  it('re-renders at the new width when the container is resized', async () => {
    vi.stubEnv('VITE_GOOGLE_LOGIN_CLIENT_ID', 'test-client-id.apps.googleusercontent.com');
    vi.mocked(isGoogleLoginConfigured).mockReturnValue(true);
    const initialize = vi.fn();
    const renderButton = vi.fn();
    vi.mocked(loadGoogleIdentityServices).mockResolvedValue({ initialize, renderButton } as any);

    const { container } = render(<GoogleSignInButton text="signin_with" onCredential={vi.fn()} onError={vi.fn()} />);
    await waitFor(() => expect(initialize).toHaveBeenCalled());
    const target = container.querySelector('[aria-busy]')!;

    // Simulates exactly the production bug this fix closes: an early, too-narrow measurement
    // (the container hadn't finished laying out yet) followed by the real, settled width.
    fireResize(target, 107);
    fireResize(target, 304);

    expect(renderButton).toHaveBeenLastCalledWith(expect.any(HTMLElement), expect.objectContaining({ width: '304' }));
  });

  it('caps the rendered width at 400px, matching GIS documented max', async () => {
    vi.stubEnv('VITE_GOOGLE_LOGIN_CLIENT_ID', 'test-client-id.apps.googleusercontent.com');
    vi.mocked(isGoogleLoginConfigured).mockReturnValue(true);
    const initialize = vi.fn();
    const renderButton = vi.fn();
    vi.mocked(loadGoogleIdentityServices).mockResolvedValue({ initialize, renderButton } as any);

    const { container } = render(<GoogleSignInButton text="signin_with" onCredential={vi.fn()} onError={vi.fn()} />);
    await waitFor(() => expect(initialize).toHaveBeenCalled());

    fireResize(container.querySelector('[aria-busy]')!, 900);

    expect(renderButton).toHaveBeenCalledWith(expect.any(HTMLElement), expect.objectContaining({ width: '400' }));
  });

  it('hands the credential straight to onCredential when Google calls back', async () => {
    vi.stubEnv('VITE_GOOGLE_LOGIN_CLIENT_ID', 'test-client-id.apps.googleusercontent.com');
    vi.mocked(isGoogleLoginConfigured).mockReturnValue(true);
    const onCredential = vi.fn();
    const initialize = vi.fn();
    vi.mocked(loadGoogleIdentityServices).mockResolvedValue({ initialize, renderButton: vi.fn() } as any);

    render(<GoogleSignInButton text="signin_with" onCredential={onCredential} onError={vi.fn()} />);
    await waitFor(() => expect(initialize).toHaveBeenCalled());

    // Simulate Google's own button invoking the callback it was configured with.
    const { callback } = initialize.mock.calls[0][0];
    callback({ credential: 'a-real-looking-jwt' });

    expect(onCredential).toHaveBeenCalledWith('a-real-looking-jwt');
  });

  // jsdom has no layout, so this checks the two properties the fix rests on rather than pixels.
  // Google draws a placeholder, then an iframe below it, then removes the placeholder; a box that
  // sizes itself to them moves everything below it on every load.
  it('keeps a fixed height and lifts the iframe out of the flow, so nothing below it moves', async () => {
    vi.stubEnv('VITE_GOOGLE_LOGIN_CLIENT_ID', 'test-client-id.apps.googleusercontent.com');
    vi.mocked(isGoogleLoginConfigured).mockReturnValue(true);
    vi.mocked(loadGoogleIdentityServices).mockResolvedValue({ initialize: vi.fn(), renderButton: vi.fn() } as any);

    const { container } = render(<GoogleSignInButton text="signin_with" onCredential={vi.fn()} onError={vi.fn()} />);

    const box = container.querySelector('[aria-busy]')!;
    expect(box).toHaveClass('relative', 'h-8', '[&_iframe]:!absolute', '[&_iframe]:!left-0', '[&_iframe]:!top-0');
    expect(box.className).not.toMatch(/min-h-/);
  });

  it('reports onError when Google Identity Services fails to load', async () => {
    vi.stubEnv('VITE_GOOGLE_LOGIN_CLIENT_ID', 'test-client-id.apps.googleusercontent.com');
    vi.mocked(isGoogleLoginConfigured).mockReturnValue(true);
    vi.mocked(loadGoogleIdentityServices).mockRejectedValue(new Error('Failed to load Google Identity Services.'));
    const onError = vi.fn();

    const { container } = render(<GoogleSignInButton text="signin_with" onCredential={vi.fn()} onError={onError} />);

    await waitFor(() => expect(onError).toHaveBeenCalledWith(
      'Sign in with Google is unavailable right now. Please try again later.'
    ));
    // No empty space is left where the button would have been.
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });
});
