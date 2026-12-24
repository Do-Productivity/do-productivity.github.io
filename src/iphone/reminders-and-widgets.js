  // ── Native shell: the device holds the alarm ─────────────
  // On the web a due reminder has to survive a chain: a GitHub Actions cron
  // (measured at one run every 60–195 min, so never punctual), a gist, Web
  // Push, or else a subscribed calendar feed that needs Fetch New Data set to
  // 15 minutes. Here iOS is simply told "wake me at 09:30" and does. No
  // network, no server, no settings.
  //
  // Nothing in here mutates a task. Each panel keeps its list in a closure,
  // so writing to storage from outside and not re-rendering gets the old
  // array saved back over it later (the resurrection trap in STABILITY.md).
  // That is why tapping a reminder opens the task instead of completing it.
  // Reminders can be switched off in the Menu (1.4): nothing is planned
  // then, and switching them back on plans everything again. Somebody who
  // said no to notifications the first time can say yes there later.
  var REMIND_OFF = "dia_todo_reminders_off_v1";
  function remindersMuted() { try { return localStorage.getItem(REMIND_OFF) === "1"; } catch (e) { return false; } }
  var remindersApply = function () {};
  (function () {
    if (!NATIVE) return;

    var LN = plug("LocalNotifications");
    var AppPlug = plug("App");
    var Widget = plug("WidgetBridge");

    var CAP = 48;            // iOS keeps 64 pending; leave headroom
    // The Done button on a repeating task's reminder (1.5). It opens Do. for
    // a moment: the tick is written by the app, the same way a tap writes it.
    var REP_ACTIONS = "do-repeat";
    // Move to tomorrow on the evening check (1.6), the same way.
    var EVENING_ACTIONS = "do-evening";
    if (LN && LN.registerActionTypes) {
      LN.registerActionTypes({ types: [{ id: REP_ACTIONS, actions: [{ id: "done", title: T("Done"), foreground: true }] },
                                       { id: EVENING_ACTIONS, actions: [{ id: "move", title: T("Move to tomorrow"), foreground: true }] }] })
        .catch(function (e) { errRecord("native", "reminder buttons not set: " + (e && e.message), "actions"); });
    }
    var OURS = 1000000;      // our ids start here, so we only ever cancel ours

    // A stable 31-bit id per task, so rescheduling the same task reuses its
    // slot instead of stacking duplicates.
    function nid(key) {
      var h = 2166136261;
      for (var i = 0; i < key.length; i++) {
        h ^= key.charCodeAt(i);
        h = (h * 16777619) >>> 0;
      }
      return OURS + (h % 1000000000);
    }

    // Everything with a future due time, soonest first.
    function dueItems() {
      var now = Date.now();
      var out = [];
      try {
        taskLists().forEach(function (l) {
          loadTasks(l.storageKey).forEach(function (t) {
            if (t.done || t.deleted || !t.due || t.due <= now) return;
            if (teamForOther(l.id, t)) return;       // somebody else's task in a shared list: their phone rings, not this one
            out.push({ id: "t:" + (t.id || t.text), text: t.text, due: t.due,
                       listId: l.id, listTitle: l.title });
          });
        });
        loadScheduled().forEach(function (w) {
          if (isRepeating(w) || w.deleted || !w.dueAt || w.dueAt <= now || wsFinished(w)) return;
          out.push({ id: "w:" + w.id, text: w.name, due: w.dueAt,
                     listId: "runs", listTitle: T("Scheduled") });
        });
        // Repeating ones (1.5): each time in the next week, and the next
        // time of any that falls further out (the rent on the 1st).
        var seen = {};
        repDueBetween(now + 1, now + 8 * 864e5).forEach(function (r) {
          seen[r.w.id] = 1;
          out.push({ id: "r:" + r.w.id + "@" + r.key, text: r.w.name, due: r.at, rep: r.w,
                     repKey: r.key, listId: "runs", listTitle: builtinName("runs").title });
        });
        liveScheduled().forEach(function (w) {
          if (!isRepeating(w) || seen[w.id]) return;
          var nx = repNext(w, now);
          if (nx && !repDoneAt(w, nx.key)) out.push({ id: "r:" + w.id + "@" + nx.key, text: w.name, due: nx.at, rep: w,
                                                    repKey: nx.key, listId: "runs", listTitle: builtinName("runs").title });
        });
      } catch (e) {
        errRecord("native", "could not read tasks to schedule: " + e.message, "dueItems");
        return [];
      }
      out.sort(function (a, b) { return a.due - b.due; });
      return out.slice(0, CAP);
    }

    var lastPlan = "";

    // When the person chose Apple Calendar's alerts and the last write to
    // the Do. calendar worked, the phone's own reminders stand down, so a
    // task rings once. If that write did not work they stay: no alert at
    // all is the one outcome worse than two.
    function calendarRings() {
      var cw = calWrite();
      return cw.on && cw.alerts === "calendar" && !!(calWriteState.result && calWriteState.result.ok);
    }

    function reschedule() {
      if (!LN) return Promise.resolve();
      var standDown = calendarRings(), muted = remindersMuted();
      // When Apple Calendar does the ringing, Do. still plans each reminder,
      // silent and without words, only to put the number on its icon.
      var items = muted ? [] : dueItems();
      // the morning summary and the evening check (1.6), planned with them
      var days = muted ? [] : yourDayPlan(Date.now());
      // Rescheduling identical work on every resume would ask iOS to churn
      // through 48 notifications for nothing.
      // The zone is part of the plan: each reminder's text says when it is
      // due on this phone's clock, so a new zone means writing them again.
      // (When they fire does not change: iOS is given an interval, not a
      // wall-clock time.)
      // Each reminder carries the number the app's icon should show when it
      // rings, as Apple's Reminders does: what is already waiting in
      // Notifications, plus the reminders that will have rung by then.
      var base = inboxBadge();
      var plan = "b" + base + "|" + (standDown ? "calendar|" : "") + (muted ? "muted|" : "") + zoneStamp() + "|" +
        items.map(function (i) { return i.id + "@" + i.due; }).join("|") + "|" +
        days.map(function (d) { return d.key + "@" + d.at + ":" + d.title + ":" + d.body; }).join("|");
      if (plan === lastPlan) return Promise.resolve();

      return LN.getPending().then(function (p) {
        var mine = (p && p.notifications || []).filter(function (n) {
          return Number(n.id) >= OURS;
        }).map(function (n) { return { id: Number(n.id) }; });
        return mine.length ? LN.cancel({ notifications: mine }) : null;
      }).then(function () {
        if (!items.length && !days.length) return null;
        // no number on the icon for these: they are news, not something owed
        var dayNotes = days.map(function (d) {
          var n = { id: nid(d.key), title: d.title, body: d.body,
                    schedule: { at: new Date(d.at), allowWhileIdle: true },
                    extra: { yourDay: d.evening ? "evening" : "morning" } };
          if (d.evening) { n.actionTypeId = EVENING_ACTIONS; n.extra.tasks = d.tasks; }
          return n;
        });
        return LN.schedule({
          notifications: dayNotes.concat(items.map(function (i, k) {
            if (standDown) return { id: nid(i.id), title: "", body: "", badge: base + k + 1,
                                    schedule: { at: new Date(i.due), allowWhileIdle: true }, extra: { listId: i.listId, taskId: i.id, quiet: true } };
            // A repeating one says how often, and can be ticked from the
            // reminder itself: press and hold it, then Done.
            if (i.rep) return {
              id: nid(i.id),
              badge: base + k + 1,
              title: i.text,
              body: T(ruleLabel(i.rep)) + " \u00b7 " + clockOf(i.due),
              actionTypeId: REP_ACTIONS,
              schedule: { at: new Date(i.due), allowWhileIdle: true },
              extra: { listId: i.listId, taskId: i.id, schedId: i.rep.id, repKey: i.repKey }
            };
            return {
              id: nid(i.id),
              badge: base + k + 1,
              title: i.text,
              body: TF("Due {1}", { 1: formatDateTime(i.due) }) +
                    (i.listTitle ? "  ·  " + T(i.listTitle) : ""),
              schedule: { at: new Date(i.due), allowWhileIdle: true },
              extra: { listId: i.listId, taskId: i.id }
            };
          }))
        });
      }).then(function () {
        lastPlan = plan;
      }).catch(function (e) {
        lastPlan = "";
        errRecord("native", "scheduling reminders failed: " + (e && e.message), "reschedule");
      });
    }

    // ── what the home screen widget reads ──
    // Written into the App Group so the widget can read it with no network
    // and no token. If the group is unavailable (a free signing team may
    // refuse it) the widget falls back to the public feed on its own.
    // The widget can only show what the app has read, and the app only read
    // a day's calendar when you looked at that day. So a lock screen said
    // "Nothing left today" on a morning full of meetings, to anyone who had
    // not opened the calendar card since midnight. Now writing the widget
    // also asks for the week; when it arrives the cache says so (see
    // saveMsCache) and the widget is written again with the meetings in.
    //
    // Only where reading needs no new permission. Asking for the calendar
    // is a decision the person makes in the calendar, not a sheet that
    // appears because a widget wanted feeding.
    function warmCalendar() {
      try {
        // Same order as ensureExternalEvents, so "may read" is asked about
        // the source that will actually be used: on a phone with no feed
        // that is the phone's own calendar, whatever else is connected.
        var mayRead = icsFeeds().length > 0 ||
          (calBridge() ? localStorage.getItem(CAL_PERM_KEY) === "1" : msConnected());
        // Five weeks rather than one (1.7): the month on the Calendar widget
        // puts a dot on every day that has something in it.
        if (mayRead) ensureExternalEvents(startOfDay(Date.now(), 0), WIDGET_AHEAD_DAYS);
      } catch (e) { /* the widget still gets the tasks */ }
    }

    // The phone's calendars by name and colour, for the Calendar widget's
    // "which calendars" (1.7). Asked once a session, only where reading
    // them needs no new permission; the widget is written again when they
    // arrive. Hidden ones (the Calendar's own tick-list) are left out.
    var WIDGET_AHEAD_DAYS = 35;
    var widgetCals = null, widgetCalsAsked = false;
    function widgetCalendars() {
      if (!widgetCalsAsked && CB && CB.calendars && localStorage.getItem(CAL_PERM_KEY) === "1") {
        widgetCalsAsked = true;
        Promise.resolve(CB.calendars()).then(function (res) {
          if (!res || !res.granted) return;
          widgetCals = (res.calendars || []).filter(function (c) {
            return c && c.title && calendarAllowed(c.title, c.account);
          }).map(function (c) { return { n: String(c.title), c: c.colour || "" }; });
          sync();
        }, function () { widgetCalsAsked = false; });
      }
      return widgetCals || [];
    }

    function writeWidget() {
      if (!Widget || !Widget.set) return Promise.resolve();
      warmCalendar();
      var now = Date.now();
      var end = new Date(); end.setHours(23, 59, 59, 999);
      var payload = { build: BUILD, at: now, lists: [], today: 0, overdue: 0,
                      events: [], days: [],
                      // for the card that takes tasks from other apps (1.7)
                      remind: !remindersMuted(),
                      // pictures shared into Notes come with a plan (1.8)
                      pics: !(typeof membership === "object" && membership && membership.entitled === false) };

      // The calendar goes to the widget too, so a lock screen can answer
      // "what is next" without the app being opened. Seven days of it, so
      // a week widget has something to draw; the day widgets take what
      // they need off the front.
      try {
        var weekFrom = startOfDay(now, -0);
        for (var di = 0; di < 7; di++) {
          var d0 = startOfDay(weekFrom, di);
          var d1 = startOfDay(weekFrom, di + 1);
          var dayItems = [];
          taskLists().forEach(function (l) {
            loadTasks(l.storageKey).forEach(function (t) {
              if (t.done || t.deleted || !t.due) return;
              if (t.due < d0 || t.due >= d1) return;
              // A task with a length (1.7) has an end, which the widgets
              // write as "6–7pm"; an all day one goes with the all day
              // meetings. One without stays a moment, as before.
              var sp = taskSpan(t);
              // which list and which task (1.7): the Calendar widget picks
              // lists, and a tap on the task opens it
              dayItems.push(sp.allDay
                ? { text: t.text, start: sp.start, end: sp.end, kind: "allday", tint: l.tint || "amber", list: l.id, id: t.id }
                : { text: t.text, start: t.due, end: sp.end, kind: "task", tint: l.tint || "amber", list: l.id, id: t.id });
            });
          });
          // repeating ones still to do that day (1.5)
          repDueBetween(Math.max(d0, di === 0 ? 0 : d0), d1).forEach(function (r) {
            dayItems.push({ text: r.w.name, start: r.at, end: r.at,
                            kind: "task", tint: tintFor("runs", "amber") || "amber", list: "runs" });
          });
          msEventsFor(d0).forEach(function (ev) {
            if (ev.end <= d0 || ev.start >= d1) return;
            // its calendar's name and colour (1.7), for the Calendar widget
            dayItems.push({ text: ev.subject, start: ev.start, end: ev.end,
                            kind: ev.allDay ? "allday" : "event", tint: "violet",
                            cal: ev.calendar || ev.link || "", col: ev.colour || "" });
          });
          dayItems.sort(function (a, b) { return a.start - b.start; });
          // Enough of each day for a widget that lists the week, not just
          // counts it. Today gets more: by the afternoon the first dozen
          // things are over, and a widget handed only those has nothing
          // left to say about a day that is still going.
          payload.days.push({ at: d0, count: dayItems.length,
                              items: dayItems.slice(0, di === 0 ? 24 : 12) });
          if (di === 0) payload.events = dayItems.slice(0, 24);
        }
      } catch (e) {
        payload.events = [];
        payload.days = [];
      }
      try {
        taskLists().forEach(function (l) {
          var open = loadTasks(l.storageKey).filter(function (t) {
            return !t.done && !t.deleted;
          });
          open.forEach(function (t) {
            if (!t.due) return;
            if (t.due < now) payload.overdue++;
            else if (t.due <= end.getTime()) payload.today++;
          });
          open.sort(function (a, b) {
            if (!!a.due !== !!b.due) return a.due ? -1 : 1;
            return (a.due || 0) - (b.due || 0);
          });
          // what was ticked off today, newest first, for "Show completed" (1.7)
          var sod = startOfDay(now, 0);
          var doneToday = loadTasks(l.storageKey).filter(function (t) {
            return t.done && !t.deleted && (t.completedAt || 0) >= sod;
          }).sort(function (a, b) { return (b.completedAt || 0) - (a.completedAt || 0); });
          var entry = {
            id: l.id, title: l.title, tint: l.tint || null,
            count: open.length,
            // the id lets the widget open a task, and tick it (1.7)
            items: open.slice(0, 24).map(widgetTask),
            done: doneToday.slice(0, 8).map(widgetTask)
          };
          if (typeof teamIsShared === "function" && teamIsShared(l.id)) entry.shared = true;
          // takes nothing new without a plan (1.7): the share card says so before Add
          var team = teamShareOfList(l.id);
          if (team && !team.over ? teamAddBlock(l.id) : freeBlock(l.id)) entry.locked = true;
          payload.lists.push(entry);
        });
        // Scheduled tasks (1.7) as a list of their own, which the new
        // widgets can pick; marked, so the older list widgets leave it out
        // as they always have. Shown, not ticked: their steps live in the app.
        var runs = [];
        liveScheduled().forEach(function (w) {
          if (wsFinished(w)) return;
          if (isRepeating(w)) {
            var nx = repNext(w, now - 864e5);
            if (nx && !repDoneAt(w, nx.key)) runs.push({ text: w.name, due: nx.at, id: "r:" + w.id + "@" + nx.key });
          } else {
            runs.push({ text: w.name, due: w.dueAt || null, id: "w:" + w.id });
          }
        });
        runs.sort(function (a, b) {
          if (!!a.due !== !!b.due) return a.due ? -1 : 1;
          return (a.due || 0) - (b.due || 0);
        });
        payload.lists.push({ id: "runs", title: builtinName("runs").title, tint: tintFor("runs", "amber") || "amber",
                             count: runs.length, items: runs.slice(0, 24), sched: true });
        repDueBetween(startOfDay(now, 0), end.getTime() + 1).forEach(function (r) {
          if (r.at < now) payload.overdue++; else payload.today++;
        });
      } catch (e) {
        errRecord("native", "could not build the widget payload: " + e.message, "writeWidget");
        return Promise.resolve();
      }
      // Five weeks ahead in brief (1.7): for each day, where its things come
      // from (a list or a calendar) and their colour, no titles. The month
      // on the Calendar widget draws its dots from this, and filters them
      // by the lists and calendars the person picked.
      try {
        payload.ahead = widgetAhead(now);
        payload.weekStart = typeof weekStartDay === "function" ? weekStartDay() : 0;   // 1.8: the month widget's weeks
        payload.calendars = widgetCalendarList(payload);
      } catch (e) {
        payload.ahead = [];
        payload.calendars = [];
      }
      // Through our own bridge, into the App Group the widgets read. Not
      // through the Preferences plugin: its "group" option is only a key
      // prefix inside the app's own storage, which no widget can see.
      return Widget.set({ value: JSON.stringify(payload) })
        .catch(function (e) {
          errRecord("native", "widget payload not written: " + (e && e.message), "writeWidget");
        });
    }

    // One task as the widgets read it (1.7): its id, so a tap opens it and
    // a tick finds it; all day ones say so, so no "12am" is shown.
    function widgetTask(t) {
      var o = { text: t.text, due: t.due || null, id: t.id };
      if (t.allDay) o.allDay = true;
      return o;
    }

    function widgetAhead(now) {
      var from = startOfDay(now, 0), to = startOfDay(now, WIDGET_AHEAD_DAYS);
      var byDay = {};
      function put(at, src) {
        var k = dayKey(at);
        var d = byDay[k] || (byDay[k] = { n: 0, s: [] });
        d.n++;
        if (d.s.length < 10) d.s.push(src);
      }
      taskLists().forEach(function (l) {
        loadTasks(l.storageKey).forEach(function (t) {
          if (t.done || t.deleted || !t.due || t.due < from || t.due >= to) return;
          put(t.due, { l: l.id, t: l.tint || "amber" });
        });
      });
      repDueBetween(now, to).forEach(function (r) {
        put(r.at, { l: "runs", t: tintFor("runs", "amber") || "amber" });
      });
      for (var i = 0; i < WIDGET_AHEAD_DAYS; i++) {
        var d0 = startOfDay(from, i), d1 = startOfDay(from, i + 1);
        msEventsFor(d0).forEach(function (ev) {
          if (ev.end <= d0 || ev.start >= d1) return;
          put(ev.allDay ? d0 : Math.max(ev.start, d0), { c: ev.calendar || ev.link || "", t: ev.colour || "violet" });
        });
      }
      var out = [];
      for (var j = 0; j < WIDGET_AHEAD_DAYS; j++) {
        var day = startOfDay(from, j), e = byDay[dayKey(day)];
        out.push({ at: day, n: e ? e.n : 0, s: e ? e.s : [] });
      }
      return out;
    }

    // Every calendar the widget may offer: the phone's own (by name), and
    // any other name an event in the coming weeks came under (a link).
    function widgetCalendarList(payload) {
      var seen = {}, out = [];
      widgetCalendars().forEach(function (c) { if (!seen[c.n]) { seen[c.n] = 1; out.push(c); } });
      (payload.ahead || []).forEach(function (d) {
        d.s.forEach(function (x) {
          if (x.c && !seen[x.c]) { seen[x.c] = 1; out.push({ n: x.c, c: /^#/.test(x.t) ? x.t : "" }); }
        });
      });
      return out;
    }

    // Every dated task that is not finished, past ones included: an
    // overdue task is still something owed, and the calendar should say so
    // where it was due. Same ids as the reminders, so each task is one
    // entry however often it moves.
    var CB = calBridge();
    function calendarItems() {
      var out = [];
      try {
        taskLists().forEach(function (l) {
          loadTasks(l.storageKey).forEach(function (t) {
            if (t.done || t.deleted || !t.due) return;
            var item = { id: "t:" + (t.id || t.text), title: "To do: " + t.text, due: t.due,
                         notes: "From Do. \u00b7 " + (l.title || "") };
            // How long it lasts (1.7): minutes, or the whole day. Left out
            // when it has none, so the phone gives it the 15 minutes it
            // always did, and the plan below reads as it did before.
            if (t.allDay) item.allDay = true;
            else if (t.mins) item.mins = t.mins;
            out.push(item);
          });
        });
        loadScheduled().forEach(function (w) {
          if (isRepeating(w) || w.deleted || !w.dueAt || wsFinished(w)) return;
          out.push({ id: "w:" + w.id, title: "To do: " + w.name, due: w.dueAt,
                     notes: "From Do. \u00b7 Scheduled" });
        });
        // the coming week of repeating ones, each time its own entry
        repDueBetween(Date.now() - 864e5, Date.now() + 8 * 864e5).forEach(function (r) {
          out.push({ id: "r:" + r.w.id + "@" + r.key, title: "To do: " + r.w.name, due: r.at,
                     notes: "From Do. \u00b7 " + ruleLabel(r.w) });
        });
      } catch (e) {
        errRecord("native", "could not read tasks for the calendar: " + e.message, "calendarItems");
        return null;
      }
      out.sort(function (a, b) { return a.due - b.due || (a.id < b.id ? -1 : 1); });
      return out;
    }

    var lastCalPlan = "", calAgain = false, calWriting = false;
    function writeCalendar() {
      var cw = calWrite();
      if (!CB || !CB.writeTasks || !cw.on) return Promise.resolve();
      var items = calendarItems();
      if (!items) return Promise.resolve();
      var plan = cw.alerts + "|" + JSON.stringify(items);
      if (plan === lastCalPlan) return Promise.resolve();
      if (calWriting) { calAgain = true; return Promise.resolve(); }
      calWriting = true;
      var rang = calendarRings();
      return CB.writeTasks({ items: items, alarm: cw.alerts === "calendar" }).then(function (r) {
        calWriteState.result = r || { ok: false, reason: "no answer" };
        if (r && r.ok) lastCalPlan = plan;
        else errRecord("native", "the Do. calendar was not updated: " + (r && r.reason), "writeCalendar");
      }, function (e) {
        calWriteState.result = { ok: false, reason: (e && e.message) || "failed" };
        errRecord("native", "the Do. calendar was not updated: " + (e && e.message), "writeCalendar");
      }).then(function () {
        calWriting = false;
        // Whether the phone rings depends on whether this worked.
        if (calendarRings() !== rang) { lastPlan = ""; reschedule(); }
        if (calWriteState.paint) calWriteState.paint();
        if (calAgain) { calAgain = false; writeCalendar(); }
      });
    }
    calWriteState.changed = function () { lastPlan = ""; lastCalPlan = ""; sync(); };

    // This phone's meetings, for the other devices, when switched on. Read
    // at most every five minutes while the app is open, and uploaded only
    // when they changed: an unchanged day costs nothing.
    var meetBusy = false, meetReadAt = 0;
    function shareMeetings(force) {
      var cb = calBridge();
      if (!cb || !cb.events) return;
      var mine = loadMeetingsDoc();
      if (!meetShareOn()) {
        // Switched off: said once, so the other devices drop their copy.
        if (mine && !mine.off) {
          saveMeetingsDoc({ at: meetingsStamp(), off: true, events: [] });
          if (vaultActive()) scheduleSyncPush();
          if (meetShareState.paint) meetShareState.paint();
        }
        return;
      }
      if (!vaultActive() || localStorage.getItem(CAL_PERM_KEY) !== "1") return;
      if (meetBusy || (!force && Date.now() - meetReadAt < 5 * 60 * 1000)) return;
      meetBusy = true;
      var shareFrom = startOfDay(Date.now(), -MEET_BACK_DAYS), shareTo = startOfDay(Date.now(), MEET_AHEAD_DAYS);
      cb.events({ from: shareFrom, to: shareTo }).then(function (res) {
        // Calendar links added on this phone travel with the rest: the other
        // devices follow the phone, so they see what the phone sees.
        if (!icsFeeds().length) return [res, null];
        return icsRead(shareFrom, shareTo).then(function (links) { return [res, links]; },
                                                 function () { return [res, null]; });
      }).then(function (both) {
        var res = both[0], links = both[1];
        meetBusy = false;
        meetReadAt = Date.now();
        if (!res || !res.granted || !meetShareOn()) return;
        var events = [];
        (res.events || []).forEach(function (ev) {
          if (ev.declined) return;
          if (isOwnEcho(ev.title, ev.calendar) || isCancelled(ev.title)) return;
          if (!calendarAllowed(ev.calendar, ev.account)) return;      // hidden here, not shared either
          events.push({ s: ev.start, e: ev.end, a: !!ev.allDay, t: ev.title || "",
                        d: ev.allDay ? dayKey(ev.start + 60000) : "",
                        w: ev.where || "", c: ev.calendar || "", k: ev.colour || "" });
        });
        if (links) links.events.forEach(function (ev) {
          if (isCancelled(ev.subject)) return;
          events.push({ s: ev.start, e: ev.end, a: !!ev.allDay, t: ev.subject || "",
                        d: ev.allDay ? dayKey(ev.start + 60000) : "",
                        w: ev.where || "", c: ev.link || "", k: "" });
        });
        // The same meeting from a link and from the phone's own calendar is one meeting.
        var seenMeet = {};
        events = events.filter(function (m) {
          var key = String(m.t || "").trim().toLowerCase() + "|" + m.s + "|" + m.e;
          if (seenMeet[key]) return false;
          seenMeet[key] = 1;
          return true;
        });
        events = normalizeMeetings(events);
        events.sort(function (x, y) { return (x.s - y.s) || (x.t < y.t ? -1 : x.t > y.t ? 1 : 0); });
        var now = loadMeetingsDoc();
        if (now && !now.off && JSON.stringify(now.events) === JSON.stringify(events)) {
          if (meetShareState.paint) meetShareState.paint();
          return;
        }
        saveMeetingsDoc({ at: meetingsStamp(), events: events });
        scheduleSyncPush();
        if (meetShareState.paint) meetShareState.paint();
      }, function () { meetBusy = false; });
    }
    meetShareState.changed = function () { shareMeetings(true); };

    remindersApply = function () { lastPlan = ""; writeWidget(); return reschedule(); };

    // A reminder that has rung goes into Notifications too, and counts on
    // the bell and the icon until it has been seen (1.4). Looked for when
    // the app opens or comes back, every half minute while it is open, and
    // when one rings with the app on screen. The first time, nothing that
    // was already past is brought up.
    var RANG_KEY = "dia_todo_rang_at_v1";
    function noteDue() {
      var now = Date.now(), since = 0;
      try { since = +localStorage.getItem(RANG_KEY) || 0; localStorage.setItem(RANG_KEY, String(now)); } catch (e) { return; }
      if (!since || remindersMuted()) return;
      var from = Math.max(since, now - 7 * 86400000), found = [];
      try {
        taskLists().forEach(function (l) {
          loadTasks(l.storageKey).forEach(function (t) {
            if (t.done || t.deleted || !t.due || t.due <= from || t.due > now) return;
            if (teamForOther(l.id, t)) return;
            found.push({ key: "due:" + (t.id || t.text) + "@" + t.due, text: t.text, list: l.id, at: t.due });
          });
        });
        loadScheduled().forEach(function (w) {
          if (isRepeating(w) || w.deleted || !w.dueAt || w.dueAt <= from || w.dueAt > now || wsFinished(w)) return;
          found.push({ key: "due:w:" + w.id + "@" + w.dueAt, text: w.name, list: "runs", at: w.dueAt });
        });
        repDueBetween(from + 1, now + 1).forEach(function (r) {
          found.push({ key: "due:r:" + r.w.id + "@" + r.key, text: r.w.name, list: "runs", at: r.at });
        });
      } catch (e) { return; }
      found.sort(function (a, b) { return a.at - b.at; }).forEach(function (f) {
        inboxAdd({ key: f.key, kind: "due", text: "Due now: " + f.text, list: f.list, at: f.at });
      });
    }
    // what is waiting changed: the numbers on the planned reminders follow
    var rePlan = null;
    inboxOnChange(function () { clearTimeout(rePlan); rePlan = setTimeout(reschedule, 800); });
    setInterval(function () { if (!document.hidden) noteDue(); }, 30000);
    if (LN && LN.addListener) LN.addListener("localNotificationReceived", function () { setTimeout(noteDue, 300); });
    var pending = null;
    function sync() {
      clearTimeout(pending);
      pending = setTimeout(function () {
        reschedule();
        writeWidget();
        writeCalendar();
        shareMeetings(false);
      }, 1200);
    }

    // Every task write goes through these two, so this is the whole set of
    // places the device needs to hear about.
    onCalendarCached = function () { sync(); };
    onSyncApplied = function () { sync(); };
    var _saveTasks = saveTasks, _saveScheduled = saveScheduled;
    saveTasks = function (key, arr) { _saveTasks(key, arr); sync(); };
    saveScheduled = function (arr) { _saveScheduled(arr); sync(); };

    // Tapping a reminder opens the list it came from.
    if (LN && LN.addListener) {
      LN.addListener("localNotificationActionPerformed", function (ev) {
        var extra = (ev && ev.notification && ev.notification.extra) || {};
        // 1.9: the one morning nudge for somebody who has not written a to-do
        if (extra.firstTask) { if (typeof window.firstTaskFocus === "function") window.firstTaskFocus(true); return; }
        // Your day (1.6): Move to tomorrow moves the evening's tasks; a tap
        // on either opens Today
        if (extra.yourDay) {
          try {
            if (ev.actionId === "move" && extra.tasks) yourDayMove(extra.tasks);
            if (typeof showToday === "function") showToday(true);
          } catch (e) {
            errRecord("native", "Your day from a notification failed: " + e.message, "yourday");
          }
          return;
        }
        // Done on a repeating task's reminder: written the way a tap on its
        // circle writes it, through storage, and the column drawn again.
        if (ev && ev.actionId === "done" && extra.schedId && extra.repKey) {
          try {
            withScheduled(extra.schedId, function (ws) { if (!repDoneAt(ws, extra.repKey)) repTick(ws, extra.repKey, true); });
            flashStatus("Done: " + ((ev.notification && ev.notification.title) || "ticked"));
          } catch (e) {
            errRecord("native", "Done from a reminder failed: " + e.message, "repdone");
          }
          return;
        }
        try {
          if (extra.listId) {
            if (typeof showToday === "function") showToday(false);
            setMobileTab(extra.listId);
          }
          if (ev.notification && ev.notification.title) {
            flashStatus("Due now: " + ev.notification.title);
          }
        } catch (e) {
          errRecord("native", "opening a tapped reminder failed: " + e.message, "tap");
        }
      });
    }

    // Resume is when the data may have changed under us — a sync pull on
    // another device, or midnight passing.
    if (AppPlug && AppPlug.addListener) {
      AppPlug.addListener("appStateChange", function (s) {
        // Coming back also re-checks the Do. calendar, in case an entry
        // was deleted from it by hand in the meantime.
        if (s && s.isActive) { noteDue(); lastPlan = ""; lastCalPlan = ""; meetReadAt = 0; sync(); }
      });
    }

    if (LN && LN.requestPermissions) {
      LN.requestPermissions().then(function (r) {
        if (!r || r.display !== "granted") {
          flashStatus("Reminders are off — enable notifications in Settings.");
          return;
        }
        reschedule();
      }).catch(function () { /* nothing to do if iOS refuses to ask */ });
    }
    noteDue();
    writeWidget();
    writeCalendar();
    shareMeetings(true);
    document.body.classList.add("native");
  })();
