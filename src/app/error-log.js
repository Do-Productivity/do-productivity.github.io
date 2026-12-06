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

