/**
 * Backend error codes the UI must ACT on rather than merely display, from
 * com.finora.exception.ErrorCode. They arrive as `errorCode` on the standard ApiResponse envelope.
 *
 * Deliberately its own module rather than living in endpoints.ts: every test of a page that
 * branches on one of these mocks endpoints.ts wholesale, and a mock has to re-declare whatever it
 * exports. Re-declaring a wire constant means the test can pass against a value the app no longer
 * sends. Keeping them here, in a module with no imports of its own, lets those tests use the real
 * values while still mocking the API surface.
 */

// Two codes rather than one because the UI response differs. REQUIRED means we have not asked for
// a password yet, so the field opens. INVALID means the user gave one and the document rejected
// it, so the field stays open with what they typed still in it -- clearing it would read as though
// the app had lost the file.
export const PDF_PASSWORD_REQUIRED = 'IMPORT_008';
export const PDF_PASSWORD_INVALID = 'IMPORT_009';

// Added for the Premium Import Reliability v1 failure UX contract (Sprint 1, item 1). The backend
// already writes good, specific prose into `message` for each of these, but the contract exists so
// Finora controls the exact wording a user reads rather than depending on it -- see
// importFailureMessages.ts, the only module that reads these three.
export const NO_HEADER_DETECTED = 'IMPORT_001';
export const NO_TRANSACTIONS_FOUND = 'IMPORT_007';
export const SCANNED_OCR_REQUIRED = 'IMPORT_010';
export const CORRUPT_PDF = 'IMPORT_011';
// The CSV twin of CORRUPT_PDF: an unterminated quote or an otherwise unreadable CSV.
export const MALFORMED_CSV = 'IMPORT_017';
// A payment app's own payment history (Paytm's "Passbook Payments History", or a UPI app's
// "Paid to / Received from" transaction history) rather than a bank statement. It spans several bank accounts and each payment in it
// appears in the statement of the bank account, card or wallet it came from, so the fix is to import
// those instead. Audit F-08.
export const PAYMENT_APP_HISTORY = 'IMPORT_018';
// A CSV whose Account column names more than one account: a ledger combined from several
// statements, not one account's statement. Refused for the same reason as PAYMENT_APP_HISTORY.
export const MULTI_ACCOUNT_FILE = 'IMPORT_020';
// A CSV whose dates are written day-first in some rows and month-first in others, so no one
// reading fits the file. Refused; the user exports the statement again.
export const DATE_ORDER_CONFLICT = 'IMPORT_023';
// A PDF over the page ceiling. Thrown while the document is read, so a queued job hits it too.
export const PDF_TOO_LARGE = 'IMPORT_013';
// Deliberately separate from NO_TRANSACTIONS_FOUND even though both arrive from the same
// zero-staged-rows rejection: this one means the statement's OWN printed summary states zero
// activity for its period, not that the pipeline failed to read a table it found. See
// ExplicitZeroActivityDetector.java's own doc comment (backend) for the evidence.
export const NO_ACTIVITY_IN_PERIOD = 'IMPORT_014';

// The honest explanation for a multi-day trust-review hold that didn't clear -- without this
// curated entry, the person who waited through that review sees the same generic "couldn't
// complete this import" every other unrecognised failure gets, with no account of why.
export const TRUST_REVIEW_REJECTED = 'IMPORT_015';

// The UI must tell this apart from a genuinely expired/missing session -- reaching a completed
// job's "Review this import" action after the same session was already reviewed and confirmed
// through the normal flow used to show the generic expired-session message ("please upload the
// statement again"), which is actively wrong: the import already succeeded.
export const IMPORT_SESSION_ALREADY_CONFIRMED = 'IMPORT_012';

// Login.tsx branches on this to show a reactivation prompt instead of a dead-end error --
// distinct from a bare 403, the same reason every other code in this module exists. Bug fix: this
// used to be hand-typed independently in Login.tsx AND Login.test.tsx as the wrong value (the
// enum's Java NAME, 'AUTH_ACCOUNT_DEACTIVATED', instead of its wire CODE) -- both copies agreed
// with each other and both were wrong, so the whole test suite passed while the real feature was
// unreachable. This module exists specifically so a value like this has exactly one place to be
// wrong in.
export const AUTH_ACCOUNT_DEACTIVATED = 'AUTH_007';

// Privacy workstream 10. A suspended customer's sign-in is refused with this code, and its
// details carry "suspendedAccessToken", which the suspended screen uses for the few calls a
// suspended account may still make. Every other endpoint answers it too.
export const AUTH_ACCOUNT_SUSPENDED = 'AUTH_018';

// plans.ts's "Unlimited accounts" / "Statements longer than one month" Plus/Premium promises,
// enforced -- see AccountService.create and ImportService.requireStatementWithinFreeLimit
// (backend). Import.tsx branches on these to show an upgrade prompt with tailored copy rather than
// the generic "Could not complete the import" every other confirm failure gets -- same "the
// frontend has to TELL THEM APART" reasoning ErrorCode.ACCOUNT_LIMIT_REACHED's own comment gives.
export const ACCOUNT_LIMIT_REACHED = 'ENTITLEMENT_002';
export const STATEMENT_PERIOD_TOO_LONG = 'ENTITLEMENT_003';
// V302: the user has not said yes to "AI features" -- Ask Fyn shows the Settings link instead of an outage.
export const FYN_AI_CONSENT_OFF = 'PRIVACY_001';
// V302: the Terms or Privacy Policy changed while the consent step was open.
export const TERMS_VERSION_OUTDATED = 'PRIVACY_002';

// The OTP login endpoints answer a wrong/expired code AND an unknown account on the request step with
// this one code (deliberately generic). On the request step, "code invalid or expired" makes no
// sense -- no code exists yet -- so the UI words that case itself rather than showing the message.
export const AUTH_OTP_INVALID_OR_EXPIRED = 'AUTH_013';

// Gate 2a: two import codes that are not the statement being refused. BUSY means the file was never
// judged (try again shortly); HELD means it went to the team for a look. "What will you do now?"
// is asked about neither -- see isStatementRefusal in importFailureMessages.ts.
export const IMPORT_SYSTEM_BUSY = 'IMPORT_006';
export const IMPORT_SESSION_HELD_FOR_REVIEW = 'IMPORT_016';

// Gate 2b PR 1 (docs/research/gate2/refusal-audit.md): refusals at upload that used to reach the
// user as the server's own words, with no next step or with words like "endpoint". EMPTY_FILE and
// WRONG_FILE_TYPE are statement refusals with their own codes; UPLOAD_MALWARE_DETECTED and
// RATE_LIMITED are shared with other uploads and endpoints, and only the import screens give them
// statement-specific copy.
export const EMPTY_FILE = 'IMPORT_021';
export const WRONG_FILE_TYPE = 'IMPORT_022';
export const UPLOAD_MALWARE_DETECTED = 'UPLOAD_001';
export const RATE_LIMITED = 'RATE_LIMITED';

/** People Part 16: the payment is already in another event; ask before moving it (send move: true). */
export const PEOPLE_EVENT_BILL_TAKEN = 'TXN_030';
/** People Part 16: only the user's own plain payments can go in an event. */
export const PEOPLE_EVENT_NOT_A_BILL = 'TXN_033';

// Sign-up refused because the MOBILE NUMBER has an account. The email typed beside it does not, so the
// number is what to sign in with.
export const AUTH_PHONE_ALREADY_REGISTERED = 'AUTH_011';
