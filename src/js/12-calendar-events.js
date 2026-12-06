  // ── Calendar ─────────────────────────────────────────────
  // The lists answer "what is there to do". This answers "when", which is a
  // different question and was previously only answerable by reading every
  // due date in turn.
  //
  // It is a view, not a store. Everything on it already exists as a task
  // with a due date or a scheduled task with a window; nothing is created
  // here and nothing is kept here. That is deliberate — two places that
  // both own a date is how calendars and task lists drift apart.
  //
  // Shape borrowed from the good calendars and then dressed as this app:
  // one day at a time on a phone, hours down the side, a line showing where
  // in the day you actually are, and the quietest possible grid so the
  // writing is what you see.
  var calReloaders = [];
  function refreshCalendar() { calReloaders.forEach(function (fn) { fn(); }); }
  calReloaders.push(function () { if (typeof renderToday === "function") renderToday(); });

  // ── Reading the real calendar ────────────────────────────
  // The connection already exists and the scope already allows this.
  // Calendars.ReadWrite is what lets Do. put a dated task in your calendar;
  // read is the half of it that was never used. So your actual meetings can
  // appear beside your tasks with nothing for you to connect.
  //
  // Read only, deliberately. Do. edits the events it created and nothing
  // else — see syncTaskToOutlook, which tracks them by msEventId. A to-do
  // app that can silently delete a meeting is a bad idea however carefully
  // it is written, so anything wider than that needs a setting and a
  // decision, not a default.
  //
  // The answers are cached on the device and survive a reload, so a day you
  // have already looked at still draws with no network at all. That matters
  // more than freshness here: a calendar that is blank on a bad connection
  // is worse than one that is five minutes old.
  var MS_EV_KEY = "dia_todo_msevents_v1";
  var MS_EV_FRESH = 5 * 60 * 1000;
  var msEvents = {};         // "YYYY-MM-DD" -> [event]
  var msEventsAt = {};       // the same keys -> when they were last filled
  (function () {
    try {
      var c = JSON.parse(localStorage.getItem(MS_EV_KEY) || "{}");
      msEvents = c.days || {};
      msEventsAt = c.at || {};
    } catch (e) { /* a corrupt cache is just an empty one */ }
  })();

  // Calendar links (added on the iPhone) keep a cache of their own. They
  // used to share the one above with the phone's calendars, and since each
  // reader empties a day before filling it, only one could win: adding a
  // link made every Apple Calendar meeting disappear from Do.
  var LINK_EV_KEY = "dia_todo_linkevents_v1";
  var linkEvents = {};       // "YYYY-MM-DD" -> [event], from calendar links
  var linkEventsAt = {};
  (function () {
    try {
      var c = JSON.parse(localStorage.getItem(LINK_EV_KEY) || "{}");
      linkEvents = c.days || {};
      linkEventsAt = c.at || {};
    } catch (e) { /* a corrupt cache is just an empty one */ }
  })();
  function forgetLinkEvents() {
    linkEvents = {}; linkEventsAt = {};
    try { localStorage.removeItem(LINK_EV_KEY); } catch (e) {}
  }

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

  // ── Your iPhone's meetings, on your other devices ────────
  // Off unless switched on, on the phone. A browser has no way to read
  // anybody's calendar, so when this is on the phone puts its meetings for
  // the coming weeks into the synced copy. That copy is sealed on the phone
  // with the key only your own devices hold, exactly like your lists, so
  // the server keeps something it cannot open. The meetings go nowhere
  // else: not into the GitHub mirror, not into any other sync. Only what a
  // calendar needs to draw them travels: title, time, place and calendar
  // name. Notes, links and who else is invited stay on the phone.
  var MEETSHARE_KEY = "dia_todo_meetshare_v1";   // this phone: "1" when sharing
  var MEETINGS_KEY = "dia_todo_meetings_v1";     // the latest copy: { at, off, events }
  var MEET_BACK_DAYS = 2, MEET_AHEAD_DAYS = 56;
  var meetShareState = { changed: null, paint: null };
  function meetShareOn() {
    try { return localStorage.getItem(MEETSHARE_KEY) === "1"; } catch (e) { return false; }
  }
  function loadMeetingsDoc() {
    try {
      var v = JSON.parse(localStorage.getItem(MEETINGS_KEY) || "null");
      return (v && typeof v.at === "number") ? v : null;
    } catch (e) { return null; }
  }
  // Always later than the copy it replaces, even when two writes share a
  // millisecond or a clock has been wound back: the newest copy wins.
  function meetingsStamp() {
    var mine = loadMeetingsDoc();
    return Math.max(Date.now(), mine ? mine.at + 1 : 0);
  }
  function saveMeetingsDoc(v) {
    try { localStorage.setItem(MEETINGS_KEY, JSON.stringify(v)); } catch (e) {}
  }
  // What arrives is another device's word, so it is checked like anything
  // else from outside: numbers are numbers, text is short, and there is a
  // ceiling on how much of it there can be.
  function normalizeMeetings(list) {
    if (!list || !list.slice) return [];
    var out = [];
    list.slice(0, 3000).forEach(function (ev) {
      if (!ev || typeof ev.s !== "number" || !isFinite(ev.s)) return;
      var e = (typeof ev.e === "number" && isFinite(ev.e) && ev.e >= ev.s) ? ev.e : ev.s + 1800000;
      var o = { s: ev.s, e: e, a: !!ev.a,
                 t: String(ev.t || "").slice(0, 300), w: String(ev.w || "").slice(0, 200),
                 c: String(ev.c || "").slice(0, 100), k: /^#[0-9a-f]{3,8}$/i.test(ev.k || "") ? ev.k : "" };
      // d: the date of a whole-day event, as the phone's calendar has it.
      // Its start is the phone's midnight, which is the evening before on a
      // laptop further west, so the date travels and the start is not used.
      if (o.a && /^\d{4}-\d{2}-\d{2}$/.test(ev.d || "")) o.d = ev.d;
      out.push(o);
    });
    return out;
  }
  // Shown only where the device has no calendar of its own to read: a
  // phone already has these meetings and would draw every one twice.
  function sharedMeetings() {
    if (calBridge()) return null;
    var v = loadMeetingsDoc();
    return (v && !v.off && v.events && v.events.length) ? v : null;
  }
  function sharedEventsFor(dayStart) {
    var v = sharedMeetings();
    if (!v) return [];
    var key = dayKey(dayStart), out = [];
    v.events.forEach(function (ev) {
      var st = ev.s, en = ev.e;
      if (ev.a && ev.d) {
        // a whole day is that date here: this device's midnight, not the phone's
        var q = ev.d.split("-");
        st = new Date(+q[0], +q[1] - 1, +q[2]).getTime();
        en = st + (ev.e - ev.s);
      }
      if (dayKey(ev.a ? st + 60000 : st) !== key) return;
      out.push({ id: "p:" + ev.s + ":" + ev.t, subject: ev.t || "(no title)",
                 start: st, end: en, allDay: ev.a, where: ev.w, colour: ev.k,
                 calendar: ev.c, account: "From your iPhone", editable: false });
    });
    return out;
  }
  // The copy from the other devices, taken when it is newer than ours.
  // True when ours is the newer one, so the caller knows to upload it.
  function adoptMeetings(remoteDoc) {
    var theirs = remoteDoc && remoteDoc.meetings;
    var mine = loadMeetingsDoc();
    if (!theirs || typeof theirs.at !== "number") return !!mine;
    if (mine && mine.at >= theirs.at) return mine.at > theirs.at;
    saveMeetingsDoc({ at: theirs.at, off: !!theirs.off,
                      events: theirs.off ? [] : normalizeMeetings(theirs.events) });
    if (typeof refreshCalendar === "function") refreshCalendar();
    if (meetShareState.paint) meetShareState.paint();
    return false;
  }

  // Filtered on the way OUT, not only on the way in. Filtering at fetch
  // time leaves every echo already sitting in the cache — on a device that
  // has been running this for days, that is all of them — and they would
  // survive until each day happened to be re-read. A read-time filter
  // cleans the past as well as the future.
  function msEventsFor(dayStart) {
    // A browser keeps no calendar of its own (an Outlook or link cache from
    // before the web became a follower is ignored): only what the phone shares.
    var k0 = dayKey(dayStart);
    var own = calBridge() ? (msEvents[k0] || []).concat(linkEvents[k0] || []) : [];
    var all = own.concat(sharedEventsFor(dayStart));
    return all.filter(function (ev) {
      if (isOwnEcho(ev.subject, ev.calendar || ev.where)) return false;
      if (isCancelled(ev.subject)) return false;
      if (!calendarAllowed(ev.calendar, ev.account)) return false;
      return true;
    });
  }

  // Do. publishes a calendar — reminders.ics, "My To Do List", with every
  // dated task as "To do: ...". Subscribe to that on the phone, as you
  // would, and EventKit hands those events straight back, so every dated
  // task appeared twice: once as itself and once as a meeting about
  // itself. The app has to recognise its own reflection.
  //
  // Matched on the title Do. writes and on the calendar name it publishes
  // under. A real meeting actually called "To do: something" would be
  // hidden by this, which is a trade worth making against every dated task
  // being doubled.
  function isOwnEcho(subject, calendarName) {
    if (/^to do:\s/i.test(String(subject || ""))) return true;
    if (/my\s*:?\s*to\s*do\s*list/i.test(String(calendarName || ""))) return true;
    return false;
  }

  // Exchange leaves a cancelled meeting on the calendar and renames it
  // rather than removing it, so the slot still reads as busy in Outlook.
  // EventKit reports it as confirmed, because as far as the store is
  // concerned it is just an event with an unusual title. A day that shows
  // both "Weekly sync" and "Canceled: Weekly sync" at the
  // same hour is telling you the opposite of the truth.
  function isCancelled(subject) {
    return /^cancell?ed:\s/i.test(String(subject || ""));
  }

  // The same meeting can sit in more than one calendar on one device — a
  // work account added twice, a shared calendar also subscribed to
  // personally — and EventKit answers once per calendar, honestly. Three
  // copies of "Design review" at 11am is three calendars
  // agreeing, not three meetings.
  //
  // Identity is the title and the exact span. Two genuinely different
  // meetings with the same name at the same minute for the same length
  // would collapse into one, which is a thing that does not happen.
  function dedupeEvents(list) {
    var seen = {};
    return list.filter(function (it) {
      if (it.kind !== "event") return true;
      var key = String(it.text || "").trim().toLowerCase() + "|" + it.start + "|" + it.end;
      if (seen[key]) return false;
      seen[key] = 1;
      return true;
    });
  }

  // Why the meetings are or are not there. Swallowing this was a mistake:
  // an empty calendar looked identical whether Outlook was not connected,
  // the token had expired, or the day was genuinely clear. This app's whole
  // posture is that it says when it breaks.
  var msEvState = "";        // "" ok | "off" | "HTTP 401" | "offline"
  var msEvListeners = [];
  function msEvNote(state) {
    if (msEvState === state) return;
    msEvState = state;
    msEvListeners.forEach(function (fn) { fn(); });
  }

  // ── An event, opened ─────────────────────────────────────
  // A meeting squeezed into a column is "RE..." and a colour. Everything
  // that makes it a meeting — who called it, where it is, the dial-in in
  // the notes, who else said yes — only exists if there is somewhere to
  // read it. This is that somewhere.
  //
  // Editing stays with iOS. Do. reads calendars; the Calendar app owns
  // them, knows about invitations and replies and recurrence exceptions,
  // and is one tap away. Rebuilding that badly inside a to-do app would be
  // the wrong kind of ambition.
  function showEvent(ev) {
    if (!ev) return;
    var back = el("div", "modal-overlay ev-overlay");
    var card = el("div", "modal ev-modal");

    card.appendChild(el("h2", "ev-title", ev.subject || "(no title)"));

    var when = ev.allDay
      ? "All day"
      : evClock(ev.start) + " \u2013 " + evClock(ev.end);
    var day = new Date(ev.start).toLocaleDateString(undefined,
      { weekday: "long", day: "numeric", month: "long" });
    card.appendChild(el("div", "ev-when", day + "  \u00b7  " + when));

    function row(label, value) {
      if (!value) return;
      var r = el("div", "ev-row");
      r.appendChild(el("span", "ev-label", label));
      r.appendChild(el("span", "ev-value", value));
      card.appendChild(r);
    }
    row("Where", ev.where);
    row("Calendar", [ev.calendar, ev.account].filter(Boolean).join("  \u00b7  "));
    row("Called by", ev.organiser);

    if (ev.attendees && ev.attendees.length) {
      var who = el("div", "ev-row");
      who.appendChild(el("span", "ev-label", "Who"));
      var list = el("span", "ev-value");
      ev.attendees.slice(0, 12).forEach(function (a) {
        var tag = el("span", "ev-who" + (a.status === "declined" ? " out" : ""),
          a.name + (a.status && a.status !== "accepted" ? " (" + a.status + ")" : ""));
        list.appendChild(tag);
      });
      if (ev.attendees.length > 12) {
        list.appendChild(el("span", "ev-who", "+" + (ev.attendees.length - 12) + " more"));
      }
      who.appendChild(list);
      card.appendChild(who);
    }

    if (ev.notes) {
      var n = el("div", "ev-notes");
      // Meeting notes are where the dial-in link lives, so the text is kept
      // whole rather than trimmed, and it scrolls if it is long.
      n.textContent = ev.notes;
      card.appendChild(el("div", "ev-label", "Notes"));
      card.appendChild(n);
    }

    var actions = el("div", "ev-actions");
    // calshow: takes seconds since Apple's 2001 reference date and opens
    // the Calendar app on that day. It is the only public way in; there is
    // no URL that opens one specific event.
    if (ev.appleTime) {
      var open = el("button", "modal-btn primary", "Open in Calendar");
      open.addEventListener("click", function () {
        window.location.href = "calshow:" + Math.round(ev.appleTime);
      });
      actions.appendChild(open);
    }
    // Only offered when the link is one we are willing to open at all -
    // a button that refuses on tap would be worse than no button.
    if (ev.url && safeLink(ev.url)) {
      var join = el("button", "modal-btn", "Open the link");
      join.addEventListener("click", function () { openExternal(ev.url); });
      actions.appendChild(join);
    }
    var close = el("button", "modal-btn", "Close");
    close.addEventListener("click", function () { back.remove(); });
    actions.appendChild(close);
    card.appendChild(actions);

    if (!ev.editable) {
      card.appendChild(el("p", "modal-hint",
        "This calendar is read-only on this device, so it can be read here but changed only where it lives."));
    }

    back.appendChild(card);
    back.addEventListener("click", function (e) { if (e.target === back) back.remove(); });
    document.body.appendChild(back);
    // .modal-overlay is display:none until it is told to show, which is how
    // every other modal here works. Appending one and expecting it to
    // appear produces a sheet that exists and cannot be seen.
    back.classList.add("show");
    // Escape closes it, as it does everywhere else.
    var onKey = function (e) {
      if (e.key !== "Escape") return;
      back.remove();
      document.removeEventListener("keydown", onKey);
    };
    document.addEventListener("keydown", onKey);
  }

  function evClock(ts) {
    var d = new Date(ts);
    var h = d.getHours(), m = d.getMinutes();
    var local = l10nClock(h, m, true);
    if (local) return local;
    var ampm = h < 12 ? "am" : "pm";
    var h12 = h % 12 === 0 ? 12 : h % 12;
    return h12 + (m ? ":" + (m < 10 ? "0" + m : m) : "") + ampm;
  }

