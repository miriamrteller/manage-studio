/**
 * The joining price on the website (owner, 26 Dec 2026). JOINING_PRICES holds the same rows as
 * JOINING_PRICES in packages/shared/src/platformPlan.ts, which the app charges from (a test keeps
 * the two equal). Each row runs to the end of its last day, Israel time; the next row starts at
 * midnight. After the last row the site shows the normal prices only (the Yearly / Monthly switch).
 *
 * While a row runs, every price card (<div data-bill-scope>) shows, top to bottom: the "Joining
 * price" tag, "Normal price: ₪229 a month" (plain, not crossed out), the joining price big with
 * "for your first 12 months" and "Final price, nothing added", "Join by <last day>. The price goes
 * up on <next day>." highlighted, and "After your 12 months: the normal price. We email you
 * before it changes." Lines marked data-joining-line="hero" or "final", and the FAQ item marked
 * data-joining-faq, show the joining price too. No timers and no customer counts (owner).
 * Without this script the normal prices show.
 */
(function () {
  var JOINING_PRICES = [
    { lastDay: '2027-01-31', monthly: 99 },
    { lastDay: '2027-02-28', monthly: 149 },
    { lastDay: '2027-03-31', monthly: 189 }
  ];
  var NORMAL_MONTHLY = 229;
  /* The same words as price-switch.js PRICE_NOTE (one place for "incl. VAT" later). */
  var FINAL = { en: 'Final price, nothing added', he: 'מחיר סופי, בלי תוספות' };
  var MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var MONTHS_HE = ['בינואר', 'בפברואר', 'במרץ', 'באפריל', 'במאי', 'ביוני', 'ביולי', 'באוגוסט', 'בספטמבר', 'באוקטובר', 'בנובמבר', 'בדצמבר'];

  function israelDay(now) {
    var parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
    var get = function (t) { return parts.filter(function (p) { return p.type === t; })[0].value; };
    return get('year') + '-' + get('month') + '-' + get('day');
  }
  function current(day) {
    for (var i = 0; i < JOINING_PRICES.length; i += 1) if (day <= JOINING_PRICES[i].lastDay) return JOINING_PRICES[i];
    return null;
  }
  function nextDay(iso) {
    var d = new Date(iso + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10);
  }
  function dayText(iso, he) {
    var m = Number(iso.slice(5, 7)) - 1;
    var d = Number(iso.slice(8, 10));
    return he ? d + ' ' + MONTHS_HE[m] : d + ' ' + MONTHS_EN[m];
  }
  function words(step) {
    var by = { en: dayText(step.lastDay, false), he: dayText(step.lastDay, true) };
    var up = { en: dayText(nextDay(step.lastDay), false), he: dayText(nextDay(step.lastDay), true) };
    var p = '₪' + step.monthly;
    return {
      tag: { en: 'Joining price', he: 'מחיר הצטרפות' },
      normal: { en: 'Normal price: ₪' + NORMAL_MONTHLY + ' a month', he: 'המחיר הרגיל: ₪' + NORMAL_MONTHLY + ' לחודש' },
      price: { en: p, he: p },
      perMonth: { en: 'a month', he: 'לחודש' },
      months: { en: 'for your first 12 months', he: 'ב־12 החודשים הראשונים' },
      final: FINAL,
      deadline: { en: 'Join by ' + by.en + '. The price goes up on ' + up.en + '.', he: 'מצטרפים עד ' + by.he + '. ב־' + up.he + ' המחיר עולה.' },
      after: { en: 'After your 12 months: the normal price. We email you before it changes.', he: 'אחרי 12 החודשים: המחיר הרגיל. נשלח לכם מייל לפני השינוי.' },
      hero: { en: 'No card needed. Join by ' + by.en + ' and pay ' + p + ' a month for your first year.', he: 'בלי כרטיס אשראי. מצטרפים עד ' + by.he + ' ומשלמים ' + p + ' לחודש בשנה הראשונה.' },
      finalBox: { en: '14 days free. Join by ' + by.en + ' for ' + p + ' a month.', he: '14 ימים בחינם. מצטרפים עד ' + by.he + ' ב־' + p + ' לחודש.' }
    };
  }
  function isHe() { return (document.documentElement.lang || '').indexOf('he') === 0; }
  function el(tag, cls, text, style) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (style) e.setAttribute('style', style);
    if (text) {
      e.setAttribute('data-he', text.he);
      e.setAttribute('data-en', text.en);
      e.textContent = isHe() ? text.he : text.en;
    }
    return e;
  }
  function say(e, text) {
    e.setAttribute('data-he', text.he);
    e.setAttribute('data-en', text.en);
    e.textContent = isHe() ? text.he : text.en;
    e.hidden = false;
  }

  var style = document.createElement('style');
  style.textContent = [
    '.joining{margin:0 0 14px}',
    '.joining-tag{display:inline-block;padding:4px 12px;border-radius:999px;background:rgba(91,108,255,.12);color:var(--indigo,#5B6CFF);font-size:13px;font-weight:700;margin:0 0 10px}',
    '.joining-normal{font-size:15px;color:var(--slate,#5A6178);margin:0 0 6px}',
    '.joining-amt{font-family:Rubik,sans-serif;font-weight:800;font-size:46px;line-height:1;margin:0 0 6px}',
    '.joining-amt small{font-size:16px;font-weight:400;color:var(--slate,#5A6178)}',
    '.joining-small{font-size:14px;color:var(--slate,#5A6178);margin:0 0 4px}',
    '.joining-deadline{font-size:15px;font-weight:700;color:var(--ink,#0B1437);background:rgba(33,209,194,.16);border-radius:10px;padding:8px 12px;margin:10px 0}'
  ].join('\n');
  document.head.appendChild(style);

  function show() {
    var step = current(israelDay(new Date()));
    if (!step) return;
    var w = words(step);
    document.querySelectorAll('[data-bill-scope]').forEach(function (scope) {
      if (scope.querySelector('.joining')) return;
      scope.querySelectorAll('.bill-switch, [data-bill-show], [data-price-note]').forEach(function (x) { x.hidden = true; x.style.display = 'none'; });
      var box = el('div', 'joining');
      box.appendChild(el('div', 'joining-tag', w.tag));
      box.appendChild(el('p', 'joining-normal', w.normal));
      var amt = el('div', 'joining-amt');
      amt.appendChild(el('span', '', w.price));
      amt.appendChild(document.createTextNode(' '));
      amt.appendChild(el('small', '', w.perMonth));
      box.appendChild(amt);
      box.appendChild(el('p', 'joining-small', w.months));
      box.appendChild(el('p', 'joining-small', w.final));
      box.appendChild(el('p', 'joining-deadline', w.deadline));
      box.appendChild(el('p', 'joining-small', w.after));
      var anchor = scope.querySelector('.bill-switch');
      scope.insertBefore(box, anchor || scope.firstChild);
    });
    document.querySelectorAll('[data-joining-line="hero"]').forEach(function (e) { say(e, w.hero); });
    document.querySelectorAll('[data-joining-line="final"]').forEach(function (e) { say(e, w.finalBox); });
    document.querySelectorAll('[data-joining-faq]').forEach(function (e) { e.hidden = false; });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show);
  else show();
})();
