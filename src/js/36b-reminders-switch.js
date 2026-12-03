
  // ── Reminders on and off, in the Menu (1.4) ──────────────
  // On: Do. plans a reminder for every dated task, and asks iOS for
  // permission if it never has. If the person once said no, iOS will not
  // ask again: the switch then opens Do.'s page in Settings, where
  // Notifications can be turned on. Off: nothing is planned, nothing rings.
  (function () {
    var row = document.getElementById("remind-row"), sw = document.getElementById("remind-switch");
    var LN = NATIVE && plug("LocalNotifications");
    if (!row || !sw || !LN) return;
    row.style.display = "";
    function say(t) { document.getElementById("remind-msg").textContent = t || ""; }
    function sub(t) { document.getElementById("remind-sub").textContent = t; }
    function perm() {
      return (LN.checkPermissions ? Promise.resolve(LN.checkPermissions()) : Promise.resolve({ display: "prompt" }))
        .then(function (r) { return (r && r.display) || "prompt"; }, function () { return "prompt"; });
    }
    function paint() {
      return perm().then(function (p) {
        var on = p === "granted" && !remindersMuted();
        sw.checked = on;
        sub(on ? "Ring when a task is due" : p === "denied" && !remindersMuted() ? "Off in iPhone Settings" : "Off");
        return p;
      });
    }
    function openSettings() {
      var cb = plug("CalendarBridge");
      if (cb && typeof cb.openSettings === "function") Promise.resolve(cb.openSettings()).catch(function () {});
    }
    sw.addEventListener("change", function () {
      say("");
      if (!sw.checked) {
        try { localStorage.setItem(REMIND_OFF, "1"); } catch (e) {}
        remindersApply();
        paint();
        say("Reminders are off. Nothing will ring until you switch them on.");
        return;
      }
      try { localStorage.removeItem(REMIND_OFF); } catch (e) {}
      perm().then(function (p) {
        if (p === "granted") { remindersApply(); paint(); say("Reminders are on."); return; }
        if (p === "denied") {
          sw.checked = false;
          say("Notifications for Do. are off in iPhone Settings. Turn on Allow Notifications there, then come back.");
          openSettings();
          return;
        }
        return Promise.resolve(LN.requestPermissions()).then(function (r) {
          if (r && r.display === "granted") { remindersApply(); say("Reminders are on."); }
          else say("Do. may not show notifications. You can allow them in iPhone Settings, Do., Notifications.");
          paint();
        });
      }).catch(function () { paint(); });
    });
    // coming back from Settings: show what is true now
    document.addEventListener("visibilitychange", function () { if (!document.hidden) paint().then(function (p) { if (p === "granted") remindersApply(); }); });
    paint();
  })();
