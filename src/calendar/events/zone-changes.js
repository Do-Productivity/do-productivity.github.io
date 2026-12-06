  // ── When this device changes zones ───────────────────────
  // After a flight, or when the clocks change, every time on screen has to
  // be drawn again on the new clock. The tasks need nothing else: a due
  // date is an instant. The two caches above do, because they are filed
  // under this device's days, and those are different days now; they are
  // emptied and read again. Checked when the app comes back to the front
  // and once a minute while it is open.
  var ZONE_KEY = "dia_todo_zone_v1";
  function zoneStamp() { return deviceZone() + "|" + new Date().getTimezoneOffset(); }
  var zoneSeen = zoneStamp();
  function forgetCalendarDays() {
    msEvents = {}; msEventsAt = {};
    try { localStorage.removeItem(MS_EV_KEY); } catch (e) {}
    forgetLinkEvents();
  }
  (function () {
    try {
      var was = localStorage.getItem(ZONE_KEY);
      if (was && was !== zoneSeen) forgetCalendarDays();   // closed in one zone, opened in another
      localStorage.setItem(ZONE_KEY, zoneSeen);
    } catch (e) { /* storage refused: the caches refill within minutes anyway */ }
  })();
  function zoneCheck() {
    var z = zoneStamp();
    if (z === zoneSeen) return false;
    zoneSeen = z;
    try { localStorage.setItem(ZONE_KEY, z); } catch (e) {}
    forgetCalendarDays();
    panelReloaders.forEach(function (r) { r(); });
    noteReloaders.forEach(function (r) { r(); });
    refreshScheduled();
    renderToday();
    // on the phone: the reminders' wording, the widget and the Do. calendar
    if (onSyncApplied) { try { onSyncApplied(); } catch (e) {} }
    // on the web: tell the push sender which clock to write times on
    try { refreshPushZone(); } catch (e) {}
    return true;
  }
  document.addEventListener("visibilitychange", function () { if (!document.hidden) zoneCheck(); });
  window.addEventListener("focus", zoneCheck);
  setInterval(zoneCheck, 60000);

  // Every reader of a calendar ends here. One function rather than three
  // copies of the same two lines, because something outside this file's
  // view of the world needs to hear about it: the lock-screen widget only
  // knows what the app last told it, and "the calendar just arrived" is
  // exactly the moment it has to be told again.
  var onCalendarCached = null;
  // Told when tasks arrive from another device. Those are written straight
  // into storage, past saveTasks, so without this the phone only heard about
  // them the next time the app was reopened: a task added on the laptop got
  // no reminder and no place in the Do. calendar until then.
  var onSyncApplied = null;
  function saveLinkCache() {
    try {
      localStorage.setItem(LINK_EV_KEY, JSON.stringify({ days: linkEvents, at: linkEventsAt }));
    } catch (e) { /* a full quota should not break the calendar */ }
    if (onCalendarCached) { try { onCalendarCached(); } catch (e) {} }
  }
  function saveMsCache() {
    try {
      localStorage.setItem(MS_EV_KEY, JSON.stringify({ days: msEvents, at: msEventsAt }));
    } catch (e) { /* a full quota should not break the calendar */ }
    if (onCalendarCached) { try { onCalendarCached(); } catch (e) {} }
  }

  function dayKey(ts) {
    var d = new Date(ts);
    return d.getFullYear() + "-" +
      ("0" + (d.getMonth() + 1)).slice(-2) + "-" +
      ("0" + d.getDate()).slice(-2);
  }

