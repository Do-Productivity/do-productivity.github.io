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
      "#do-cookies{position:fixed;left:12px;right:12px;bottom:12px;z-index:9999;max-width:560px;margin:0 auto;" +
      "background:#fffdf9;color:#2b2620;border:1px solid rgba(43,38,32,.15);border-radius:16px;padding:14px 16px;" +
      "box-shadow:0 10px 30px rgba(43,38,32,.18);font:15px/1.45 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;" +
      "display:flex;gap:12px;align-items:center;flex-wrap:wrap}" +
      "#do-cookies p{margin:0;flex:1 1 260px}#do-cookies a{color:inherit}" +
      "#do-cookies button{font:inherit;border-radius:999px;padding:8px 16px;cursor:pointer;border:1px solid #2b2620}" +
      "#do-cookies .ok{background:#2b2620;color:#fffdf9}#do-cookies .no{background:transparent;color:#2b2620}" +
      "@media (prefers-color-scheme:dark){#do-cookies{background:#24201b;color:#f3ede4;border-color:rgba(243,237,228,.2)}" +
      "#do-cookies button{border-color:#f3ede4}#do-cookies .ok{background:#f3ede4;color:#24201b}#do-cookies .no{color:#f3ede4}}";
    document.head.appendChild(css);
    var box = document.createElement("div");
    box.id = "do-cookies";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", "Cookies");
    box.innerHTML = '<p>This website uses cookies to see which ads lead to downloads. Your lists are never part of this. <a href="/privacy/#website">More</a></p>' +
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
