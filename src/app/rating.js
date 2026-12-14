  // ── Asking for a rating ──────────────────────────────────
  // Apple's own prompt and nothing around it: no "are you enjoying Do.?"
  // first, no reward, no asking for stars. A card of our own asking for a
  // rating is not allowed (App Review 5.6.1), so there is none. It is asked
  // on the iPhone app only, a moment after something good has happened, of
  // someone who has used Do. for three days and ticked three things (1.4),
  // with nothing else open on the screen. Apple itself shows it at most
  // three times a year, and not at all if the person has switched it off.
  //
  // 1.7: more good moments, and a rest instead of once per version. The
  // moments are a tick (and the tick that clears the last task due today),
  // the 5th and the 10th task ever added, and the first time Do. is opened
  // after a week of use. Between two asks there are at least 14 days; the
  // old rule of once per version left most people asked once, at a
  // moment chosen by when the update arrived. Once the person has tapped
  // Menu › Rate Do. they have said what they wanted to say, so Do. stops
  // asking for good.
  // The counts live on this device and go nowhere.
  var RATE_KEY = "dia_todo_rate_v1";
  var RATE_URL = "https://apps.apple.com/app/id6834582863?action=write-review";
  var RATE_AGE = 3 * 24 * 3600 * 1000, RATE_TICKS = 3, RATE_REST = 14 * 24 * 3600 * 1000, RATE_WAIT = 1500;
  var RATE_WEEK = 7 * 24 * 3600 * 1000, RATE_ADDED = { 5: 1, 10: 1 };
  // A moment that finds the person still typing (the 5th task is added
  // with the keyboard up) waits for them to finish, for half a minute.
  var RATE_RETRY = 2000, RATE_TRIES = 15;
  var rateTimer = null;
  function rateRead() {
    try { var s = JSON.parse(localStorage.getItem(RATE_KEY) || "null"); return (s && typeof s === "object") ? s : {}; }
    catch (e) { return {}; }
  }
  function rateWrite(s) { try { localStorage.setItem(RATE_KEY, JSON.stringify(s)); } catch (e) {} }
  // The first time this runs it writes down when Do. was first used here.
  // Someone who had lists before this version is not a newcomer: their
  // oldest trace (a task's id carries the moment it was typed; a tick or
  // an edit carries its own) stands in for the day they started, and the
  // ticks already on their lists count. 1.7 counts tasks added as well;
  // for someone who already has tasks, the ones on their lists are the
  // count to go on from.
  function rateState() {
    var s = rateRead();
    if (typeof s.first === "number" && typeof s.added === "number") return s;
    var now = Date.now(), first = now, ticks = 0, added = 0;
    if (!FIRST_VISIT) {
      try {
        taskLists().forEach(function (l) {
          loadTasks(l.storageKey).forEach(function (t) {
            added++;
            if (t.done && !t.deleted) ticks++;
            var born = /^n[0-9a-z]{12}$/.test(t.id || "") ? parseInt(t.id.slice(1, 9), 36) : NaN;
            [born, t.completedAt, t.mt].forEach(function (at) {
              if (typeof at === "number" && at > 1577836800000 && at < first) first = at;   // after 2020
            });
          });
        });
      } catch (e) { /* counted from today instead */ }
    }
    if (typeof s.first !== "number") {
      s.first = first;
      s.ticks = Math.max(s.ticks || 0, ticks);
    }
    if (typeof s.added !== "number") s.added = added;
    rateWrite(s);
    return s;
  }
  function rateBusy() {
    if (document.hidden) return true;
    if (document.querySelector(".modal-overlay.show, .guide.show, .coach.show, .cal-new")) return true;
    var a = document.activeElement;
    return !!(a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.isContentEditable));
  }
  // May Do. ask now, whatever the moment is? Three days, three ticks, two
  // weeks since the last time, and never after Menu › Rate Do.
  function rateDue(s, now) {
    return !s.rated && now - s.first >= RATE_AGE && (s.ticks || 0) >= RATE_TICKS &&
           !(s.asked && now - s.asked < RATE_REST);
  }
  // Is the week of use still to be marked? Once a week has passed, the
  // next opening is a moment, unless Do. has already asked since then.
  function rateWeekDue(s, now) {
    return now - s.first >= RATE_WEEK && !(s.asked && s.asked >= s.first + RATE_WEEK);
  }
  // Was that tick the last of today's? Something due today was done, and
  // nothing due today is left open (Today's own count, scheduled repeats
  // included). Asked a moment after the tick, when it has been saved.
  function rateAllDoneToday(now) {
    try {
      if (todayGroups(now).today.length) return false;
      var t0 = startOfDay(now), t1 = startOfDay(now, 1), done = 0;
      taskLists().forEach(function (l) {
        loadTasks(l.storageKey).forEach(function (t) {
          if (t.done && !t.deleted && t.due >= t0 && t.due < t1) done++;
        });
      });
      liveScheduled().forEach(function (w) {
        if (!isRepeating(w)) return;
        repRows(w, now).forEach(function (r) { if (r.done && r.at >= t0 && r.at < t1) done++; });
      });
      return done > 0;
    } catch (e) { return false; }
  }
  // A good moment has come: ask a moment later, if all is still well then.
  // `why` is written down with the ask: "tick", "today", "added" or "week".
  function rateMoment(why, wait) {
    var SB = NATIVE && plug("StoreBridge");
    if (!SB || typeof SB.requestReview !== "function") return;     // the web never asks
    if (rateTimer) clearTimeout(rateTimer);
    var tries = 0;
    function attempt() {
      rateTimer = null;
      var st = rateState(), now = Date.now();
      if (!rateDue(st, now)) return;
      if (why === "week" && !rateWeekDue(st, now)) return;
      if (rateBusy()) {
        // A tick is the moment itself and passes; the others wait for the
        // person to finish what they are doing.
        if (why !== "tick" && why !== "today" && ++tries < RATE_TRIES) rateTimer = setTimeout(attempt, RATE_RETRY);
        return;
      }
      var kind = (why === "tick" && rateAllDoneToday(now)) ? "today" : why;
      Promise.resolve(SB.requestReview()).then(function (r) {
        if (r && r.asked === false) return;      // something native was in the way: another time
        var s = rateState();
        s.asked = now; s.why = kind;
        rateWrite(s);
      }).catch(function () { /* no prompt this time */ });
    }
    rateTimer = setTimeout(attempt, wait || RATE_WAIT);
  }
  // Called when a person ticks a task off.
  function rateTicked() {
    var s = rateState();
    s.ticks = (s.ticks || 0) + 1;
    rateWrite(s);
    rateMoment("tick");
  }
  // Called when a person adds a task to a list (typed, said, or put on the
  // calendar). The 5th and the 10th are moments.
  function rateAdded() {
    var s = rateState();
    s.added = (s.added || 0) + 1;
    rateWrite(s);
    if (RATE_ADDED[s.added]) rateMoment("added");
  }
  // Do. was opened, or came back to the front.
  function rateOpened() {
    var s = rateState();
    if (rateWeekDue(s, Date.now())) rateMoment("week", 4000);
  }
  setTimeout(function () { rateState(); rateOpened(); }, 0);     // once everything above and below has been set up
  document.addEventListener("visibilitychange", function () { if (!document.hidden) rateOpened(); });
  (function () {
    var row = document.getElementById("rate-row");
    if (!row) return;
    row.addEventListener("click", function (e) {
      e.preventDefault();
      // they have gone to rate Do. themselves: never ask again
      var s = rateState();
      s.rated = Date.now();
      rateWrite(s);
      if (rateTimer) { clearTimeout(rateTimer); rateTimer = null; }
      openExternal(RATE_URL);
    });
  })();

  checkForUpdate();
  window.addEventListener("focus", checkForUpdate);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) checkForUpdate();
  });

