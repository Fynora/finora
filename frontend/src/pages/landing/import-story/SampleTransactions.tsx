import { Check } from 'lucide-react';

/**
 * The same four example transactions used elsewhere on the home page (ImportSection's old
 * StatementCard, IntelligencePanel) -- naming a real merchant a sample statement line item is
 * descriptive, not an endorsement claim. Category names match what the real product's default
 * category set actually calls these (Shopping, Food & Dining -> shortened to "Food" for space
 * here as the old components already did, Income, Subscriptions).
 *
 * Amounts carry the ₹ symbol (−₹2,450.00, not −2,450.00) to match how sample amounts are shown
 * everywhere else on the home page -- DashboardMock's "RECENT TRANSACTIONS" list a few sections
 * down uses the identical "−₹480" / "+₹1,24,500" shape, including this exact salary figure. The
 * old StatementCard/IntelligencePanel this replaces omitted the symbol; that was never caught
 * because that scene was aria-hidden decoration, not real, readable content.
 */
const ROWS = [
  { label: 'Amazon Pay', amount: '−₹2,450.00', category: 'Shopping', tone: 'neutral' as const },
  { label: 'Swiggy Bangalore', amount: '−₹860.00', category: 'Food', tone: 'neutral' as const },
  { label: 'Salary credit', amount: '+₹1,24,500.00', category: 'Income', tone: 'success' as const },
  { label: 'Netflix subscription', amount: '−₹649.00', category: 'Subscriptions', tone: 'neutral' as const },
];

// Darker than --m-success (#16A34A), which is 3.29:1 on this white card: too low for text this
// small. DashboardMock uses the same green for its own small amounts.
const SMALL_TEXT_GREEN = '#15803D';

/**
 * The result half of StatementDemo: how many transactions were found, and each one with its
 * category. Its own component because the sign-in page draws the same sample beside the form
 * (auth-entry/AuthBrandPanel.tsx), and the two must not drift apart. The colours come from the
 * `.marketing` scope (index.css), so it has to be drawn inside an element with that class.
 */
export function SampleTransactions() {
  return (
    <>
      <div className="flex items-center justify-between mb-2.5">
        <p className="text-xs font-semibold text-slate-900" aria-live="polite">
          {ROWS.length} transactions found
        </p>
        <span className="flex items-center gap-1 text-[10px] font-semibold" style={{ color: SMALL_TEXT_GREEN }}>
          <Check size={11} aria-hidden="true" /> Categorized
        </span>
      </div>
      <div className="flex flex-col gap-2">
        {ROWS.map((row) => (
          <div key={row.label} className="flex items-center justify-between border-b border-slate-100 pb-2 last:border-b-0 last:pb-0">
            <div>
              <p className="text-[11px] font-medium text-slate-900">{row.label}</p>
              <span
                className="text-[9px] font-medium px-2 py-0.5 rounded-full inline-block mt-0.5"
                style={{ background: 'var(--m-brand-wash)', color: 'var(--m-brand-deep)' }}
              >
                {row.category}
              </span>
            </div>
            <span className="text-[11px] font-semibold" style={row.tone === 'success' ? { color: SMALL_TEXT_GREEN } : { color: '#0f172a' }}>
              {row.amount}
            </span>
          </div>
        ))}
      </div>
    </>
  );
}
