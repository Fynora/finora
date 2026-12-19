# Web Sign-in Page Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `/auth` look like the home page: its headline and sorted sample statement on the left, the unchanged sign-in form on the right.

**Architecture:** A new `AuthBrandPanel.tsx` holds the dark left side, the phone strip and the two ticks. `AuthEntry.tsx` becomes a two-column grid and keeps all its step logic. The home page demo's result view moves to a shared component that both pages draw.

**Tech Stack:** React 18, TypeScript, Tailwind 3.4, vitest with React Testing Library. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-19-web-sign-in-redesign-design.md`

## Global Constraints

- Start only after PR #2890 is on `main`. It changes the same files.
- Work only in `/Users/sid/Downloads/finora/.claude/worktrees/sign-in-redesign`, branch `feature/sign-in-redesign`.
- Commit messages carry no AI attribution of any kind. Accepted scopes include `frontend` and `docs`, not `specs`.
- No change to steps, the `/auth` address, server requests, register fields, Terms and AI choices, or error wording.
- Google and Apple buttons stay 32px tall. The form is 400px at most and shrinks with the window.
- Nothing moves by itself: no fade-in, no drifting shapes, no 3D library on this page.
- No new public claim. All left-side copy comes from `landing-config.ts`.
- Dark-side text meets 4.5:1. The large headline meets 3:1, the limit for large text.
- Two-half layout from 1024px (`lg`). Below that, the strip.
- Tests run on Node 22: `npx -y node@22 node_modules/vitest/vitest.mjs run <files>` from `frontend/`.

## Measured facts this plan relies on (2026-12-19)

| Fact | Value |
| --- | --- |
| Width of "See where every rupee went." in Manrope 800, -0.035em | 369px at 28px, 528px at 40px, 580px at 44px |
| Google's button corner radius, from Google's own stylesheet on the live page | 4px (Apple's button today: 8px) |
| Green `#16A34A` on `#262A33` | 4.36:1, so it is for the large headline only, never the strip's small text |
| `#F8FAFC` on the gradient's lightest point `#414757` | 8.87:1 |
| `#94A3B8` on `#262A33` / `#15171C` | 5.6:1 / 6.99:1 |

## Review Focus

1. Arriving from a password reset: the banner shows, and focus is not taken on page load.
2. Registering with an email that already has an account: a screen reader hears why the page went back to the password step.
3. The same wrong password twice: the error is announced both times.
4. Switching to a one-time code and back: focus follows to the next control and is never lost.
5. A short phone, scrolled down to Continue: the next step's heading or field is brought into view.

## File structure

| File (under `frontend/src/`) | Responsibility |
| --- | --- |
| `pages/landing/import-story/SampleTransactions.tsx` (new) | "4 transactions found", "Categorized", and the four rows |
| `pages/landing/import-story/StatementDemo.tsx` | The interactive demo, now drawing `SampleTransactions` |
| `pages/landing/landing-config.ts` | Adds `signInAssurances` |
| `pages/auth-entry/AuthBrandPanel.tsx` (new) | `AuthBrandPanel`, `AuthBrandStrip`, `AuthAssurances` |
| `pages/auth-entry/MarketingPanel.tsx` and its test | Deleted |
| `pages/AuthEntry.tsx` | Page layout and step logic |
| `pages/auth-entry/IdentifyStep.tsx`, `PasswordStep.tsx`, `RegisterStep.tsx` | Focus on arrival, announced errors |
| `components/ReactivateAccountPrompt.tsx`, `SuspendedAccountScreen.tsx` | Focus on arrival, announced error |
| `components/AppleSignInButton.tsx` | Corner rounding |

---

### Task 1: Share the sample transactions

**Files:**
- Create: `frontend/src/pages/landing/import-story/SampleTransactions.tsx`
- Modify: `frontend/src/pages/landing/import-story/StatementDemo.tsx`, `frontend/src/pages/landing/landing-config.ts`
- Test: `frontend/src/pages/landing/import-story/SampleTransactions.test.tsx`, `frontend/src/pages/landing/landing-config.test.ts`

**Interfaces:**
- Produces: `export function SampleTransactions(): JSX.Element` (a fragment: header line, then rows)
- Produces: `export const signInAssurances: string[]` in `landing-config.ts`

- [ ] **Step 1: Bring in main and install**

```bash
cd /Users/sid/Downloads/finora/.claude/worktrees/sign-in-redesign
git fetch origin && git merge origin/main
git show HEAD:frontend/src/components/AppleSignInButton.tsx | grep -c "h-8 rounded-lg"
npm --prefix frontend ci
```

Expected: the `grep` prints `1`. If it prints `0`, PR #2890 is not on main: stop.

- [ ] **Step 2: Record today's page before changing it**

Run `npx vite --port 5199` from `frontend/` and, at 360x640 and 360x800, note the bottom edge of the Continue button from the top of the page (`getBoundingClientRect().bottom + scrollY`). Also save a screenshot of the home page demo's result at 1440px. Task 6 compares against these.

- [ ] **Step 3: Write the failing tests**

```tsx
it('shows the four sorted sample transactions', () => {
  render(<SampleTransactions />);
  expect(screen.getByText('4 transactions found')).toBeInTheDocument();
  expect(screen.getByText('Categorized')).toBeInTheDocument();
  for (const t of ['Amazon Pay', 'Shopping', '−₹2,450.00', 'Swiggy Bangalore', 'Food', 'Salary credit',
    'Income', '+₹1,24,500.00', 'Netflix subscription', 'Subscriptions']) {
    expect(screen.getByText(t)).toBeInTheDocument();
  }
});
```

```ts
it('the sign-in ticks are lines the home page already makes', () => {
  expect(signInAssurances).toEqual([
    'No transaction is added until you confirm',
    'Never asks for your bank password',
  ]);
  expect(hero.assurances).toContain(signInAssurances[0]);
  expect(trustStrip).toContain(signInAssurances[1]);
});
```

- [ ] **Step 4: Run them.** Expected: FAIL, module and export not found.

- [ ] **Step 5: Implement.** Move `ROWS`, its comment, and the header and row markup of the demo's `result` stage unchanged into `SampleTransactions`, including `aria-live` on the count. "Watch again" stays in `StatementDemo`. Add `signInAssurances` after `trustStrip`.

- [ ] **Step 6: Run** the two tests plus `src/pages/landing`. Expected: PASS, with `StatementDemo.test.tsx` not edited.

- [ ] **Step 7: Commit** `refactor(frontend): share the home page's sample transactions`

---

### Task 2: The dark side, the strip and the ticks

**Files:**
- Create: `frontend/src/pages/auth-entry/AuthBrandPanel.tsx`
- Test: `frontend/src/pages/auth-entry/AuthBrandPanel.test.tsx`

**Interfaces:**
- Consumes: `SampleTransactions`, `signInAssurances`, `hero.headline`, `hero.headlineAccent`
- Produces: `AuthBrandPanel()`, `AuthBrandStrip()`, `AuthAssurances({ className }: { className?: string })`; none takes step or account data

- [ ] **Step 1: Write the failing tests** (each render wrapped in `MemoryRouter`)

```tsx
it('shows the home page headline as the main heading', () => {
  render(<AuthBrandPanel />);
  expect(screen.getByRole('heading', { level: 1 }))
    .toHaveTextContent('Upload a bank statement. See where every rupee went.');
  expect(screen.getByRole('link', { name: 'FYNORA' })).toHaveAttribute('href', '/');
});

it('labels the sample and keeps it out of the reading order', () => {
  render(<AuthBrandPanel />);
  expect(screen.getByText('Sample statement').closest('[aria-hidden="true"]')).not.toBeNull();
  expect(screen.getByText('Amazon Pay').closest('[aria-hidden="true"]')).not.toBeNull();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it('reads both ticks', () => {
  render(<AuthBrandPanel />);
  expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(signInAssurances);
});

it('strip: logo and the second sentence only, as the main heading', () => {
  render(<AuthBrandStrip />);
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^See where every rupee went\.$/);
  expect(screen.queryByText('Sample statement')).not.toBeInTheDocument();
});

// Product decision (2026-09-21): investments are not marketed, and this page is public.
it('does not market investment tracking', () => {
  const { container } = render(<><AuthBrandPanel /><AuthBrandStrip /></>);
  expect(container.textContent ?? '').not.toMatch(/invest|portfolio/i);
});
```

- [ ] **Step 2: Run.** Expected: FAIL, module not found.

- [ ] **Step 3: Implement `AuthBrandPanel`** with these fixed values:
  - Outer: `hidden lg:block bg-[#15171C] border-r border-white/10`. The border separates the halves in the dark theme, where the form side is also `#15171C`.
  - Inner: `relative min-h-screen flex flex-col px-12 py-8`, plus `[@media(min-height:42rem)]:sticky [@media(min-height:42rem)]:top-0`. The gradient goes here, not on the outer, so it does not stretch when the register form makes the page taller: `radial-gradient(120% 100% at 50% -10%, #414757 0%, #262A33 55%, #15171C 100%)`. Its last colour is the outer's, so there is no seam below it.
  - Dots: eight fixed `span`s in an `aria-hidden` layer, `#16A34A`, 3 to 5px, opacity 0.25 to 0.5, placed near the edges and clear of text.
  - Logo: `<BrandMark size={36} invert />` with "FYNORA" in `#F8FAFC`, inside `<Link to="/">`, with a 2px `#F8FAFC` `focus-visible` outline offset by 4px.
  - Headline: Manrope 800, `letter-spacing: -0.035em`, line height 1.1, `font-size: clamp(1.75rem, 3.1vw, 2.75rem)`. Each sentence is its own block, `#F8FAFC` then `#16A34A`, with a space between them in the markup.
  - Card: `aria-hidden="true"`, `className="marketing w-full max-w-[340px] rounded-xl p-5"` (that class supplies the white background and the `--m-*` colours), the demo's border and shadow, the label "Sample statement", then `<SampleTransactions />`.
  - Ticks: `<AuthAssurances>`, text `#94A3B8`, `Check` icons `#16A34A` and `aria-hidden`.
  - The logo sits at the top. Headline, card and ticks are one group centred in the space left (`my-auto`).

- [ ] **Step 4: Implement `AuthBrandStrip`:** `lg:hidden px-5 py-4`, background `#262A33`. Logo row (`BrandMark size={28} invert`), then the heading in Manrope 800 at 18px, `#F8FAFC`. Two rows, because one row does not fit at 320px.

- [ ] **Step 5: Run.** Expected: PASS.

- [ ] **Step 6: Commit** `feat(frontend): sign-in brand panel and phone strip`

---

### Task 3: The two-half page

**Files:**
- Modify: `frontend/src/pages/AuthEntry.tsx`, `frontend/src/index.css`, `frontend/src/pages/Ledger.tsx:160` (comment), `mobile/src/components/AuthAmbientBackground.tsx` (comment), `frontend/src/pages/auth-entry/encryptionClaims.test.ts`
- Delete: `frontend/src/pages/auth-entry/MarketingPanel.tsx`, `MarketingPanel.test.tsx`
- Test: `frontend/src/pages/AuthEntry.test.tsx`

**Interfaces:**
- Consumes: the three components from Task 2
- Produces: a `<main>` holding the step, the phone ticks, the encryption line and the legal links

- [ ] **Step 1: Write the failing tests** in `AuthEntry.test.tsx`, using that file's existing `renderAt` helper (import `within` as well)

```tsx
it('shows one main heading per width: the panel on computers, the strip below that', () => {
  renderAt();
  const [panel, strip] = screen.getAllByRole('heading', { level: 1 });
  expect(panel.closest('.hidden.lg\\:block')).not.toBeNull();
  expect(strip.closest('.lg\\:hidden')).not.toBeNull();
});

it('keeps the left side the same when the step changes', async () => {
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

it('the form is inside the main landmark', () => {
  renderAt();
  expect(within(screen.getByRole('main')).getByLabelText('Email or mobile number')).toBeInTheDocument();
});
```

- [ ] **Step 2: Run.** Expected: FAIL.

- [ ] **Step 3: Implement the layout**
  - Root: `min-h-screen bg-bg flex flex-col lg:grid lg:grid-cols-[52fr_48fr]`. It must not have `overflow-hidden`, which would stop the left side from staying in view.
  - Order: panel, strip, `<main className="flex-1 flex flex-col px-5 sm:px-8 pt-6 pb-8 lg:pt-[clamp(3rem,14vh,9rem)]">`.
  - The form starts at a fixed distance from the top, not centred vertically. Centring would move the heading between steps, because the three forms differ in height.
  - After the step: `<AuthAssurances className="lg:hidden ..." />` in `text-muted`, then the encryption line and legal links in a `mt-auto pt-8` footer block, wording unchanged.
  - Remove the card, the circles, the old logo row, `marketingCopy`, and the comments that explain them.

- [ ] **Step 4: Remove what nothing uses now.** In `index.css`: `.auth-reveal`, `.float-slow`, `.float-slower`, `floatSlow`, `floatSlower`, their reduced-motion entries and comments. Keep `fadeInUp`, which `.reveal` uses. Reword the two comments in `Ledger.tsx` and `AuthAmbientBackground.tsx` that name those classes.

- [ ] **Step 5: Point `encryptionClaims.test.ts` at `./AuthBrandPanel.tsx`** in place of `./MarketingPanel.tsx`.

- [ ] **Step 6: Check nothing is left behind**

Run from the repository root: `grep -rnE "MarketingPanel|auth-reveal|float-slow|marketingCopy" frontend/src mobile/src`
Expected: no output.

- [ ] **Step 7: Run** `src/pages/AuthEntry.test.tsx src/pages/AuthEntry.returnTo.test.tsx src/pages/auth-entry`. Expected: PASS.

- [ ] **Step 8: Commit** `feat(frontend): sign-in page matches the home page`

---

### Task 4: Focus, announced errors, and the password step's wording

**Files:**
- Modify: `frontend/src/pages/AuthEntry.tsx`, `IdentifyStep.tsx`, `PasswordStep.tsx`, `RegisterStep.tsx` in `pages/auth-entry/`, `frontend/src/components/ReactivateAccountPrompt.tsx`, `SuspendedAccountScreen.tsx`
- Test: the matching `.test.tsx` files. `ReactivateAccountPrompt.test.tsx` does not exist yet: create it

**Interfaces:**
- Produces: each step takes `focusOnMount?: boolean` (default `false`)
- `AuthEntry` passes `focusOnMount={stepChanged}`. `stepChanged` starts `false`, becomes `true` in `handleExists`, `handleContinue`, `handleAccountExists` and `handleNotYou`, and returns to `false` in `handlePageShow`.

- [ ] **Step 1: Write the failing tests.** In `AuthEntry.test.tsx`, extend the flows already there:

| Test | Assertion |
| --- | --- |
| first load takes no focus | `expect(document.body).toHaveFocus()` |
| email with an account, Continue | `expect(screen.getByLabelText('Password')).toHaveFocus()` |
| new email, Continue | `expect(screen.getByRole('heading', { name: 'Create your account' })).toHaveFocus()` |
| "Not you?" | `expect(screen.getByLabelText('Email or mobile number')).toHaveFocus()` |
| arriving from a password reset (`skipToPassword`) | banner is shown and `expect(document.body).toHaveFocus()` |
| 409 from register | password field has focus and `toHaveAccessibleDescription('This email or mobile number already has an account — sign in below.')` |
| page restored by Back or Forward (`pageshow`, `persisted: true`) | the email field does not have focus |
| focus may scroll (short phone) | spy on `HTMLElement.prototype.focus` during Continue: no call passes `preventScroll: true` |

In the step tests:

| Test | Assertion |
| --- | --- |
| `PasswordStep` heading | `getByRole('heading', { name: 'Welcome back' })` |
| `PasswordStep` privacy line | `queryByText(/stored encrypted/)` is null |
| wrong password, twice | `getByRole('alert')` shows the message, and after the second attempt it is a different element from the first |
| `IdentifyStep` empty submit | `getByRole('alert')` has "Enter your email or mobile number." |
| `RegisterStep` server error | `getByRole('alert')` has the server's message |
| `RegisterStep` invalid email on leaving the field | "Enter a valid email address." is inside an `[aria-live="polite"]` element that was there before the error |
| "Use a code instead" | "Send code" has focus |
| code sent | the "Code" field has focus |
| "Back to password" | the "Password" field has focus |
| `ReactivateAccountPrompt`, `SuspendedAccountScreen` on arrival | their `h2` has focus |

- [ ] **Step 2: Run.** Expected: FAIL.

- [ ] **Step 3: Implement focus**
  - `IdentifyStep`: its input. `RegisterStep`: its `h2`, with `tabIndex={-1}` and `focus:outline-none`. `PasswordStep`: its password input.
  - `PasswordStep` moves focus when `mode` or `otpStage` changes. Compare with the previous values held in a ref. A "first run" flag is wrong here: React's development mode runs effects twice and would take focus on page load.
  - The 409 banner gets `id="password-step-banner"`, and the password input points to it with `aria-describedby` when there is a banner.

- [ ] **Step 4: Implement errors**
  - `role="alert"` on each step's form-level error, both one-time-code errors, and `ReactivateAccountPrompt`'s error.
  - `aria-live="polite"` on the register form's four always-present field-message lines, and on a wrapper around "The passwords don't match."

- [ ] **Step 5: Password step wording.** Heading "Welcome back". Remove the repeated privacy box and the unused `ShieldCheck` import. The register form keeps its box: it carries the Privacy Policy link next to the consent choices, which this work does not change.

- [ ] **Step 6: Run** `src/pages/AuthEntry.test.tsx src/pages/auth-entry src/components/ReactivateAccountPrompt.test.tsx src/components/SuspendedAccountScreen.test.tsx`. Expected: PASS.

- [ ] **Step 7: Commit** `feat(frontend): sign-in steps move focus and announce errors`

---

### Task 5: Apple's corners match Google's

**Files:**
- Modify: `frontend/src/components/AppleSignInButton.tsx`
- Test: `frontend/src/components/AppleSignInButton.test.tsx`

- [ ] **Step 1: Failing test:** the button has class `rounded-[4px]` and `h-8`, and not `rounded-lg`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Add to the button's comment that 4px is Google's own radius, measured 2026-12-19, and that Apple's guidelines ask for matching corners. The same button is used in the re-authentication pop-ups, which change too.
- [ ] **Step 4: Run** this file, `AppleReauthPrompt.test.tsx` and `SocialSignInButtons.test.tsx`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(frontend): apple sign-in corners match google's`

---

### Task 6: Verify in a browser and open the PR

Fix whatever fails, then run that check again. Start the page with `npx vite --port 5199` and fake `/auth/identify` in the page, since no backend runs. Google's button stays a placeholder on localhost.

- [ ] **Step 1: Every step at 360, 768, 1024 and 1440px, light and dark.** No horizontal scroll. From 1024px up, each headline sentence stays on one line.
- [ ] **Step 2: Continue is no lower than in Task 1 Step 2** at 360x640 and 360x800. If it is, reduce the strip to `py-3` and `main` to `pt-5`, and nothing else.
- [ ] **Step 3: The left side fits when it stays in view.** The panel's `scrollHeight` at 1024, 1366 and 1600px wide must be 672px (42rem) or less. If not, raise the `42rem` in both classes to the measured height, rounded up.
- [ ] **Step 4: Short and zoomed windows:** 1024x600, 1366x650, 740x360, 320px wide, 200% zoom. Nothing is cut off, and there is only one scrollbar.
- [ ] **Step 5: Keyboard only** through every step, including a wrong password, a failed registration and a one-time code. Focus is always visible.
- [ ] **Step 6: Block `accounts.google.com` and `appleid.cdn-apple.com`.** Email sign-in still works and the existing messages show.
- [ ] **Step 7: Suspended, reactivate, and arrival from a password reset,** light and dark.
- [ ] **Step 8: No layout shift.** Read `layout-shift` entries with a buffered `PerformanceObserver` on five clean reloads at 360 and 1440px, and across a step change. Expected: none without `hadRecentInput`. If the headline font causes one, set `whitespace-nowrap` on the two headline sentences.
- [ ] **Step 9: Home page demo** looks the same as the Task 1 screenshot.
- [ ] **Step 10: Full checks**

```bash
cd /Users/sid/Downloads/finora/.claude/worktrees/sign-in-redesign/frontend
npx -y node@22 node_modules/vitest/vitest.mjs run
npm run lint
npm run build
```

Expected: all pass. `build` also type-checks and prerenders.

- [ ] **Step 11: Run the four questions** in `docs/project-management/standards/marketing-claims-checklist.md` on every sentence of the new left side.
- [ ] **Step 12: Open the PR.** Fetch, check by content that none of this is already on `main`, push, and open it with before and after screenshots. Then bind it and read its CI. Do not merge.

After it is merged and deployed, reload the live page at phone and computer width and confirm Google's real button sits correctly beside Apple's.
