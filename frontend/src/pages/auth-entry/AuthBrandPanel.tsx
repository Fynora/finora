import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { BrandMark } from '../../components/BrandMark';
import { SampleTransactions } from '../landing/import-story/SampleTransactions';
import { hero, signInAssurances } from '../landing/landing-config';

/**
 * The home page, carried over to the sign-in page: its headline, its sample statement already
 * sorted, and two of its ticks. AuthBrandPanel is the left half on computers (1024px and wider);
 * AuthBrandStrip is the slim bar above the form on anything narrower. Exactly one of the two is
 * displayed at any width, so the page always has one main heading.
 *
 * Both are dark in either theme, like the top of the home page, so every colour here is fixed
 * rather than a theme token. Neither takes any props: what they show never depends on the step or
 * on the person signing in, and nothing in them moves.
 *
 * Contrast: the green is between 3.6:1 and 4.4:1 on this graphite, depending on where it falls on
 * the gradient. That is enough for the large headline (3:1) and not for small text (4.5:1), which
 * is why the strip's line is off-white.
 */

// Dots standing in for the home page's drifting ones, which need a 3D library. Kept to the edges,
// clear of the text.
const DOTS = [
  { left: '88%', top: '6%', size: 4, opacity: 0.5 },
  { left: '72%', top: '11%', size: 3, opacity: 0.35 },
  { left: '95%', top: '27%', size: 3, opacity: 0.4 },
  { left: '91%', top: '48%', size: 5, opacity: 0.3 },
  { left: '96%', top: '70%', size: 3, opacity: 0.45 },
  { left: '84%', top: '88%', size: 4, opacity: 0.35 },
  { left: '46%', top: '95%', size: 3, opacity: 0.3 },
  { left: '3%', top: '60%', size: 4, opacity: 0.25 },
];

function BrandLink({ size, className }: { size: number; className: string }) {
  return (
    <Link
      to="/"
      className="flex items-center gap-2.5 w-fit rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#F8FAFC]"
    >
      <BrandMark size={size} invert className="rounded-lg" />
      <span className={`font-display font-extrabold tracking-wide text-[#F8FAFC] ${className}`}>FYNORA</span>
    </Link>
  );
}

export function AuthAssurances({ className = '' }: { className?: string }) {
  return (
    <ul className={`flex flex-col gap-2 text-sm ${className}`}>
      {signInAssurances.map((line) => (
        <li key={line} className="flex items-start gap-2">
          <Check size={15} className="shrink-0 mt-0.5 text-[#16A34A]" aria-hidden="true" />
          {line}
        </li>
      ))}
    </ul>
  );
}

export function AuthBrandPanel() {
  return (
    // The border separates the halves in the dark theme, where the form side is also #15171C.
    <div className="hidden lg:block bg-[#15171C] border-r border-white/10">
      {/* Stays in view while a long form scrolls, but only in a window tall enough to show all of
          it; in a shorter one it scrolls away with the page, so nothing is ever cut off. At its
          tallest it needs 621px (measured at 1440px wide and up), hence 40rem. Recheck that if
          anything is added here.

          The gradient is on this box and not the outer one, so that it doesn't stretch when the
          register form makes the page taller. It ends in the outer box's colour: no seam below. */}
      <div
        className="relative min-h-screen flex flex-col px-12 py-8 [@media(min-height:40rem)]:sticky [@media(min-height:40rem)]:top-0"
        style={{ background: 'radial-gradient(120% 100% at 50% -10%, #414757 0%, #262A33 55%, #15171C 100%)' }}
      >
        <div className="absolute inset-0 pointer-events-none" aria-hidden="true">
          {DOTS.map(({ left, top, size, opacity }) => (
            <span
              key={`${left}-${top}`}
              className="absolute rounded-full bg-[#16A34A]"
              style={{ left, top, width: size, height: size, opacity }}
            />
          ))}
        </div>

        <div className="relative">
          <BrandLink size={36} className="text-xl" />
        </div>

        <div className="relative my-auto pt-6">
          {/* The home page's headline, at a size where each sentence still fits on one line of half
              a screen. It reaches the home page's full 2.75rem from about 1420px wide. */}
          <h1 className="font-display font-extrabold tracking-[-0.035em] leading-[1.1] text-[clamp(1.75rem,3.1vw,2.75rem)]">
            <span className="block text-[#F8FAFC]">{hero.headline}</span>{' '}
            <span className="block text-[#16A34A]">{hero.headlineAccent}</span>
          </h1>

          {/* A picture of what Fynora does, not content: the headline already says it in words. */}
          <div
            aria-hidden="true"
            className="marketing w-full max-w-[340px] rounded-xl p-5 mt-6"
            style={{ border: '1px solid #E6EAF2', boxShadow: '0 24px 48px -20px rgba(15,23,42,.3)' }}
          >
            <p className="text-[10px] uppercase tracking-wide text-slate-500 mb-2">Sample statement</p>
            <SampleTransactions />
          </div>

          <AuthAssurances className="mt-6 text-[#94A3B8]" />
        </div>
      </div>
    </div>
  );
}

export function AuthBrandStrip() {
  return (
    <div className="lg:hidden bg-[#262A33] px-5 sm:px-8 py-4">
      <BrandLink size={28} className="" />
      <h1 className="mt-2 font-display font-extrabold tracking-[-0.02em] text-lg leading-6 text-[#F8FAFC]">
        {hero.headlineAccent}
      </h1>
    </div>
  );
}
