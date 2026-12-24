/**
 * The drawn receipt and email slips beside each "Your receipts" field (owner, 24 Dec 2026): a paper
 * slip with a torn zigzag edge, laid out like a real Takbull receipt (details at the top, date and
 * number, billed to, stamp, items, total, payment details, signature line). Only the part a field
 * fills is in colour, with one arrow to it from the field's side. Made-up shapes, no real details.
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

/** The field sits before the slip in reading order, so the arrow comes from that side: left in English, right in Hebrew. */
export function ReceiptSlip({ part, rtl, label }: { part: ReceiptPart; rtl: boolean; label: string }) {
  const on = (p: ReceiptPart) => p === part;
  const arrowY = { top: 21, client: 49, item: 72.5, pay: 100 }[part];
  // Arrow on the left: the slip moves right to make room.
  const left = !rtl;
  return (
    <svg role="img" aria-label={label} viewBox="0 0 140 146" width={150} height={156} className="flex-none">
      <g transform={left ? 'translate(20,0)' : undefined}>
        <path d={`M4,6 Q4,3 7,3 H113 Q116,3 116,6 V138 ${zigzag(4, 116, 138)} Z`} fill="#fff" stroke={LINE} strokeWidth={1.2} />
        {on('top') && <Glow x={30} y={8} w={60} h={26} strong />}
        <circle cx={52} cy={14} r={2.6} fill={on('top') ? HI : INK} />
        <Bar x={57} y={12.5} w={24} h={3} on={on('top')} />
        <Bar x={40} y={19} w={40} h={3} on={on('top')} />
        <Bar x={46} y={25} w={28} h={3} on={on('top')} />
        <line x1={10} y1={38} x2={110} y2={38} stroke={LINE} strokeWidth={1.4} />
        <Bar x={10} y={44} w={22} h={3} on={false} />
        <Bar x={10} y={50} w={26} h={3.5} on={false} />
        {on('client') && <Glow x={42} y={41} w={34} h={16} strong />}
        <Bar x={45} y={44} w={18} h={3} on={on('client')} />
        <Bar x={45} y={50} w={26} h={3} on={on('client')} />
        <circle cx={99} cy={49} r={8} fill="none" stroke={INK} strokeWidth={1.6} strokeDasharray="2 1.5" />
        <circle cx={99} cy={49} r={4.5} fill={PALE} />
        <rect x={10} y={62} width={100} height={22} fill="none" stroke={LINE} strokeWidth={1} />
        {[16, 62, 80, 96].map((x) => <line key={x} x1={x} y1={62} x2={x} y2={77} stroke={LINE} strokeWidth={0.8} />)}
        <line x1={10} y1={68} x2={110} y2={68} stroke={LINE} strokeWidth={0.8} />
        <Bar x={19} y={64} w={14} h={2.2} on={false} />
        <Bar x={64} y={64} w={10} h={2.2} on={false} />
        <Bar x={82} y={64} w={10} h={2.2} on={false} />
        <Bar x={98} y={64} w={9} h={2.2} on={false} />
        {on('item') && <Glow x={17} y={69} w={44} h={7} strong />}
        <Bar x={19} y={71} w={32} h={3} on={on('item')} />
        <Bar x={64} y={71} w={8} h={3} on={false} />
        <Bar x={82} y={71} w={10} h={3} on={false} />
        <Bar x={98} y={71} w={9} h={3} on={false} />
        <rect x={10} y={77} width={100} height={7} fill={on('pay') ? HI : '#cfd3e6'} />
        {on('pay') && <Glow x={8} y={87} w={104} h={27} />}
        <Bar x={10} y={89} w={30} h={3.5} on={on('pay')} />
        <rect x={10} y={96} width={100} height={10} fill="none" stroke={LINE} strokeWidth={1} />
        <Bar x={13} y={99.5} w={16} h={3} on={on('pay')} />
        <Bar x={40} y={99.5} w={34} h={3} on={on('pay')} />
        <Bar x={96} y={99.5} w={11} h={3} on={on('pay')} />
        <rect x={10} y={106} width={100} height={6} fill={on('pay') ? HI : '#cfd3e6'} />
        <Bar x={28} y={126} w={64} h={2.2} on={false} />
        <Bar x={55} y={130.5} w={10} h={3} on={false} />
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
