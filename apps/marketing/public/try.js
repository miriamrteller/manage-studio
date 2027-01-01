/**
 * "Try it": an example studio with made-up data, opened over the page.
 *
 * The example studios are the app's own browser-only demo builds (apps/web/src/demo),
 * built into /try/<id>/ by scripts/build-try.mjs when the site is deployed. They run
 * entirely in the visitor's browser: no database, no emails, no payments.
 *
 * Include with <script src="/try.js" defer></script>. It adds a "See an example" button
 * ("לראות דוגמה"; not "Try it", which is too close to "Try it free", the real trial) to:
 *   - each edition tile on the home page (a.edition),
 *   - each field card on the "Choose your field" page (.skin-card),
 *   - the hero buttons of an edition page (.hero-cta).
 * Only editions with an example studio get a button.
 *
 * A field page whose own example studio exists (VIDEOS) also gets a short silent video of
 * the 1-minute tour in place of the hero's picture (.hero .mock). Pressing it opens the
 * example studio with the tour. The videos are recorded from the example studios by
 * scripts/record-tour-videos.mjs into /try-video/.
 */
(function () {
  'use strict';

  /** Which example studio each edition opens. */
  var EDITIONS = {
    photographer: 'photographer', trades: 'photographer', designer: 'photographer',
    interior: 'photographer', adviser: 'photographer', 'event-planner': 'photographer',
    translator: 'photographer',
    classes: 'dance', 'dance-teacher': 'dance', 'art-class': 'dance', 'music-teacher': 'dance',
    'swim-coach': 'dance', workshops: 'dance',
    beautician: 'appointments', therapist: 'therapist', 'personal-trainer': 'trainer'
  };

  /*
   * Each step ticks when the demo reports what the visitor did (apps/web/src/demo/embed.ts):
   * view (admin/client), path, actions (functions and RPCs that ran, write:<table>), opened.
   */
  function did(p, names) {
    for (var i = 0; i < names.length; i++) if (p.actions.indexOf(names[i]) !== -1) return true;
    return false;
  }

  var DEMOS = {
    dance: {
      title: { en: 'Example dance studio', he: 'סטודיו למחול לדוגמה' },
      views: { en: ['Studio', 'Parent'], he: ['סטודיו', 'הורה'] },
      steps: [
        { who: { en: 'As a parent', he: 'כהורה' },
          text: { en: 'Press Parent at the top, then enrol a child in a class.', he: 'לחצו על "הורה" למעלה ורשמו ילד/ה לחוג.' },
          done: function (p, s) { return s.client && did(p, ['prepare-enrolment-checkout', 'create-checkout', 'write:engagements']); } },
        { who: { en: 'As the studio', he: 'כסטודיו' },
          text: { en: 'Press Studio: the new enrolment is waiting on Home.', he: 'לחצו על "סטודיו": ההרשמה החדשה מחכה בדף הבית.' },
          done: function (p, s) { return s.done[0] && p.view === 'admin'; } },
        { who: { en: 'As the studio', he: 'כסטודיו' },
          text: { en: 'Record a cash payment and open the receipt.', he: 'רשמו תשלום במזומן ופתחו את הקבלה.' },
          done: function (p) { return did(p, ['record-payment']) || p.opened.indexOf('receipt') !== -1; } },
        { who: { en: 'Anywhere', he: 'בכל מקום' },
          text: { en: 'Open Sent messages to see the emails that would go out.', he: 'פתחו את "הודעות שנשלחו" כדי לראות את המיילים שהיו יוצאים.' },
          done: function (p) { return p.opened.indexOf('outbox') !== -1; } }
      ]
    },
    appointments: {
      title: { en: 'Example beauty studio', he: 'סטודיו לטיפוח לדוגמה' },
      views: { en: ['Studio', 'Client'], he: ['סטודיו', 'לקוחה'] },
      steps: [
        { who: { en: 'As a client', he: 'כלקוחה' },
          text: { en: 'Press Client at the top and book a treatment at a free time.', he: 'לחצו על "לקוחה" למעלה וקבעו טיפול בשעה פנויה.' },
          done: function (p) { return did(p, ['prepare-booking-checkout']); } },
        { who: { en: 'As the studio', he: 'כסטודיו' },
          text: { en: 'Press Studio: the new booking is in the Diary.', he: 'לחצו על "סטודיו": התור החדש מופיע ביומן.' },
          done: function (p, s) { return s.done[0] && p.view === 'admin'; } },
        { who: { en: 'As the studio', he: 'כסטודיו' },
          text: { en: 'In the Diary, record a payment for a booking.', he: 'ביומן, רשמו תשלום על תור.' },
          done: function (p) { return did(p, ['record-payment']); } },
        { who: { en: 'Anywhere', he: 'בכל מקום' },
          text: { en: 'Open Sent messages to see the emails that would go out.', he: 'פתחו את "הודעות שנשלחו" כדי לראות את המיילים שהיו יוצאים.' },
          done: function (p) { return p.opened.indexOf('outbox') !== -1; } }
      ]
    },
    therapist: {
      title: { en: 'Example therapist', he: 'מטפל/ת לדוגמה' },
      views: { en: ['Therapist', 'Client'], he: ['מטפל/ת', 'מטופל/ת'] },
      steps: [
        { who: { en: 'As a client', he: 'כמטופל/ת' },
          text: { en: 'Press Client at the top and book a session at a free time.', he: 'לחצו על "מטופל/ת" למעלה וקבעו פגישה בשעה פנויה.' },
          done: function (p) { return did(p, ['prepare-booking-checkout']); } },
        { who: { en: 'As the therapist', he: 'כמטפל/ת' },
          text: { en: 'Press Therapist: the new session is in the Diary.', he: 'לחצו על "מטפל/ת": הפגישה החדשה מופיעה ביומן.' },
          done: function (p, s) { return s.done[0] && p.view === 'admin'; } },
        { who: { en: 'As the therapist', he: 'כמטפל/ת' },
          text: { en: 'In the Diary, record a payment for a session.', he: 'ביומן, רשמו תשלום על פגישה.' },
          done: function (p) { return did(p, ['record-payment']); } },
        { who: { en: 'Anywhere', he: 'בכל מקום' },
          text: { en: 'Open Sent messages to see the emails that would go out.', he: 'פתחו את "הודעות שנשלחו" כדי לראות את המיילים שהיו יוצאים.' },
          done: function (p) { return p.opened.indexOf('outbox') !== -1; } }
      ]
    },
    trainer: {
      title: { en: 'Example personal trainer', he: 'מאמן/ת כושר לדוגמה' },
      views: { en: ['Trainer', 'Client'], he: ['מאמן/ת', 'מתאמן/ת'] },
      steps: [
        { who: { en: 'As a client', he: 'כמתאמן/ת' },
          text: { en: 'Press Client at the top and book a session at a free time.', he: 'לחצו על "מתאמן/ת" למעלה וקבעו אימון בשעה פנויה.' },
          done: function (p) { return did(p, ['prepare-booking-checkout']); } },
        { who: { en: 'As the trainer', he: 'כמאמן/ת' },
          text: { en: 'Press Trainer: the new session is in the Diary.', he: 'לחצו על "מאמן/ת": האימון החדש מופיע ביומן.' },
          done: function (p, s) { return s.done[0] && p.view === 'admin'; } },
        { who: { en: 'As the trainer', he: 'כמאמן/ת' },
          text: { en: 'In the Diary, record a payment for a session.', he: 'ביומן, רשמו תשלום על אימון.' },
          done: function (p) { return did(p, ['record-payment']); } },
        { who: { en: 'Anywhere', he: 'בכל מקום' },
          text: { en: 'Open Sent messages to see the emails that would go out.', he: 'פתחו את "הודעות שנשלחו" כדי לראות את המיילים שהיו יוצאים.' },
          done: function (p) { return p.opened.indexOf('outbox') !== -1; } }
      ]
    },
    photographer: {
      title: { en: 'Example photographer', he: 'צלם/ת לדוגמה' },
      views: { en: ['Photographer', 'Client'], he: ['צלם/ת', 'לקוח'] },
      steps: [
        { who: { en: 'As the photographer', he: 'כצלם/ת' },
          text: { en: 'Open a project and send the client a quote.', he: 'פתחו פרויקט ושלחו ללקוח הצעת מחיר.' },
          done: function (p) { return did(p, ['mark_quote_sent', 'save_quote']); } },
        { who: { en: 'As a client', he: 'כלקוח/ה' },
          text: { en: 'Press Client at the top and accept a quote.', he: 'לחצו על "לקוח" למעלה ואשרו הצעת מחיר.' },
          done: function (p) { return did(p, ['accept-quote']); } },
        { who: { en: 'As a client', he: 'כלקוח/ה' },
          text: { en: 'Open your gallery and see what you can buy.', he: 'פתחו את הגלריה וראו מה אפשר לקנות.' },
          done: function (p) { return did(p, ['get_client_job_gallery']) || p.opened.indexOf('gallery') !== -1; } },
        { who: { en: 'Anywhere', he: 'בכל מקום' },
          text: { en: 'Open Sent messages to see the emails that would go out.', he: 'פתחו את "הודעות שנשלחו" כדי לראות את המיילים שהיו יוצאים.' },
          done: function (p) { return p.opened.indexOf('outbox') !== -1; } }
      ]
    }
  };

  var COPY = {
    en: {
      tryIt: 'See an example', tryAria: 'See an example studio:', label: 'Example studio. Made-up data. Nothing is sent or charged.',
      tryThis: 'Try this', again: 'Start again', close: 'Close', join: 'Try it free',
      joinNote: '14 days free, no card needed.', opening: 'Opening the example studio…', back: 'Back to the studio',
      done: 'Done', frame: 'Example studio',
      tour: 'Take the 1-minute tour', tourNote: 'Add, book, pay, and see it paid. We show you where to press.',
      tourOn: 'Tour', tourLeave: 'Leave tour', tourNow: 'now',
      videoOpen: 'Open the example studio with the 1-minute tour', videoPause: 'Pause the video', videoPlay: 'Play the video'
    },
    he: {
      tryIt: 'לראות דוגמה', tryAria: 'לראות סטודיו לדוגמה:', label: 'סטודיו לדוגמה. נתונים מומצאים. שום דבר לא נשלח ולא מחויב.',
      tryThis: 'נסו את זה', again: 'להתחיל מחדש', close: 'סגירה', join: 'נסו בחינם',
      joinNote: '14 יום בחינם, בלי כרטיס אשראי.', opening: 'פותחים את הסטודיו לדוגמה…', back: 'חזרה לסטודיו',
      done: 'בוצע', frame: 'סטודיו לדוגמה',
      tour: 'סיור של דקה', tourNote: 'מוסיפים, קובעים, משלמים ורואים ששולם. אנחנו מראים איפה ללחוץ.',
      tourOn: 'סיור', tourLeave: 'יציאה מהסיור', tourNow: 'עכשיו',
      videoOpen: 'לפתוח את הסטודיו לדוגמה עם סיור של דקה', videoPause: 'לעצור את הסרטון', videoPlay: 'להפעיל את הסרטון'
    }
  };

  function lang() { return document.documentElement.lang === 'he' ? 'he' : 'en'; }
  function slugOf(href) {
    var m = String(href || '').match(/^\/?([a-z-]+?)(\.html)?\/?$/);
    return m ? m[1] : null;
  }

  /* ── styles ─────────────────────────────────────────────── */
  var css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = '/try.css';
  document.head.appendChild(css);

  /* ── buttons ────────────────────────────────────────────── */
  function button(demo, slug, extraClass) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'try-btn' + (extraClass ? ' ' + extraClass : '');
    b.setAttribute('data-try', demo);
    b.setAttribute('data-he', COPY.he.tryIt);
    b.setAttribute('data-en', COPY.en.tryIt);
    b.textContent = COPY[lang()].tryIt;
    b.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      open(demo, b, { slug: slug });
    });
    return b;
  }

  function addButtons() {
    // Home page tiles are links: the button goes beside the link, not inside it.
    document.querySelectorAll('a.edition').forEach(function (a) {
      var slug = slugOf(a.getAttribute('href'));
      var demo = EDITIONS[slug];
      if (!demo || a.parentNode.classList.contains('edition-cell')) return;
      var cell = document.createElement('div');
      cell.className = 'edition-cell';
      a.parentNode.insertBefore(cell, a);
      cell.appendChild(a);
      cell.appendChild(button(demo, slug, 'try-btn--tile'));
    });
    // "Choose your field" cards.
    document.querySelectorAll('.skin-card').forEach(function (card) {
      var link = card.querySelector('a.card-link');
      var slug = link && slugOf(link.getAttribute('href'));
      var demo = slug && EDITIONS[slug];
      if (demo && !card.querySelector('.try-btn')) card.appendChild(button(demo, slug, 'try-btn--card'));
    });
    // An edition page: beside its hero buttons.
    var page = slugOf(location.pathname);
    var here = EDITIONS[page];
    var cta = document.querySelector('.hero-cta');
    if (here && cta && !cta.querySelector('.try-btn')) cta.appendChild(button(here, page, 'btn try-btn--hero'));
  }


  /* ── the tour video on a field's page ───────────────────── */
  /** Field pages showing their own example studio's tour. Other fields get one with their own example. */
  var VIDEOS = { 'dance-teacher': 'dance', photographer: 'photographer', beautician: 'appointments', therapist: 'therapist', 'personal-trainer': 'trainer' };
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
  var smallScreen = window.matchMedia && window.matchMedia('(max-width: 700px)');

  function addVideo() {
    var demo = VIDEOS[slugOf(location.pathname)];
    var mock = document.querySelector('.hero .mock');
    if (!demo || !ready[demo] || !mock || document.querySelector('.try-video')) return;
    var fig = el('figure', 'try-video');
    var openBtn = el('button', 'try-video-open');
    openBtn.type = 'button';
    var video = document.createElement('video');
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.preload = 'none';
    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');
    video.setAttribute('aria-hidden', 'true');
    openBtn.appendChild(video);
    var toggle = el('button', 'try-video-toggle');
    toggle.type = 'button';
    fig.appendChild(openBtn);
    fig.appendChild(toggle);
    mock.hidden = true;
    mock.parentNode.insertBefore(fig, mock);

    // Paused by the visitor, or by "reduce motion": it stays still until they press play.
    var stopped = Boolean(reduceMotion && reduceMotion.matches);
    var seen = false;
    var src = '';
    function file(ext, size) { return '/try-video/tour-' + demo + '-' + lang() + (size ? '-' + size : '') + '.' + ext; }
    function draw() {
      var c = COPY[lang()];
      openBtn.setAttribute('aria-label', c.videoOpen);
      toggle.setAttribute('aria-label', stopped ? c.videoPlay : c.videoPause);
      toggle.classList.toggle('is-paused', stopped);
      video.poster = file('jpg');
      // Only loaded once it is on screen; phones get the smaller one.
      var want = seen ? file('mp4', smallScreen && smallScreen.matches ? 'small' : 'full') : '';
      if (want && want !== src) { src = want; video.src = want; }
      if (seen && !stopped) video.play().catch(function () {});
      else video.pause();
    }
    toggle.addEventListener('click', function () { stopped = !stopped; draw(); });
    openBtn.addEventListener('click', function () { video.pause(); open(demo, openBtn, { tour: true, slug: slugOf(location.pathname) }); });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        // Plays only while on screen.
        if (entries[entries.length - 1].isIntersecting) { seen = true; draw(); } else video.pause();
      }).observe(fig);
    } else { seen = true; }
    new MutationObserver(draw).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    draw();
  }

  /* ── the window ─────────────────────────────────────────── */
  var dlg, frame, stepsEls, current, field, state, opener, pushed = false;

  /** The free trial's sign-up page, for the field whose example is open (as the field pages' own "Try it free" links). */
  function signupUrl() {
    var url = 'https://app.opalswift.com/create-studio' + (field ? '?from=' + encodeURIComponent(field) : '');
    return window.opalVisitTag ? window.opalVisitTag(url) : url;
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function build() {
    dlg = el('dialog', 'try-dialog');
    dlg.setAttribute('aria-labelledby', 'try-title');
    dlg.innerHTML =
      '<div class="try-shell">' +
      '<aside class="try-side">' +
      '<h2 id="try-title" class="try-title"></h2>' +
      '<p class="try-label" data-k="label"></p>' +
      '<div class="try-tour" hidden><button type="button" class="try-tour-btn" data-act="tour" data-k="tour"></button>' +
      '<p class="try-small" data-k="tourNote"></p></div>' +
      '<p class="try-small try-steps-title" data-k="tryThis"></p>' +
      '<ol class="try-steps"></ol>' +
      '<div class="try-row"><button type="button" class="try-ghost" data-act="again" data-k="again"></button>' +
      '<button type="button" class="try-ghost" data-act="close" data-k="close"></button></div>' +
      '<div class="try-grow"></div>' +
      '<a class="try-join" href="https://app.opalswift.com/create-studio" data-act="join" data-k="join"></a>' +
      '<p class="try-small" data-k="joinNote"></p>' +
      '</aside>' +
      '<div class="try-bar"><span class="try-bar-title"></span>' +
      '<button type="button" class="try-ghost" data-act="sheet" data-k="tryThis" aria-expanded="false"></button>' +
      // Says "Close" in words, dark, so it can't be mistaken for "Try this" or for a cross inside the example.
      '<button type="button" class="try-close" data-act="close"><span data-k="close"></span> <span aria-hidden="true">✕</span></button></div>' +
      '<div class="try-stage"><div class="try-loading" data-k="opening"></div><iframe class="try-frame"></iframe></div>' +
      '</div>' +
      '<div class="try-sheet" role="region">' +
      '<p class="try-label" data-k="label"></p>' +
      '<div class="try-tour" hidden><button type="button" class="try-tour-btn" data-act="tour" data-k="tour"></button></div>' +
      '<ol class="try-steps"></ol>' +
      '<div class="try-row"><button type="button" class="try-ghost" data-act="again" data-k="again"></button>' +
      '<button type="button" class="try-ghost" data-act="sheet" data-k="back"></button></div>' +
      '<a class="try-join" href="https://app.opalswift.com/create-studio" data-act="join" data-k="join"></a>' +
      '</div>';
    document.body.appendChild(dlg);
    frame = dlg.querySelector('.try-frame');
    stepsEls = dlg.querySelectorAll('.try-steps');
    dlg.addEventListener('click', function (e) {
      var t = e.target.closest('[data-act]');
      if (!t) return;
      var act = t.getAttribute('data-act');
      if (act === 'close') close();
      else if (act === 'again') load(false);
      else if (act === 'sheet') toggleSheet();
      else if (act === 'join') close(true);
      else if (act === 'tour') startTour();
      else if (act === 'leave-tour') leaveTour();
    });
    // Esc, and Back on phones that turn it into a close, close the dialog natively; cleanup()
    // keeps history and focus in step.
    dlg.addEventListener('close', function () { cleanup(); });
    window.addEventListener('message', onProgress);
    window.addEventListener('popstate', function () { if (dlg.open) { pushed = false; dlg.close(); } });
  }

  function words() {
    var c = COPY[lang()];
    dlg.setAttribute('dir', lang() === 'he' ? 'rtl' : 'ltr');
    dlg.querySelectorAll('[data-k]').forEach(function (n) { n.textContent = c[n.getAttribute('data-k')]; });
    dlg.querySelectorAll('[data-k-aria]').forEach(function (n) { n.setAttribute('aria-label', c[n.getAttribute('data-k-aria')]); });
    var title = DEMOS[current].title[lang()];
    dlg.querySelector('.try-title').textContent = title;
    dlg.querySelector('.try-bar-title').textContent = title;
    frame.title = c.frame + ': ' + title;
    drawSteps();
  }

  function drawSteps() {
    var c = COPY[lang()];
    var tour = state.tour;
    dlg.querySelectorAll('.try-tour').forEach(function (n) { n.hidden = !tour || tour.step !== null; });
    dlg.querySelectorAll('.try-steps-title').forEach(function (n) { n.textContent = tour && tour.step !== null ? c.tourOn : c.tryThis; });
    if (tour && tour.step !== null) return drawTour(tour);
    var steps = DEMOS[current].steps;
    stepsEls.forEach(function (ol) {
      ol.innerHTML = '';
      steps.forEach(function (s, i) {
        var li = el('li', state.done[i] ? 'is-done' : '');
        var n = el('span', 'try-n', state.done[i] ? '✓' : String(i + 1));
        n.setAttribute('aria-hidden', 'true');
        var body = el('span');
        body.appendChild(el('span', 'try-who', s.who[lang()]));
        body.appendChild(document.createTextNode(s.text[lang()]));
        if (state.done[i]) body.appendChild(el('span', 'try-sr', ' (' + c.done + ')'));
        li.appendChild(n);
        li.appendChild(body);
        ol.appendChild(li);
      });
    });
  }

  /* The tour's steps come from the example studio itself (apps/web/src/demo/tour), in its language. */
  function drawTour(tour) {
    var c = COPY[lang()];
    stepsEls.forEach(function (ol) {
      ol.innerHTML = '';
      tour.steps.forEach(function (s, i) {
        var done = tour.done[i] || tour.finished;
        var now = !done && i === tour.step;
        var li = el('li', done ? 'is-done' : now ? 'is-now' : '');
        if (now) li.setAttribute('aria-current', 'step');
        var n = el('span', 'try-n', done ? '✓' : String(i + 1));
        n.setAttribute('aria-hidden', 'true');
        var body = el('span');
        body.appendChild(el('span', 'try-who', String(s.who)));
        body.appendChild(document.createTextNode(String(s.text)));
        if (done) body.appendChild(el('span', 'try-sr', ' (' + c.done + ')'));
        if (now) body.appendChild(el('span', 'try-sr', ' (' + c.tourNow + ')'));
        li.appendChild(n);
        li.appendChild(body);
        ol.appendChild(li);
      });
      var leave = el('button', 'try-ghost try-tour-leave', c.tourLeave);
      leave.type = 'button';
      leave.setAttribute('data-act', 'leave-tour');
      var li = el('li', 'try-tour-row');
      li.appendChild(leave);
      ol.appendChild(li);
    });
  }

  function tellDemo(what) {
    try { frame.contentWindow.postMessage({ type: 'opalswift-tour', tour: what }, location.origin); } catch (e) { /* not loaded yet */ }
  }
  function startTour() { toggleSheet(false); tellDemo('start'); }
  function leaveTour() { tellDemo('leave'); }

  function validTour(t) {
    return t && Array.isArray(t.steps) && Array.isArray(t.done) && (t.step === null || typeof t.step === 'number');
  }

  function onProgress(e) {
    if (!dlg || !dlg.open || e.origin !== location.origin || e.source !== frame.contentWindow) return;
    var p = e.data;
    if (p && p.type === 'opalswift-tour' && p.tour === 'join') { close(true); location.href = signupUrl(); return; }
    if (!p || p.type !== 'opalswift-demo' || !Array.isArray(p.actions) || !Array.isArray(p.opened)) return;
    // It has started: only now does "Opening the example studio…" go away. A page whose files
    // haven't arrived yet loads too, but blank, and opens itself again (reopen.js in the example).
    dlg.querySelector('.try-loading').hidden = true;
    var tourBefore = JSON.stringify(state.tour);
    state.tour = validTour(p.tour) ? p.tour : null;
    if (p.view === 'client') state.client = true;
    var changed = false;
    DEMOS[current].steps.forEach(function (s, i) {
      if (!state.done[i] && s.done(p, state)) { state.done[i] = true; changed = true; }
    });
    if (changed || JSON.stringify(state.tour) !== tourBefore) drawSteps();
  }

  function load(withTour) {
    state = { done: [], client: false, tour: null };
    dlg.querySelector('.try-loading').hidden = false;
    // Every load starts with fresh made-up data; the language follows the website's.
    frameTo('/try/' + current + '/index.html?lang=' + lang() + (withTour ? '&tour=1' : '') + '#/admin');
    if (dlg.open) drawSteps();
  }

  function toggleSheet(force) {
    var sheet = dlg.querySelector('.try-sheet');
    var openNow = force === undefined ? !sheet.classList.contains('is-open') : force;
    sheet.classList.toggle('is-open', openNow);
    dlg.querySelector('.try-bar [data-act="sheet"]').setAttribute('aria-expanded', String(openNow));
  }

  /* opts.tour: start the 1-minute tour straight away (the page's video opens it like this). opts.slug: the field it was opened for. */
  function open(demo, from, opts) {
    if (!dlg) build();
    current = demo;
    field = (opts && opts.slug) || null;
    opener = from;
    dlg.querySelectorAll('.try-join').forEach(function (a) { a.href = signupUrl(); });
    load(Boolean(opts && opts.tour));
    words();
    toggleSheet(false);
    dlg.showModal();
    document.documentElement.classList.add('try-open');
    // The phone's back button closes the window instead of leaving the page.
    try { history.pushState({ tryOpen: true }, ''); pushed = true; } catch (e) { pushed = false; }
  }

  /*
   * The window's history: opening it adds one step, so the phone's Back closes it. However it
   * closes (Close, ✕, Esc, or Back, which some phones turn into a close), that one step is
   * taken back, unless the visitor is leaving for the sign-up page. The example studio itself
   * adds no steps (apps/web/src/demo/framedHistory.ts), and the frame's own page changes
   * replace rather than add (frameTo), so that step is always the one removed.
   */
  var keepHistory = false;
  function close(keep) {
    keepHistory = Boolean(keep);
    if (dlg.open) dlg.close();
  }

  /* Loads the frame without adding a history step (setting its src adds one once it has a page). */
  function frameTo(url) {
    try { frame.contentWindow.location.replace(url); } catch (e) { frame.src = url; }
  }

  function cleanup() {
    if (pushed && !keepHistory) { pushed = false; history.back(); }
    keepHistory = false;
    frameTo('about:blank');
    document.documentElement.classList.remove('try-open');
    if (opener && document.contains(opener)) opener.focus();
  }

  /* The language button re-labels the page; keep the window's words in step. */
  new MutationObserver(function () { if (dlg && dlg.open) words(); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });

  /* Only example studios that were built for this deploy get a button (scripts/build-try.mjs). */
  var ready = {};
  function whenBuilt(start) {
    var ids = Object.keys(DEMOS);
    var left = ids.length;
    ids.forEach(function (id) {
      fetch('/try/' + id + '/index.html', { method: 'HEAD', cache: 'no-store' })
        .then(function (r) { ready[id] = r.ok; }, function () { ready[id] = false; })
        .then(function () { if (--left === 0) start(); });
    });
  }
  function start() {
    Object.keys(EDITIONS).forEach(function (slug) { if (!ready[EDITIONS[slug]]) delete EDITIONS[slug]; });
    var add = function () { addButtons(); addVideo(); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add);
    else add();
  }
  whenBuilt(start);

  window.OpalTry = { open: open, editions: EDITIONS };
})();
