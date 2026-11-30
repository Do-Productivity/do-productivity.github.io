  // ── Dated tasks, written into Apple Calendar ────────────
  // On this device only, and only when switched on: the tasks go into a
  // calendar of Do.'s own called "Do.", which iCloud then carries to the
  // Mac and the iPad. The writing is in CalendarBridge.swift, which will
  // touch no other calendar. Alerts come from one place, never two: from
  // Do. on this phone (the default), or from that calendar instead.
  var CALWRITE_KEY = "dia_todo_calwrite_v1";
  function calWrite() {
    try {
      var v = JSON.parse(localStorage.getItem(CALWRITE_KEY) || "null");
      if (v && typeof v.on === "boolean") {
        return { on: v.on, alerts: v.alerts === "calendar" ? "calendar" : "do" };
      }
    } catch (e) {}
    return { on: false, alerts: "do" };
  }
  // result: what the phone said after the last write; paint: the panel's
  // redraw; changed: the native layer's "write again now".
  var calWriteState = { result: null, busy: false, paint: null, changed: null };
  function setCalWrite(v) {
    try { localStorage.setItem(CALWRITE_KEY, JSON.stringify({ on: !!v.on, alerts: v.alerts === "calendar" ? "calendar" : "do" })); } catch (e) {}
    if (calWriteState.changed) calWriteState.changed();
    if (calWriteState.paint) calWriteState.paint();
  }

  var nativeAsked = false;
  function ensureNativeEvents(fromTs, days, done) {
    var cb = calBridge();
    if (!cb) return;
    var toTs = startOfDay(fromTs, days);
    var range = "n" + fromTs + ":" + toTs;
    if (msFetching[range]) return;

    var i, stale = false;
    for (i = 0; i < days; i++) {
      var k = dayKey(startOfDay(fromTs, i));
      if (!msEventsAt[k] || Date.now() - msEventsAt[k] > MS_EV_FRESH) stale = true;
    }
    if (!stale) return;
    msFetching[range] = true;

    // Never asked from here. Reading the calendar used to raise Apple's
    // sheet the moment the app first wanted a day, which on a new phone
    // was at launch, before a word had been said about why (and under the
    // first-run guide). The sheet now comes only from a tap: "Connect
    // calendar" in the guide, or the line in the Calendar that offers it.
    // Until then there is nothing to read, and the Calendar says so.
    if (!nativeAsked && localStorage.getItem(CAL_PERM_KEY) !== "1") {
      msFetching[range] = false;
      return;
    }
    var ask = Promise.resolve({ granted: true });

    ask.then(function (res) {
      nativeAsked = true;
      if (res && res.granted) { try { localStorage.setItem(CAL_PERM_KEY, "1"); } catch (e) {} }
      else { msEvNote("no calendar permission"); msFetching[range] = false; return null; }
      return cb.events({ from: fromTs, to: toTs });
    }).then(function (res) {
      msFetching[range] = false;
      if (!res) return;
      if (!res.granted) { msEvNote("no calendar permission"); return; }
      msEvNote("");
      for (var j = 0; j < days; j++) {
        var kk = dayKey(startOfDay(fromTs, j));
        msEvents[kk] = [];
        msEventsAt[kk] = Date.now();
      }
      (res.events || []).forEach(function (ev) {
        if (ev.declined) return;
        if (isOwnEcho(ev.title, ev.calendar)) return;
        var key = dayKey(ev.allDay ? ev.start + 60000 : ev.start);
        if (!msEvents[key]) return;
        msEvents[key].push({
          id: ev.id + ":" + ev.start,       // one id covers every repeat
          subject: ev.title || "(no title)",
          start: ev.start, end: ev.end,
          allDay: !!ev.allDay,
          where: ev.where || "",
          colour: ev.colour || "",
          calendar: ev.calendar || "",
          account: ev.account || "",
          notes: ev.notes || "",
          url: ev.url || "",
          organiser: ev.organiser || "",
          attendees: ev.attendees || [],
          editable: !!ev.editable,
          appleTime: ev.appleTime || 0
        });
      });
      saveMsCache();
      if (done) done();
    }).catch(function (e) {
      msFetching[range] = false;
      msEvNote("calendar read failed");
    });
  }

  // The phone reads its own calendars (and any links added on it). A
  // browser reads none: meetings reach it only when the phone shares them.
  function ensureExternalEvents(fromTs, days, done) {
    // A browser reads no calendar itself: it shows what the phone shares.
    if (!calBridge()) return;
    // The phone's calendars and any links, together. A link adds a calendar
    // the phone does not have; it never stands in for the ones it does.
    ensureNativeEvents(fromTs, days, done);
    if (icsFeeds().length) ensureIcsEvents(fromTs, days, done);
  }
  function anyCalendarSource() {
    return icsFeeds().length > 0 || !!calBridge() || msConnected();
  }

  var msFetching = {};

