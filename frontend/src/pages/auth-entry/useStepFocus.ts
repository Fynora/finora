import { useEffect, useRef, type RefObject } from 'react';

/**
 * Moves focus to `ref` when the button that was just pressed is gone: when this step replaced
 * another one (`focusOnMount`), and when the suspended or reactivate screen that had replaced this
 * step (`replaced`) is closed again.
 */
export function useStepFocus(ref: RefObject<HTMLElement | null>, focusOnMount: boolean, replaced: boolean) {
  useEffect(() => {
    if (focusOnMount) ref.current?.focus();
  }, [ref, focusOnMount]);

  const wasReplaced = useRef(replaced);
  useEffect(() => {
    if (wasReplaced.current && !replaced) ref.current?.focus();
    wasReplaced.current = replaced;
  }, [ref, replaced]);
}
