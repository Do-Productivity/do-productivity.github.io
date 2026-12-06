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

