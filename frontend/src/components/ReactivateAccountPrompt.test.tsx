import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ReactivateAccountPrompt } from './ReactivateAccountPrompt';

const reactivate = vi.fn();
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ reactivate }) }));

describe('ReactivateAccountPrompt', () => {
  it('moves focus to its heading, since it replaces the button that was pressed', () => {
    render(<ReactivateAccountPrompt token="t" onCancel={vi.fn()} onReactivated={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toHaveFocus();
  });

  it('announces a failed reactivation', async () => {
    reactivate.mockImplementation(async () => {
      throw Object.assign(new Error('x'), { response: { data: { message: 'This link has expired.' } } });
    });
    render(<ReactivateAccountPrompt token="t" onCancel={vi.fn()} onReactivated={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Reactivate my account' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This link has expired.');
  });

  it('gives focus back to the button when reactivating fails', async () => {
    reactivate.mockImplementation(async () => {
      // A browser drops focus from a button as soon as it is disabled; jsdom does not.
      await new Promise((resolve) => setTimeout(resolve, 0));
      (document.activeElement as HTMLElement).blur();
      throw Object.assign(new Error('x'), { response: { status: 500, data: { message: 'This link has expired.' } } });
    });
    render(<ReactivateAccountPrompt token="t" onCancel={vi.fn()} onReactivated={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Reactivate my account' }));

    await screen.findByText('This link has expired.');
    expect(screen.getByRole('button', { name: 'Reactivate my account' })).toHaveFocus();
  });
});
