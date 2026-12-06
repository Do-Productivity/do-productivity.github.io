
  // ── Appearance (1.5) ─────────────────────────────────────
  // Light, dark, or whatever the phone is set to (the start). The colours
  // themselves are all in the stylesheet: this only says which set is in
  // force, by writing data-theme on the page, or taking it away to follow
  // the phone. It is kept on this device only, like the phone's own setting.
  var THEME_KEY = "dia_todo_theme_v1";
  var darkQuery = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;

  function themePicked() {
    try { var t = localStorage.getItem(THEME_KEY); return t === "dark" || t === "light" ? t : "auto"; }
    catch (e) { return "auto"; }
  }
  function themeShown() {
    var t = themePicked();
    return t === "auto" ? (darkQuery && darkQuery.matches ? "dark" : "light") : t;
  }
  function themeApply() {
    var t = themePicked(), root = document.documentElement;
    if (t === "auto") root.removeAttribute("data-theme"); else root.setAttribute("data-theme", t);
    // the bar the browser or the phone draws above the page takes the paper's colour
    var paper = getComputedStyle(root).getPropertyValue("--paper").trim() || "#f7f3e9";
    document.querySelectorAll('meta[name="theme-color"]').forEach(function (m) {
      if (m.getAttribute("content") !== paper) m.setAttribute("content", paper);
    });
    // the iPhone app: its status bar, the sheets it draws itself, the colour behind the page
    var bridge = NATIVE && window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.AppearanceBridge;
    if (bridge && bridge.set) { try { bridge.set({ mode: t }).catch(function () {}); } catch (e) {} }
    themePaint();
  }
  function themePaint() {
    var t = themePicked();
    document.querySelectorAll("[data-theme-pick]").forEach(function (b) {
      var on = b.getAttribute("data-theme-pick") === t ? "true" : "false";
      if (b.getAttribute("aria-checked") !== on) b.setAttribute("aria-checked", on);
    });
    var sub = document.getElementById("theme-sub");
    var words = t === "dark" ? "Always dark" : t === "light" ? "Always light"
      : (NATIVE ? "Follows your iPhone" : "Follows this device");
    words = T(words);
    if (sub && sub.textContent !== words) sub.textContent = words;
  }
  function themePick(t) {
    try {
      if (t === "dark" || t === "light") localStorage.setItem(THEME_KEY, t);
      else localStorage.removeItem(THEME_KEY);
    } catch (e) {}
    themeApply();
  }

  (function () {
    var row = document.getElementById("theme-row");
    if (row) row.addEventListener("click", function (ev) {
      var b = ev.target.closest && ev.target.closest("[data-theme-pick]");
      if (b) themePick(b.getAttribute("data-theme-pick"));
    });
    // the phone changing over at sunset, while Do. is open
    if (darkQuery) {
      var changed = function () { if (themePicked() === "auto") themeApply(); };
      if (darkQuery.addEventListener) darkQuery.addEventListener("change", changed);
      else if (darkQuery.addListener) darkQuery.addListener(changed);
    }
    themeApply();
  })();
