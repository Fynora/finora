import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Pencil, Trash2, X, ChevronLeft, ChevronRight, HelpCircle, Loader2,
  Wallet, Receipt, Tag, PiggyBank, FilterX, Sparkles, ArrowLeftRight, Users, type LucideIcon,
} from 'lucide-react';
import transactionsHero from '../assets/hero/transactions-hero.webp';
import {
  transactionsApi, categoriesApi, accountsApi, budgetsApi, onboardingApi, dashboardApi, peopleApi,
  type TransactionFilters, type UpdateTransactionPayload, type TransactionExplanation, type CategoryScope,
} from '../api/endpoints';
import { AskOnceCard } from '../components/AskOnceCard';
import { useCategoryScopePrompt } from '../components/CategoryScopePrompt';
import { CategoryCombobox } from '../components/CategoryCombobox';
import { CategoryCreateEditPanel } from '../components/CategoryCreateEditPanel';
import { MerchantGroupReviewCard } from '../components/MerchantGroupReviewCard';
import { CounterpartyGroupReviewCard } from '../components/CounterpartyGroupReviewCard';
import { CounterpartyChange } from '../components/CounterpartyChange';
import PayeeJoin from '../components/people/PayeeJoin';
import { QuickSortCard } from '../components/QuickSortCard';
import { MerchantLogo } from '../components/MerchantLogo';
import { BankLogo } from '../components/BankLogo';
import type { Transaction } from '../types';
import { counterpartyLabel } from '../lib/counterpartyLabel';
import { rowTitle } from '../lib/rowTitle';
import { trackNavigation } from '../lib/trackNavigation';
import {
  NO_ANCHORS, asWholeListPage, pagingSignature, rememberAnchors, requestFor, type PageAnchors,
} from '../lib/ledgerPaging';
import { categoryIdByName, parseLedgerUrlFilters } from '../lib/ledgerUrlFilters';
import { fetchLedgerStatsRows, STATS_MAX_ROWS, STATS_PAGE_SIZE } from '../lib/ledgerStats';
import type { SeeAllState } from '../lib/payeePattern';
import { ConfirmDialog, Button, IconButton, Skeleton, FinoraCard, Badge, useDialogA11y } from '../design-system';
import { useDelayedLoading } from '../hooks/useDelayedLoading';
import { useMemoryReinforcement } from '../hooks/useMemoryReinforcement';
import { MemoryReinforcementToast } from '../components/MemoryReinforcementToast';
import { ICON_COMPONENTS, COLOR_HEX } from '../lib/categoryIcons';
import { formatForeignAmount } from '../lib/foreignAmount';
import { CARD_INSTALMENT_LABEL, CARD_INSTALMENT_NOTE } from '../lib/cardInstalment';
import { CountsAsSection } from '../components/inflow/CountsAsSection';
import { BillPickerModal } from '../components/people/BillPickerModal';
import { PeopleModal, qualifiesForPeople } from '../components/people/PeopleModal';
import { personPath } from '../components/people/WithPeopleCard';
import { FriendBillsNote } from '../components/people/FriendBillsNote';
import { latestTransactionDate, withSep } from '../utils/date';

// Money that left the account but was not spent: a transfer between the user's own accounts, an
// investment, a duplicate of another row, a row a newer statement replaced. The dashboard and
// reports leave these out (FlowClassifier, ReportRows); counting them in Total Spent showed ₹5,000
// above the dashboard's spend for the same month the moment a transfer was marked.
const NOT_SPENDING: ReadonlySet<string> = new Set(['TRANSFER', 'INVESTMENT_TRANSFER', 'DUPLICATE', 'SUPERSEDED']);
const isSpending = (t: Transaction) => t.type === 'EXPENSE' && !NOT_SPENDING.has(t.reconciliationStatus);

const PAGE_SIZE_OPTIONS = [10, 25, 50];

function fmt(n: number) {
  // Negative amounts (e.g. a month where spend exceeded income) must render as "-₹500",
  // not "₹-500" -- string concatenation put the currency symbol before the sign.
  return (n < 0 ? '-₹' : '₹') + Math.round(Math.abs(n)).toLocaleString('en-IN');
}

// The running balance the bank reported after a row (printed on the statement, or sent by a bank
// sync), shown to the paisa -- unlike fmt(), which rounds. It is the figure a user checks against
// their statement, so it has to read exactly as the bank gave it.
function fmtStatementBalance(n: number) {
  return (n < 0 ? '-₹' : '₹')
    + Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function KpiCardHeader({ label, icon: Icon, iconBg, iconColor }: { label: string; icon: LucideIcon; iconBg: string; iconColor: string }) {
  return (
    <div className="flex items-start justify-between mb-4">
      <p className="text-sm font-semibold text-muted">{label}</p>
      <div className={`w-10 h-10 rounded-xl ${iconBg} flex items-center justify-center flex-shrink-0`}>
        <Icon size={18} className={iconColor} />
      </div>
    </div>
  );
}

/**
 * Every KPI card in this row, through one component -- reported directly that the previous
 * version (two `MetricCard`s plus two hand-rolled `FinoraCard`s) rendered at visibly different
 * heights. Cause: a CSS Grid item stretches to the row's height by default, but a plain-content
 * `<div>` inside it (no `MetricCard` `className` prop existed to reach in and set one) only ever
 * sizes to its OWN content -- so a card with less content (no footer) stayed shorter than one with
 * more, inside an equally-tall but invisible grid cell. `h-full` + `flex flex-col justify-between`
 * here (and on `KpiEntrance`'s wrapper below) makes the VISIBLE bordered/shadowed card itself fill
 * that cell, with `footer` pinned to the bottom regardless of how tall the value/label above it is.
 */
function KpiCard({
  label, value, valueColor, icon, iconBg, iconColor, footer,
}: {
  label: string; value: string; valueColor?: string; icon: LucideIcon; iconBg: string; iconColor: string; footer: ReactNode;
}) {
  return (
    <FinoraCard className="h-full flex flex-col justify-between transition-[transform,box-shadow] duration-150 hover:-translate-y-0.5 hover:shadow-soft">
      <div>
        <KpiCardHeader label={label} icon={icon} iconBg={iconBg} iconColor={iconColor} />
        <p className={`font-display text-display-sm font-extrabold tracking-tight truncate ${valueColor ?? 'text-ink'}`}>{value}</p>
      </div>
      {footer}
    </FinoraCard>
  );
}

/** A real (not decorative-only) trend line: `values` are actual per-day totals from the same
 *  window the card's own big number summarizes (see the `dailySpend`/`dailyCount` comment where
 *  they're computed) -- never a fabricated "vs last month" shape. Renders nothing for fewer than
 *  two points; a single point has no line to draw. */
function Sparkline({ values, color }: { values: number[]; color: string }) {
  if (values.length < 2) return null;
  const width = 72;
  const height = 28;
  const max = Math.max(...values);
  const min = Math.min(...values, 0);
  const range = max - min || 1;
  const stepX = width / (values.length - 1);
  const points = values.map((v, i) => `${(i * stepX).toFixed(1)},${(height - ((v - min) / range) * height).toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} className="flex-shrink-0" aria-hidden="true">
      <polyline points={points} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Real per-category spend, tallest-first-in-data-order (not re-sorted here) -- the same
 *  `topCategoriesBySpend` slice the Top Category card's own percentage is computed from. */
function MiniBars({ values, color }: { values: number[]; color: string }) {
  if (values.length === 0) return null;
  const width = 72;
  const height = 28;
  const max = Math.max(...values);
  const gap = 3;
  const barWidth = (width - gap * (values.length - 1)) / values.length;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} className="flex-shrink-0" aria-hidden="true">
      {values.map((v, i) => {
        const barHeight = Math.max(2, (v / max) * height);
        return (
          <rect
            key={i}
            x={i * (barWidth + gap)}
            y={height - barHeight}
            width={barWidth}
            height={barHeight}
            rx={1.5}
            fill={color}
            opacity={0.35 + 0.65 * (v / max)}
          />
        );
      })}
    </svg>
  );
}

// Mount-fire fade/rise, staggered by index -- same convention Dashboard's own
// `.journey-reveal-item` already uses (see index.css), just expressed
// via framer-motion instead of a CSS keyframe class since this file already imports framer-motion
// for the button tap feedback below, and mixing both animation systems on one page for two
// halves of the same "polish this page" request isn't worth the inconsistency. Fires once on
// mount, not on scroll -- the KPI row sits above the fold, same reasoning journeyReveal
// already documented for its own always-visible-on-load content. `h-full` so the animated
// wrapper itself participates in the grid-stretch fix `KpiCard` documents above, rather than
// re-introducing the same uneven-height bug one layer further out.
function KpiEntrance({ index, reduceMotion, children }: { index: number; reduceMotion: boolean | null; children: ReactNode }) {
  if (reduceMotion) return <div className="h-full">{children}</div>;
  return (
    <motion.div
      className="h-full"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: index * 0.06, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </motion.div>
  );
}

/**
 * `t.reconciliationStatus` used to render straight into the Status column, unfiltered and
 * unexplained -- `OK`, the status of the overwhelming majority of ordinary transactions, has no
 * useful meaning to a person reading their ledger, but it looked exactly as prominent and
 * exactly as alarming as `DUPLICATE`. Reported directly: "what is this OK status?".
 *
 * `null` for `OK` on purpose -- the badge disappears rather than saying something with no
 * content, which is also what TransactionExplanationService.reconciliationExplanationFor already
 * does for the same status one layer down (`return null` for OK). Every other status gets a
 * short, human label and a tooltip that names it in one line; clicking it opens the same
 * "Why this category?" panel already wired to `explaining`, which fetches the FULL reasoning
 * (via transactionsApi.explanation -- see ExplanationModal's reconciliation section below) for
 * whichever specific transaction was clicked, rather than duplicating that copy here.
 */
function reconciliationBadge(status: Transaction['reconciliationStatus']): { label: string; hint: string; className: string } | null {
  switch (status) {
    case 'OK':
      return null;
    case 'DUPLICATE':
      return { label: 'Duplicate', hint: 'Matched as a repeat of another transaction', className: 'bg-danger-bg text-danger' };
    case 'TRANSFER':
      return { label: 'Transfer', hint: 'Matched as money moving between your own accounts', className: 'bg-primary/15 text-primary' };
    case 'REFUND':
      return { label: 'Refund', hint: 'Matched as a refund of an earlier purchase', className: 'bg-success-bg text-success' };
    case 'REVERSAL':
      return { label: 'Reversed', hint: 'Matched as a reversal of an earlier purchase', className: 'bg-warning-bg text-warning' };
    case 'INVESTMENT_TRANSFER':
      return { label: 'Investment', hint: 'Excluded from spend as an investment transfer', className: 'bg-primary/15 text-primary' };
    case 'SUPERSEDED':
      return { label: 'Replaced', hint: 'A newer upload of this statement period replaced it', className: 'bg-surface text-muted' };
  }
}

/**
 * The mockup's Status column (Needs Review / Categorized / Recurring / Reviewed) mapped onto real
 * fields already on `Transaction` -- nothing here is a new backend concept. `needsCategoryReview`
 * and `recurring` are independent booleans, both worth showing at once: a recurring subscription
 * that also needs a category review is real (see e.g. a confidence downgrade on an otherwise
 * well-established merchant), and a reader scanning the Needs Review rows shouldn't lose the
 * "this repeats every month" signal just because the row also needs review. Reviewed/Categorized
 * only fills in when NEITHER of those is true -- they're the "nothing else to say" fallback, not
 * one more option in a single priority chain.
 */
function statusBadges(t: Transaction): { label: string; tone: 'warning' | 'primary' | 'success' }[] {
  const badges: { label: string; tone: 'warning' | 'primary' | 'success' }[] = [];
  if (t.needsCategoryReview) badges.push({ label: 'Needs review', tone: 'warning' });
  if (t.recurring) badges.push({ label: 'Recurring', tone: 'primary' });
  if (badges.length === 0) {
    badges.push(t.categoryManuallySet ? { label: 'Reviewed', tone: 'primary' } : { label: 'Categorized', tone: 'success' });
  }
  return badges;
}

function splitDate(dateStr: string): { day: string; monthYear: string } {
  const d = new Date(dateStr + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return { day: dateStr, monthYear: '' };
  return {
    day: String(d.getDate()).padStart(2, '0'),
    monthYear: withSep(d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })),
  };
}

// Windowed page-number list (first, last, current ± 1, "…" for the gaps) -- a real "1 2 3 … 9 10"
// control rather than one button per page, which would be unusable once totalPages grows.
function pageNumbers(current: number, total: number): (number | '…')[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i);
  const keep = new Set<number>([0, total - 1, current - 1, current, current + 1]);
  const sorted = [...keep].filter((p) => p >= 0 && p < total).sort((a, b) => a - b);
  const result: (number | '…')[] = [];
  let prev = -1;
  for (const p of sorted) {
    if (prev !== -1 && p - prev > 1) result.push('…');
    result.push(p);
    prev = p;
  }
  return result;
}

// Small debounce hook so typing in the search box doesn't fire a query per keystroke —
// the debounced value becomes part of the query key, so TanStack Query only refetches
// once typing settles, and caches each distinct filter combination it's already seen.
function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

export default function Ledger() {
  // Shared across every motion.button/motion.div this page adds -- the same convention
  // Button/IconButton already follow (see their own doc comments): tap feedback everywhere,
  // gated off entirely rather than shrunk when the user has asked for reduced motion.
  const prefersReducedMotion = useReducedMotion();

  // Seeds the search box from the TopBar's global search ("/app/transactions?q=..."), so
  // pressing Enter up there actually lands here with the term already applied rather than
  // just navigating to an empty ledger.
  const [searchParams] = useSearchParams();
  // A link from Reports can also carry a date range and a category ("the transactions behind this
  // figure"). The dates seed the first request so it is the filtered one, not an unfiltered flash
  // followed by a second, and so does a category given by its id; one given by name waits for the
  // user's categories (see the effect below).
  const [filters, setFilters] = useState<TransactionFilters>(() => {
    const fromUrl = parseLedgerUrlFilters(searchParams);
    return { page: 0, size: 10, sortField: 'date', sortDir: 'desc', dateFrom: fromUrl.dateFrom, dateTo: fromUrl.dateTo,
      categoryId: fromUrl.categoryId, payeeOf: fromUrl.payeeOf, personOf: fromUrl.personOf };
  });
  // Quick sort's "See all" names its payee in the link's state (never the URL). A reload or a pasted
  // link has none, and the list is still that one payee's.
  const location = useLocation();
  const seeAll = location.state as Partial<SeeAllState> | null;
  const [showAllWaiting, setShowAllWaiting] = useState(false);
  const [keywordInput, setKeywordInput] = useState(() => searchParams.get('q') ?? '');
  const debouncedKeyword = useDebouncedValue(keywordInput, 300);
  const queryClient = useQueryClient();

  // Issue #1451: "Fynora will remember this" reinforcement copy, shown after a real category
  // correction. Lives here rather than inside EditTransactionModal because the modal unmounts
  // the instant it saves (onSaved closes it) -- a toast started inside it would vanish before
  // its own display timer could finish.
  const memoryReinforcement = useMemoryReinforcement();
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [explaining, setExplaining] = useState<Transaction | null>(null);
  // Plan 6, Track B. Old-vs-new detail behind a pendingBankCorrection badge.
  const [correcting, setCorrecting] = useState<Transaction | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Transaction | null>(null);
  // Phase 6. markingTransfer opens the paired-transaction picker; unmarkingId tracks an in-flight
  // unmark for its own row's loading state, same convention as deletingId above.
  const [markingTransfer, setMarkingTransfer] = useState<Transaction | null>(null);
  // Shared payments and loans: a row's money with people, then the bill picker it can open --
  // one window at a time, the people window closing before the picker opens.
  const [peopleFor, setPeopleFor] = useState<Transaction | null>(null);
  const [pickingShare, setPickingShare] = useState<{ mode: 'bill' | 'credit'; transaction: Transaction } | null>(null);
  const navigate = useNavigate();
  const [unmarkingId, setUnmarkingId] = useState<string | null>(null);

  // Getting-started checklist: "Review transactions" fires once, on a 1.5s dwell rather than on
  // mount itself, so a user who opens this page and immediately navigates away doesn't get
  // credited for a screen they never actually looked at.
  const checklistQ = useQuery({ queryKey: ['onboarding', 'checklist'], queryFn: onboardingApi.getChecklist });
  useEffect(() => {
    const item = checklistQ.data?.items.find((i) => i.key === 'REVIEW_TRANSACTIONS');
    if (!item || item.completed) return;
    const timer = setTimeout(() => {
      // Bug fix: this used to leave the ['onboarding'] cache untouched after a successful
      // completion, unlike every other checklist-affecting write (Import/Budgets/Goals) which
      // invalidates it. Dashboard's ChecklistWidget holds its own `useQuery` on the same key with
      // the default 30s staleTime, so without this it could keep showing "Review transactions" as
      // unchecked for up to 30s after it was actually completed here.
      onboardingApi.completeChecklistItem('REVIEW_TRANSACTIONS')
        .then(() => queryClient.invalidateQueries({ queryKey: ['onboarding'] }))
        .catch(() => {});
    }, 1500);
    return () => clearTimeout(timer);
  }, [checklistQ.data, queryClient]);

  // Ledger doesn't unmount between two TopBar searches fired while already on this page (same
  // route, just a new ?q=), so the useState initializer above only covers the first visit —
  // this covers every subsequent one.
  useEffect(() => {
    const q = searchParams.get('q');
    if (q !== null) setKeywordInput(q);
  }, [searchParams]);

  // Every other filter control already resets to page 0 on change (see the type/date filters
  // below) -- the search box was the one gap, since it goes through the debounce above rather
  // than a plain onChange. Without this, searching while on page 3 of the unfiltered list could
  // land on a now out-of-range page of the filtered one.
  useEffect(() => {
    setFilters((f) => (f.page === 0 ? f : { ...f, page: 0 }));
    // Only when the search term itself actually changes, not on every filters update (that would
    // fight with the other filters' own `page: 0` resets and the Previous/Next handlers below).
    // Safe to depend on debouncedKeyword alone: setFilters uses the functional-updater form
    // above, so it never needs `filters` itself in this array.
  }, [debouncedKeyword]);

  // An emptied box applies at once: waiting out the typing pause would send one request with the
  // old search still on (a wrong list after Clear or a See all).
  const activeFilters = { ...filters, keyword: keywordInput.trim() ? debouncedKeyword || undefined : undefined };
  const hasActiveFilters = !!(activeFilters.type || activeFilters.status || activeFilters.categoryId
    || activeFilters.international !== undefined
    || activeFilters.dateFrom || activeFilters.dateTo || activeFilters.keyword || activeFilters.payeeOf
    || activeFilters.personOf);

  // Moving to the next page continues from the last row on screen rather than counting rows from
  // the top -- see lib/ledgerPaging for why and how. `filters.page` stays the page the user is on;
  // only the request gains the row to continue from, and the answer is turned back into a page of
  // the whole list, so everything below still reads page/totalPages/totalElements as before.
  const [pageAnchors, setPageAnchors] = useState<PageAnchors>(NO_ANCHORS);

  const { data: categories, isError: categoriesFailed } = useQuery({ queryKey: ['categories'], queryFn: () => categoriesApi.list() });
  const categoriesById = useMemo(() => new Map((categories ?? []).map((c) => [c.id, c])), [categories]);

  // Applies the date range and category a link carries (see the filters state above). Ledger does
  // not unmount between two such links, so this runs for every new one, not only the first visit.
  // `appliedUrlSignature` is what stops it re-running when `categories` refetches: without it a
  // category the user has since changed with a chip would be put back.
  const urlFilters = useMemo(() => parseLedgerUrlFilters(searchParams), [searchParams]);
  const urlSignature = JSON.stringify(urlFilters);
  const [appliedUrlSignature, setAppliedUrlSignature] = useState('');
  // A link's category is a NAME and the list filters on its id, so until the categories have loaded
  // (and been applied) the list request would be the month without its category: a wrong list
  // flashing before the right one. The list waits instead, and the table shows its loading state.
  const waitingForUrlCategory = !!(urlFilters.categoryName || urlFilters.categoryId) && appliedUrlSignature !== urlSignature;
  useEffect(() => {
    if (urlSignature === '{}' || appliedUrlSignature === urlSignature) return;
    // Waits for the categories, unless they cannot be had: the dates still apply then, and the
    // list is the month without a category rather than a table that never loads.
    if (urlFilters.categoryName && !categories && !categoriesFailed) return;
    setAppliedUrlSignature(urlSignature);
    setFilters((f) => ({
      ...f,
      dateFrom: urlFilters.dateFrom ?? f.dateFrom,
      dateTo: urlFilters.dateTo ?? f.dateTo,
      // No matching category (a report's catch-all "Uncategorized") means no category filter.
      categoryId: urlFilters.categoryId ?? (urlFilters.categoryName ? categoryIdByName(categories, urlFilters.categoryName) : f.categoryId),
      page: 0,
    }));
  }, [urlFilters, urlSignature, appliedUrlSignature, categories, categoriesFailed]);

  // Quick sort's See all promises exactly one payee's N payments. Quick sort sits on this page too,
  // so it can be clicked with a search typed or filters set, which would narrow the list below N:
  // every arrival starts from that payee alone. Keyed on the navigation, not the URL, so the same
  // link clicked again after "Show everyone's payments" applies again. The person page's "Show all
  // payments" arrives the same way.
  const [appliedSeeAll, setAppliedSeeAll] = useState<string | null>(null);
  useEffect(() => {
    if (appliedSeeAll === location.key) return;
    if (!(urlFilters.payeeOf || urlFilters.personOf)) {
      // A link to the list that names no one (a top-bar search, the sidebar, Back): everyone again.
      setFilters((f) => (f.payeeOf || f.personOf ? { ...f, payeeOf: undefined, personOf: undefined, page: 0 } : f));
      setAppliedSeeAll(location.key);
      return;
    }
    setAppliedSeeAll(location.key);
    setKeywordInput('');
    setFilters((f) => ({ page: 0, size: f.size, sortField: f.sortField, sortDir: f.sortDir,
      payeeOf: urlFilters.payeeOf, personOf: urlFilters.personOf }));
  }, [urlFilters.payeeOf, urlFilters.personOf, location.key, appliedSeeAll]);

  const listRequest = requestFor(activeFilters, pageAnchors);
  const { data: listData, isLoading: listPending, isFetching, isPlaceholderData } = useQuery({
    queryKey: ['transactions', listRequest],
    queryFn: () => transactionsApi.search(listRequest)
      .then((response) => asWholeListPage(response, listRequest.page ?? 0, listRequest.after !== undefined)),
    placeholderData: keepPreviousData, // keep showing the old page while the new one loads, no flash-to-empty
    enabled: !waitingForUrlCategory,
  });
  // The link's name can be from before a rename, or one taken back since (Back keeps it, and so does a
  // reload), so this asks what the payment's person is called now. Until that answers, or if it fails
  // (a payee that is not one person), the link's name stands.
  const linkedPayee = typeof seeAll?.payee === 'string' ? seeAll.payee.trim() : '';
  const payeeOf = activeFilters.payeeOf ?? activeFilters.personOf;
  const { data: payeePerson } = useQuery({
    queryKey: ['people', 'of-payment', payeeOf],
    queryFn: () => peopleApi.personOf(payeeOf ?? ''),
    enabled: !!payeeOf && !!linkedPayee,
    staleTime: 0,
    retry: false,
  });
  const payeeName = linkedPayee && (payeePerson?.label || linkedPayee);
  const direction = activeFilters.personOf ? 'with' : seeAll?.incoming ? 'from' : 'to';
  const payeeHeading = payeeName ? `Payments ${direction} ${payeeName}`
    : activeFilters.personOf ? "One person's payments" : "One payee's payments";
  // A held query is not "loading" to react-query, and it can still hand back a cached page for the
  // filters as they are before the category lands (an earlier visit's, say) -- the very list this
  // wait exists to keep off the screen. So while waiting there is no page, and the table is loading.
  const page = waitingForUrlCategory ? undefined : listData;
  const isLoading = listPending || waitingForUrlCategory;
  const listSignature = pagingSignature(activeFilters);
  useEffect(() => {
    // Not from placeholder data: that is the previous request's page, shown while this one loads,
    // and may belong to a different search.
    if (page && !isPlaceholderData) setPageAnchors((known) => rememberAnchors(known, listSignature, page));
  }, [page, isPlaceholderData, listSignature]);
  const txns = page?.content ?? [];
  const showTableSkeleton = useDelayedLoading(isLoading);

  // Powers the category chips below -- every OTHER active filter applies (search, type, status,
  // dates) but never `categoryId`, so a chip's own count always answers "how many rows would show
  // if I clicked this," including for the currently-selected one. Every matching row is read (see
  // lib/ledgerStats), since no aggregation endpoint exists on the backend today.
  const statsFilters: TransactionFilters = {
    type: activeFilters.type,
    status: activeFilters.status,
    international: activeFilters.international,
    dateFrom: activeFilters.dateFrom,
    dateTo: activeFilters.dateTo,
    keyword: activeFilters.keyword,
    payeeOf: activeFilters.payeeOf,
    personOf: activeFilters.personOf,
    page: 0,
    size: STATS_PAGE_SIZE,
    sortField: 'date',
    sortDir: 'desc',
  };
  const { data: statsPage } = useQuery({
    queryKey: ['transactions-stats', statsFilters],
    queryFn: () => fetchLedgerStatsRows(statsFilters, transactionsApi.search),
    placeholderData: keepPreviousData,
  });
  // The KPI cards describe the rows the list shows, so they also carry the selected category, and
  // the server narrows them: a category's rows can be far older than the newest rows of the range.
  // With no category this is the same request as the chips', answered once from the same cache.
  const kpiFilters: TransactionFilters = filters.categoryId ? { ...statsFilters, categoryId: filters.categoryId } : statsFilters;
  const { data: kpiPage, isLoading: kpiLoading, isError: kpiError, isPlaceholderData: kpiIsPlaceholder } = useQuery({
    queryKey: ['transactions-stats', kpiFilters],
    queryFn: () => fetchLedgerStatsRows(kpiFilters, transactionsApi.search),
    placeholderData: keepPreviousData,
  });
  // A failed request is not "nothing spent": the cards say they could not load instead of ₹0.
  const kpiFailed = kpiError && !kpiPage;
  const transactionCount = kpiPage?.totalElements ?? 0;

  const { data: accounts } = useQuery({ queryKey: ['accounts'], queryFn: () => accountsApi.list() });
  const accountsById = useMemo(() => new Map((accounts ?? []).map((a) => [a.id, a])), [accounts]);

  const { data: budgets, isLoading: budgetsLoading } = useQuery({ queryKey: ['budgets'], queryFn: () => budgetsApi.list() });
  // This Month is the month's spending as the dashboard counts it. It used to be the spending in
  // budgeted categories only, so a user without a budget read "₹0 · 0% of budget" in a month they
  // had spent in.
  const { data: monthSummary } = useQuery({ queryKey: ['dashboard-summary'], queryFn: () => dashboardApi.summary() });
  const monthSpend = monthSummary?.reportingMonthIsCurrent ? monthSummary.monthlyExpense ?? 0 : 0;
  const hasBudgets = (budgets ?? []).length > 0;
  const budgetSpend = (budgets ?? []).reduce((s, b) => s + b.spentThisMonth, 0);
  const budgetLimit = (budgets ?? []).reduce((s, b) => s + b.monthlyLimit, 0);
  // Bug fix: the bar's width must stay capped at 100% (nothing to gain from a fill wider than
  // its own track), but the TEXT next to it was reusing that same capped value -- so combined
  // spend past 100% of budget displayed "100% of budget" forever, with no color change here to
  // even hint anything was over (unlike Dashboard's Budget Progress widget, which at least turns
  // red). rawBudgetPct is the real, uncapped figure for the label; budgetPct (the bar's width)
  // stays capped.
  const rawBudgetPct = budgetLimit > 0 ? Math.round((budgetSpend / budgetLimit) * 100) : 0;
  const budgetPct = Math.min(100, rawBudgetPct);

  // Money with people, as Reports count it (ReportRows): a lent or paid-back payment is not spending,
  // and a bill others paid shares of is spending only for the user's part. Without it this card kept
  // counting a payment This Month had already left out. An older server has no such call: the rows
  // are then added up as they are.
  const { data: peopleAdjust } = useQuery({
    queryKey: ['people', 'spending-adjustments'], queryFn: () => peopleApi.spendingAdjustments(), retry: false,
  });

  const { totalSpend, topCategory, topCategoriesBySpend, dailySpend, dailyCount } = useMemo(() => {
    const totals = new Map<string, { id: string; name: string; spend: number }>();
    const byDate = new Map<string, { spend: number; count: number }>();
    const notSpending = new Set(peopleAdjust?.notSpending ?? []);
    const shared = peopleAdjust?.sharedByBill ?? {};
    const spentOf = (t: Transaction) =>
      !isSpending(t) || notSpending.has(t.id) ? 0 : Math.max(0, t.amount - (shared[t.id] ?? 0));
    let spend = 0;
    for (const t of kpiPage?.content ?? []) {
      const cur = totals.get(t.categoryId) ?? { id: t.categoryId, name: t.categoryName, spend: 0 };
      const counted = spentOf(t);
      cur.spend += counted;
      spend += counted;
      totals.set(t.categoryId, cur);

      // Real daily buckets from the same already-fetched window -- powers the KPI cards' small
      // trend sparklines below. Not a "vs last month" percentage (see the KPI row's own comment
      // for why that's deliberately not computed): this is an actual day-by-day shape of the
      // SAME data the cards' big numbers already summarize, not a separate claim about the past.
      const dayCur = byDate.get(t.date) ?? { spend: 0, count: 0 };
      dayCur.count += 1;
      dayCur.spend += counted;
      byDate.set(t.date, dayCur);
    }
    const bySpend = [...totals.values()].sort((a, b) => b.spend - a.spend);
    const top = bySpend[0] ?? null;
    // Ascending by date (oldest -> newest, left -> right) over the last 14 distinct days actually
    // present in this window -- not a fixed calendar range, since the filtered window itself may
    // be shorter or sparser than that.
    const orderedDates = [...byDate.keys()].sort().slice(-14);
    return {
      totalSpend: spend,
      topCategory: top && top.spend > 0 ? top : null,
      topCategoriesBySpend: bySpend.filter((c) => c.spend > 0).slice(0, 5),
      dailySpend: orderedDates.map((d) => byDate.get(d)!.spend),
      dailyCount: orderedDates.map((d) => byDate.get(d)!.count),
    };
  }, [kpiPage, peopleAdjust]);

  const categoryChips = useMemo(() => {
    const totals = new Map<string, { id: string; name: string; count: number }>();
    for (const t of statsPage?.content ?? []) {
      const cur = totals.get(t.categoryId) ?? { id: t.categoryId, name: t.categoryName, count: 0 };
      cur.count += 1;
      totals.set(t.categoryId, cur);
    }
    // The currently-selected chip must always be present, even at zero count in this window --
    // otherwise narrowing another filter (date, search, ...) after selecting a category can make
    // its chip vanish entirely while `filters.categoryId` is still silently applied, leaving
    // NEITHER "All" nor any chip highlighted with no indication a category filter is still active.
    if (filters.categoryId && !totals.has(filters.categoryId)) {
      const cat = categoriesById.get(filters.categoryId);
      totals.set(filters.categoryId, { id: filters.categoryId, name: cat?.name ?? 'Selected category', count: 0 });
    }
    return [...totals.values()].sort((a, b) => b.count - a.count);
  }, [statsPage, filters.categoryId, categoriesById]);

  // The All chip keeps the every-category count, like the other chips.
  const allCategoriesCount = statsPage?.totalElements ?? 0;

  // Deleting a transaction can shrink the total below the page currently being viewed (e.g. the
  // only row left on the last page) -- without this, that page would just render empty with no
  // way back except manually clicking Previous. Keyed off the server's own totalPages/page in the
  // response, not local `filters.page`, so this only fires once the backend has actually confirmed
  // the current page no longer exists.
  useEffect(() => {
    if (page && page.totalPages > 0 && page.page > 0 && page.page >= page.totalPages) {
      setFilters((f) => ({ ...f, page: page.totalPages - 1 }));
    }
  }, [page]);

  // Editing/deleting a transaction can shift its own category totals, its account's balance,
  // budget progress, goals funded from it, and any AI insight built from spend patterns — same
  // cascading-refresh set Import.tsx already invalidates after a CSV confirm.
  function invalidateEverything() {
    // 'report'/'report-months' feed the Dashboard's Cash Flow Overview chart -- easy to miss
    // since Ledger doesn't render that chart itself, but an edit/delete here changes exactly
    // the per-month totals that chart is built from. 'transactions-stats' is this page's own
    // KPI/chip aggregation query (above) -- an edit/delete changes exactly what it's built from.
    ['transactions', 'transactions-stats', 'dashboard-summary', 'accounts', 'recent-transactions', 'budgets', 'goals', 'insights', 'report-months', 'report']
      .forEach((key) => { void queryClient.invalidateQueries({ queryKey: [key] }); });
  }

  async function handleDelete(t: Transaction) {
    setDeletingId(t.id);
    setError(null);
    try {
      await transactionsApi.remove(t.id);
      invalidateEverything();
    } catch (e: any) {
      setError(e.response?.data?.message ?? "We couldn't delete this transaction. Please try again.");
    } finally {
      setDeletingId(null);
    }
  }

  async function handleUnmarkTransfer(t: Transaction) {
    setUnmarkingId(t.id);
    setError(null);
    try {
      await transactionsApi.unmarkTransfer(t.id);
      invalidateEverything();
    } catch (e: any) {
      setError(e.response?.data?.message ?? "We couldn't unmark this transfer. Please try again.");
    } finally {
      setUnmarkingId(null);
    }
  }

  /** The person or payee goes from the address too: left there, a reload or Back from someone's page
   *  brought them back. Only the query goes: the page stays open, so no destination is reported. */
  function leavePayeeAddress() {
    if (urlFilters.payeeOf || urlFilters.personOf) void navigate({ search: '' });
  }

  function clearFilters() {
    leavePayeeAddress();
    setKeywordInput('');
    setFilters((f) => ({ page: 0, size: f.size, sortField: f.sortField, sortDir: f.sortDir }));
  }

  const showEveryone = (
    <button
      type="button"
      onClick={() => {
        setFilters((f) => ({ ...f, payeeOf: undefined, personOf: undefined, page: 0 }));
        leavePayeeAddress();
      }}
      className="text-sm text-primary underline"
    >
      Show everyone&apos;s payments
    </button>
  );

  return (
    <div className="space-y-5">
      {/* Page header -- eyebrow + headline, plus the hero illustration (a real asset now:
          graphite/cream, matching the brand palette this redesign series settled on -- not the
          reference mockup's purple). Hidden below `lg` rather than shrunk further, since at
          narrower widths it would compete with the KPI row for the same horizontal space. */}
      <div className="flex items-start justify-between gap-6">
        <div className="max-w-md">
          <p className="text-2xs font-semibold uppercase tracking-widest text-muted mb-1">Transactions</p>
          {filters.personOf ? (
            // Arrived from a person's page, so the page says whose payments these are.
            <>
              <h1 className="text-2xl md:text-3xl font-bold text-ink font-display break-words">{payeeHeading}</h1>
              {showEveryone}
            </>
          ) : (
            <>
              <h1 className="text-2xl md:text-3xl font-bold text-ink font-display">
                Every transaction <span className="text-primary">tells a story</span>
              </h1>
              <p className="text-sm text-muted mt-1">Search, categorize, and understand your spending better.</p>
            </>
          )}
        </div>
        <div className={filters.personOf ? 'hidden' : 'hidden lg:flex items-center gap-3 flex-shrink-0'}>
          <img src={transactionsHero} alt="" className="w-72 xl:w-80 h-auto flex-shrink-0" />
          <div className="bg-card border border-border rounded-xl2 shadow-card px-4 py-3 flex items-start gap-2 w-40 flex-shrink-0">
            <Sparkles size={15} className="text-primary flex-shrink-0 mt-0.5" />
            <p className="text-xs text-ink leading-snug">
              <span className="font-semibold">Track today.</span><br />A brighter tomorrow.
              <span className="block text-muted mt-1">— Fynora</span>
            </p>
          </div>
        </div>
      </div>

      {/* KPI row. Total Spent/Top Category are computed client-side over `statsFilters`'
          bounded fetch (see its own comment), narrowed to the selected category if there is one;
          Transactions is the exact server-reported count for the rows the list shows. This Month reuses the same budgetsApi aggregation Budgets.tsx already
          shows, since a budget is inherently a calendar-month concept independent of whatever
          date range is filtered here. Deliberately no "vs last month" deltas -- see PR description.
          Gated on BOTH queries' first-load state -- gating on statsLoading alone let This Month
          render `budgets ?? []` (i.e. ₹0 / 0% of budget) as if that were a real answer whenever
          /budgets happened to resolve slower than /transactions. Also held while a linked
          category waits for the categories, like the list: until then the cards would be the
          whole range's totals, not the category's. */}
      {/* Part 16 PR 3: a category over a whole month (as Reports opens it) can count friends' bills this list has
          no payment for; say so rather than let the totals silently disagree. */}
      {!waitingForUrlCategory && <FriendBillsNote categoryId={filters.categoryId} from={filters.dateFrom} to={filters.dateTo} />}
      {(kpiLoading && !kpiPage) || (budgetsLoading && !budgets) || waitingForUrlCategory
        || (!!filters.categoryId && kpiIsPlaceholder) ? (
        <Skeleton.Region label="Loading transaction summary" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => <Skeleton.Card key={i} />)}
        </Skeleton.Region>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <KpiEntrance index={0} reduceMotion={prefersReducedMotion}>
            <KpiCard
              label={hasActiveFilters ? 'Total Spent (filtered)' : 'Total Spent'}
              value={kpiFailed ? '—' : fmt(totalSpend)}
              icon={Wallet}
              iconBg="bg-accent-green-bg"
              iconColor="text-accent-green"
              footer={
                <div className="flex items-end justify-between mt-2">
                  <span className="text-xs text-muted">
                    {kpiFailed ? "Couldn't load"
                      : kpiPage && !kpiPage.complete ? `Newest ${STATS_MAX_ROWS.toLocaleString('en-IN')} of ${kpiPage.totalElements.toLocaleString('en-IN')}`
                      : dailySpend.length >= 2 ? 'Recent daily spend' : ' '}
                  </span>
                  <Sparkline values={dailySpend} color="var(--color-accent-green)" />
                </div>
              }
            />
          </KpiEntrance>
          <KpiEntrance index={1} reduceMotion={prefersReducedMotion}>
            <KpiCard
              label="Transactions"
              value={kpiFailed ? '—' : transactionCount.toLocaleString('en-IN')}
              icon={Receipt}
              iconBg="bg-accent-orange-bg"
              iconColor="text-accent-orange"
              footer={
                <div className="flex items-end justify-between mt-2">
                  <span className="text-xs text-muted">{dailyCount.length >= 2 ? 'Recent daily count' : ' '}</span>
                  <Sparkline values={dailyCount} color="var(--color-accent-orange)" />
                </div>
              }
            />
          </KpiEntrance>
          <KpiEntrance index={2} reduceMotion={prefersReducedMotion}>
            <KpiCard
              label="Top Category"
              value={topCategory ? topCategory.name : '—'}
              icon={Tag}
              iconBg="bg-accent-purple-bg"
              iconColor="text-accent-purple"
              footer={
                <div className="flex items-end justify-between mt-2">
                  <span className="text-xs text-muted">
                    {topCategory ? `${fmt(topCategory.spend)} (${totalSpend > 0 ? Math.round((topCategory.spend / totalSpend) * 100) : 0}%)` : ' '}
                  </span>
                  <MiniBars values={topCategoriesBySpend.map((c) => c.spend)} color="var(--color-accent-purple)" />
                </div>
              }
            />
          </KpiEntrance>
          <KpiEntrance index={3} reduceMotion={prefersReducedMotion}>
            <KpiCard
              // Never narrowed by the list: under a person's name it read as the month with them.
              label={filters.personOf ? 'This Month (everyone)' : 'This Month'}
              value={fmt(monthSpend)}
              icon={PiggyBank}
              iconBg="bg-accent-blue-bg"
              iconColor="text-accent-blue"
              footer={
                hasBudgets ? (
                  <div className="mt-2">
                    <div className="h-1.5 bg-black/10 rounded-full overflow-hidden mb-1">
                      <div className="h-full bg-primary" style={{ width: `${budgetPct}%` }} />
                    </div>
                    <p className="text-xs text-muted">{rawBudgetPct}% of budget</p>
                  </div>
                ) : (
                  <button type="button" onClick={() => { trackNavigation('budgets', 'contextual'); void navigate('/app/budgets'); }}
                    className="mt-2 text-xs text-muted underline hover:text-ink">
                    No budget set
                  </button>
                )
              }
            />
          </KpiEntrance>
        </div>
      )}

      {/* Quick sort first: a few payee questions, biggest money first. The full per-row review
          lists stay one click away, so nothing waiting becomes unreachable. Not on a person's payments:
          they are questions about other people, above the list that was asked for. */}
      {!filters.personOf && (
        <>
          <QuickSortCard />
          <div>
            <button
              type="button"
              className="text-sm text-muted underline"
              aria-expanded={showAllWaiting}
              onClick={() => setShowAllWaiting((v) => !v)}
            >
              {showAllWaiting ? 'Hide waiting payments' : 'See all waiting payments'}
            </button>
          </div>
          {showAllWaiting && (
            <>
              <MerchantGroupReviewCard />
              <CounterpartyGroupReviewCard />
              <AskOnceCard />
            </>
          )}
        </>
      )}

      {error && <p className="text-danger text-sm">{error}</p>}

      {/* Filters */}
      <FinoraCard padding="sm" className="space-y-4">
        <div className="grid grid-cols-2 md:grid-cols-7 gap-2">
          <input
            placeholder="Search description, merchant, category, bank, account, branch, IFSC…"
            value={keywordInput}
            onChange={(e) => setKeywordInput(e.target.value)}
            className="col-span-2 md:col-span-2 bg-card text-ink border border-border rounded-lg px-3 py-2 text-sm"
          />
          <select
            value={filters.type ?? ''}
            className="bg-card text-ink border border-border rounded-lg px-3 py-2 text-sm"
            onChange={(e) => setFilters((f) => ({ ...f, type: e.target.value || undefined, page: 0 }))}
          >
            <option value="">All Types</option>
            <option value="INCOME">Income</option>
            <option value="EXPENSE">Expense</option>
          </select>
          {/* Reported directly ("I need filter here") right alongside the confusion over the Status
              column itself -- reconciliationBadge/statusInfo (above in this file) are what makes
              each of these values mean something on the row; this is the same vocabulary, as a
              filter. */}
          <select
            value={filters.status ?? ''}
            className="bg-card text-ink border border-border rounded-lg px-3 py-2 text-sm"
            onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value || undefined, page: 0 }))}
          >
            <option value="">All Statuses</option>
            <option value="OK">Ordinary</option>
            <option value="DUPLICATE">Duplicate</option>
            <option value="TRANSFER">Transfer</option>
            <option value="REFUND">Refund</option>
            <option value="REVERSAL">Reversed</option>
            <option value="INVESTMENT_TRANSFER">Investment</option>
            <option value="SUPERSEDED">Replaced</option>
          </select>
          {/* The statement's own domestic/international split -- see Transaction.international. */}
          <select
            value={filters.international === undefined ? '' : String(filters.international)}
            aria-label="Domestic or international"
            className="bg-card text-ink border border-border rounded-lg px-3 py-2 text-sm"
            onChange={(e) => setFilters((f) => ({
              ...f,
              international: e.target.value === '' ? undefined : e.target.value === 'true',
              page: 0,
            }))}
          >
            <option value="">Domestic &amp; International</option>
            <option value="true">International</option>
            <option value="false">Domestic</option>
          </select>
          <input
            type="date"
            value={filters.dateFrom ?? ''}
            aria-label="From date"
            className="bg-card text-ink border border-border rounded-lg px-3 py-2 text-sm"
            onChange={(e) => setFilters((f) => ({ ...f, dateFrom: e.target.value || undefined, page: 0 }))}
          />
          <div className="flex gap-2">
            <input
              type="date"
              value={filters.dateTo ?? ''}
              aria-label="To date"
              className="flex-1 min-w-0 bg-card text-ink border border-border rounded-lg px-3 py-2 text-sm"
              onChange={(e) => setFilters((f) => ({ ...f, dateTo: e.target.value || undefined, page: 0 }))}
            />
            <motion.button
              type="button"
              whileTap={prefersReducedMotion ? undefined : { scale: 0.92 }}
              onClick={clearFilters}
              disabled={!hasActiveFilters}
              title="Clear all filters"
              className="flex-shrink-0 flex items-center gap-1.5 border border-border rounded-lg px-3 py-2 text-sm text-muted hover:text-ink hover:bg-bg disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <FilterX size={14} /> Clear
            </motion.button>
          </div>
        </div>

        {filters.payeeOf && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium text-ink">{payeeHeading}</span>
            {showEveryone}
          </div>
        )}

        {/* The dashboard's figure for a category has its refunds taken off and leaves duplicates and
            transfers out; this list shows every row. Said only while the list is still that one. */}
        {urlFilters.categoryId && filters.categoryId === urlFilters.categoryId
          && filters.dateFrom === urlFilters.dateFrom && filters.dateTo === urlFilters.dateTo && (
          <p className="text-xs text-muted">Refunds are listed as their own rows. Duplicates and transfers aren't in the total.</p>
        )}

        {/* Category chips -- built from the user's own real categories (icon/color already wired
            into ICON_COMPONENTS/COLOR_HEX below), each count from `categoryChips` above. Only
            rendered once there's something to show; an all-empty ledger has nothing to chip. */}
        {categoryChips.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1 -mx-1 px-1">
            <motion.button
              type="button"
              whileTap={prefersReducedMotion ? undefined : { scale: 0.94 }}
              onClick={() => setFilters((f) => ({ ...f, categoryId: undefined, page: 0 }))}
              className={`flex-shrink-0 flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium border transition-colors ${
                !filters.categoryId ? 'bg-primary text-on-primary border-primary' : 'bg-card text-ink border-border hover:bg-bg'
              }`}
            >
              All <span className="opacity-70">{allCategoriesCount}</span>
            </motion.button>
            {categoryChips.map((c) => {
              const cat = categoriesById.get(c.id);
              const Icon = ICON_COMPONENTS[cat?.icon ?? 'tag'] ?? Tag;
              const active = filters.categoryId === c.id;
              return (
                <motion.button
                  key={c.id}
                  type="button"
                  whileTap={prefersReducedMotion ? undefined : { scale: 0.94 }}
                  onClick={() => setFilters((f) => ({ ...f, categoryId: active ? undefined : c.id, page: 0 }))}
                  className={`flex-shrink-0 flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium border transition-colors ${
                    active ? 'bg-primary text-on-primary border-primary' : 'bg-card text-ink border-border hover:bg-bg'
                  }`}
                >
                  <Icon size={13} style={!active ? { color: COLOR_HEX[cat?.color ?? 'gray'] } : undefined} />
                  {c.name} <span className="opacity-70">{c.count}</span>
                </motion.button>
              );
            })}
          </div>
        )}
      </FinoraCard>

      <div className="bg-card rounded-xl2 border border-border shadow-card overflow-x-auto relative">
        {isFetching && !isLoading && (
          <div className="absolute top-2 right-3 text-2xs uppercase text-primary flex items-center gap-1">
            <Loader2 size={11} className="animate-spin" aria-hidden="true" /> Refreshing…
          </div>
        )}
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-2xs uppercase text-muted border-b border-border">
              <th className="p-3">Date</th>
              <th className="p-3">Description</th>
              <th className="p-3">Category</th>
              <th className="p-3">Account</th>
              <th className="p-3 text-right">Amount</th>
              <th className="p-3">Status</th>
              <th className="p-3"></th>
            </tr>
          </thead>
          <tbody role={isLoading ? 'status' : undefined} aria-busy={isLoading || undefined} aria-live={isLoading ? 'polite' : undefined}>
            {isLoading ? (
              // Bug fix: the sr-only announcement must not wait out the same flash-prevention
              // window the visual skeleton does -- that window exists to avoid a sighted-user
              // flicker, which doesn't apply to a screen-reader announcement. This row was
              // wrongly nested inside the showTableSkeleton gate, leaving the live region with
              // zero children (nothing to announce) for the whole delay window.
              <>
                <tr className="sr-only"><td colSpan={7}>Loading transactions</td></tr>
                {showTableSkeleton && [0, 1, 2, 3, 4].map((i) => (
                  <tr key={i} className="border-b border-dashed border-border" aria-hidden="true">
                    <td colSpan={7} className="p-2">
                      <div className="flex items-center gap-4">
                        <Skeleton.Text width="w-16" />
                        <div className="flex items-center gap-2 flex-1">
                          <Skeleton.Circle size={22} />
                          <Skeleton.Text width="w-48" />
                        </div>
                        <Skeleton.Text width="w-16" />
                        <Skeleton.Text width="w-16" />
                        <Skeleton.Text width="w-14" />
                        <Skeleton.Text width="w-16" />
                      </div>
                    </td>
                  </tr>
                ))}
              </>
            ) : txns.length === 0 ? (
              <tr><td colSpan={7} className="p-4 text-center text-muted italic">No transactions match these filters.</td></tr>
            ) : (
              txns.map((t) => {
                const { day, monthYear } = splitDate(t.date);
                const account = accountsById.get(t.accountId);
                const badges = statusBadges(t);
                const badge = reconciliationBadge(t.reconciliationStatus);
                return (
                  <tr key={t.id} className="border-b border-dashed border-border align-top">
                    <td className="p-3 whitespace-nowrap">
                      <p className="text-ink font-semibold leading-tight">{day}</p>
                      <p className="text-2xs text-muted leading-tight">{monthYear}</p>
                    </td>
                    <td className="p-3">
                      {/* These lines wrap rather than truncate. In a table a cell that may not wrap
                          is as wide as its longest line, so one long narration stretched the column
                          to thousands of pixels and pushed Amount and Status out of view. `anywhere`
                          also breaks a narration with no spaces in it; min-w-56 stops that from
                          squeezing the column to a sliver when the table is short of room. */}
                      <div className="flex items-start gap-2 min-w-56">
                        <MerchantLogo merchant={t.merchant} domain={t.logoDomain} size={28} />
                        <div className="min-w-0">
                          <p className="text-ink font-medium [overflow-wrap:anywhere]">{rowTitle(t)}</p>
                          <p className="text-muted text-xs [overflow-wrap:anywhere]">
                            {t.description && t.description !== t.merchant ? t.description : null}
                          </p>
                          {t.referenceNumber && (
                            <p className="text-muted text-2xs [overflow-wrap:anywhere]" title="Reference number from your bank">
                              Ref {t.referenceNumber}
                            </p>
                          )}
                          <div className="flex flex-wrap items-center gap-1 mt-0.5">
                            {/* WHO, next to the narration it was derived from -- deliberately not
                                in the category cell, because "who" and "what for" are different
                                questions and putting the answer to one beside the answer to the
                                other is how they get conflated. Muted, not accented: this is
                                context, not a call to act. Nothing renders when unknown. */}
                            {(() => {
                              const cp = counterpartyLabel(t.counterpartyType, t.type, t.relationship);
                              return cp ? (
                                <span
                                  className="text-2xs uppercase bg-surface text-muted px-1.5 py-0.5 rounded"
                                  title={cp.full}
                                >
                                  {cp.short}
                                </span>
                              ) : null;
                            })()}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="p-3 text-muted">
                      <div className="min-w-24">
                        <span className="[overflow-wrap:anywhere]">{t.categoryName}</span>
                        <span
                          className={`text-2xs uppercase ml-1.5 px-1 py-0.5 rounded ${t.categoryManuallySet ? 'bg-primary/15 text-primary' : 'bg-surface text-muted'}`}
                          title={t.categoryManuallySet ? 'You set this category' : 'Automatically assigned by Fynora'}
                        >
                          {t.categoryManuallySet ? 'Manual' : 'Auto'}
                        </span>
                        <motion.button
                          type="button"
                          whileTap={prefersReducedMotion ? undefined : { scale: 0.85 }}
                          title="Why this category?"
                          onClick={() => setExplaining(t)}
                          className="inline-flex items-center justify-center w-4 h-4 ml-1 text-muted hover:text-ink align-middle"
                        >
                          <HelpCircle size={12} />
                        </motion.button>
                      </div>
                    </td>
                    <td className="p-3">
                      {account ? (
                        <div className="flex items-center gap-2 min-w-36">
                          <BankLogo bank={account.bank} size={20} />
                          <div className="min-w-0">
                            {/* The account's own name ("HDFC Savings"): the bank's short name alone read
                                "Bank" for every account with no bank set, and could not tell two
                                accounts at one bank apart. */}
                            <p className="text-ink text-xs font-medium [overflow-wrap:anywhere]">{account.name || account.bank.shortName}</p>
                            {/* accountNumberMasked is already the safe form to show outright --
                                CsvParser.maskAccountNumber produces "••••" + only the last 4 real
                                digits (fewer if the source number itself was shorter); there's no
                                further-unmasked value a reveal toggle would ever uncover here, so
                                hiding it behind one more click (MaskedAccountNumber's generic
                                "•••• ••••" placeholder) added a step without adding any privacy. */}
                            {account.accountNumberMasked && (
                              <p className="text-muted text-2xs [overflow-wrap:anywhere]">{account.accountNumberMasked}</p>
                            )}
                          </div>
                        </div>
                      ) : (
                        <span className="text-muted text-xs">—</span>
                      )}
                    </td>
                    <td className={`p-3 text-right font-medium whitespace-nowrap ${t.type === 'INCOME' ? 'text-success' : 'text-danger'}`}>
                      {t.type === 'INCOME' ? '+' : '-'}{fmt(t.amount)}
                      {formatForeignAmount(t.foreignCurrency, t.foreignAmount) && (
                        <div className="text-2xs text-muted font-normal">
                          {formatForeignAmount(t.foreignCurrency, t.foreignAmount)}
                        </div>
                      )}
                      {t.balanceAfter != null && (
                        <div className="text-2xs text-muted font-normal" title="Balance after this transaction, as reported by your bank">
                          Bal {fmtStatementBalance(t.balanceAfter)}
                        </div>
                      )}
                    </td>
                    <td className="p-3">
                      <div className="flex flex-col items-start gap-1">
                        {badges.map((b) => <Badge key={b.label} tone={b.tone} label={b.label} />)}
                        {/* A fact the statement printed, not a status -- so it sits beside the
                            status badges rather than inside statusBadges' fallback chain. */}
                        {t.international && <Badge tone="neutral" label="International" />}
                        {/* Also a fact about the row, not a status. A button, because the label
                            alone does not say why it matters: the panel it opens does, and a
                            tooltip is out of reach on a touch screen. */}
                        {t.cardInstalment && (
                          <motion.button
                            type="button"
                            whileTap={prefersReducedMotion ? undefined : { scale: 0.9 }}
                            title={CARD_INSTALMENT_NOTE}
                            onClick={() => setExplaining(t)}
                            className="hover:opacity-80"
                          >
                            <Badge tone="neutral" label={CARD_INSTALMENT_LABEL} />
                          </motion.button>
                        )}
                        {badge && (
                          <motion.button
                            type="button"
                            whileTap={prefersReducedMotion ? undefined : { scale: 0.9 }}
                            title={badge.hint}
                            onClick={() => setExplaining(t)}
                            className={`text-2xs uppercase px-1.5 py-0.5 rounded hover:opacity-80 ${badge.className}`}
                          >
                            {badge.label}
                          </motion.button>
                        )}
                        {/* Plan 6, Track B. A clickable badge, not a static one, for the same
                            reason the reconciliation badge above is -- there's a real old-vs-new
                            detail behind it, not just a label. Distinct from Needs Review: this
                            means the bank's own reported value may have changed, not that a
                            category guess is unconfirmed. */}
                        {t.pendingBankCorrection && (
                          <motion.button
                            type="button"
                            whileTap={prefersReducedMotion ? undefined : { scale: 0.9 }}
                            title="The bank reported a different value for this transaction"
                            onClick={() => setCorrecting(t)}
                            className="hover:opacity-80"
                          >
                            <Badge tone="danger" label="Bank correction" />
                          </motion.button>
                        )}
                      </div>
                    </td>
                    <td className="p-3">
                      <div className="flex items-center gap-1 justify-end">
                        {/* Phase 6. Only one of these two ever shows: a row already paired
                            (reconciliationStatus TRANSFER, whether auto-detected or manually
                            marked) offers Unmark; anything else offers Mark as transfer. Both
                            hidden while it's a DUPLICATE/REFUND/REVERSAL/etc -- those are a
                            different classification a transfer pairing would conflict with, and
                            the user corrects those via the badge/explanation panel instead. */}
                        {t.reconciliationStatus === 'TRANSFER' ? (
                          <IconButton
                            size="sm"
                            icon={<ArrowLeftRight size={13} />}
                            aria-label="Unmark as transfer"
                            title="Unmark as transfer"
                            loading={unmarkingId === t.id}
                            onClick={() => void handleUnmarkTransfer(t)}
                          />
                        ) : t.reconciliationStatus === 'OK' ? (
                          <IconButton
                            size="sm"
                            icon={<ArrowLeftRight size={13} />}
                            aria-label="Mark as transfer"
                            title="Mark as transfer"
                            onClick={() => setMarkingTransfer(t)}
                          />
                        ) : null}
                        {qualifiesForPeople(t) && (
                          <IconButton
                            size="sm"
                            icon={<Users size={13} />}
                            aria-label={`Money with people: ${rowTitle(t)}`}
                            title="Shared with people, lent or paid back"
                            onClick={() => setPeopleFor(t)}
                          />
                        )}
                        <IconButton
                          size="sm"
                          icon={<Pencil size={13} />}
                          aria-label="Edit transaction"
                          title="Edit transaction"
                          onClick={() => setEditing(t)}
                        />
                        <IconButton
                          size="sm"
                          variant="danger"
                          icon={<Trash2 size={13} />}
                          aria-label="Delete transaction"
                          title="Delete transaction"
                          loading={deletingId === t.id}
                          onClick={() => setConfirmDelete(t)}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {page && page.totalElements > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted px-1">
          <p>
            Showing <span className="text-ink font-medium">{page.page * page.size + 1}</span>
            {'–'}
            <span className="text-ink font-medium">{Math.min((page.page + 1) * page.size, page.totalElements)}</span>
            {' of '}
            <span className="text-ink font-medium">{page.totalElements.toLocaleString('en-IN')}</span>
            {' transactions'}
          </p>
          <div className="flex items-center gap-2">
            <IconButton
              size="sm"
              icon={<ChevronLeft size={14} />}
              aria-label="Previous page"
              onClick={() => setFilters((f) => ({ ...f, page: Math.max(0, (f.page ?? 0) - 1) }))}
              disabled={page.page === 0 || isFetching}
            />
            {page.totalPages > 1 && pageNumbers(page.page, page.totalPages).map((p, i) =>
              p === '…' ? (
                <span key={`ellipsis-${i}`} className="text-muted px-1">…</span>
              ) : (
                <motion.button
                  key={p}
                  type="button"
                  whileTap={prefersReducedMotion ? undefined : { scale: 0.9 }}
                  aria-label={`Page ${p + 1}`}
                  aria-current={p === page.page ? 'page' : undefined}
                  onClick={() => setFilters((f) => ({ ...f, page: p }))}
                  disabled={isFetching}
                  className={`w-7 h-7 rounded-lg text-xs font-medium flex-shrink-0 ${
                    p === page.page ? 'bg-primary text-on-primary' : 'text-ink hover:bg-bg'
                  }`}
                >
                  {p + 1}
                </motion.button>
              )
            )}
            <IconButton
              size="sm"
              icon={<ChevronRight size={14} />}
              aria-label="Next page"
              onClick={() => setFilters((f) => ({ ...f, page: (f.page ?? 0) + 1 }))}
              disabled={page.page + 1 >= page.totalPages || isFetching}
            />
          </div>
          <label className="flex items-center gap-1.5">
            <span>Rows per page</span>
            <select
              value={filters.size}
              onChange={(e) => setFilters((f) => ({ ...f, size: Number(e.target.value), page: 0 }))}
              className="bg-card text-ink border border-border rounded-lg px-2 py-1"
            >
              {PAGE_SIZE_OPTIONS.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        </div>
      )}

      {editing && (
        <EditTransactionModal
          transaction={editing}
          onClose={() => setEditing(null)}
          onSaved={(remembered) => {
            setEditing(null);
            invalidateEverything();
            if (remembered) {
              memoryReinforcement.show('Fynora will use this for future transactions like this one.');
            }
          }}
        />
      )}

      {explaining && (
        <ExplanationModal transaction={explaining} onClose={() => setExplaining(null)} />
      )}

      {correcting && (
        <BankCorrectionModal
          transaction={correcting}
          onClose={() => setCorrecting(null)}
          onAcknowledged={() => { setCorrecting(null); invalidateEverything(); }}
        />
      )}

      {peopleFor && (
        <PeopleModal
          transaction={peopleFor}
          onClose={() => { setPeopleFor(null); invalidateEverything(); }}
          onShareOfABill={() => { setPeopleFor(null); setPickingShare({ mode: 'bill', transaction: peopleFor }); }}
          onSplit={() => { setPeopleFor(null); setPickingShare({ mode: 'credit', transaction: peopleFor }); }}
          onOpenPerson={(personKey) => { setPeopleFor(null); void navigate(personPath(personKey)); }}
        />
      )}

      {pickingShare && (() => {
        const t = pickingShare.transaction;
        const payment = { txnId: t.id, label: rowTitle(t), amount: Math.abs(t.amount), date: t.date };
        const close = () => { setPickingShare(null); invalidateEverything(); };
        return pickingShare.mode === 'bill'
          ? <BillPickerModal mode="bill" credit={payment} options={null} onClose={close} />
          : <BillPickerModal mode="credit" bill={{ ...payment, category: t.categoryName || null }} onClose={close} />;
      })()}

      {markingTransfer && (
        <MarkTransferModal
          transaction={markingTransfer}
          onClose={() => setMarkingTransfer(null)}
          onMarked={() => { setMarkingTransfer(null); invalidateEverything(); }}
        />
      )}

      {confirmDelete && (
        <ConfirmDialog
          title={`Delete "${confirmDelete.description || confirmDelete.merchant}"?`}
          message={`${fmt(confirmDelete.amount)} — this can't be undone.`}
          confirmLabel="Delete"
          danger
          onConfirm={() => {
            const t = confirmDelete;
            setConfirmDelete(null);
            void handleDelete(t);
          }}
          onCancel={() => setConfirmDelete(null)}
        />
      )}

      <MemoryReinforcementToast message={memoryReinforcement.message} />
    </div>
  );
}

// "Why this category?" -- fetched on demand rather than carried on every row, since most rows
// are never expanded. Every branch below is Fynora's own real categorization decision read back
// out, not a new guess made for this panel -- see TransactionExplanationDto's own doc comment.
function ExplanationModal({ transaction, onClose }: { transaction: Transaction; onClose: () => void }) {
  const [explanation, setExplanation] = useState<TransactionExplanation | null>(null);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    transactionsApi.explanation(transaction.id)
      .then((result) => { if (!cancelled) setExplanation(result); })
      .catch(() => { if (!cancelled) setLoadError(true); });
    return () => { cancelled = true; };
  }, [transaction.id]);

  const panelRef = useDialogA11y({ onClose });

  return (
    <>
      <div className="fixed inset-0 bg-black/40 z-30" onClick={onClose} />
      <div className="fixed inset-0 z-40 flex items-center justify-center p-4 pointer-events-none">
        <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="explanation-title" tabIndex={-1} className="bg-card border border-border rounded-xl2 shadow-soft w-full max-w-sm p-5 pointer-events-auto">
          <div className="flex items-center justify-between mb-3">
            <h3 id="explanation-title" className="font-semibold text-ink text-sm">Why this category?</h3>
            <button type="button" onClick={onClose} aria-label="Close" className="text-muted hover:text-ink">
              <X size={18} />
            </button>
          </div>

          <p className="text-xs text-muted mb-3">
            {transaction.description || transaction.merchant} · {transaction.categoryName}
          </p>

          {/* Outside the fetch below on purpose: it is already known from the row, so it shows
              while the explanation loads and when it fails to. */}
          {transaction.cardInstalment && (
            <div className="space-y-2 pb-4 mb-4 border-b border-border">
              <Badge tone="neutral" label={CARD_INSTALMENT_LABEL} />
              <p className="text-ink text-sm">{CARD_INSTALMENT_NOTE}</p>
            </div>
          )}

          {loadError ? (
            <p className="text-danger text-xs">We couldn't load this explanation. Please try again.</p>
          ) : !explanation ? (
            <p className="text-muted text-xs">Loading…</p>
          ) : (
            <div className="space-y-4">
              {/* This section is what makes the Status column's badge (reconciliationBadge, above
                  in this file) clickable rather than a static label: transactionsApi.explanation
                  already computes the full reconciliation reasoning server-side
                  (TransactionExplanationService.reconciliationExplanationFor) -- it was simply
                  never rendered anywhere, so the fetch ran and the answer was thrown away.
                  `undefined` for an ordinary OK transaction (the common case, and the reason this
                  whole section is conditional rather than always present). */}
              {explanation.reconciliation && (() => {
                const badge = reconciliationBadge(explanation.reconciliation.status);
                return (
                  <div className="space-y-2 pb-4 border-b border-border">
                    {badge && (
                      <span className={`inline-block text-2xs uppercase px-1.5 py-0.5 rounded ${badge.className}`}>
                        {badge.label}
                      </span>
                    )}
                    <p className="text-ink text-sm">{explanation.reconciliation.summary}</p>
                    {explanation.reconciliation.evidence.length > 0 && (
                      <ul className="list-disc list-inside space-y-1">
                        {explanation.reconciliation.evidence.map((line, i) => (
                          <li key={i} className="text-xs text-muted">{line}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })()}

              {/* Plan 2: what this credit counts as (income, family support, not counted yet...)
                  and the user's way to change it. Money going out has no kind. */}
              {transaction.type !== 'EXPENSE' && (
                <div className="pb-4 border-b border-border">
                  <CountsAsSection transactionId={transaction.id} />
                </div>
              )}

              <div className="space-y-2">
                <p className="text-ink text-sm">{explanation.summary}</p>
                {explanation.confidence != null && (
                  <p className="text-xs text-muted">{explanation.confidence}% confidence</p>
                )}
                {explanation.evidence.length > 0 && (
                  <ul className="list-disc list-inside space-y-1">
                    {explanation.evidence.map((line, i) => (
                      <li key={i} className="text-xs text-muted">{line}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

/**
 * Plan 6, Track B. Old-vs-new detail behind the "Bank Correction" badge, sourced from the
 * transaction's own AuditLog trail (TransactionService.correctionHistory) rather than any new
 * Transaction columns -- see AccountAggregatorTransactionDiffService's own class doc for why:
 * round 3's decision was "preserve + review task," never overwrite the row itself.
 */
function BankCorrectionModal({
  transaction, onClose, onAcknowledged,
}: { transaction: Transaction; onClose: () => void; onAcknowledged: () => void }) {
  const [acknowledging, setAcknowledging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { data: history, isLoading, isError } = useQuery({
    queryKey: ['correction-history', transaction.id],
    queryFn: () => transactionsApi.correctionHistory(transaction.id),
  });

  function actionLabel(action: string): string {
    switch (action) {
      case 'ACCOUNT_AGGREGATOR_TRANSACTION_CORRECTED': return 'Bank reported a different value';
      case 'ACCOUNT_AGGREGATOR_TRANSACTION_MISSING': return 'No longer reported by the bank';
      case 'ACCOUNT_AGGREGATOR_CORRECTION_ACKNOWLEDGED': return 'You acknowledged this';
      default: return action;
    }
  }

  async function acknowledge() {
    setAcknowledging(true);
    setError(null);
    try {
      await transactionsApi.acknowledgeBankCorrection(transaction.id);
      onAcknowledged();
    } catch (e: any) {
      setError(e.response?.data?.message ?? "We couldn't mark this correction as seen. Please try again.");
      setAcknowledging(false);
    }
  }

  const panelRef = useDialogA11y({ onClose });

  return (
    <>
      <div className="fixed inset-0 bg-black/40 z-30" onClick={onClose} />
      <div className="fixed inset-0 z-40 flex items-center justify-center p-4 pointer-events-none">
        <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="bank-correction-title" tabIndex={-1} className="bg-card border border-border rounded-xl2 shadow-soft w-full max-w-sm p-5 pointer-events-auto">
          <div className="flex items-center justify-between mb-3">
            <h3 id="bank-correction-title" className="font-semibold text-ink text-sm">Bank correction</h3>
            <button type="button" onClick={onClose} aria-label="Close" className="text-muted hover:text-ink">
              <X size={18} />
            </button>
          </div>

          <p className="text-xs text-muted mb-3">
            {transaction.description || transaction.merchant} · currently {fmt(transaction.amount)} in Fynora
          </p>

          {isLoading ? (
            <p className="text-muted text-xs">Loading…</p>
          ) : isError ? (
            <p className="text-danger text-xs">We couldn't load this correction's history. Please try again.</p>
          ) : (
            <ul className="space-y-3 mb-4">
              {(history ?? []).map((entry, i) => (
                <li key={i} className="text-xs">
                  <p className="text-ink font-medium">{actionLabel(entry.action)}</p>
                  {typeof entry.metadata.previousAmount !== 'undefined' && (
                    <p className="text-muted">
                      {fmt(Number(entry.metadata.previousAmount))} → {fmt(Number(entry.metadata.newAmount))}
                    </p>
                  )}
                  {typeof entry.metadata.amount !== 'undefined' && (
                    <p className="text-muted">{fmt(Number(entry.metadata.amount))} on {String(entry.metadata.txnDate ?? '')}</p>
                  )}
                  <p className="text-2xs text-muted">{new Date(entry.createdAt).toLocaleString()}</p>
                </li>
              ))}
            </ul>
          )}

          {error && <p className="text-danger text-xs mb-2">{error}</p>}

          <Button onClick={acknowledge} loading={acknowledging}>
            Acknowledge
          </Button>
        </div>
      </div>
    </>
  );
}

/**
 * Phase 6. Pick the OTHER leg of a manual transfer -- a keyword search over this same user's
 * transactions (transactionsApi.search, the same endpoint the main Ledger table itself uses),
 * rather than a dedicated lookup endpoint: this modal needs nothing search() doesn't already do
 * (keyword match, pagination, excludes soft-deleted rows), and a second, parallel "find a
 * transaction" mechanism would be a second place to keep in sync with the first.
 *
 * Client-side, not server-side, exclusions: `transaction.id` itself, and anything already at
 * `reconciliationStatus === 'TRANSFER'` (TransactionService.markTransfer would reject the latter
 * anyway -- filtering it out of the list up front means the picker never offers a choice the
 * confirm step will just bounce). TransactionDto carries `reconciliationStatus`, not the entity's
 * own `isTransfer` boolean or `transferPairId` -- neither is on the wire.
 */
function MarkTransferModal({
  transaction, onClose, onMarked,
}: { transaction: Transaction; onClose: () => void; onMarked: () => void }) {
  const [keyword, setKeyword] = useState('');
  const debouncedKeyword = useDebouncedValue(keyword, 300);
  const [marking, setMarking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { data: results, isLoading } = useQuery({
    queryKey: ['transfer-candidates', debouncedKeyword],
    queryFn: () => transactionsApi.search({ keyword: debouncedKeyword || undefined, size: 10, sortField: 'date', sortDir: 'desc' }),
    enabled: debouncedKeyword.length > 0,
  });

  const candidates = (results?.content ?? [])
    // A one-sided own-account transfer (no partner yet) is exactly what the user may be looking
    // for here; a transfer that already has its pair is not.
    // The other side of a transfer is on another account and goes the other way; the server refuses
    // anything else ("A transfer must be between two different accounts", "one income and one
    // expense leg"), so offering it only led to an error.
    .filter((c) => c.id !== transaction.id && c.accountId !== transaction.accountId && c.type !== transaction.type
      && (c.reconciliationStatus !== 'TRANSFER' || c.awaitingTransferPartner === true));

  async function pick(candidate: Transaction) {
    setMarking(true);
    setError(null);
    try {
      await transactionsApi.markTransfer(transaction.id, candidate.id);
      onMarked();
    } catch (e: any) {
      setError(e.response?.data?.message ?? "We couldn't mark these as a transfer. Please try again.");
      setMarking(false);
    }
  }

  const panelRef = useDialogA11y({ onClose });

  return (
    <>
      <div className="fixed inset-0 bg-black/40 z-30" onClick={onClose} />
      <div className="fixed inset-0 z-40 flex items-center justify-center p-4 pointer-events-none">
        <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="mark-transfer-title" tabIndex={-1} className="bg-card border border-border rounded-xl2 shadow-soft w-full max-w-md p-5 pointer-events-auto">
          <div className="flex items-center justify-between mb-3">
            <h3 id="mark-transfer-title" className="font-semibold text-ink text-sm">Mark as a transfer</h3>
            <button type="button" onClick={onClose} aria-label="Close" className="text-muted hover:text-ink">
              <X size={18} />
            </button>
          </div>

          <p className="text-xs text-muted mb-1">
            {rowTitle(transaction)} · {fmt(transaction.amount)} ·{' '}
            {transaction.type === 'INCOME' ? 'Income' : 'Expense'}
          </p>
          <p className="text-xs text-muted mb-3">
            Find the {transaction.type === 'INCOME' ? 'expense' : 'income'} on the other account this money moved to or from.
          </p>

          <input
            type="text"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="Search by description, merchant, or bank…"
            autoFocus
            className="w-full border border-border rounded-lg px-3 py-2 text-sm mb-3"
          />

          {error && <p className="text-danger text-xs mb-2">{error}</p>}

          <div className="max-h-64 overflow-y-auto -mx-1">
            {debouncedKeyword.length === 0 ? (
              <p className="text-muted text-xs px-1">Start typing to search your transactions.</p>
            ) : isLoading ? (
              <p className="text-muted text-xs px-1">Searching…</p>
            ) : candidates.length === 0 ? (
              <p className="text-muted text-xs px-1">No matching transactions found.</p>
            ) : (
              <ul className="space-y-1">
                {candidates.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      disabled={marking}
                      onClick={() => void pick(c)}
                      className="w-full text-left px-2 py-2 rounded-lg hover:bg-black/[0.03] disabled:opacity-50 flex items-center justify-between gap-2"
                    >
                      <span className="min-w-0">
                        <span className="block text-ink text-sm truncate">{rowTitle(c)}</span>
                        <span className="block text-muted text-2xs">{c.date}</span>
                      </span>
                      <span className={`text-sm font-medium whitespace-nowrap ${c.type === 'INCOME' ? 'text-success' : 'text-danger'}`}>
                        {c.type === 'INCOME' ? '+' : '-'}{fmt(c.amount)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

function EditTransactionModal({
  transaction, onClose, onSaved,
}: {
  transaction: Transaction;
  onClose: () => void;
  /** remembered: the new category will be used for this payee's future transactions too. */
  onSaved: (remembered: boolean) => void;
}) {
  const [date, setDate] = useState(transaction.date);
  const [description, setDescription] = useState(transaction.description ?? '');
  const [merchant, setMerchant] = useState(transaction.merchant ?? '');
  const [amount, setAmount] = useState(String(transaction.amount));
  const [type, setType] = useState<'INCOME' | 'EXPENSE'>(transaction.type);
  const [category, setCategory] = useState(transaction.categoryName);
  const [creatingCategory, setCreatingCategory] = useState<string | null>(null);
  const [notes, setNotes] = useState(transaction.notes ?? '');
  const [tagsInput, setTagsInput] = useState((transaction.tags ?? []).join(', '));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { ask, prompt } = useCategoryScopePrompt();

  async function save() {
    setSaving(true);
    setError(null);
    try {
      // Asked only for a category change alone: the similar rows are looked up by the payee and
      // direction stored now, and an edit to the description or type changes both. Without a
      // scope the server changes this row only, as before the choice existed.
      const categoryChanged = category !== transaction.categoryName;
      const payeeUnchanged = description === (transaction.description ?? '') && type === transaction.type;
      let applyTo: CategoryScope | undefined;
      if (categoryChanged && payeeUnchanged) {
        const scope = await ask(transaction.id, { category, type: transaction.type });
        if (scope === null) return;
        applyTo = scope;
      }
      const payload: UpdateTransactionPayload = {
        date,
        description,
        merchant,
        amount: parseFloat(amount),
        type,
        categoryName: category,
        // Sent as the literal current value (never funneled through `|| null`), same as
        // description/merchant above -- the backend's UpdateRequest treats a null field as
        // "leave unchanged," so using `|| null` here would make clearing existing notes down to
        // empty silently no-op instead of actually clearing them.
        notes: notes.trim(),
        tags: tagsInput.split(',').map((s) => s.trim()).filter(Boolean),
        ...(applyTo ? { applyTo } : {}),
      };
      await transactionsApi.update(transaction.id, payload);
      onSaved(categoryChanged && applyTo !== 'ONLY_THIS');
    } catch (e: any) {
      setError(e.response?.data?.message ?? "We couldn't save these changes. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  const panelRef = useDialogA11y({ onClose });

  return (
    <>
      <div className="fixed inset-0 bg-black/40 z-30" onClick={onClose} />
      <div className="fixed inset-0 z-40 flex items-center justify-center p-4 pointer-events-none">
        <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="edit-transaction-title" tabIndex={-1} className="bg-card border border-border rounded-xl2 shadow-soft w-full max-w-lg max-h-[85vh] overflow-y-auto p-5 pointer-events-auto">
          <div className="flex items-center justify-between mb-4">
            <h3 id="edit-transaction-title" className="font-semibold text-ink text-sm">Edit transaction</h3>
            <button type="button" onClick={onClose} aria-label="Close" className="text-muted hover:text-ink">
              <X size={18} />
            </button>
          </div>

          {error && <p className="text-danger text-xs mb-3">{error}</p>}

          <div className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <label htmlFor="edit-txn-date" className="block text-2xs uppercase text-muted mb-1">Date</label>
              <input id="edit-txn-date" type="date" value={date} max={latestTransactionDate()} onChange={(e) => setDate(e.target.value)} className="bg-card text-ink border border-border rounded-lg px-3 py-2 text-sm w-full" />
            </div>
            <div>
              <label htmlFor="edit-txn-type" className="block text-2xs uppercase text-muted mb-1">Type</label>
              <select id="edit-txn-type" value={type} onChange={(e) => setType(e.target.value as 'INCOME' | 'EXPENSE')} className="bg-card text-ink border border-border rounded-lg px-3 py-2 text-sm w-full">
                <option value="INCOME">Income</option>
                <option value="EXPENSE">Expense</option>
              </select>
            </div>
            <div className="col-span-2">
              <label htmlFor="edit-txn-description" className="block text-2xs uppercase text-muted mb-1">Description</label>
              <input id="edit-txn-description" value={description} onChange={(e) => setDescription(e.target.value)} className="bg-card text-ink border border-border rounded-lg px-3 py-2 text-sm w-full" />
            </div>
            <div className="col-span-2">
              <label htmlFor="edit-txn-merchant" className="block text-2xs uppercase text-muted mb-1">Merchant</label>
              <input id="edit-txn-merchant" value={merchant} onChange={(e) => setMerchant(e.target.value)} className="bg-card text-ink border border-border rounded-lg px-3 py-2 text-sm w-full" />
            </div>
            <div className="col-span-2">
              <CounterpartyChange transactionId={transaction.id} direction={transaction.type}
                counterpartyType={transaction.counterpartyType} relationship={transaction.relationship}
                setByCustomer={transaction.counterpartySetByCustomer ?? false} />
              {/* Payee joins: one payee the bank prints two ways; only while the server offers it. */}
              <div className="mt-2"><PayeeJoin txnId={transaction.id} subject="payee" inDialog /></div>
            </div>
            <div>
              <label htmlFor="edit-txn-amount" className="block text-2xs uppercase text-muted mb-1">Amount</label>
              <input id="edit-txn-amount" type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="bg-card text-ink border border-border rounded-lg px-3 py-2 text-sm w-full" />
            </div>
            <div>
              <label htmlFor="edit-txn-category" className="block text-2xs uppercase text-muted mb-1">Category</label>
              {creatingCategory !== null ? (
                <CategoryCreateEditPanel
                  mode="create"
                  initialName={creatingCategory}
                  onSaved={(c) => { setCategory(c.name); setCreatingCategory(null); }}
                  onCancel={() => setCreatingCategory(null)}
                />
              ) : (
                <CategoryCombobox
                  inputId="edit-txn-category"
                  value={category}
                  onChange={setCategory}
                  onCreateNew={setCreatingCategory}
                />
              )}
            </div>
            <div className="col-span-2">
              <label htmlFor="edit-txn-notes" className="block text-2xs uppercase text-muted mb-1">Notes</label>
              <textarea id="edit-txn-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="bg-card text-ink border border-border rounded-lg px-3 py-2 text-sm w-full" />
            </div>
            <div className="col-span-2">
              <label htmlFor="edit-txn-tags" className="block text-2xs uppercase text-muted mb-1">Tags (comma-separated)</label>
              <input id="edit-txn-tags" value={tagsInput} onChange={(e) => setTagsInput(e.target.value)} placeholder="e.g. shared, recurring" className="bg-card text-ink border border-border rounded-lg px-3 py-2 text-sm w-full" />
            </div>
          </div>

          <div className="flex gap-3 mt-5">
            <Button
              onClick={save}
              loading={saving}
              disabled={!description.trim() || !amount || !(parseFloat(amount) > 0)}
            >
              Save changes
            </Button>
            <Button onClick={onClose} variant="secondary">
              Cancel
            </Button>
          </div>
        </div>
      </div>
      {prompt}
    </>
  );
}
