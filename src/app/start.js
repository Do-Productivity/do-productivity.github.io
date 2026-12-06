// Before anything is measured or drawn: put back the status area this
// screen had last time. Without this the page is laid out as if nothing
// covered it, and then every card moves when the shell reports the pill,
// half a second after each launch.
(function () {
  try {
    var seen = JSON.parse(localStorage.getItem("dia_todo_pill_v1") || "{}");
    var was = seen[window.innerWidth + "x" + window.innerHeight];
    if (was && was.w > 0) {
      var rootStyle = document.documentElement.style;
      rootStyle.setProperty("--occl-w", was.w + "px");
      rootStyle.setProperty("--occl-b", was.b + "px");
      document.documentElement.classList.add(was.b >= was.w ? "has-pill" : "pill-top");
    }
  } catch (e) { /* nothing remembered: it is found out the slow way */ }
})();
// The appearance picked in the Menu (1.5), before the first paint: "dark" or
// "light" holds whatever the phone says; nothing written means follow it.
(function () {
  try {
    var t = localStorage.getItem("dia_todo_theme_v1");
    if (t === "dark" || t === "light") document.documentElement.setAttribute("data-theme", t);
  } catch (e) { /* follow the phone */ }
})();
(function () {
  "use strict";

