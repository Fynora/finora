import { useLayoutEffect, useRef } from 'react';

/**
 * Gives focus back to the button that was pressed once the request it started has failed.
 *
 * A button that is disabled while `waiting` loses focus in the browser and does not get it back
 * when it is enabled again, so a keyboard or screen reader user would restart from the top of the
 * page. Does nothing when focus has since moved somewhere else, or when the button is gone because
 * the request worked.
 */
export function useRestoreFocus(waiting: boolean) {
  const pressed = useRef<Element | null>(null);
  // A layout effect, so that it runs before the browser takes focus off the disabled button.
  useLayoutEffect(() => {
    if (waiting) {
      pressed.current = document.activeElement;
      return;
    }
    const element = pressed.current;
    pressed.current = null;
    if (element instanceof HTMLElement && element.isConnected && document.activeElement === document.body) {
      element.focus();
    }
  }, [waiting]);
}
