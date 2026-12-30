import type { HTMLAttributes } from 'react';

interface ScrollBoxProps extends Omit<HTMLAttributes<HTMLDivElement>, 'role' | 'tabIndex'> {
  /** What is in the box, said when the keyboard reaches it. */
  label: string;
}

/** Long text in a box that scrolls on its own: Tab reaches it, then the arrow keys scroll it. */
export function ScrollBox({ label, children, ...rest }: ScrollBoxProps) {
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <div role="region" aria-label={label} tabIndex={0} {...rest}>
      {children}
    </div>
  );
}
