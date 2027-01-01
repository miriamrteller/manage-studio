/**
 * The tour on screen: a ring around the one thing to press, and a small card
 * that says what to do. See engine.ts.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { directionOf, languageOf, pickText } from '@shared/i18n/languages';
import {
  getTour,
  getTourState,
  leaveTour,
  nextStep,
  previousStep,
  showMe,
  subscribeTour,
} from './engine';
import { TOUR_WORDS } from './words';
import { words } from './find';
import type { TourHint } from './types';

interface Found {
  hint: TourHint | null;
  rect: DOMRect | null;
}

function visible(el: Element | null): el is Element {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

/** The furthest hint of the step that is on the screen. */
function findHint(hints: TourHint[]): { hint: TourHint; el: Element } | null {
  for (let i = hints.length - 1; i >= 0; i--) {
    let el: Element | null = null;
    try {
      el = hints[i].find();
    } catch {
      el = null;
    }
    if (visible(el)) return { hint: hints[i], el };
  }
  return null;
}

const prefilled = new WeakSet<Element>();

export function TourLayer() {
  const { i18n } = useTranslation();
  const lang = languageOf(i18n.language);
  const w = TOUR_WORDS[lang] ?? TOUR_WORDS.en;
  const state = useSyncExternalStore(subscribeTour, getTourState);
  const tour = getTour();
  const [found, setFound] = useState<Found>({ hint: null, rect: null });
  const scrolledTo = useRef<{ el: Element | null; at: number }>({ el: null, at: 0 });

  const step = tour && state.step !== null ? tour.steps[state.step] : null;

  useEffect(() => {
    if (!step) return;
    const tick = () => {
      const hit = findHint(step.hints);
      if (hit) {
        if (hit.hint.prefill && !prefilled.has(hit.el)) {
          prefilled.add(hit.el);
          hit.hint.prefill(hit.el);
        }
        const rect = hit.el.getBoundingClientRect();
        // Bring it into view, and again if the page jumped back (a new page scrolls to the top).
        const outOfView = rect.bottom < 0 || rect.top > window.innerHeight;
        const now = Date.now();
        if (scrolledTo.current.el !== hit.el || (outOfView && now - scrolledTo.current.at > 1000)) {
          scrolledTo.current = { el: hit.el, at: now };
          hit.el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
        setFound((prev) =>
          prev.hint === hit.hint && prev.rect && sameRect(prev.rect, rect) ? prev : { hint: hit.hint, rect },
        );
      } else {
        setFound((prev) => (prev.hint === null ? prev : { hint: null, rect: null }));
      }
    };
    tick();
    const id = window.setInterval(tick, 120);
    window.addEventListener('scroll', tick, true);
    window.addEventListener('resize', tick);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('scroll', tick, true);
      window.removeEventListener('resize', tick);
    };
  }, [step]);

  if (!tour || !step || state.step === null) return null;

  const n = state.step + 1;
  const total = tour.steps.length;
  const finished = state.finished;
  const stepDone = state.done[state.step];
  const ring = !finished && found.rect ? found.rect : null;
  const raw = finished ? w.finished : pickText(found.hint ? found.hint.tip : step.text, lang);
  // A button's name as the app shows it, so the tip and the button always match.
  const text = raw.replace(/\{t:([\w.]+)\}/g, (_, key: string) => words(key));

  return (
    <div className="demo-tour" dir={directionOf(lang)}>
      {ring && (
        <div
          className="demo-tour__ring"
          aria-hidden="true"
          style={{ top: ring.top - 6, left: ring.left - 6, width: ring.width + 12, height: ring.height + 12 }}
        />
      )}
      <div
        className={`demo-tour__tip${ring ? '' : ' demo-tour__tip--docked'}`}
        role="dialog"
        aria-modal="false"
        aria-live="polite"
        aria-label={w.title}
        style={ring ? tipPosition(ring) : undefined}
      >
        <p className="demo-tour__count">
          {finished ? w.doneTitle : w.count.replace('{n}', String(n)).replace('{total}', String(total))}
        </p>
        {!finished && <p className="demo-tour__who">{pickText(step.who, lang)}</p>}
        <p className="demo-tour__text">{stepDone && !finished ? w.wellDone : text}</p>
        <div className="demo-tour__row">
          {finished ? (
            <>
              <button type="button" className="demo-tour__primary" onClick={leaveTour}>
                {w.lookAround}
              </button>
              <JoinButton label={w.join} />
            </>
          ) : (
            <>
              {n > 1 && (
                <button type="button" onClick={previousStep}>
                  {w.back}
                </button>
              )}
              {!found.hint && step.done && (
                <button type="button" onClick={showMe}>
                  {w.showMe}
                </button>
              )}
              {!step.done && (
                <button type="button" className="demo-tour__primary" onClick={nextStep}>
                  {n === total ? w.finish : w.next}
                </button>
              )}
              <button type="button" className="demo-tour__leave" onClick={leaveTour}>
                {w.leave}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function JoinButton({ label }: { label: string }) {
  const framed = window.self !== window.top;
  if (framed) {
    return (
      <button
        type="button"
        className="demo-tour__primary"
        onClick={() => window.parent.postMessage({ type: 'opalswift-tour', tour: 'join' }, window.location.origin)}
      >
        {label}
      </button>
    );
  }
  return (
    <a className="demo-tour__primary" href="https://app.opalswift.com/create-studio" target="_top">
      {label}
    </a>
  );
}

function sameRect(a: DOMRect, b: DOMRect) {
  return Math.abs(a.top - b.top) < 1 && Math.abs(a.left - b.left) < 1 && Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1;
}

const TIP_WIDTH = 280;

/** Below the ring when there's room, otherwise above it; always inside the window. */
function tipPosition(r: DOMRect): React.CSSProperties {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (vw < 640) return {}; // phones: the card sits at the bottom (CSS)
  const left = Math.min(Math.max(8, r.left + r.width / 2 - TIP_WIDTH / 2), vw - TIP_WIDTH - 8);
  const below = r.bottom + 14;
  if (below + 170 < vh) return { top: below, left, width: TIP_WIDTH };
  return { bottom: vh - r.top + 14, left, width: TIP_WIDTH };
}
