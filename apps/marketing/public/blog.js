/* The blog's one script (served from our own site; the Content-Security-Policy
   on blog pages runs nothing else). Everything works without it: it only adds
   motion, the bottom bar, card-picture fallback and YouTube on click. */
(function () {
  "use strict";
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Card pictures: older posts have no "-card" copy; fall back to the cover once.
  function fallback(img) {
    var full = img.getAttribute("data-full");
    if (!full || img.getAttribute("data-fell") === "1") return;
    img.setAttribute("data-fell", "1");
    img.removeAttribute("srcset");
    img.src = full;
  }
  document.querySelectorAll("img[data-full]").forEach(function (img) {
    if (img.complete && img.naturalWidth === 0) fallback(img);
    else img.addEventListener("error", function () { fallback(img); }, { once: true });
  });

  // YouTube: a thumbnail until clicked, then the player.
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("button.yt[data-yt]");
    if (!b) return;
    var id = b.getAttribute("data-yt");
    if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return;
    var f = document.createElement("iframe");
    f.src = "https://www.youtube-nocookie.com/embed/" + id + "?autoplay=1";
    f.title = b.getAttribute("aria-label") || "YouTube";
    f.allow = "autoplay; encrypted-media; picture-in-picture";
    f.allowFullscreen = true;
    f.className = "yt-frame";
    b.replaceWith(f);
  });

  // Bottom bar: shows below the first screen, hides near the top.
  var bar = document.getElementById("sbar");
  if (bar) {
    var shown = false;
    var onScroll = function () {
      var want = window.scrollY > window.innerHeight * 0.9;
      if (want === shown) return;
      shown = want;
      bar.hidden = false;
      bar.classList.toggle("on", want);
      document.body.style.paddingBottom = want ? bar.offsetHeight + "px" : "";
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    var btn = bar.querySelector(".sbar-btn");
    if (btn) btn.addEventListener("click", function () {
      try {
        var data = JSON.stringify({ page: location.pathname });
        if (navigator.sendBeacon) navigator.sendBeacon("/api/bar-click", new Blob([data], { type: "application/json" }));
        else fetch("/api/bar-click", { method: "POST", body: data, headers: { "content-type": "application/json" }, keepalive: true });
      } catch (err) { /* a lost click is fine */ }
    });
  }

  // Motion, only after the page has loaded and never with reduced motion.
  // The server HTML already shows every word and every final number.
  if (reduce || !("IntersectionObserver" in window)) return;
  window.addEventListener("load", function () {
    var body = document.querySelector(".art .body");
    if (!body) return;
    var below = function (el) { return el.getBoundingClientRect().top > window.innerHeight; };
    var count = function (el) {
      var to = Number(el.getAttribute("data-to"));
      if (!isFinite(to)) return;
      var dec = (String(to).split(".")[1] || "").length;
      var t0 = performance.now();
      var step = function (t) {
        var k = Math.min(1, (t - t0) / 2000);
        var v = to * (1 - Math.pow(1 - k, 3));
        el.textContent = v.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec });
        if (k < 1) requestAnimationFrame(step); else el.textContent = to.toLocaleString("en-US");
      };
      requestAnimationFrame(step);
    };
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        var el = en.target;
        io.unobserve(el);
        el.classList.remove("pre");
        el.querySelectorAll(".num[data-to]").forEach(count);
        el.querySelectorAll(".fill").forEach(function (f) { f.classList.remove("grow0"); });
      });
    }, { rootMargin: "0px 0px -8% 0px" });
    Array.prototype.forEach.call(body.children, function (el) {
      if (!below(el)) return;
      el.classList.add("pre");
      el.querySelectorAll(".fill").forEach(function (f) { f.classList.add("grow0"); });
      io.observe(el);
    });
  });
})();
