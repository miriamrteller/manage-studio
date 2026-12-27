/**
 * Yearly / Monthly price switch (owner, 23 Dec 2026): one price at a time, yearly first.
 *   <div data-bill-scope>
 *     <div class="bill-switch" role="group" data-he-label="…" data-en-label="…">
 *       <button type="button" data-bill="year" aria-pressed="true">…</button>
 *       <button type="button" data-bill="month" aria-pressed="false">…</button>
 *     </div>
 *     <… data-bill-show="year">…</…>  <… data-bill-show="month" hidden>…</…>
 *   </div>
 * Without this script the yearly price shows, with its yearly total.
 */
(function () {
  var style = document.createElement('style');
  style.textContent = [
    '.bill-switch{display:inline-flex;padding:3px;border-radius:999px;background:rgba(11,20,55,.06);margin:0 0 14px}',
    '.bill-switch button{border:0;background:transparent;padding:7px 16px;border-radius:999px;font:inherit;font-size:14px;font-weight:600;color:var(--slate,#5A6178);cursor:pointer}',
    '.bill-switch button[aria-pressed=true]{background:#fff;color:var(--ink,#0B1437);box-shadow:0 1px 3px rgba(11,20,55,.15)}',
    '.bill-switch button:focus-visible{outline:2px solid var(--ink,#0B1437);outline-offset:2px}',
    '.bill-note{font-size:14px;color:var(--slate,#5A6178);margin:0 0 6px}',
    '.bill-extra{font-size:14px;color:var(--slate,#5A6178);margin:0 0 14px}',
    '[data-bill-show][hidden]{display:none!important}'
  ].join('\n');
  document.head.appendChild(style);

  function setBill(scope, bill) {
    scope.querySelectorAll('.bill-switch button').forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-bill') === bill ? 'true' : 'false');
    });
    scope.querySelectorAll('[data-bill-show]').forEach(function (el) {
      el.hidden = el.getAttribute('data-bill-show') !== bill;
    });
  }
  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest && e.target.closest('.bill-switch button');
    if (!btn) return;
    var scope = btn.closest('[data-bill-scope]');
    if (scope) setBill(scope, btn.getAttribute('data-bill'));
  });

  /*
   * The line by every price, written once here (owner, 26 Dec 2026). OpalSwift is an osek patur,
   * so no VAT is added: "Final price, nothing added". When it becomes an osek murshe the prices
   * stay the same and this becomes "incl. VAT" (owner): change it here only.
   */
  var PRICE_NOTE = { en: 'Final price, nothing added.', he: 'מחיר סופי, בלי תוספות.' };

  /* The group's spoken name and the price line follow the page language. */
  function labels() {
    var he = (document.documentElement.lang || '').indexOf('he') === 0;
    document.querySelectorAll('[data-he-label]').forEach(function (el) {
      el.setAttribute('aria-label', el.getAttribute(he ? 'data-he-label' : 'data-en-label'));
    });
    document.querySelectorAll('[data-price-note]').forEach(function (el) {
      el.setAttribute('data-he', PRICE_NOTE.he);
      el.setAttribute('data-en', PRICE_NOTE.en);
      el.textContent = he ? PRICE_NOTE.he : PRICE_NOTE.en;
    });
  }
  new MutationObserver(labels).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  labels();
})();
