/* Ad measurement for the website (not the app).
   Nothing loads until the visitor taps "OK". The choice is kept on this device.
   Counts a visit and a tap on a "Download on the App Store" button, so we can see
   which ads lead to downloads. It never touches anything in the app or in a list. */
(function () {
  var META_PIXEL = "1854212378829858";
  var GOOGLE_TAG = "GTM-NNRDNLXC";
  var KEY = "do-ad-cookies";

  function choice() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function remember(v) { try { localStorage.setItem(KEY, v); } catch (e) {} }

  function load() {
    if (window.__doAdsLoaded) return;
    window.__doAdsLoaded = true;
    /* Google tag */
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ "gtm.start": new Date().getTime(), event: "gtm.js" });
    var g = document.createElement("script");
    g.async = true;
    g.src = "https://www.googletagmanager.com/gtm.js?id=" + GOOGLE_TAG;
    document.head.appendChild(g);
    /* Meta pixel */
    !function (f, b, e, v, n, t, s) {
      if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); };
      if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = "2.0"; n.queue = [];
      t = b.createElement(e); t.async = !0; t.src = v; s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t, s);
    }(window, document, "script", "https://connect.facebook.net/en_US/fbevents.js");
    window.fbq("init", META_PIXEL);
    window.fbq("track", "PageView");
  }

  /* A tap on any App Store button */
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest('a[href*="apps.apple.com"]');
    if (!a || !window.__doAdsLoaded) return;
    if (window.fbq) window.fbq("track", "Lead", { content_name: "App Store button" });
    window.dataLayer.push({ event: "app_store_click" });
  }, true);

  function banner() {
    var css = document.createElement("style");
    css.textContent =
      "#do-cookies{position:fixed;left:12px;bottom:12px;z-index:9999;max-width:calc(100% - 24px);" +
      "background:rgba(255,253,249,.96);color:#5a5248;border:1px solid rgba(43,38,32,.12);border-radius:10px;padding:6px 8px 6px 12px;" +
      "box-shadow:0 2px 10px rgba(43,38,32,.08);font:12px/1.3 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;" +
      "display:flex;gap:8px;align-items:center}" +
      "#do-cookies p{margin:0}#do-cookies a{color:inherit}" +
      "#do-cookies button{font:inherit;background:none;border:0;padding:4px 6px;cursor:pointer;color:inherit}" +
      "#do-cookies .ok{font-weight:600;color:#2b2620}" +
      "@media (prefers-color-scheme:dark){#do-cookies{background:rgba(36,32,27,.96);color:#cfc6ba;border-color:rgba(243,237,228,.15)}#do-cookies .ok{color:#f3ede4}}";
    document.head.appendChild(css);
    var box = document.createElement("div");
    box.id = "do-cookies";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", "Cookies");
    box.innerHTML = '<p>This site uses cookies. <a href="/privacy/#website">Privacy</a></p>' +
      '<button type="button" class="no">No thanks</button><button type="button" class="ok">OK</button>';
    document.body.appendChild(box);
    box.querySelector(".ok").onclick = function () { remember("yes"); box.remove(); load(); };
    box.querySelector(".no").onclick = function () { remember("no"); box.remove(); };
  }

  var c = choice();
  if (c === "yes") load();
  else if (c !== "no") {
    if (document.body) banner(); else document.addEventListener("DOMContentLoaded", banner);
  }
})();
