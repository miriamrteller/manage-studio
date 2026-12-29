import { useId, useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { useFold } from '@/hooks/useFold';

const PILL = {
  neutral: 'bg-gray-100 text-gray-700',
  plain: 'border border-border bg-background text-gray-700',
  now: 'bg-[var(--tint-2)] text-primary',
  good: 'bg-green-100 text-green-800',
  attention: 'bg-amber-100 text-amber-900',
} as const;

/** A short state at the end of a line: "Imported 64", "3 rows need a detail". */
export function StatePill({ tone, children }: { tone: keyof typeof PILL; children: ReactNode }) {
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-sm font-medium ${PILL[tone]}`} dir="auto">
      {children}
    </span>
  );
}

/** Points along the line when folded, down when open, in both reading directions. */
export function FoldChevron({ open }: { open: boolean }) {
  return (
    <ChevronRight
      aria-hidden
      size={18}
      className={`shrink-0 text-gray-600 transition-transform motion-reduce:transition-none ${open ? 'rotate-90' : 'rtl:rotate-180'}`}
    />
  );
}

/**
 * What a fold holds. Made the first time it opens, and from then on only hidden while folded, so
 * nothing chosen or typed inside is lost.
 */
export function FoldBody({ id, open, className, children }: { id: string; open: boolean; className?: string; children: ReactNode }) {
  const [everOpened, setEverOpened] = useState(open);
  if (open && !everOpened) setEverOpened(true);
  return (
    <div id={id} hidden={!open} className={className}>
      {(open || everOpened) && children}
    </div>
  );
}

/**
 * A section that folds to one line: its name, and at the end what it comes to ("8 matched").
 * Pressing anywhere on the line opens or folds it.
 */
export function FoldLine({
  title,
  aside,
  open,
  onToggle,
  level = 2,
  titleId,
  link,
  children,
}: {
  title: ReactNode;
  aside?: ReactNode;
  open: boolean;
  onToggle: (open: boolean) => void;
  level?: 2 | 3 | 4;
  /** Set when a link leads straight to this section. */
  titleId?: string;
  /** A link of its own at the end of the line, for the same thing on another page. */
  link?: ReactNode;
  children: ReactNode;
}) {
  const bodyId = useId();
  const ownTitleId = useId();
  const Heading = `h${level}` as 'h2' | 'h3' | 'h4';
  return (
    <section className="rounded-lg border border-border bg-background" aria-labelledby={titleId ?? ownTitleId}>
      <div className="flex items-center">
        <Heading className="min-w-0 flex-1 text-base font-semibold">
          <button
            type="button"
            className="flex min-h-12 w-full items-center gap-3 rounded-lg px-4 py-2 text-start focus-visible:outline-2 outline-offset-2"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => onToggle(!open)}
          >
            <FoldChevron open={open} />
            <span id={titleId ?? ownTitleId} className="min-w-0 flex-1 scroll-mt-20 [overflow-wrap:anywhere]">
              {title}
            </span>
            {aside != null && <span className="text-end text-sm font-normal text-gray-600">{aside}</span>}
          </button>
        </Heading>
        {link && <span className="shrink-0 pe-4 text-sm">{link}</span>}
      </div>
      <FoldBody id={bodyId} open={open} className="space-y-3 px-4 pb-4 pt-1">
        {children}
      </FoldBody>
    </section>
  );
}

/**
 * A FoldLine that remembers on this device whether it was left open. `openAtFirst` counts only as
 * the section appears, so it never folds while someone is answering what is in it.
 */
export function RememberedFold({
  id,
  openAtFirst = false,
  ...line
}: { id: string; openAtFirst?: boolean } & Omit<Parameters<typeof FoldLine>[0], 'open' | 'onToggle'>) {
  const [atFirst] = useState(openAtFirst);
  const [open, setOpen] = useFold(id, atFirst);
  return <FoldLine {...line} open={open} onToggle={setOpen} />;
}
