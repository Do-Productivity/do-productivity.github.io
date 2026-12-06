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

