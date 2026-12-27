/* A way back from anywhere on a long page (27 Dec 2026, per owner: no dead ends).
   The reading pages carry one "Back" link, at the very top. Inside the installed app there
   is no browser bar, and some of these pages run to 50 phone screens, so a reader halfway
   down had no way out but to scroll all the way up. Once that link leaves the screen, a
   small copy of it floats at the bottom left. The address is read from the page's own link
   each time, because ?from=forecast points it at the Forecast app instead. */
(function () {
  var src = document.querySelector('.back-link');
  if (!src || !window.IntersectionObserver) return;
  var css = document.createElement('style');
  css.textContent =
    '.back-pill{position:fixed;left:calc(12px + env(safe-area-inset-left,0px));bottom:calc(14px + env(safe-area-inset-bottom,0px));' +
    'z-index:50;display:inline-flex;align-items:center;min-height:44px;padding:0 16px;border-radius:22px;' +
    'background:#142f3d;color:#fff;border:1px solid rgba(200,189,160,.45);box-shadow:0 2px 10px rgba(6,26,34,.3);' +
    'font:600 15px Inter,system-ui,sans-serif;text-decoration:none}' +
    '.back-pill[hidden]{display:none}' +
    '.back-pill:hover{color:#fff;background:#1d4152}' +
    '.back-pill:focus-visible{outline:3px solid #e0982f;outline-offset:2px}' +
    '@media print{.back-pill{display:none}}';
  document.head.appendChild(css);
  var pill = document.createElement('a');
  pill.className = 'back-pill';
  pill.hidden = true;
  document.body.appendChild(pill);
  new IntersectionObserver(function (es) {
    var e = es[es.length - 1];
    pill.href = src.href;
    pill.textContent = '← ' + src.textContent.replace(/^[\s←‹]+/, '').trim();
    pill.hidden = e.isIntersecting || e.boundingClientRect.top > 0;
  }).observe(src);
})();
