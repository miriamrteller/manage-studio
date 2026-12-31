/**
 * The January launch offer on the website. JOINING_PRICES holds the same rows as JOINING_PRICES
 * in packages/shared/src/platformPlan.ts, which the app charges from (a test keeps the two equal).
 * FOUNDING_ANNUAL is the same year-1 amount as FOUNDING_ANNUAL_AGOROT. Each row runs to the end of
 * its last day, Israel time. After the last row the site shows the normal prices only.
 *
 * While a row runs, every price card (<div data-bill-scope>) keeps the Yearly / Monthly switch:
 * yearly shows founding annual (₪1,788 for year 1, then ₪2,388); monthly shows ₪149 for the first
 * 3 months, then ₪229. Lines marked data-joining-line="hero" or "final", and the FAQ item marked
 * data-joining-faq, show the offer too. No timers and no customer counts (owner).
 *
 * Search engines, link previews and browsers that block scripts read the page without running this
 * file, so each deploy writes the running offer into the pages themselves
 * (apps/marketing/scripts/joining-price-pages.mjs, which takes every word from here). What the page
 * says without an offer is kept beside it in data-normal-*. In a browser this script first puts that
 * back, then shows the offer of today's date, so a page deployed in January is right in February too.
 */
(function () {
  var JOINING_PRICES = [
    { lastDay: '2027-01-31', monthly: 149 }
  ];
  var NORMAL_MONTHLY = 229;
  var NORMAL_YEARLY = 2388;
  var FOUNDING_ANNUAL = 1788;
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
  function moneyEn(n) { return '₪' + n.toLocaleString('en'); }
  function moneyHe(n) { return n.toLocaleString('en') + ' ₪'; }
  function words(step) {
    var by = { en: dayText(step.lastDay, false), he: dayText(step.lastDay, true) };
    var up = { en: dayText(nextDay(step.lastDay), false), he: dayText(nextDay(step.lastDay), true) };
    var p = '₪' + step.monthly;
    var foundingEn = moneyEn(FOUNDING_ANNUAL);
    var foundingHe = moneyHe(FOUNDING_ANNUAL);
    var yearEn = moneyEn(NORMAL_YEARLY);
    var yearHe = moneyHe(NORMAL_YEARLY);
    return {
      tagMonth: { en: 'January launch offer', he: 'הצעת השקה לינואר' },
      tagYear: { en: 'Founding annual', he: 'שנתי מייסדים' },
      normalMonth: { en: 'Normal price: ₪' + NORMAL_MONTHLY + ' a month', he: 'המחיר הרגיל: ₪' + NORMAL_MONTHLY + ' לחודש' },
      normalYear: { en: 'Normal price: ' + yearEn + ' a year', he: 'המחיר הרגיל: ' + yearHe + ' לשנה' },
      price: { en: p, he: step.monthly + ' ₪' },
      perMonth: { en: 'a month', he: 'לחודש' },
      months: { en: 'for your first 3 months', he: 'ב־3 החודשים הראשונים' },
      yearNote: { en: foundingEn + ' for the first year, then ' + yearEn + ' a year.', he: foundingHe + ' לשנה הראשונה, ואחר כך ' + yearHe + ' לשנה.' },
      monthNote: { en: 'For your first 3 months, then ₪' + NORMAL_MONTHLY + ' a month.', he: 'ב־3 החודשים הראשונים, ואחר כך ₪' + NORMAL_MONTHLY + ' לחודש.' },
      final: FINAL,
      deadline: { en: 'Join by ' + by.en + '. The offer ends on ' + up.en + '.', he: 'מצטרפים עד ' + by.he + '. ההצעה מסתיימת ב־' + up.he + '.' },
      afterMonth: { en: 'After your 3 months: the normal price. We email you before it changes.', he: 'אחרי 3 החודשים: המחיר הרגיל. נשלח לכם מייל לפני השינוי.' },
      afterYear: { en: 'Year 1 is founding annual. Then the normal yearly price. We email you before it renews.', he: 'השנה הראשונה בשנתי מייסדים. אחר כך המחיר השנתי הרגיל. נשלח לכם מייל לפני החידוש.' },
      hero: { en: 'No card needed. Join by ' + by.en + ': ' + p + ' a month for 3 months, or founding annual ' + foundingEn + ' for year 1.', he: 'בלי כרטיס אשראי. מצטרפים עד ' + by.he + ': ' + p + ' לחודש ל־3 חודשים, או שנתי מייסדים ' + foundingHe + ' לשנה הראשונה.' },
      finalBox: { en: '14 days free. Join by ' + by.en + ' for ' + p + ' a month, or founding annual.', he: '14 ימים בחינם. מצטרפים עד ' + by.he + ' ב־' + p + ' לחודש, או בשנתי מייסדים.' }
    };
  }
  /* The offer's box above the price: one line each, [tag, class, words]. */
  function boxLines(w, yearly) {
    return [
      ['div', 'joining-tag', yearly ? w.tagYear : w.tagMonth],
      ['p', 'joining-normal', yearly ? w.normalYear : w.normalMonth],
      ['p', 'joining-deadline', w.deadline],
      ['p', 'joining-small', yearly ? w.afterYear : w.afterMonth]
    ];
  }

  /* The deploy runs this file with no page, to write the same words into the pages. */
  if (typeof document === 'undefined') {
    globalThis.joiningOffer = { today: function (now) { return current(israelDay(now)); }, words: words, boxLines: boxLines };
    return;
  }

  function isHe() { return (document.documentElement.lang || '').indexOf('he') === 0; }
  /* The words only: whether the line shows stays as it is (the Yearly / Monthly switch owns that). */
  function write(e, text) {
    e.setAttribute('data-he', text.he);
    e.setAttribute('data-en', text.en);
    e.textContent = isHe() ? text.he : text.en;
  }
  function say(e, text) {
    write(e, text);
    e.hidden = false;
  }
  function setPriceAmt(el, price) {
    var span = el.querySelector('span');
    if (span) write(span, price);
  }
  /* Takes out the offer that the deploy wrote into the page, back to the page's normal words. */
  function backToNormal() {
    document.querySelectorAll('.joining[data-offer-until]').forEach(function (e) { e.remove(); });
    document.querySelectorAll('[data-normal-he]').forEach(function (e) {
      write(e, { he: e.getAttribute('data-normal-he'), en: e.getAttribute('data-normal-en') });
      e.removeAttribute('data-normal-he');
      e.removeAttribute('data-normal-en');
    });
    document.querySelectorAll('[data-normal-hidden]').forEach(function (e) {
      e.hidden = true;
      e.removeAttribute('data-normal-hidden');
    });
  }

  var style = document.createElement('style');
  style.textContent = [
    '.joining{margin:0 0 14px}',
    '.joining-tag{display:inline-block;padding:4px 12px;border-radius:999px;background:rgba(91,108,255,.12);color:var(--indigo-text,#3F4BD8);font-size:13px;font-weight:700;margin:0 0 10px}',
    '.joining-normal{font-size:15px;color:var(--slate,#5A6178);margin:0 0 6px}',
    '.joining-small{font-size:14px;color:var(--slate,#5A6178);margin:0 0 4px}',
    '.joining-deadline{font-size:15px;font-weight:700;color:var(--ink,#0B1437);background:rgba(33,209,194,.16);border-radius:10px;padding:8px 12px;margin:10px 0}'
  ].join('\n');
  document.head.appendChild(style);

  function show() {
    backToNormal();
    var step = current(israelDay(new Date()));
    if (!step) return;
    var w = words(step);
    document.querySelectorAll('[data-bill-scope]').forEach(function (scope) {
      if (scope.querySelector('.joining')) return;
      var yearAmt = scope.querySelector('[data-bill-show="year"].price-amt, [data-bill-show="year"][style*="font-size:46px"]');
      var monthAmt = scope.querySelector('[data-bill-show="month"].price-amt, [data-bill-show="month"][style*="font-size:46px"]');
      if (!yearAmt) yearAmt = scope.querySelector('[data-bill-show="year"]');
      if (!monthAmt) monthAmt = scope.querySelector('[data-bill-show="month"]');
      if (yearAmt) setPriceAmt(yearAmt, w.price);
      if (monthAmt) setPriceAmt(monthAmt, w.price);
      scope.querySelectorAll('p.bill-note[data-bill-show="year"]').forEach(function (n) { write(n, w.yearNote); });
      scope.querySelectorAll('p.bill-note[data-bill-show="month"]').forEach(function (n) { write(n, w.monthNote); });
      var box = document.createElement('div');
      box.className = 'joining';
      var lines = boxLines(w, true).map(function (line) {
        var e = document.createElement(line[0]);
        e.className = line[1];
        box.appendChild(e);
        return e;
      });
      function paint() {
        var yearly = (scope.querySelector('.bill-switch button[aria-pressed="true"]') || {}).getAttribute
          ? scope.querySelector('.bill-switch button[aria-pressed="true"]').getAttribute('data-bill') !== 'month'
          : true;
        boxLines(w, yearly).forEach(function (line, i) { say(lines[i], line[2]); });
      }
      paint();
      scope.addEventListener('click', function (e) {
        if (e.target && e.target.closest && e.target.closest('.bill-switch button')) setTimeout(paint, 0);
      });
      var switchEl = scope.querySelector('.bill-switch');
      if (switchEl && switchEl.nextSibling) scope.insertBefore(box, switchEl.nextSibling);
      else scope.appendChild(box);
    });
    document.querySelectorAll('[data-joining-line="hero"]').forEach(function (e) { say(e, w.hero); });
    document.querySelectorAll('[data-joining-line="final"]').forEach(function (e) { say(e, w.finalBox); });
    document.querySelectorAll('[data-joining-faq]').forEach(function (e) {
      e.hidden = false;
      var sum = e.querySelector('summary');
      var p = e.querySelector('p');
      if (sum) say(sum, { en: 'What happens after the January launch offer?', he: 'מה קורה אחרי הצעת ההשקה לינואר?' });
      if (p) say(p, { en: 'Monthly: after 3 months the price is ₪229 a month. Founding annual: year 1 is ₪1,788, then ₪2,388 a year. We email you before it changes.', he: 'חודשי: אחרי 3 חודשים המחיר הוא ₪229 לחודש. שנתי מייסדים: השנה הראשונה 1,788 ₪, ואחר כך 2,388 ₪ לשנה. נשלח לכם מייל לפני השינוי.' });
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show);
  else show();
})();
