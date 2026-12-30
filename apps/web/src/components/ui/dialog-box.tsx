import { useEffect, useRef, type HTMLAttributes, type RefObject } from 'react';
import { boxOf, placeFocus, trapTab } from '@/lib/focusPlace';

/**
 * Makes a pop-up box work without a mouse: the keyboard's place moves into it when it opens, Tab
 * stays inside it, Escape closes it, and the place goes back to where it was when it closes.
 *
 * Escape leaves a box open once something was typed in it, so typing is never lost to one key
 * (keepTyping: false for a box where every choice counts as soon as it is made).
 */
export function useDialogBox(
  ref: RefObject<HTMLElement | null>,
  { open, onClose, keepTyping = true }: { open: boolean; onClose?: () => void; keepTyping?: boolean },
): void {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const box = ref.current;
    if (!open || !box) return;
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // A field that asks for the first press (autofocus) keeps it.
    if (!box.contains(before)) placeFocus(box);

    let typed = false;
    const onInput = () => {
      typed = keepTyping;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      // Another box opened on top of this one answers its own keys.
      if (boxOf(document.activeElement) !== box) return;
      if (event.key === 'Escape' && !event.defaultPrevented && !typed) close.current?.();
      else trapTab(box, event);
    };
    box.addEventListener('input', onInput);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      box.removeEventListener('input', onInput);
      document.removeEventListener('keydown', onKeyDown);
      if (before && before !== document.body && before.isConnected) before.focus({ preventScroll: true });
    };
  }, [open, ref, keepTyping]);
}

interface DialogBoxProps extends Omit<HTMLAttributes<HTMLDivElement>, 'role'> {
  /** What the box is for, said when it opens: the same words as its title. */
  label: string;
  onClose?: () => void;
}

/** The white box of a pop-up drawn over the page. Put it inside the dark layer behind it. */
export function DialogBox({ label, onClose, children, ...rest }: DialogBoxProps) {
  const ref = useRef<HTMLDivElement>(null);
  useDialogBox(ref, { open: true, onClose });
  return (
    <div ref={ref} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} {...rest}>
      {children}
    </div>
  );
}
