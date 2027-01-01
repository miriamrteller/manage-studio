/**
 * Where a visitor came from, until they sign up (owner, 1 Jan 2027). A shared link lands on a page
 * with ?from=<tag> (https://opalswift.com/?from=status). The tag goes on every link to sign-up, so
 * a visitor who looks around first still signs up with it. Sign-up keeps it with the studio
 * (tenants.signup_from).
 *
 * - Nothing is kept on the visitor's device: links to our own pages carry the tag as ?visit=<tag>.
 *   Someone who comes back another day without the link has no tag.
 * - A field page's own from=photographer moves to field=photographer, which still opens the set-up
 *   on that kind of business (wizardFields.ts).
 * - start=1 says the visitor pressed a sign-up button here, so the app opens the form and never
 *   sends them back to this site as it may for a link shared elsewhere.
 * - Loaded by index.html and the blog, and on every other page by topbar.js. start-box.js and try.js open
 *   sign-up by themselves and ask window.opalVisitTag first.
 */
(function () {
  var SIGNUP = /^https:\/\/app\.opalswift\.com\/(signup|create-studio)(?=[?#]|$)/;

  /* The same rule as normaliseSignupFrom (packages/shared/src/selfServeSignup.ts). */
  function clean(value) {
    value = String(value || '').trim().toLowerCase();
    return /^[a-z0-9-]{1,40}$/.test(value) ? value : '';
  }

  var here = new URLSearchParams(location.search);
  /* The field pages link to the contact form as /?from=<page>#contact: that is a page, not a visit. */
  var tag = clean(here.get('visit')) || (location.hash === '#contact' ? '' : clean(here.get('from')));

  /** A sign-up or own-page address with the visit's tag on it; any other address comes back as it was. */
  window.opalVisitTag = function (href) {
    if (!tag) return href;
    var url;
    try { url = new URL(href); } catch (e) { return href; }
    if (SIGNUP.test(href)) {
      var page = url.searchParams.get('from');
      if (page === tag) return href;
      if (page && !url.searchParams.get('field')) url.searchParams.set('field', page);
      /* Straight to the form, which keeps the tag: the app's /signup passed on the field alone (1 Jan 2027). */
      url.pathname = '/create-studio';
      url.searchParams.set('from', tag);
      url.searchParams.set('start', '1');
      return url.toString();
    }
    if (url.origin !== location.origin || url.searchParams.get('visit')) return href;
    /* A jump within this page stays one. A link with its own ? (the blog's next page) is not a jump. */
    if (url.pathname === location.pathname && (url.search === location.search || (url.hash && !url.search))) return href;
    url.searchParams.set('visit', tag);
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
