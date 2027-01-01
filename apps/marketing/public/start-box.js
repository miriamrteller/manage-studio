/**
 * The email box beside "Try it free" (owner, 29 Dec 2026), on the first screen of the home page
 * and every page for a kind of business, and at the end of every blog article. It takes the place of the main button in .hero-cta:
 *
 *   type an email, press Try it free: the email goes to HQ's Leads (POST /api/start) and
 *   sign-up opens on app.opalswift.com with it filled in. An empty box just opens sign-up.
 *
 * - The tick is optional and starts empty: only a tick lets OpalSwift send news and offers
 *   (Communications Law §30A). Its words are signup_lead.news_consent in
 *   packages/shared/src/i18n, kept with each yes; a test holds the two equal.
 * - Saving never holds anyone up: sign-up opens after SAVE_WAIT_MS at the latest.
 * - The email travels to sign-up after the #, which browsers never send to a server.
 * - Without this script the page keeps its plain button.
 * - The mark that shows where the keyboard is comes from /base.css, as on the rest of the page.
 */
(function () {
  var SIGNUP = 'https://app.opalswift.com/create-studio';
  var SAVE_WAIT_MS = 2500;
  var WORDS = {
    label: { en: 'Your email', he: 'האימייל שלכם' },
    button: { en: 'Try it free', he: 'נסו בחינם' },
    tick: { en: 'Email me a reminder, tips and offers from OpalSwift. I can stop at any time.', he: 'שלחו לי במייל תזכורת, טיפים והצעות מ־OpalSwift. אפשר להפסיק בכל עת.' },
    keep: { en: 'We keep your email to set up your trial and answer you.', he: 'אנחנו שומרים את האימייל כדי להקים את הניסיון ולענות לכם.' },
    privacy: { en: 'Privacy policy', he: 'מדיניות פרטיות' },
    bad: { en: 'Check your email address: something is missing.', he: 'כדאי לבדוק את האימייל: משהו חסר.' }
  };
  /* The same check as functions/api/start.js. */
  var EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]{2,}$/;

  var cta = document.querySelector('.hero-cta');
  var main = cta && cta.querySelector('a.btn-primary');
  if (!main) return;

  var style = document.createElement('style');
  style.textContent = [
    '.start{max-width:520px;margin:0 0 16px}',
    '.start-row{display:flex;align-items:center;background:#fff;border:1.5px solid #7C8398;border-radius:999px;padding:5px;box-shadow:0 10px 30px -16px rgba(11,20,55,.35)}',
    '.start-row:focus-within{border-color:#4A58E8}',
    '.start-row input{flex:1 1 0;width:0;min-width:0;border:0;border-radius:999px;background:transparent;font:500 17px Heebo,Inter,sans-serif;color:var(--ink,#0B1437);padding:10px 18px}',
    '.start-row input::placeholder{color:#5A6178;opacity:1}',
    '.start-row button{border:0;cursor:pointer;font-family:inherit;white-space:nowrap;padding:13px 26px}',
    '.start-row button[disabled]{opacity:.7;cursor:default}',
    '.start-tick{display:flex;gap:10px;align-items:flex-start;margin-top:12px;font-size:15px;line-height:1.45;color:var(--ink,#0B1437);cursor:pointer}',
    '.start-tick input{flex:0 0 24px;width:24px;height:24px;margin:-1px 0 0;accent-color:#4A58E8;cursor:pointer}',
    '.start-keep{font-size:13px;color:var(--slate,#5A6178);margin:8px 0 0}',
    '.start-keep a,.start-how a{color:var(--indigo-text,#3F4BD8);font-weight:600;text-decoration:underline}',
    '.start-how{font-size:15px;margin:0 0 18px}',
    '.start-error{color:#B42318;font-size:14.5px;font-weight:600;margin:8px 0 0}',
    '.start-error[hidden]{display:none}',
    '.start[data-bad] .start-row{border-color:#B42318}',
    '.start-extra{position:absolute;inset-inline-start:-10000px;width:1px;height:1px;overflow:hidden}',
    '@media(max-width:600px){.start-row button{padding:12px 18px}.start-row input{padding:9px 14px}}'
  ].join('\n');
  document.head.appendChild(style);

  var isHe = function () { return (document.documentElement.lang || '').indexOf('he') === 0; };
  /* An element whose words follow the page's language switch (data-he / data-en). */
  function el(tag, className, text) {
    var e = document.createElement(tag);
    if (className) e.className = className;
    if (text) {
      e.setAttribute('data-he', text.he);
      e.setAttribute('data-en', text.en);
      e.textContent = isHe() ? text.he : text.en;
    }
    return e;
  }

  var page = (location.pathname.split('/').pop() || '').replace(/\.html$/, '').toLowerCase().replace(/[^a-z0-9-]/g, '') || 'home';
  if (page === 'index') page = 'home';
  /* Every blog article is one place, "blog" (SIGNUP_PAGES). */
  if (/^\/(en\/)?blog(\/|$)/.test(location.pathname)) page = 'blog';

  var form = el('form', 'start');
  form.noValidate = true;
  var row = el('div', 'start-row');
  var input = el('input');
  input.type = 'email';
  input.name = 'email';
  input.id = 'start-email';
  input.dir = 'auto';
  input.maxLength = 254;
  input.setAttribute('autocomplete', 'email');
  var button = el('button', 'btn btn-primary', WORDS.button);
  button.type = 'submit';
  row.appendChild(input);
  row.appendChild(button);

  var error = el('p', 'start-error', WORDS.bad);
  error.id = 'start-error';
  error.setAttribute('role', 'alert');
  error.hidden = true;

  var tick = el('label', 'start-tick');
  var news = el('input');
  news.type = 'checkbox';
  news.name = 'news';
  tick.appendChild(news);
  tick.appendChild(el('span', '', WORDS.tick));

  var keep = el('p', 'start-keep');
  keep.appendChild(el('span', '', WORDS.keep));
  keep.appendChild(document.createTextNode(' '));
  var privacy = el('a', '', WORDS.privacy);
  privacy.href = '/privacy';
  keep.appendChild(privacy);

  /* A field no person sees or fills in (functions/api/start.js). */
  var extra = el('div', 'start-extra');
  extra.setAttribute('aria-hidden', 'true');
  var trap = el('input');
  trap.type = 'text';
  trap.name = 'extra';
  trap.tabIndex = -1;
  trap.setAttribute('autocomplete', 'off');
  extra.appendChild(trap);

  [row, error, tick, keep, extra].forEach(function (e) { form.appendChild(e); });
  cta.parentNode.insertBefore(form, cta);
  main.remove();
  var joining = document.querySelector('[data-joining-line="hero"]');
  var how = cta.querySelector('a');
  if (joining && how) {
    /* Home page: "See how it works" is a link under the price line. */
    joining.style.margin = '0 0 10px';
    how.className = '';
    cta.className = 'start-how';
    joining.parentNode.insertBefore(cta, joining.nextSibling);
  }

  function label() {
    var words = isHe() ? WORDS.label.he : WORDS.label.en;
    input.placeholder = words;
    input.setAttribute('aria-label', words);
  }
  new MutationObserver(label).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  label();

  function setBad(bad) {
    error.hidden = !bad;
    if (bad) {
      form.setAttribute('data-bad', '');
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', 'start-error');
    } else {
      form.removeAttribute('data-bad');
      input.removeAttribute('aria-invalid');
      input.removeAttribute('aria-describedby');
    }
  }
  input.addEventListener('input', function () { setBad(false); });

  function signupUrl(email, lang, ticked) {
    var url = SIGNUP + '?' + (page === 'home' ? '' : 'from=' + page + '&') + 'lang=' + lang;
    if (window.opalVisitTag) url = window.opalVisitTag(url);
    return email ? url + '#email=' + encodeURIComponent(email) + (ticked ? '&news=' + lang : '') : url;
  }

  var shownAt = Date.now();
  var going = false;
  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (going) return;
    var email = input.value.trim();
    var lang = isHe() ? 'he' : 'en';
    if (email && !EMAIL_RE.test(email)) {
      setBad(true);
      input.focus();
      return;
    }
    var url = signupUrl(email, lang, news.checked);
    if (!email) {
      location.href = url;
      return;
    }
    going = true;
    button.disabled = true;
    var left = false;
    var go = function () {
      if (left) return;
      left = true;
      location.href = url;
    };
    setTimeout(go, SAVE_WAIT_MS);
    try {
      /* keepalive: the save finishes even if this page has already moved on. */
      fetch('/api/start', {
        method: 'POST',
        keepalive: true,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: email, news: news.checked, language: lang, page: page, extra: trap.value, open_ms: Date.now() - shownAt })
      }).then(go, go);
    } catch (e) {
      go();
    }
  });
  /* Back from sign-up: the box works again, with the email still in it. */
  window.addEventListener('pageshow', function () {
    going = false;
    button.disabled = false;
  });
})();
