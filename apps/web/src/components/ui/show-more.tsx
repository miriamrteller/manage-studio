import { useId, useState, type ReactNode } from 'react';

/**
 * A link that opens more of a list right there ("Show 2 past shoots"), and closes it again.
 * What it opened stays on the page while closed (only hidden), so something half typed inside,
 * like a refund amount, is still there when it is opened again.
 */
export function ShowMore({
  label,
  lessLabel,
  openAtFirst = false,
  children,
}: {
  label: string;
  lessLabel: string;
  openAtFirst?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState(openAtFirst);
  const [everOpened, setEverOpened] = useState(openAtFirst);
  return (
    <div className="space-y-2">
      <div id={id} hidden={!open}>
        {everOpened && children}
      </div>
      <button
        type="button"
        className="text-sm font-medium text-primary underline underline-offset-2"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          setEverOpened(true);
          setOpen(!open);
        }}
      >
        {open ? lessLabel : label}
      </button>
    </div>
  );
}
