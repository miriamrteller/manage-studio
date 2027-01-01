/**
 * OpalSwift shared topbar
 * Each skin page sets: window.OPAL_SKIN = { he: "לצלמים", en: "for Photographers" }
 * Then includes: <nav id="opal-nav"></nav>  +  <script src="/topbar.js"></script>
 *
 * Language contract:
 *   - English by default; Hebrew when the browser's first language is Hebrew
 *   - ?lang=en or ?lang=he in the address wins for that visit (not saved)
 *   - A language the visitor picks with the button is kept in localStorage 'os_lang_choice'
 *     and wins on every page. The detected language is never saved.
 *   - applyLang() is called after nav is injected, so buttons always exist
 *   - window.setLang() is exposed globally for button onclick handlers
 */
(function () {
  /* ── helpers ────────────────────────────────────────────── */
  /* English unless the browser's first language is Hebrew ('iw' is the old code). */
  function browserLang() {
    var l = ((navigator.languages && navigator.languages[0]) || navigator.language || navigator.userLanguage || '').toLowerCase();
    return (l.indexOf('he') === 0 || l.indexOf('iw') === 0) ? 'he' : 'en';
  }

  function getSavedLang() {
    var saved = null;
    /* ?lang=en or ?lang=he in the address wins for this visit (not saved). */
    try {
      var asked = new URLSearchParams(location.search).get('lang');
      if (asked === 'he' || asked === 'en') return asked;
    } catch (e) {}
    try {
      saved = localStorage.getItem('os_lang_choice');
      /* The old keys also held auto-detected values, so they are not a choice: drop them. */
      localStorage.removeItem('os_lang');
      localStorage.removeItem('os-lang');
    } catch (e) {}
    if (saved === 'he' || saved === 'en') return saved;
    return browserLang();
  }

  function applyLang(lang) {
    var isHe = lang === 'he';
    document.documentElement.lang = lang;
    document.documentElement.dir = isHe ? 'rtl' : 'ltr';
    if (document.body) {
      document.body.dir  = isHe ? 'rtl' : 'ltr';
      document.body.lang = lang;
    }
    var btnHe = document.getElementById('btn-he');
    var btnEn = document.getElementById('btn-en');
    if (btnHe) { btnHe.classList.toggle('active', isHe); btnHe.setAttribute('aria-pressed', String(isHe)); }
    if (btnEn) { btnEn.classList.toggle('active', !isHe); btnEn.setAttribute('aria-pressed', String(!isHe)); }
    document.querySelectorAll('[data-he]').forEach(function (el) {
      var val = isHe ? el.getAttribute('data-he') : el.getAttribute('data-en');
      if (val !== null) el.innerHTML = val;
    });
    // Names only screen readers say follow the page language as well.
    document.querySelectorAll('[data-he-label]').forEach(function (el) {
      el.setAttribute('aria-label', el.getAttribute(isHe ? 'data-he-label' : 'data-en-label'));
    });
    // Links with a page per language (the blog) follow the page language.
    document.querySelectorAll('[data-he-href]').forEach(function (el) {
      el.setAttribute('href', el.getAttribute(isHe ? 'data-he-href' : 'data-en-href'));
    });
    // The search description follows the page language too (build-seo.mjs writes both).
    var desc = document.querySelector('meta[name="description"]');
    var d = desc && desc.getAttribute(isHe ? 'data-he-content' : 'data-en-content');
    if (d) desc.setAttribute('content', d);
  }

  /* expose globally so onclick="setLang('en',true)" works on every page */
  window.setLang = function (lang, remember) {
    applyLang(lang);
    /* The button of the language in use is hidden: the keyboard moves on to the other one. */
    var other = document.getElementById(lang === 'he' ? 'btn-en' : 'btn-he');
    if (remember && other) other.focus();
    if (remember) { try { localStorage.setItem('os_lang_choice', lang); } catch (e) {} }
  };

  /* ── nav HTML ───────────────────────────────────────────── */
  var skin = window.OPAL_SKIN || null;
  /* page name for sign-up's "from" hint (starts the wizard on that kind of business), e.g. art-class */
  var page = (location.pathname.split('/').pop() || '').replace(/\.html$/, '').replace(/[^a-z0-9-]/gi, '') || 'site';
  var subHTML = skin
    ? '<span class="sub" data-he="' + skin.he + '" data-en="' + skin.en + '">' + skin.he + '</span>'
    : '';

  var html =
    '<div class="wrap nav-in">' +
    '  <a class="logo" href="/">' +
    '    <img src="/opalswift_color_final.svg" class="gem" alt="">' +
    '    OpalSwift' + subHTML +
    '  </a>' +
    '  <div class="nav-cta">' +
    '    <div class="lang-toggle" role="group" data-he-label="שפה" data-en-label="Language">' +
    '      <button type="button" id="btn-he" lang="he" onclick="setLang(\'he\', true)">עברית</button>' +
    '      <button type="button" id="btn-en" lang="en" aria-label="EN, English" onclick="setLang(\'en\', true)">EN</button>' +
    '    </div>' +
    '    <a href="/blog" class="nav-signin nav-blog" data-he-href="/blog" data-en-href="/en/blog" data-he="בלוג" data-en="Blog">בלוג</a>' +
    '    <a href="https://app.opalswift.com" class="nav-signin" data-he="כניסה" data-en="Sign in">כניסה</a>' +
    '    <a href="https://app.opalswift.com/create-studio?from=' + page + '" class="btn btn-primary" style="padding:10px 20px"' +
    '       data-he="נסו בחינם" data-en="Try it free">נסו בחינם</a>' +
    '  </div>' +
    '</div>';

  /* ── favicon ────────────────────────────────────────────── */
  function injectFavicon() {
    if (document.querySelector('link[rel~="icon"]')) return; /* already set */
    var link = document.createElement('link');
    link.rel  = 'icon';
    link.type = 'image/png';
    link.href = '/favicon-64.png';
    document.head.appendChild(link);
  }

  /* ── CSS ────────────────────────────────────────────────── */
  var styleTag = document.createElement('style');
  styleTag.textContent = [
    'html,body{overflow-x:hidden;max-width:100%}',
    '*{box-sizing:border-box}',
    '.logo .gem{width:30px;height:30px;display:inline-block;vertical-align:middle}',
    '.nav-cta{display:flex;align-items:center;gap:12px}',
    /* hide the ACTIVE language button; show only the opposite one */
    '.lang-toggle button.active{display:none}',
    '.lang-toggle button{display:inline-block}',
    '.nav-signin{color:inherit;text-decoration:none;font-size:15px;font-weight:600;white-space:nowrap}',
    '.nav-signin:hover{text-decoration:underline}',
    /* no room for the Blog link on small phones: it stays on wider screens */
    '@media(max-width:560px){.nav-blog{display:none}}',
    /* the narrowest screens, and 400% zoom: sign-in is in the footer as well */
    '@media(max-width:360px){.nav-cta .nav-signin{display:none}}',
    '@media(max-width:640px){',
    '  html,body{overflow-x:hidden}',
    '  .nav-in{height:58px}',
    '  .logo .sub{display:none}',
    '  .lang-toggle button{padding:5px 9px;font-size:11px}',
    '  .lang-toggle{border-radius:8px}',
    '  .nav-cta .btn{padding:8px 14px;font-size:13px;white-space:nowrap}',
    '  .nav-signin{font-size:13px}',
    '  .back-bar{padding:14px 0 0}',
    '  .back-link{font-size:13px}',
    '}',
    '@media(max-width:480px){',
    '  #opal-nav .nav-in{gap:8px;padding:0 16px}',
    '  .nav-cta{gap:8px}',
    '  .nav-cta .btn{padding:7px 10px!important;font-size:12px}',
    '  .nav-signin{font-size:12px}',
    '  .logo{font-size:18px}',
    '}'
  ].join('\n');
  document.head.appendChild(styleTag);

  /* ── where the visitor came from (visit-tag.js) ─────────── */
  var visitTag = document.createElement('script');
  visitTag.src = '/visit-tag.js';
  document.head.appendChild(visitTag);

  /* ── inject ─────────────────────────────────────────────── */
  function inject() {
    var nav = document.getElementById('opal-nav');
    if (nav) {
      nav.setAttribute('data-he-label', 'ראשי');
      nav.setAttribute('data-en-label', 'Main');
      nav.innerHTML = html;
    }
    injectFavicon();
    /* Apply saved (or browser-detected) language NOW that buttons exist */
    applyLang(getSavedLang());
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', inject);
  } else {
    inject();
  }
})();
