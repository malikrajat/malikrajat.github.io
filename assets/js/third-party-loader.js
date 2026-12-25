/*!
 * third-party-loader.js — loads GTM and AdSense after the page has painted.
 *
 * The Google tags used to sit in <head> as async scripts. Async scripts still
 * hold up the window load event while their hosts are slow or unreachable, and
 * anything gated on window load (the old preloader, for example) waits with
 * them. Here they are injected only after the page has loaded and the browser
 * is idle, so they never sit on the critical path.
 *
 * Usage (after consent-defaults.js):
 *   <script src="/assets/js/third-party-loader.js" data-adsense="ca-pub-..."></script>
 */
(function () {
  'use strict';

  var script = document.currentScript;
  if (!script) return;

  var gtmId = script.getAttribute('data-gtm') || 'GTM-K533LRTH';
  var adsenseClient = script.getAttribute('data-adsense');
  var loaded = false;

  function load() {
    if (loaded) return;
    loaded = true;

    if (typeof window.gtag === 'function') {
      window.gtag('js', new Date());
    }

    if (gtmId) {
      var gtm = document.createElement('script');
      gtm.async = true;
      gtm.src = 'https://www.googletagmanager.com/gtm.js?id=' + encodeURIComponent(gtmId);
      document.head.appendChild(gtm);
    }

    if (adsenseClient) {
      var ads = document.createElement('script');
      ads.async = true;
      ads.crossOrigin = 'anonymous';
      ads.src =
        'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' +
        encodeURIComponent(adsenseClient);
      document.head.appendChild(ads);
    }
  }

  function schedule() {
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(load, { timeout: 2500 });
    } else {
      window.setTimeout(load, 800);
    }
  }

  if (document.readyState === 'complete') {
    schedule();
  } else {
    window.addEventListener('load', schedule, { once: true });
  }
})();
