/**
 * Where a visitor came from, kept until they sign up (owner, 1 Jan 2027). A shared link lands on a
 * page with ?from=<tag> (https://opalswift.com/?from=status). The tag is remembered in this browser
 * and put on every link to sign-up, so a visitor who first looks around, or comes back another day,
 * still signs up with it. Sign-up keeps it with the studio (tenants.signup_from).
 *
 * - Only the tag is kept, never anything about the person, and for KEEP_DAYS at most.
 * - A field page's own from=photographer moves to field=photographer, which still opens the set-up
 *   on that kind of business (wizardFields.ts).
 * - start=1 says the visitor pressed a sign-up button here, so the app opens the form and never
 *   sends them back to this site as it may for a link shared elsewhere.
 * - Loaded by index.html and the blog, and on every other page by topbar.js. start-box.js and try.js open
 *   sign-up by themselves and ask window.opalVisitTag first.
 */
(function () {
  var KEY = 'os_visit_from';
  var KEEP_DAYS = 30;
  var SIGNUP = /^https:\/\/app\.opalswift\.com\/(signup|create-studio)(?=[?#]|$)/;

  /* The same rule as normaliseSignupFrom (packages/shared/src/selfServeSignup.ts). */
  function clean(value) {
    value = String(value || '').trim().toLowerCase();
    return /^[a-z0-9-]{1,40}$/.test(value) ? value : '';
  }

  var tag = '';
  /* The field pages link to the contact form as /?from=<page>#contact: that is a page, not a visit. */
  if (location.hash !== '#contact') tag = clean(new URLSearchParams(location.search).get('from'));
  try {
    if (tag) {
      localStorage.setItem(KEY, JSON.stringify({ tag: tag, at: Date.now() }));
    } else {
      var kept = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (kept && Date.now() - kept.at < KEEP_DAYS * 86400000) tag = clean(kept.tag);
      else localStorage.removeItem(KEY);
    }
  } catch (e) { /* Storage blocked: the tag still works on this page. */ }

  /** A sign-up address with the visit's tag on it; any other address comes back as it was. */
  window.opalVisitTag = function (href) {
    if (!tag || !SIGNUP.test(href)) return href;
    var url = new URL(href);
    var page = url.searchParams.get('from');
    if (page === tag) return href;
    if (page && !url.searchParams.get('field')) url.searchParams.set('field', page);
    url.searchParams.set('from', tag);
    url.searchParams.set('start', '1');
    return url.toString();
  };

  /* Set as the link is used, so links added or changed later are covered too. */
  function onUse(event) {
    var link = event.target.closest && event.target.closest('a[href]');
    if (!link) return;
    var href = window.opalVisitTag(link.href);
    if (href !== link.href) link.href = href;
  }
  ['pointerdown', 'click', 'auxclick', 'contextmenu'].forEach(function (type) { document.addEventListener(type, onUse, true); });
})();
