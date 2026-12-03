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

  // ── Secrets ──────────────────────────────────────────────
  // Four things here are worth stealing: the GitHub sync token, the cloud
  // session with its refresh token, the calendar feed token and the
  // Microsoft refresh token. In a browser they live in localStorage, which
  // is all a browser offers. In the iOS app they live in the Keychain —
  // encrypted by the phone, never in a backup, never synced anywhere — and
  // localStorage keeps no copy.
  //
  // The Keychain answers asynchronously and nearly everything that reads a
  // token is synchronous, so the values are read once at launch into
  // memory and served from there. Code that runs at startup and needs to
  // know whether the device is signed in waits on whenReady(); in a
  // browser that is immediate.
  //
  // Anything already in localStorage is moved across the first time this
  // runs, and removed from localStorage only after the Keychain has
  // confirmed it holds it. If the Keychain ever refuses a write the value
  // stays where it was: a token stored less well beats a sync that
  // silently stopped.
  var secrets = (function () {
    var KEYS = ["dia_todo_sync_v1", "dia_todo_cloud_session_v1",
                "dia_todo_feed_token", "dia_todo_ms_v1", "dia_todo_vault_v1", "dia_todo_shared_v1",
                "dia_todo_member_v1", "dia_todo_team_pending_v1"];
    var store = plug("SecureStore");
    var vault = {};
    var ready = !store;
    var waiting = [];
    var refused = false;

    function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
    function local(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
    function unlocal(key) { try { localStorage.removeItem(key); } catch (e) {} }

    function push(key, value) {
      store.set({ key: key, value: value }).then(function () {
        // only if nothing has changed it again in the meantime
        if (vault[key] === value) unlocal(key);
      }, function () {
        refused = true;
        try { if (vault[key] === value) localStorage.setItem(key, value); } catch (e) {}
      });
    }

    function getItem(key) {
      if (!store) return local(key);
      if (has(vault, key)) return vault[key];
      return local(key);
    }

    function setItem(key, value) {
      if (!store) { localStorage.setItem(key, value); return; }
      vault[key] = String(value);
      push(key, vault[key]);
    }

    function removeItem(key) {
      if (!store) { localStorage.removeItem(key); return; }
      vault[key] = null;
      unlocal(key);
      store.remove({ key: key }).catch(function () { refused = true; });
    }

    function whenReady(fn) {
      if (ready) fn(); else waiting.push(fn);
    }

    function open(items) {
      KEYS.forEach(function (key) {
        if (has(vault, key)) return;            // written this session: newest
        var here = local(key);
        if (here !== null) { vault[key] = here; push(key, here); }
        else if (items && has(items, key)) vault[key] = items[key];
      });
      ready = true;
      var run = waiting; waiting = [];
      run.forEach(function (fn) { try { fn(); } catch (e) {} });
    }

    if (store) {
      store.getAll().then(function (r) { open(r && r.items); },
                          function () { refused = true; open(null); });
    }

    return {
      getItem: getItem, setItem: setItem, removeItem: removeItem,
      whenReady: whenReady,
      where: function () { return !store ? "browser" : (refused ? "partly" : "keychain"); }
    };
  })();

  // ── Error trap ───────────────────────────────────────────
  // Everything here is one script. An uncaught error stops whatever was
  // running and leaves no mark: the delete button that quietly does nothing,
  // the highlight that never appears. That has happened, and it was found by
  // a person noticing weeks later rather than by the app saying so.
  //
  // Errors are kept on the device, newest last, capped. Nothing is sent
  // anywhere — the point is to be able to read what happened, not to report
  // it. The dot in the toolbar is the only outward sign, and it only appears
  // when there is something to read.
  var ERR_KEY = "dia_todo_errors_v1";
  var ERR_MAX = 15;

  function errLoad() {
    try { var v = JSON.parse(localStorage.getItem(ERR_KEY) || "[]"); return v.slice ? v : []; }
    catch (e) { return []; }
  }

  function errSave(list) {
    try { localStorage.setItem(ERR_KEY, JSON.stringify(list.slice(-ERR_MAX))); }
    catch (e) { /* a full or blocked store must not itself break anything */ }
  }

  function errDot() {
    var dot = document.getElementById("err-dot");
    if (dot) dot.hidden = errLoad().length === 0;
  }

  function errRecord(kind, message, where) {
    try {
      var list = errLoad();
      var last = list[list.length - 1];
      // the same error firing in a render loop should not push out the
      // earlier, more interesting ones
      if (last && last.m === message && last.w === where) {
        last.n = (last.n || 1) + 1;
        last.t = Date.now();
      } else {
        list.push({ t: Date.now(), b: typeof BUILD === "string" ? BUILD : "?",
                    k: kind, m: String(message).slice(0, 300),
                    w: String(where || "").slice(0, 160), n: 1 });
      }
      errSave(list);
      errDot();
    } catch (e) { /* never throw from the thing that catches throws */ }
  }

  window.addEventListener("error", function (e) {
    // The browser's own note that a layout took more than one pass to
    // settle. Nothing failed, and it is not worth a red dot.
    if (e && /ResizeObserver loop/.test(String(e.message))) return;
    errRecord("error", (e && e.message) || "script error",
      e && e.filename ? (String(e.filename).replace(/^.*\//, "") + ":" + e.lineno + ":" + e.colno) : "");
  });
  window.addEventListener("unhandledrejection", function (e) {
    var r = e && e.reason;
    errRecord("promise", (r && (r.message || r)) || "unhandled rejection",
      r && r.stack ? String(r.stack).split("\n")[1] || "" : "");
  });

