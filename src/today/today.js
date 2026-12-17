  // ── Today ────────────────────────────────────────────────
  // Three lists side by side is good organisation and poor focus: nothing
  // answered "what do I do now" without reading all three and merging them
  // in your head. This is that merge, done once, in time order. It shows
  // only dated tasks — an undated one is not scheduled, and padding the
  // screen with everything would defeat the point.

  var todayRoot = document.getElementById("today");
  var todayOpen = false;

  function startOfDay(ts, plusDays) {
    var d = new Date(ts);
    d.setHours(0, 0, 0, 0);
    if (plusDays) d.setDate(d.getDate() + plusDays);
    return d.getTime();
  }

  function datedTasks(now) {
    var out = [];
    taskLists().forEach(function (l) {
      loadTasks(l.storageKey).forEach(function (t) {
        if (t.done || t.deleted || !t.due) return;
        out.push({ task: t, listId: l.id, listTitle: l.title });
      });
    });
    // A scheduled task is dated work with no list task standing in for it,
    // so it has to appear here on its own account or it would be invisible
    // on the one screen that answers "what now".
    // A repeating one (1.5) is here each time it falls today, to tick here;
    // one still owed from an earlier day is counted with the others.
    liveScheduled().forEach(function (w) {
      if (!isRepeating(w)) return;
      repRows(w, now).forEach(function (r) {
        if (r.done || r.state === "soon") return;
        out.push({ sched: w, repKey: r.key, listId: "runs", listTitle: builtinName("runs").title,
                   task: { id: w.id + "@" + r.key, text: w.name, due: r.at } });
      });
    });
    liveScheduled().forEach(function (w) {
      if (isRepeating(w) || !w.dueAt || wsFinished(w)) return;
      out.push({
        sched: w,
        task: { id: w.id, text: w.name, due: w.dueAt, rep: w.rep },
        listId: "runs",
        listTitle: "Scheduled"
      });
    });
    out.sort(function (a, b) { return a.task.due - b.task.due; });
    return out;
  }

  // Today is today only (1.4, Ahmed): what is due today, in the order of the
  // day, including what was due earlier today (its time shows in red). What
  // was due on an earlier day, a repeat that was missed among it, stays in
  // its list, marked overdue there; here it is one quiet line, so it is not
  // forgotten but does not bury the day. Tomorrow and later are a line too.
  function todayGroups(now) {
    var start = startOfDay(now), tomorrow = startOfDay(now, 1);
    var g = { overdue: [], today: [], tomorrow: [], underway: [], later: 0, before: 0 };
    datedTasks(now).forEach(function (item) {
      var due = item.task.due;
      if (due < start) g.before++;
      else if (due < tomorrow) g.today.push(item);
      else g.later++;
    });
    return g;
  }

  function todayToggle(item) {
    var key = keyForListId(item.listId);
    var arr = loadTasks(key);
    var t = arr.filter(function (x) { return x.id === item.task.id; })[0];
    if (!t) return;
    var wasOpen = !t.done && !t.deleted;
    toggleTaskState(arr, t);
    if (wasOpen && t.done) { rateTicked(); refTicked(t.due); }
    saveTasks(key, arr);
    scheduleSyncPush();
    cascadeNotesToTask(t.id, !!t.done);
    syncTaskToOutlook(t, item.listTitle, function () {
      saveTasks(key, arr);
      scheduleSyncPush();
    });
    // The lists are built from their own copy of the data, so they have to
    // be told it changed underneath them — the same hook a sync uses.
    panelReloaders.forEach(function (r) { r(); });
    renderToday();
  }

  function todayRow(item, now) {
    var row = el("div", "today-row");
    var circle = el("button", "task-circle");
    circle.title = "Complete task";
    if (item.repKey) {
      circle.title = "Done";
      circle.addEventListener("click", function () {
        withScheduled(item.sched.id, function (ws) { repTick(ws, item.repKey, true); });
        rateTicked();
        refTicked(item.task.due);
      });
    } else if (item.sched) {
      // Ticking one here would mean ticking every step at once,
      // which is not what finishing one means. Send them to it instead.
      circle.disabled = true;
      circle.title = "Open it in Scheduled tasks to tick its steps";
      circle.classList.add("is-locked");
    } else {
      circle.addEventListener("click", function () { todayToggle(item); });
    }
    row.appendChild(circle);

    var body = el("div", "today-body");
    body.appendChild(el("div", "today-text", item.task.text));

    var meta = el("div", "today-meta");
    var due = item.task.due;
    // A task with a length (1.7) is under way between its start and its end,
    // like a meeting, and only late once it is over.
    var span = taskSpan(item.task);
    var ends = (item.task.mins || item.task.allDay) ? span.end : due;
    var running = !!item.task.mins && due <= now && ends > now;
    var cls = "today-when";
    if (running) cls += " is-now";
    else if (ends < now) cls += " is-overdue";
    else if (due < startOfDay(now, 1)) cls += " is-soon";
    meta.appendChild(el("span", cls, running ? "Now, until " + evClock(ends) : formatDateTime(due)));
    // typed with a zone, and that clock reads differently from this one
    var zoneNote = tzNote(due, item.task.tz);
    if (zoneNote) meta.appendChild(el("span", "today-tz", "\u00b7 " + zoneNote));
    // how long it lasts (1.7): "until 7pm", "all day"
    if (!running && lengthNote(item.task)) meta.appendChild(el("span", "today-len", "\u00b7 " + lengthNote(item.task)));

    var tag = el("span", "today-tag", item.listTitle);
    tag.title = "Open this list";
    tag.addEventListener("click", function () {
      showToday(false);
      setMobileTab(item.listId);
      var panel = panelEl(item.listId);
      if (panel && panel.scrollIntoView) panel.scrollIntoView({ block: "nearest" });
    });
    meta.appendChild(tag);

    if (item.repKey) meta.appendChild(el("span", null, (isOnce(item.sched) ? "" : "\u21bb ") + ruleLabel(item.sched)));
    else if (item.sched) {
      meta.appendChild(el("span", null,
        wsProgress(item.sched) + "/" + item.sched.steps.length + " steps"));
    }
    if (item.task.rep) meta.appendChild(el("span", null, "\u21bb " + repLabel(item.task.rep)));
    body.appendChild(meta);
    row.appendChild(body);
    return row;
  }

  // ── Meetings on the Today screen ──
  // The day is tasks and meetings together; showing only the tasks left the
  // merge to be done in your head, which is what this screen exists to
  // stop. Meetings are read from wherever the Calendar column already
  // reads them, shown and never changed, and never asked for from here:
  // if the calendar has not been allowed, this screen stays tasks only.
  var TODAY_MEET_KEY = "dia_todo_today_meet_v1";     // "0" is tasks only
  function todayMeetingsOn() {
    try { return localStorage.getItem(TODAY_MEET_KEY) !== "0"; } catch (e) { return true; }
  }
  // Same test as the widget's: reading must need no new permission.
  function calendarFetchAllowed() {
    try {
      return icsFeeds().length > 0 ||
        (calBridge() ? localStorage.getItem(CAL_PERM_KEY) === "1" : msConnected());
    } catch (e) { return false; }
  }
  function calendarReadable() {
    try { return calendarFetchAllowed() || !!importedEvents() || !!sharedMeetings(); } catch (e) { return false; }
  }

  function meetingsFor(dayStart) {
    var dayEnd = startOfDay(dayStart, 1), out = [];
    var imported = importedShown();
    if (imported) {
      imported.events.forEach(function (ev) {
        if (ev.allDay) return;
        if (isOwnEcho(ev.summary, imported.name) || isCancelled(ev.summary)) return;
        icsExpand(ev, dayStart, dayEnd).forEach(function (ts) {
          var span = ((ev.end || ev.start) - ev.start) || 1800000;
          out.push({ kind: "event", text: ev.summary || "(no title)",
                     start: ts, end: ts + span, where: ev.where || imported.name,
                     ev: { subject: ev.summary, start: ts, end: ts + span,
                           where: ev.where, calendar: imported.name,
                           account: "Imported file", editable: false } });
        });
      });
    }
    msEventsFor(dayStart).forEach(function (ev) {
      if (!ev.allDay && (ev.end <= dayStart || ev.start >= dayEnd)) return;
      out.push({ kind: "event", allDay: !!ev.allDay, text: ev.subject || "(no title)",
                 start: ev.start, end: ev.end,
                 where: ev.where || ev.calendar || "", ev: ev });
    });
    out.sort(function (a, b) { return (a.start - b.start) || (a.end - b.end); });
    return dedupeEvents(out);
  }

  function todayMeetings(now) {
    var m = { on: false, today: [], tomorrow: [], allToday: [], allTomorrow: [] };
    if (!calendarReadable() || !todayMeetingsOn()) return m;
    m.on = true;
    var d0 = startOfDay(now, 0), d1 = startOfDay(now, 1);
    if (calendarFetchAllowed()) ensureExternalEvents(d0, 2, renderToday);
    meetingsFor(d0).forEach(function (e) {
      if (e.allDay) m.allToday.push(e);
      else if (e.end > now) m.today.push(e);      // one that has ended is history
    });
    meetingsFor(d1).forEach(function (e) {
      if (e.allDay) m.allTomorrow.push(e);
      else if (e.start >= d1) m.tomorrow.push(e); // one running over midnight is already under Today
    });
    return m;
  }

  function meetingRow(m, now) {
    var row = el("div", "today-row today-meet");
    row.setAttribute("role", "button");
    row.tabIndex = 0;
    row.title = "Meeting details";
    row.appendChild(el("span", "today-meet-bar"));
    var body = el("div", "today-body");
    body.appendChild(el("div", "today-text", m.text));
    var meta = el("div", "today-meta");
    var running = m.start <= now && m.end > now;
    meta.appendChild(el("span", "today-when" + (running ? " is-now" : ""),
      running ? "Now, until " + evClock(m.end)
              : evClock(m.start) + " \u2013 " + evClock(m.end)));
    if (m.where) meta.appendChild(el("span", null, m.where));
    body.appendChild(meta);
    row.appendChild(body);
    function open() { showEvent(m.ev); }
    row.addEventListener("click", open);
    row.addEventListener("keydown", function (e) { if (e.key === "Enter") open(); });
    return row;
  }

  function todayGroup(title, items, now, overdue, meetings, allDay) {
    meetings = meetings || []; allDay = allDay || [];
    var wrap = el("div", "today-group");
    var head = el("div", "today-head" + (overdue ? " is-overdue" : ""), title);
    var nMeet = meetings.length + allDay.length;
    if (nMeet) head.appendChild(el("span", "m", nMeet + (nMeet === 1 ? " meeting" : " meetings")));
    if (items.length || !nMeet) head.appendChild(el("span", "n", String(items.length)));
    wrap.appendChild(head);
    if (allDay.length) {
      var strip = el("div", "today-allday");
      allDay.forEach(function (m) {
        var chip = el("button", "today-allchip", "All day \u00b7 " + m.text);
        chip.type = "button";
        chip.addEventListener("click", function () { showEvent(m.ev); });
        strip.appendChild(chip);
      });
      wrap.appendChild(strip);
    }
    // One timeline: a task at the time it is due, a meeting at the time it starts.
    var line = items.map(function (it) { return { at: it.task.due, task: it }; })
      .concat(meetings.map(function (m) { return { at: m.start, meet: m }; }));
    line.sort(function (a, b) { return a.at - b.at; });
    line.forEach(function (x) {
      wrap.appendChild(x.meet ? meetingRow(x.meet, now) : todayRow(x.task, now));
    });
    return wrap;
  }

  function renderToday() {
    if (!todayRoot || !todayOpen) return;
    var now = Date.now();
    var g = todayGroups(now);

    todayRoot.textContent = "";
    var mt = todayMeetings(now);
    var card = el("div", "today-card");
    var top = el("div", "today-top"), heading = el("div");
    var title = el("div", "today-title", "Today");
    title.appendChild(el("span", "dot", "."));
    heading.appendChild(title);
    heading.appendChild(el("div", "today-sub",
      new Date(now).toLocaleDateString(undefined,
        { weekday: "long", day: "numeric", month: "long" })));
    top.appendChild(heading);
    // Only where there is a calendar to show: a switch for something that
    // cannot be switched on is a button that does nothing.
    if (calendarReadable()) {
      var sw = el("button", "today-switch", mt.on ? "Tasks only" : "Show meetings");
      sw.type = "button";
      sw.id = "today-meet-switch";
      sw.title = mt.on ? "Hide meetings on this screen" : "Show meetings between the tasks";
      sw.addEventListener("click", function () {
        try { localStorage.setItem(TODAY_MEET_KEY, mt.on ? "0" : "1"); } catch (e) {}
        renderToday();
      });
      top.appendChild(sw);
    }
    card.appendChild(top);

    var scroll = el("div", "today-scroll");
    var refer = typeof referralCard === "function" ? referralCard(now) : null;
    if (refer) scroll.appendChild(refer);
    var anyToday = g.today.length || mt.today.length || mt.allToday.length;
    if (anyToday) scroll.appendChild(todayGroup("Today", g.today, now, false, mt.today, mt.allToday));
    else {
      scroll.appendChild(el("div", "today-empty", g.later || g.before
        ? "Nothing due today."
        : "Nothing due. Give a task a date and it turns up here."));
    }
    if (g.before) {
      scroll.appendChild(el("div", "today-later today-before",
        g.before + (g.before === 1 ? " task from an earlier day is" : " tasks from earlier days are") + " still open, in your lists."));
    }
    if (g.later) {
      scroll.appendChild(el("div", "today-later",
        g.later + (g.later === 1 ? " dated task" : " dated tasks") + " further ahead."));
    }
    card.appendChild(scroll);
    todayRoot.appendChild(card);
  }

  function showToday(on) {
    todayOpen = !!on;
    document.body.classList.toggle("view-today", todayOpen);
    var btn = document.getElementById("today-btn");
    if (btn) btn.textContent = todayOpen ? "Lists" : "Today";
    if (todayOpen) renderToday();
    else if (todayRoot) todayRoot.textContent = "";
    if (typeof paintCalBtn === "function") paintCalBtn();
  }

  (function () {
    var btn = document.getElementById("today-btn");
    if (btn) btn.addEventListener("click", function () { showToday(!todayOpen); });
    // A due time passing changes which group a task belongs in, so keep it
    // honest while it is on screen rather than only when something is ticked.
    setInterval(function () { if (todayOpen) renderToday(); }, 60000);
  })();

