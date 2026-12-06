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

