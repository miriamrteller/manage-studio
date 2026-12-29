import { useEffect, useState, useSyncExternalStore } from 'react';
import { goToHash } from './framedHistory';
import { useTranslation } from 'react-i18next';
import queryClient from '@/lib/query-client';
import { currentView, demoClient, signInAs, type DemoView } from './demoClient';
import { switchView } from './view';
import { getOutbox, subscribeOutbox, type OutboxMessage } from './outbox';
import { DEMO_CONTRACT_HOST, DEMO_GALLERY_HOST, DEMO_INVOICE_HOST } from './seed';
import { DEMO_RECEIPT_TOKEN } from './receipts';
import { closeContract, getContract, showContract, subscribeContract } from './contractView';
import { invoiceForPayment } from './extensions';
import { demoGallery } from './images/manifest';
import { getInvoice, subscribeInvoice, closeInvoice, showInvoice, type DemoInvoice } from './invoice';
import { formatIls, signedContractView } from './functions';
import { DEMO_VIEWS } from './seed';
import { hostedFormHash } from './hostedForm';
import { vatSplitFromDocument } from '@shared/vat';
import { noteOpened } from './embed';
import './demo.css';
import { localeFor } from '@shared/format';
import { directionOf, languageOf } from '@shared/i18n/languages';

const COPY = {
  en: {
    banner: 'Demo. Data resets when you refresh. No real emails or payments.',
    view: 'View as',
    outbox: 'Sent messages',
    outboxEmpty: 'Nothing sent yet. Emails and WhatsApp messages the app sends appear here.',
    close: 'Close',
    to: 'To',
    galleryTitle: 'Gallery preview',
    invoiceTitle: 'Receipt / tax invoice',
    receiptTitle: 'Receipt',
    method: 'Paid by',
    methods: { cash: 'Cash', bank_transfer: 'Bank transfer', bit: 'Bit / PayBox', card: 'Card' } as Record<string, string>,
    invoiceNote: 'Sample document. In the live app the payment provider issues this.',
    contractSigned: 'Signed by',
    contractNote: 'In the live app this opens the signed PDF, which is also emailed to the client and the studio.',
    paid: 'Paid',
    tryForm: 'Try the enquiry form',
    backToLeads: 'Back to Leads',
  },
  he: {
    banner: 'גרסת הדגמה. הנתונים מתאפסים ברענון. לא נשלחים מיילים ולא מבוצעים תשלומים.',
    view: 'תצוגה',
    outbox: 'הודעות שנשלחו',
    outboxEmpty: 'עדיין לא נשלח דבר. מיילים והודעות וואטסאפ שהמערכת שולחת יופיעו כאן.',
    close: 'סגירה',
    to: 'אל',
    galleryTitle: 'תצוגת גלריה',
    invoiceTitle: 'קבלה / חשבונית מס',
    receiptTitle: 'קבלה',
    method: 'אמצעי תשלום',
    methods: { cash: 'מזומן', bank_transfer: 'העברה בנקאית', bit: 'ביט / פייבוקס', card: 'כרטיס אשראי' } as Record<string, string>,
    invoiceNote: 'מסמך לדוגמה. במערכת האמיתית ספק התשלומים מפיק אותו.',
    contractSigned: 'נחתם על ידי',
    contractNote: 'במערכת האמיתית נפתח כאן קובץ ה-PDF החתום, שנשלח גם ללקוח וגם לסטודיו.',
    paid: 'שולם',
    tryForm: 'לנסות את טופס הפנייה',
    backToLeads: 'חזרה ללידים',
  },
} as const;

function useView(): DemoView {
  return useSyncExternalStore(
    (cb) => demoClient.onUserChange(cb),
    () => currentView(),
  );
}

function useOutbox(): OutboxMessage[] {
  const [, force] = useState(0);
  useEffect(() => subscribeOutbox(() => force((n) => n + 1)), []);
  return getOutbox();
}

function useHash(): string {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener('hashchange', cb);
      return () => window.removeEventListener('hashchange', cb);
    },
    () => window.location.hash,
  );
}

/** Leads page ↔ the studio's public enquiry form, so a demo enquiry can be sent and then seen as a lead. */
function leadFormShortcut(hash: string, view: DemoView): 'form' | 'leads' | null {
  if (view !== 'admin') return null;
  if (/^#\/admin\/leads(\b|$|\?)/.test(hash)) return 'form';
  if (/^#\/inquire(\b|$|\?)/.test(hash)) return 'leads';
  return null;
}

function useInvoice(): DemoInvoice | null {
  return useSyncExternalStore(subscribeInvoice, getInvoice);
}


export function DemoBar() {
  const { i18n } = useTranslation();
  const lang = languageOf(i18n.language);
  const c = { ...COPY[lang], ...DEMO_VIEWS[lang] };
  const view = useView();
  const outbox = useOutbox();
  const invoice = useInvoice();
  const shortcut = leadFormShortcut(useHash(), view);
  const contract = useSyncExternalStore(subscribeContract, getContract);
  // Cash / bank transfer get a standalone receipt (קבלה); card payments the provider's tax invoice.
  const offlineReceipt = invoice?.method === 'cash' || invoice?.method === 'bank_transfer' || invoice?.method === 'bit';
  const vatSplit = invoice
    ? vatSplitFromDocument(invoice.amountMinor, offlineReceipt ? 'receipt' : 'tax_invoice_receipt', invoice.paidAt)
    : null;
  const vatPercent = Math.round((vatSplit?.vatRate ?? 0) * 100);
  const [outboxOpen, setOutboxOpen] = useState(false);
  const [seen, setSeen] = useState(0);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const unread = Math.max(0, outbox.length - seen);
  // The website's "Try it" window ticks its steps when these open.
  useEffect(() => {
    if (outboxOpen) noteOpened('outbox');
  }, [outboxOpen]);
  useEffect(() => {
    if (galleryOpen) noteOpened('gallery');
  }, [galleryOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setGalleryOpen(false);
      setOutboxOpen(false);
      closeInvoice();
      closeContract();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // Gallery and invoice links point at placeholder hosts. The artifact host may
  // take over clicks on external links (new tab / popup), so such links never
  // stay in the page: they are rewritten to in-page anchors (no target) and
  // open the sample gallery or invoice in place. window.open is covered too.
  useEffect(() => {
    const openDemoTarget = (url: string): boolean => {
      // The studio's hosted enquiry form (Leads → "Get leads"): open the demo's own
      // form in place. A new tab at the artifact origin would load a blank page.
      const hosted = hostedFormHash(url);
      if (hosted) {
        goToHash(hosted);
        return true;
      }
      if (url.startsWith(DEMO_GALLERY_HOST)) {
        setGalleryOpen(true);
        return true;
      }
      if (url.startsWith(DEMO_CONTRACT_HOST)) {
        const view = signedContractView(demoClient.ctx(), url.slice(DEMO_CONTRACT_HOST.length + 1));
        if (view) showContract(view);
        return true;
      }
      // A receipt sent by WhatsApp: no real message goes out, it is under "Sent messages".
      if (url.startsWith('https://wa.me/') && url.includes(DEMO_RECEIPT_TOKEN)) {
        setOutboxOpen(true);
        return true;
      }
      if (url.startsWith(DEMO_INVOICE_HOST)) {
        const inv = invoiceForPayment(demoClient.ctx(), url.slice(DEMO_INVOICE_HOST.length + 1));
        if (inv) showInvoice(inv);
        return true;
      }
      return false;
    };
    const rewrite = (root: Document | Element | DocumentFragment) => {
      root.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((a) => {
        const href = a.getAttribute('href') ?? '';
        const host = [DEMO_GALLERY_HOST, DEMO_INVOICE_HOST, DEMO_CONTRACT_HOST].find((h) => href.startsWith(h));
        if (!host) return;
        a.dataset.demoHref = href;
        a.setAttribute('href', `#demo-${host === DEMO_GALLERY_HOST ? 'gallery' : host === DEMO_INVOICE_HOST ? 'invoice' : 'contract'}`);
        a.removeAttribute('target');
        a.removeAttribute('rel');
      });
    };
    rewrite(document);
    const observer = new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === 'attributes') rewrite((r.target.parentNode as Element | null) ?? document);
        r.addedNodes.forEach((n) => {
          if (n instanceof Element) rewrite((n.parentNode as Element | null) ?? n);
        });
      }
    });
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['href'] });

    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a');
      const url = a?.dataset.demoHref ?? a?.getAttribute('href') ?? '';
      if (a && openDemoTarget(url)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    // Window capture runs before any document-level listener.
    window.addEventListener('click', onClick, true);
    const realOpen = window.open.bind(window);
    // An empty window opened first and given its address after (receipts) would stay blank here:
    // answer "no window", and the app opens the address itself, which lands in openDemoTarget.
    window.open = (url?: string | URL, ...rest) => (!url || openDemoTarget(String(url)) ? null : realOpen(url, ...rest));
    return () => {
      observer.disconnect();
      window.removeEventListener('click', onClick, true);
      window.open = realOpen;
    };
  }, []);

  return (
    <>
      <div className="demo-bar" role="region" aria-label="Demo controls" dir={directionOf(lang)}>
        <p className="demo-bar__note">
          <span className="demo-bar__badge">DEMO</span>
          {c.banner}
        </p>
        <div className="demo-bar__controls">
          <span className="demo-bar__label" id="demo-view-label">{c.view}</span>
          <div className="demo-seg" role="group" aria-labelledby="demo-view-label">
            <button type="button" aria-pressed={view === 'admin'} onClick={() => switchView('admin')}>{c.admin}</button>
            <button type="button" aria-pressed={view === 'client'} onClick={() => switchView('client')}>{c.client}</button>
          </div>
          {shortcut && (
            <a className="demo-btn" href={shortcut === 'form' ? '#/inquire' : '#/admin/leads'}>
              {shortcut === 'form' ? c.tryForm : c.backToLeads}
            </a>
          )}
          <button
            type="button"
            className="demo-btn"
            data-tour="demo-outbox"
            onClick={() => {
              setOutboxOpen((o) => !o);
              setSeen(outbox.length);
            }}
            aria-expanded={outboxOpen}
          >
            {c.outbox}
            {unread > 0 && <span className="demo-count">{unread}</span>}
          </button>
        </div>
      </div>

      {outboxOpen && (
        <div className="demo-panel" role="dialog" aria-label={c.outbox} dir={directionOf(lang)}>
          <div className="demo-panel__head">
            <h2>{c.outbox}</h2>
            <button type="button" className="demo-btn" onClick={() => setOutboxOpen(false)}>{c.close}</button>
          </div>
          {outbox.length === 0 ? (
            <p className="demo-muted">{c.outboxEmpty}</p>
          ) : (
            <ul className="demo-outbox">
              {outbox.map((m) => (
                <li key={m.id}>
                  <div className="demo-outbox__meta">
                    {c.to}: <span dir="ltr">{m.to}</span> · {new Date(m.at).toLocaleTimeString()}
                  </div>
                  <div className="demo-outbox__subject">{m.subject}</div>
                  <p className="demo-outbox__body">{m.body}</p>
                  {m.link && (
                    <a
                      className="demo-link"
                      href={m.link.href}
                      onClick={(e) => {
                        if (m.link?.href.startsWith(DEMO_GALLERY_HOST)) {
                          e.preventDefault();
                          setGalleryOpen(true);
                          return;
                        }
                        // Email links are opened by the recipient, who is not signed in.
                        signInAs('signed-out');
                        queryClient.clear();
                        setOutboxOpen(false);
                      }}
                    >
                      {m.link.label}
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {galleryOpen && (
        <div className="demo-modal" role="dialog" aria-modal="true" aria-label={c.galleryTitle}>
          <div className="demo-modal__inner demo-modal__inner--wide">
            <div className="demo-panel__head">
              <h2>{c.galleryTitle}</h2>
              <button type="button" className="demo-btn" onClick={() => setGalleryOpen(false)}>{c.close}</button>
            </div>
            <div className="demo-gallery">
              {demoGallery.map((g) => (
                <img key={g.src} src={g.src} alt={g.alt} loading="lazy" />
              ))}
            </div>
          </div>
        </div>
      )}

      {contract && (
        <div className="demo-modal" role="dialog" aria-modal="true" aria-label={contract.title}>
          <div className="demo-modal__inner demo-modal__inner--wide demo-contract" dir="auto">
            <div className="demo-panel__head">
              <h2>{contract.title}</h2>
              <button type="button" className="demo-btn" onClick={closeContract}>{c.close}</button>
            </div>
            <pre className="demo-contract__text">{contract.content}</pre>
            <p className="demo-contract__sig">
              {c.contractSigned}: <strong>{contract.signerName}</strong> ·{' '}
              {new Date(contract.signedAt).toLocaleString(localeFor(lang))}
            </p>
            <p className="demo-muted">{c.contractNote}</p>
          </div>
        </div>
      )}

      {invoice && (
        <div className="demo-modal" role="dialog" aria-modal="true" aria-label={offlineReceipt ? c.receiptTitle : c.invoiceTitle}>
          <div className="demo-modal__inner demo-invoice" dir={directionOf(lang)}>
            <div className="demo-panel__head">
              <h2>{offlineReceipt ? c.receiptTitle : c.invoiceTitle} #{invoice.number}</h2>
              <button type="button" className="demo-btn" onClick={closeInvoice}>{c.close}</button>
            </div>
            <dl className="demo-invoice__grid">
              <dt>Lumen &amp; Light Photography</dt>
              <dd dir="ltr">12 Yefet St, Jaffa · Licensed dealer 515551234</dd>
              <dt>{lang === 'he' ? 'לקוח' : 'Billed to'}</dt>
              <dd>{invoice.clientName}</dd>
              <dt>{lang === 'he' ? 'תאריך' : 'Date'}</dt>
              <dd>{new Date(invoice.paidAt).toLocaleDateString(localeFor(lang))}</dd>
              <dt>{lang === 'he' ? 'פריט' : 'Item'}</dt>
              <dd>{invoice.description}</dd>
              <dt>{c.method}</dt>
              <dd>{c.methods[invoice.method ?? 'card'] ?? invoice.method}</dd>
              {vatSplit && vatSplit.vatMinor !== 0 && (
                <>
                  <dt>{lang === 'he' ? 'לפני מע״מ' : 'Before VAT'}</dt>
                  <dd dir="ltr">{formatIls(vatSplit.pretaxMinor ?? 0)}</dd>
                  <dt>{lang === 'he' ? `מע״מ ${vatPercent}%` : `VAT ${vatPercent}%`}</dt>
                  <dd dir="ltr">{formatIls(vatSplit.vatMinor ?? 0)}</dd>
                </>
              )}
              <dt className="demo-invoice__total">{lang === 'he' ? 'סה״כ' : 'Total'}</dt>
              <dd className="demo-invoice__total" dir="ltr">{formatIls(invoice.amountMinor)} · {c.paid}</dd>
            </dl>
            <p className="demo-muted">{c.invoiceNote}</p>
          </div>
        </div>
      )}
    </>
  );
}
