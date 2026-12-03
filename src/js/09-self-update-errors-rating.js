  // ── Self-update ──────────────────────────────────────────
  // iOS caches the page hard, which has repeatedly left a phone running an
  // old build while the server had the fix. Poll a tiny version file and
  // reload once when it changes. Data lives in localStorage, so a reload
  // costs nothing.
  var BUILD = "2026-12-03-2029";

  function checkForUpdate() {
    // In the shell this would be a reload loop: the bundled file cannot climb
    // to the build it is being told about. The shell is updated by rebuilding
    // it, and shows which build it is carrying in the Sync panel.
    if (NATIVE) return;
    fetch("version.json?cb=" + Date.now(), { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (v) {
        if (!v || !v.build || v.build === BUILD) return;
        if (sessionStorage.getItem("dia_todo_updated_to") === v.build) return;
        sessionStorage.setItem("dia_todo_updated_to", v.build);
        location.replace(location.pathname + "?b=" + encodeURIComponent(v.build));
      })
      .catch(function () { /* offline — try again next time */ });
  }

  // ── the error dot, now that the page exists ──
  (function () {
    var dot = document.getElementById("err-dot");
    var modal = document.getElementById("err-modal");
    var log = document.getElementById("err-log");
    if (!dot || !modal || !log) return;

    function when(t) {
      var d = new Date(t);
      return d.toLocaleDateString(undefined, { month: "short", day: "numeric" }) + " " +
             d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
    }

    function text() {
      var list = errLoad();
      if (!list.length) return "Nothing to report.";
      return list.slice().reverse().map(function (e) {
        return when(e.t) + "  build " + e.b + (e.n > 1 ? "  (x" + e.n + ")" : "") +
               "\n  " + e.k + ": " + e.m + (e.w ? "\n  at " + e.w : "");
      }).join("\n\n");
    }

    dot.addEventListener("click", function () {
      log.textContent = text();
      modal.classList.add("show");
    });
    document.getElementById("err-close").addEventListener("click", function () {
      modal.classList.remove("show");
    });
    modal.addEventListener("click", function (e) {
      if (e.target === modal) modal.classList.remove("show");
    });
    document.getElementById("err-clear").addEventListener("click", function () {
      errSave([]);
      try { localStorage.removeItem(ERR_KEY); } catch (e) {}
      errDot();
      modal.classList.remove("show");
      flashStatus("Cleared.");
    });
    document.getElementById("err-copy").addEventListener("click", function () {
      var payload = text();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(payload).then(function () { flashStatus("Copied."); },
                                                    function () { flashStatus("Could not copy."); });
      } else {
        flashStatus("Copy is not available here.");
      }
    });
    errDot();
  })();

  var stampEl = document.getElementById("build-stamp");
  if (stampEl) stampEl.textContent = "b" + BUILD.slice(-4);
  var buildTextEl = document.getElementById("build-text");
  if (buildTextEl) buildTextEl.textContent = BUILD;

  // The version line at the foot of Sync: "Do. 1.2 (6) for iPhone" on iPhone, the web build elsewhere.
  (function () {
    var el = document.getElementById("version-line");
    if (!el) return;
    el.textContent = "Do. for the web, build " + BUILD;
    var app = NATIVE && plug("App");
    if (app && app.getInfo) app.getInfo().then(function (i) {
      if (i && i.version) el.textContent = "Do. " + i.version + (i.build ? " (" + i.build + ")" : "") + " for iPhone";
    }, function () {});
  })();

  // ── Asking for a rating ──────────────────────────────────
  // Apple's own prompt and nothing around it: no "are you enjoying Do.?"
  // first, no reward, no asking for stars. It is asked on the iPhone app
  // only, once for each version, a moment after a task is ticked, and
  // only of someone who has used Do. for three days and ticked three
  // things (1.4; it was a week and five), with nothing else open on the
  // screen. Never twice inside 60 days. Apple itself shows it at most
  // three times a year. A card of our own asking for a rating is not
  // allowed (App Review 5.6.1), so there is none.
  // The counts live on this device and go nowhere.
  var RATE_KEY = "dia_todo_rate_v1";
  var RATE_URL = "https://apps.apple.com/app/id6834582863?action=write-review";
  var RATE_AGE = 3 * 24 * 3600 * 1000, RATE_TICKS = 3, RATE_REST = 60 * 24 * 3600 * 1000, RATE_WAIT = 1500;
  var rateTimer = null;
  function rateRead() {
    try { var s = JSON.parse(localStorage.getItem(RATE_KEY) || "null"); return (s && typeof s === "object") ? s : {}; }
    catch (e) { return {}; }
  }
  function rateWrite(s) { try { localStorage.setItem(RATE_KEY, JSON.stringify(s)); } catch (e) {} }
  // The first time this runs it writes down when Do. was first used here.
  // Someone who had lists before this version is not a newcomer: their
  // oldest trace (a task's id carries the moment it was typed; a tick or
  // an edit carries its own) stands in for the day they started, and the
  // ticks already on their lists count.
  function rateState() {
    var s = rateRead();
    if (typeof s.first === "number") return s;
    var now = Date.now(), first = now, ticks = 0;
    if (!FIRST_VISIT) {
      try {
        taskLists().forEach(function (l) {
          loadTasks(l.storageKey).forEach(function (t) {
            if (t.done && !t.deleted) ticks++;
            var born = /^n[0-9a-z]{12}$/.test(t.id || "") ? parseInt(t.id.slice(1, 9), 36) : NaN;
            [born, t.completedAt, t.mt].forEach(function (at) {
              if (typeof at === "number" && at > 1577836800000 && at < first) first = at;   // after 2020
            });
          });
        });
      } catch (e) { /* counted from today instead */ }
    }
    s.first = first;
    s.ticks = Math.max(s.ticks || 0, ticks);
    rateWrite(s);
    return s;
  }
  function rateBusy() {
    if (document.hidden) return true;
    if (document.querySelector(".modal-overlay.show, .guide.show, .cal-new")) return true;
    var a = document.activeElement;
    return !!(a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.isContentEditable));
  }
  function rateDue(s, now, version) {
    return now - s.first >= RATE_AGE && (s.ticks || 0) >= RATE_TICKS &&
           s.version !== version && !(s.asked && now - s.asked < RATE_REST);
  }
  // Called when a person ticks a task off.
  function rateTicked() {
    var s = rateState();
    s.ticks = (s.ticks || 0) + 1;
    rateWrite(s);
    var SB = NATIVE && plug("StoreBridge");
    if (!SB || typeof SB.requestReview !== "function") return;     // the web never asks
    if (rateTimer) clearTimeout(rateTimer);
    rateTimer = setTimeout(function () {
      rateTimer = null;
      var app = plug("App");
      var info = (app && app.getInfo) ? app.getInfo() : Promise.resolve(null);
      Promise.resolve(info).then(function (i) { return (i && i.version) || BUILD; }, function () { return BUILD; })
      .then(function (version) {
        var st = rateState(), now = Date.now();
        if (!rateDue(st, now, version) || rateBusy()) return null;
        return Promise.resolve(SB.requestReview()).then(function (r) {
          if (r && r.asked === false) return;      // something native was in the way: another time
          st.asked = now; st.version = version;
          rateWrite(st);
        });
      }).catch(function () { /* no prompt this time */ });
    }, RATE_WAIT);
  }
  setTimeout(rateState, 0);     // once everything above and below has been set up
  (function () {
    var row = document.getElementById("rate-row");
    if (row) row.addEventListener("click", function (e) { e.preventDefault(); openExternal(RATE_URL); });
  })();

  checkForUpdate();
  window.addEventListener("focus", checkForUpdate);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) checkForUpdate();
  });

