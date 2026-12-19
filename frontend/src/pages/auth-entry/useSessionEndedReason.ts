import { useState } from 'react';
import { SESSION_ENDED_REASON_KEY } from '../../api/client';
import { safeStorage } from '../../lib/safeStorage';

/**
 * Why the last session ended ("You were signed out after 15 minutes of inactivity."), for whichever
 * step is on screen first. Read once and cleared: api/client.ts, AuthContext and IdleSignOut leave
 * it in storage because the page that shows it is a fresh load.
 */
export function useSessionEndedReason(): string | null {
  const [reason] = useState<string | null>(() => {
    const stored = safeStorage.getItem(SESSION_ENDED_REASON_KEY);
    if (stored) safeStorage.removeItem(SESSION_ENDED_REASON_KEY);
    return stored;
  });
  return reason;
}
