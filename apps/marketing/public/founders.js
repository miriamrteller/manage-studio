/**
 * opalswift.com/founders (owner, 1 Jan 2027): the sign-up page for people who were sent its link.
 * The email is saved as soon as it is typed (the page says so beside the field), and again with the
 * name, phone and ticks when the button is pressed. Both go to POST /api/start, one lead per person.
 * Nothing here says a place is theirs: places are confirmed by email.
 */
(function () {
  /* The same check as functions/api/start.js. */
  var EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]{2,}$/;
  var TYPING_PAUSE_MS = 1500;
  var WAIT_MS = 12000;
  var $ = function (id) { return document.getElementById(id); };
  var form = $('founder-form'), email = $('f-email'), agree = $('f-agree'), button = $('f-send');
  var shownAt = Date.now();
  var savedEmail = '';
  var saving = Promise.resolve();
  var sending = false;
  var timer;

  function lang() { return document.documentElement.lang === 'he' ? 'he' : 'en'; }

  function post(details) {
    var body = { email: email.value.trim(), language: lang(), page: 'founders', extra: $('f-extra').value, open_ms: Date.now() - shownAt };
    for (var key in details) body[key] = details[key];
    var stop = new AbortController();
    var limit = setTimeout(function () { stop.abort(); }, WAIT_MS);
    return fetch('/api/start', {
      method: 'POST',
      keepalive: true,
      signal: stop.signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (res) { return res.ok; }, function () { return false; })
      .then(function (ok) { clearTimeout(limit); return ok; });
  }

  /* One save at a time, so the same person never becomes two leads. */
  function saveTyped() {
    clearTimeout(timer);
    var typed = email.value.trim();
    if (sending || typed === savedEmail || !EMAIL_RE.test(typed)) return;
    savedEmail = typed;
    saving = saving.then(function () { return post({ news: false, agreed: false }); }).then(function (ok) {
      if (!ok && savedEmail === typed) savedEmail = '';
    });
  }

  function show(input, error, bad) {
    error.hidden = !bad;
    if (bad) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }

  email.addEventListener('input', function () {
    show(email, $('email-error'), false);
    clearTimeout(timer);
    timer = setTimeout(saveTyped, TYPING_PAUSE_MS);
  });
  email.addEventListener('change', saveTyped);
  window.addEventListener('pagehide', saveTyped);
  agree.addEventListener('change', function () { if (agree.checked) show(agree, $('agree-error'), false); });

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (sending) return;
    var badEmail = !EMAIL_RE.test(email.value.trim());
    show(email, $('email-error'), badEmail);
    show(agree, $('agree-error'), !agree.checked);
    if (badEmail || !agree.checked) {
      (badEmail ? email : agree).focus();
      return;
    }
    clearTimeout(timer);
    sending = true;
    button.disabled = true;
    $('send-error').hidden = true;
    var details = { name: $('f-name').value, phone: $('f-phone').value, news: $('f-news').checked, agreed: true };
    saving.then(function () { return post(details); }).then(function (ok) {
      sending = false;
      button.disabled = false;
      if (!ok) {
        $('send-error').hidden = false;
        return;
      }
      /* After the #, which browsers never send to a server. */
      $('f-open').href = 'https://app.opalswift.com/signup?from=founders&lang=' + lang() + '#email=' + encodeURIComponent(email.value.trim());
      $('ask').hidden = true;
      $('done').hidden = false;
      $('done').focus();
    });
  });
})();
