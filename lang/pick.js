/* Do. — which language the app speaks (1.5).
   Runs before the app, from <head>. The choice in the Menu wins; without one
   the device's own order of languages decides (on an iPhone that is the
   language picked for Do. in Settings, or the iPhone's). English needs
   nothing loaded; any other language loads its words from lang/<code>.js
   before the page is drawn, so nothing flashes in English first. */
(function () {
  var HAVE = ["ar", "es", "fr", "de", "pt", "it", "ja", "ko", "zh", "tr"];
  var code = "";
  try { code = localStorage.getItem("dia_todo_lang_v1") || ""; } catch (e) {}
  if (!code) {
    var prefs = (navigator.languages && navigator.languages.length) ? navigator.languages : [navigator.language || "en"];
    for (var i = 0; i < prefs.length; i++) {
      var b = String(prefs[i] || "").slice(0, 2).toLowerCase();
      if (b === "en" || HAVE.indexOf(b) >= 0) { code = b; break; }
    }
  }
  if (HAVE.indexOf(code) < 0) return;
  var html = document.documentElement;
  html.lang = code;
  if (code === "ar") html.dir = "rtl";
  document.write('<script src="lang/' + code + '.js"><\/script>');
})();
