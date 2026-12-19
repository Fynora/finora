import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SampleTransactions } from './SampleTransactions';

describe('SampleTransactions', () => {
  it('shows the four sorted sample transactions', () => {
    render(<SampleTransactions />);
    expect(screen.getByText('4 transactions found')).toBeInTheDocument();
    expect(screen.getByText('Categorized')).toBeInTheDocument();
    for (const text of [
      'Amazon Pay', 'Shopping', '−₹2,450.00',
      'Swiggy Bangalore', 'Food', '−₹860.00',
      'Salary credit', 'Income', '+₹1,24,500.00',
      'Netflix subscription', 'Subscriptions', '−₹649.00',
    ]) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
  });

  // The sign-in page shows this card on load, so the nightly contrast scan (e2e contrast.spec.ts)
  // measures it there. On the home page it only appears after a click, which that scan never makes.
  it.each(['Categorized', '+₹1,24,500.00'])('keeps the small green text "%s" readable on white', (text) => {
    render(<SampleTransactions />);
    // The style as written, not the computed one: jsdom loads no stylesheet, so it resolves a
    // var() to black, which passes any check against white.
    const channels = screen.getByText(text).style.color.match(/\d+/g)?.map(Number) ?? [];
    expect(channels, 'write the colour out, so this test can measure it').toHaveLength(3);
    const [r, g, b] = channels.map((value) => {
      const c = value / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    const contrastOnWhite = 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
    expect(contrastOnWhite).toBeGreaterThanOrEqual(4.5);
  });
});
