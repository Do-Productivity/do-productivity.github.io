  // ── The Menu's Language row (1.5) ────────────────────────
  // a language picked here wins. Changing it starts the app again in it.
  (function () {
    var pick = document.getElementById("lang-pick"), sub = document.getElementById("lang-sub");
    if (!pick) return;
    var chosen = "";
    try { chosen = localStorage.getItem(LANG_KEY) || ""; } catch (e) {}
    var auto = document.createElement("option");
    auto.value = ""; auto.textContent = T("Automatic");
    pick.appendChild(auto);
    LANGS.forEach(function (l) {
      var o = document.createElement("option");
      o.value = l[0]; o.textContent = l[1];
      pick.appendChild(o);
    });
    pick.value = chosen;
    var name = (LANGS.filter(function (l) { return l[0] === LANG; })[0] || LANGS[0])[1];
    if (sub) sub.textContent = chosen ? name : TF(NATIVE ? "Follows your iPhone: {lang}" : "Follows this device: {lang}", { lang: name });
    var bridge = NATIVE && plug("PushBridge");
    if (bridge && bridge.language) { try { bridge.language({ code: LANG }); } catch (e) {} }
    pick.addEventListener("change", function () {
      try { if (pick.value) localStorage.setItem(LANG_KEY, pick.value); else localStorage.removeItem(LANG_KEY); } catch (e) {}
      location.reload();
    });
  })();
