/**
 * The drawn receipt and email slips beside each "Your receipts" field (owner, 24 Dec 2026): a paper
 * slip with a torn zigzag edge, laid out like a real Takbull receipt (details at the top, date and
 * number, billed to, stamp, items, total, payment details, signature line). Only the part a field
 * fills is in colour, with one arrow to it from the field's side. Made-up shapes, no real details.
 * Matched side by side to a real English Takbull receipt; a Hebrew receipt hasn't been seen yet.
 */
const HI = '#5B6CFF';
const PALE = '#e4e7f3';
const LINE = '#cfd3e8';
const INK = '#b7bcd6';
const ARROW_COLOUR = '#7B61FF';

function zigzag(x0: number, x1: number, y: number, n = 10, d = 4): string {
  const w = (x1 - x0) / n;
  const parts: string[] = [];
  for (let i = n; i > 0; i--) parts.push(`L${(x0 + w * i - w / 2).toFixed(1)},${y + d} L${(x0 + w * (i - 1)).toFixed(1)},${y}`);
  return parts.join(' ');
}

function Bar({ x, y, w, h, on }: { x: number; y: number; w: number; h: number; on: boolean }) {
  return <rect x={x} y={y} width={w} height={h} rx={1.5} fill={on ? HI : PALE} />;
}

function Glow({ x, y, w, h, strong = false }: { x: number; y: number; w: number; h: number; strong?: boolean }) {
  return <rect x={x} y={y} width={w} height={h} rx={3} fill={HI} opacity={strong ? 0.18 : 0.14} />;
}

/** One arrow from the field's side (start side of the page) to the highlighted part. */
function Arrow({ y, fromStart }: { y: number; fromStart: boolean }) {
  const d = fromStart
    ? `M2 ${y} H19 M14 ${y - 5} L19 ${y} L14 ${y + 5}`
    : `M138 ${y} H121 M126 ${y - 5} L121 ${y} L126 ${y + 5}`;
  return <path d={d} fill="none" stroke={ARROW_COLOUR} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />;
}

export type ReceiptPart = 'top' | 'client' | 'item' | 'pay';

/** Positions as fractions of the page, measured on a real Takbull receipt (24 Dec 2026). */
const X = (f: number) => 4 + 112 * f;
const Y = (f: number) => 3 + 175 * f;
const DARK = '#9aa0b8';

function B({ fx, fy, fw, fh, on }: { fx: number; fy: number; fw: number; fh: number; on: boolean }) {
  return <Bar x={X(fx)} y={Y(fy)} w={112 * fw} h={175 * fh} on={on} />;
}

function Stamp() {
  const cx = X(0.81);
  const cy = Y(0.178);
  const points = Array.from({ length: 28 }, (_, i) => {
    const r = i % 2 === 0 ? 7.6 : 6.6;
    return `${(cx + r * Math.cos((i * Math.PI) / 14)).toFixed(1)},${(cy + r * Math.sin((i * Math.PI) / 14)).toFixed(1)}`;
  }).join(' ');
  return (
    <g>
      <polygon points={points} fill={DARK} />
      <circle cx={cx} cy={cy} r={5.2} fill="#fff" />
      <circle cx={cx} cy={cy} r={4.2} fill="none" stroke={DARK} strokeWidth={0.8} />
      <rect x={cx - 4.4} y={cy - 1.1} width={8.8} height={2.2} fill={DARK} />
    </g>
  );
}

/** The field sits before the slip in reading order, so the arrow comes from that side: left in English, right in Hebrew. */
export function ReceiptSlip({ part, rtl, label }: { part: ReceiptPart; rtl: boolean; label: string }) {
  const on = (p: ReceiptPart) => p === part;
  const arrowY = { top: Y(0.065), client: Y(0.155), item: Y(0.263), pay: Y(0.395) }[part];
  const left = !rtl;
  const tx0 = X(0.03);
  const tx1 = X(0.957);
  const [ty0, ty1, ty2, ty3] = [Y(0.22), Y(0.248), Y(0.278), Y(0.308)];
  const [py0, py1, py2, py3] = [Y(0.343), Y(0.378), Y(0.413), Y(0.447)];
  const tickX = X(0.92);
  const tickY = Y(0.016);
  return (
    <svg role="img" aria-label={label} viewBox="0 0 140 186" width={150} height={199} className="flex-none">
      <g transform={left ? 'translate(20,0)' : undefined}>
        <path d={`M4,6 Q4,3 7,3 H113 Q116,3 116,6 V178 ${zigzag(4, 116, 178)} Z`} fill="#fff" stroke={LINE} strokeWidth={1.2} />
        {/* Details at the top: two columns right of centre, with dividers; the tick box in the corner. */}
        {on('top') && <Glow x={X(0.34)} y={Y(0.03)} w={112 * 0.38} h={175 * 0.075} strong />}
        <circle cx={X(0.385)} cy={Y(0.048)} r={1.8} fill="none" stroke={on('top') ? HI : INK} strokeWidth={0.9} />
        <B fx={0.365} fy={0.07} fw={0.13} fh={0.012} on={on('top')} />
        <B fx={0.365} fy={0.087} fw={0.17} fh={0.012} on={on('top')} />
        <line x1={X(0.545)} y1={Y(0.037)} x2={X(0.545)} y2={Y(0.1)} stroke={LINE} strokeWidth={0.8} />
        <line x1={X(0.69)} y1={Y(0.037)} x2={X(0.69)} y2={Y(0.1)} stroke={LINE} strokeWidth={0.8} />
        <path d={`M${X(0.56)},${Y(0.045)} q1,2 3,3`} fill="none" stroke={on('top') ? HI : INK} strokeWidth={0.9} />
        <B fx={0.555} fy={0.07} fw={0.12} fh={0.012} on={on('top')} />
        <rect x={tickX} y={tickY} width={5.5} height={5.5} fill="none" stroke={INK} strokeWidth={0.9} />
        <path d={`M${tickX + 1.2},${tickY + 2.8} l1.4,1.5 l2.8,-3.4`} fill="none" stroke={INK} strokeWidth={0.9} />
        {[0.118, 0.124].map((fy) => <line key={fy} x1={X(0.02)} y1={Y(fy)} x2={X(0.98)} y2={Y(fy)} stroke={LINE} strokeWidth={0.7} />)}
        {/* Date and receipt number, Billed to, the stamp. */}
        <B fx={0.04} fy={0.138} fw={0.11} fh={0.012} on={false} />
        <B fx={0.04} fy={0.155} fw={0.13} fh={0.014} on={false} />
        {on('client') && <Glow x={X(0.26)} y={Y(0.13)} w={112 * 0.17} h={175 * 0.05} strong />}
        <B fx={0.28} fy={0.14} fw={0.08} fh={0.012} on={on('client')} />
        <B fx={0.28} fy={0.158} fw={0.11} fh={0.012} on={on('client')} />
        <Stamp />
        {/* Items: SKU, description, quantity, unit price, total; then the dark total bar. */}
        <rect x={tx0} y={ty0} width={tx1 - tx0} height={ty2 - ty0} fill="none" stroke={LINE} strokeWidth={0.8} />
        {[0.08, 0.5, 0.66, 0.84].map((fx) => <line key={fx} x1={X(fx)} y1={ty0} x2={X(fx)} y2={ty2} stroke={LINE} strokeWidth={0.6} />)}
        <line x1={tx0} y1={ty1} x2={tx1} y2={ty1} stroke={LINE} strokeWidth={0.8} />
        {([[0.04, 0.03], [0.09, 0.09], [0.51, 0.07], [0.67, 0.07], [0.85, 0.04]] as const).map(([fx, fw]) => (
          <B key={fx} fx={fx} fy={0.231} fw={fw} fh={0.009} on={false} />
        ))}
        {on('item') && <Glow x={X(0.085)} y={ty1 + 0.6} w={X(0.495) - X(0.085)} h={ty2 - ty1 - 1.2} strong />}
        <B fx={0.1} fy={0.259} fw={0.14} fh={0.011} on={on('item')} />
        <B fx={0.51} fy={0.259} fw={0.04} fh={0.011} on={false} />
        <B fx={0.67} fy={0.259} fw={0.05} fh={0.011} on={false} />
        <B fx={0.85} fy={0.259} fw={0.05} fh={0.011} on={false} />
        <rect x={tx0} y={ty2} width={tx1 - tx0} height={ty3 - ty2} fill={on('pay') ? HI : DARK} />
        {/* Payment details: heading, table, dark total bar. */}
        {on('pay') && <Glow x={X(0.02)} y={Y(0.312)} w={112 * 0.95} h={175 * 0.15} />}
        <B fx={0.04} fy={0.318} fw={0.2} fh={0.016} on={on('pay')} />
        <rect x={tx0} y={py0} width={tx1 - tx0} height={py2 - py0} fill="none" stroke={LINE} strokeWidth={0.8} />
        {[0.31, 0.8].map((fx) => <line key={fx} x1={X(fx)} y1={py0} x2={X(fx)} y2={py2} stroke={LINE} strokeWidth={0.6} />)}
        <line x1={tx0} y1={py1} x2={tx1} y2={py1} stroke={LINE} strokeWidth={0.8} />
        {([[0.04, 0.05], [0.32, 0.1], [0.81, 0.05]] as const).map(([fx, fw]) => <B key={fx} fx={fx} fy={0.356} fw={fw} fh={0.01} on={false} />)}
        {([[0.04, 0.12], [0.32, 0.2], [0.81, 0.05]] as const).map(([fx, fw]) => <B key={fx} fx={fx} fy={0.391} fw={fw} fh={0.011} on={on('pay')} />)}
        <rect x={tx0} y={py2} width={tx1 - tx0} height={py3 - py2} fill={on('pay') ? HI : DARK} />
        {/* Signed-by line and Takbull's mark at the bottom of the page. */}
        <B fx={0.2} fy={0.935} fw={0.6} fh={0.009} on={false} />
        <B fx={0.47} fy={0.952} fw={0.06} fh={0.018} on={false} />
      </g>
      <Arrow y={arrowY} fromStart={left} />
    </svg>
  );
}

export type EmailPart = 'from' | 'subject' | 'body';

export function EmailSlip({ part, rtl, label }: { part: EmailPart; rtl: boolean; label: string }) {
  const on = (p: EmailPart) => p === part;
  const arrowY = { from: 22, subject: 36, body: 77 }[part];
  const left = !rtl;
  return (
    <svg role="img" aria-label={label} viewBox="0 0 140 138" width={150} height={148} className="flex-none">
      <g transform={left ? 'translate(20,0)' : undefined}>
        <path d={`M4,10 Q4,6 8,6 H112 Q116,6 116,10 V128 ${zigzag(4, 116, 128)} Z`} fill="#fff" stroke={LINE} strokeWidth={1.2} />
        {on('from') && <Glow x={8} y={17} w={104} h={11} strong />}
        <Bar x={12} y={20} w={16} h={4} on={false} />
        <Bar x={32} y={20} w={54} h={4} on={on('from')} />
        {on('subject') && <Glow x={8} y={31} w={104} h={11} strong />}
        <Bar x={12} y={34} w={16} h={4} on={false} />
        <Bar x={32} y={34} w={70} h={4} on={on('subject')} />
        <line x1={10} y1={48} x2={110} y2={48} stroke={LINE} strokeWidth={1} />
        {on('body') && <Glow x={8} y={53} w={104} h={48} />}
        {[60, 90, 80, 50].map((w, i) => <Bar key={i} x={12} y={57 + i * 9} w={w} h={4} on={on('body')} />)}
        <Bar x={12} y={93} w={40} h={4} on={on('body')} />
        <rect x={12} y={108} width={30} height={10} rx={3} fill="none" stroke={INK} strokeWidth={1.2} />
      </g>
      <Arrow y={arrowY} fromStart={left} />
    </svg>
  );
}
