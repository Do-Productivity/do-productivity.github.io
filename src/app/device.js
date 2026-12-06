  // ── Where am I running? ──────────────────────────────────
  // The same file is the web app and the iOS shell. Three things must behave
  // differently inside the shell, and all three fail badly if they don't:
  //
  //   the self-updater  the bundled copy of this file CANNOT change, so
  //                     seeing a newer build id on the web would reload for
  //                     ever. Off in native.
  //   the service worker  cannot register on capacitor://localhost, and
  //                     there is nothing to cache — the bundle is local.
  //   reminders         the web has to go the long way round (a cron job and
  //                     a calendar feed). Native asks iOS to hold the alarm.
  //
  // Everything else — every pixel, every feature — is the same code.
  var NATIVE = !!(window.Capacitor && window.Capacitor.isNativePlatform &&
                  window.Capacitor.isNativePlatform());

  // iOS zooms the page in when a text field smaller than 16px takes focus,
  // and does not zoom back out. In the iPhone app pinching is off, so on the
  // wide layouts (phone on its side, Duo open) people were left zoomed in with
  // no way back. A maximum scale of 1 stops that jump. Safari still lets a
  // person pinch by hand; other browsers are left alone so they keep zoom.
  (function () {
    var ios = NATIVE || /iPad|iPhone|iPod/.test(navigator.userAgent) ||
              (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (!ios) return;
    var vp = document.querySelector('meta[name="viewport"]');
    if (vp) vp.setAttribute("content",
      "width=device-width, initial-scale=1.0, maximum-scale=1.0, viewport-fit=cover");
  })();

  function plug(name) {
    return (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins[name]) || null;
  }

