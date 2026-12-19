# Web sign-in page redesign: the statement beside the form

Status: approved by Sid, 2026-12-19. Plan: `docs/superpowers/plans/2026-12-19-web-sign-in-redesign.md`.
Five details were made exact while planning; they are listed under "Settled while planning".

## Why

Sid, 2026-12-19: the page at `/auth` "feels generic, make it match the home page".

The home page opens with "Upload a bank statement. See where every rupee went." on dark graphite,
with a sample statement that becomes sorted transactions. One click later the sign-in page shows a
different headline ("Take control of your money with Fynora"), six icon rows and three decorative
icons. Any finance app could use it unchanged.

## Goals

- Someone coming from the home page can tell they are still in the same product.
- The page shows what Fynora does: it reads a statement and sorts it.
- A returning customer is not slowed down or tired by it. Nothing on it moves by itself.

## Not changing

- The steps (email or mobile number, then password or register), the single `/auth` address, and
  every request to the server.
- The fields on the register form, the Terms and AI choices, and the error messages.
- The Google and Apple buttons: both 32px tall, 400px form width (PR #2890).
- The phone apps' own sign-in screens.

## What would make this a failure

- The page becomes a second home page.
- The sample statement can be mistaken for someone's real account.
- Anything jumps while the page loads or when moving between steps.

## Approaches

| Approach | Trade-off |
| --- | --- |
| **A. Home page headline and sample statement beside the form (chosen by Sid, 2026-12-19)** | Shows what only Fynora does. Needs restraint to stay a sign-in page |
| B. One dark page with a single centred card | Simplest, but only the colours say Fynora |
| C. Example dashboard beside the form | Closest to the app, but can look like a real account before signing in |

ChatGPT was asked separately and also preferred A. Taken from its answer: keep the sample still, and
keep the left side the same through every step. Not taken: a new headline, a green main button (the
home page's is graphite) and 44px sign-in buttons.

## The design

### Computer (1024px and wider)

```
+--------------------------------+---------------------------+
| dark graphite, both themes     | the person's own theme    |
|                                |                           |
| [F] FYNORA                     |  Sign in or create an     |
|                                |  account                  |
| Upload a bank statement.       |  [ Google ]               |
| See where every rupee went.    |  [ Apple  ]               |
|                                |  terms note               |
| +- Sample statement ---------+ |  ---------- or ---------- |
| | Amazon Pay    Shopping     | |  Email or mobile number   |
| | Swiggy        Food         | |  [ Continue ]             |
| | Salary credit Income       | |                           |
| | Netflix       Subscriptions| |                           |
| +----------------------------+ |                           |
| v No transaction is added      |                           |
|   until you confirm            |  encryption line          |
| v Never asks for your bank     |  (c) Terms Privacy Trust  |
|   password                     |                           |
+--------------------------------+---------------------------+
```

- Two full-height halves, about 52% and 48%. The form sits straight on the page, without the card
  around it.
- **Left side.** The home page hero's own gradient, with a few still green dots in place of its moving
  ones. The logo links to the home page, as now.
- **Headline.** The home page's own two sentences, the second in the same green. Read from the same
  place as the home page (`landing-config.ts`), so changing one changes both. Smaller than on the
  home page below about 1420px, where half the screen is too narrow for the home page's size.
- **Sample statement.** The same four rows as the home page's demo, moved to one shared place. Already
  sorted, labelled "Sample statement", not clickable. It keeps the demo's line "4 transactions found"
  with the "Categorized" tick, so it is clear that Fynora added the categories.
- **Two ticks**, both already on the home page and checked there: "No transaction is added until you
  confirm" and "Never asks for your bank password".
- The left side is identical on all three steps. The page has one scrollbar, never one per half. The
  left side stays in view while the long register form scrolls, but only when all of it fits the
  window. On a short window it scrolls away with the page, so nothing is cut off.
- Never a fixed 400px form: it is 400px at most and shrinks with the window.

### Phones and tablets (under 1024px)

- A slim dark strip with the logo and "See where every rupee went.", then the form.
- The two ticks go under the form. No sample statement.
- The Continue button must be no lower on a 360px-wide screen than it is today.

### Form side

- Follows the light or dark theme, with today's colours and fields.
- The password step's heading changes from "Sign in" to "Welcome back". It replaces the "Welcome back
  to Fynora" line that goes with the old left side. It gives nothing new away: this step already
  appears only for an existing account.
- The line "Statements are stored encrypted. Your data is never sold." and the legal links stay, under
  the form. The password step shows almost the same line a second time in its own box; that box goes.
- Apple's button gets the same corner rounding as Google's, which Apple's guidelines ask for.

### Movement

None. The drifting blurred circles and the half-second fade-in are removed. The page appears in place.

### Reading order and accessibility

- One main heading on the page at every width.
- The sample statement is an illustration, so screen readers skip it. The headline and ticks are read.
- Text on the dark side meets the 4.5:1 contrast minimum (3:1 for the large headline, the limit for
  large text), and keyboard focus is clearly visible there.
- After Continue, focus moves to the new step: the password field, or the heading of the register
  form. Today it is lost, because the button that had it is gone.
- Error messages are announced to screen readers. Today they are only shown. The wording stays.

## Calls made here, not by Sid

- Still dots rather than the home page's moving ones, which load a 3D library.
- No entrance animation.
- "Welcome back" on the password step.
- The sample statement is hidden on tablets as well as phones.
- Moving focus after Continue, announcing errors, and Apple's corner rounding.
- Removing the repeated privacy line on the password step.

## Settled while planning

- The home page's green is 4.36:1 on graphite: enough for the large headline, not for small text. So
  the phone strip's line is off-white.
- The headline reaches the home page's full size from about 1420px, from its measured width.
- The form starts at a fixed distance from the top instead of being centred, because the three forms
  differ in height and centring would move the heading between steps.
- Focus also follows when switching to a one-time code and back, and on the suspended and reactivate
  screens, where it is lost today for the same reason.
- The register form shows the privacy line twice too. Its box stays: it holds the Privacy Policy link
  beside the consent choices, which this work does not change.

## Parts

| Part | Change |
| --- | --- |
| `pages/AuthEntry.tsx` | Two-half layout; the card, circles and changing left-side text go |
| `pages/auth-entry/MarketingPanel.tsx` | Replaced by the new left side and the phone strip |
| `pages/landing/import-story/StatementDemo.tsx` | Its four sample rows move to a shared file; the demo itself looks and works the same |
| `pages/auth-entry/PasswordStep.tsx` | Heading text, repeated privacy line removed, focus, announced errors |
| `pages/auth-entry/IdentifyStep.tsx`, `RegisterStep.tsx` | Focus and announced errors |
| `components/AppleSignInButton.tsx` | Corner rounding |
| `index.css` | The sign-in fade-in is removed, since nothing else uses it |
| Tests | The panel's tests are rewritten. The encryption-claim and no-investment-marketing checks are kept and point at the new files |

No server change, no new images or fonts, no new library.

## How it will be checked

- Every step in a browser at 360, 768, 1024 and 1440px wide, in light and dark.
- Short and zoomed windows: 1024x600, 1366x650, a phone on its side, 320px wide, and 200% zoom.
- By keyboard only, through every step, including a wrong password and a failed registration.
- With Google's and Apple's scripts blocked: the message shows and email sign-in still works.
- Also the states that replace the form: suspended account, reactivate account, and arriving from a
  password reset.
- No layout shift while loading, measured the same way as for PR #2890.
- Home page demo unchanged, compared before and after.
- Full web tests, lint, type-check and build.

## ChatGPT's review of this design (2026-12-19)

Its verdict was "build with changes". Each point was checked against the code before being accepted.

| Point | Outcome |
| --- | --- |
| Left side can overflow on short screens | Accepted. One scrollbar, and it stays in view only when it fits |
| Focus and error announcements are missing | Accepted. Confirmed in the three step files |
| Sample does not show that Fynora did the sorting | Accepted. The demo's own "4 transactions found" line is kept |
| Test short, zoomed and script-blocked cases | Accepted |
| Cut the privacy line as unverified | Not accepted. The Privacy Policy states both halves, and statement files are encrypted before storage (`StatementContentService`). Its point about repetition was right: the password step shows it twice |
| Apple's button must be 44 to 48px tall | Not accepted. Apple's guidelines set a 30px minimum and ask that it be no smaller than other sign-in buttons. 32px beside Google's 32px meets both |
| "Welcome back" reveals that an account exists | Not accepted. The password step already does, and that trade-off was decided in the 2026-08-24 design |
| 1024px is too narrow for two halves | Not accepted. The form half is about 490px there, enough for a 400px form with 45px each side |

## Order of work

PR #2890 edits the same files, so building starts from `main` once it has merged.

## Left for later

Forgot password, reset password, and the phone and email verification pages keep today's centred card.
They would look like the older design beside this one. They should follow in their own PR, using the
same left side.
