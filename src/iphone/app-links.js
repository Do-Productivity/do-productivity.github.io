  // ── Links that open the iPhone app ───────────────────────
  // The app is opened by links of its own (doproductivity://...): a shared
  // copy, the QR code on a recovery page, and more to come. iOS hands every
  // one of them to the same place, so there is one listener and each part
  // of the app says which links are its own. Each handler is given the
  // link and ignores what is not for it.
  var appLinkHandlers = [];
  function onAppLink(fn) { appLinkHandlers.push(fn); }
  function appLinkArrived(url) {
    appLinkHandlers.slice().forEach(function (fn) { try { fn(url); } catch (e) { /* one handler's trouble is not another's */ } });
  }
  (function () {
    var app = NATIVE && plug("App");
    if (!app) return;
    if (app.addListener) app.addListener("appUrlOpen", function (ev) { appLinkArrived(ev && ev.url); });
    // The link the app was started with, asked for once the whole script has
    // run and every part has said what it handles.
    if (app.getLaunchUrl) setTimeout(function () {
      Promise.resolve(app.getLaunchUrl()).then(function (r) { if (r && r.url) appLinkArrived(r.url); }, function () {});
    }, 0);
  })();
