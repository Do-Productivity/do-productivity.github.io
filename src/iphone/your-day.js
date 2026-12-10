  // ── Your day (1.6) ───────────────────────────────────────
  // Two notifications a day, made on the phone like the reminders:
  //   morning  what today holds, before it starts: "Your day: 3 tasks,
  //            2 meetings. First up: Team standup at 9:30."
  //   evening  anything left today, with Move to tomorrow on the
  //            notification itself (press and hold it).
  // Both on unless switched off in Menu › Your day (Ahmed, 10 Dec: on for
  // everyone, people who already have Do. included). They are planned with
  // the reminders, six days ahead, and planned again whenever a task or the
  // calendar changes. Nobody opens Do. for six days: they stop, so it never
  // nags somebody who has left. Reminders off in the Menu: these are off too.
  var YD_KEY = "dia_todo_your_day_v1";
  function ydSettings() {
    var s = { morning: true, mt: "08:00", evening: true, et: "20:00", skip: true };
    try {
      var v = JSON.parse(localStorage.getItem(YD_KEY) || "{}");
      if (typeof v.morning === "boolean") s.morning = v.morning;
      if (typeof v.evening === "boolean") s.evening = v.evening;
      if (typeof v.skip === "boolean") s.skip = v.skip;
      if (/^([01]\d|2[0-3]):[0-5]\d$/.test(v.mt || "")) s.mt = v.mt;
      if (/^([01]\d|2[0-3]):[0-5]\d$/.test(v.et || "")) s.et = v.et;
    } catch (e) {}
    return s;
  }
  function ydSave(s) {
    try { localStorage.setItem(YD_KEY, JSON.stringify(s)); } catch (e) {}
    if (typeof remindersApply === "function") remindersApply();
  }
  function ydAt(d0, hm) {
    var p = hm.split(":"), d = new Date(d0);
    d.setHours(+p[0], +p[1], 0, 0);
    return d.getTime();
  }

  // What one day holds: this phone's own dated tasks, the repeating ones,
  // and the meetings already read from the calendar (nothing is fetched).
  function ydDay(d0) {
    var d1 = startOfDay(d0, 1), items = [], late = 0;
    taskLists().forEach(function (l) {
      loadTasks(l.storageKey).forEach(function (t) {
        if (t.done || t.deleted || !t.due) return;
        if (teamForOther(l.id, t)) return;
        if (t.due < d0) { late++; return; }
        if (t.due >= d1) return;
        items.push({ kind: "task", text: t.text, at: t.due, listId: l.id, id: t.id, rep: !!t.rep });
      });
    });
    try {
      repDueBetween(d0, d1).forEach(function (r) { items.push({ kind: "task", text: r.w.name, at: r.at, sched: true }); });
    } catch (e) {}
    try {
      if (calendarReadable()) meetingsFor(d0).forEach(function (m) {
        items.push({ kind: m.allDay ? "allday" : "meet", text: m.text, at: Math.max(m.start, d0) });
      });
    } catch (e) {}
    items.sort(function (a, b) { return a.at - b.at; });
    return { items: items, late: late };
  }

  function ydCount(n, one, many) { return n === 1 ? T(one) : TF(many, { n: n }); }

  // The morning words for the day starting d0, read at the moment at.
  function ydMorning(d0, at, skip) {
    var day = ydDay(d0);
    var tasks = day.items.filter(function (i) { return i.kind === "task"; }).length;
    var meets = day.items.filter(function (i) { return i.kind === "meet"; }).length;
    var allDay = day.items.filter(function (i) { return i.kind === "allday"; });
    if (!tasks && !meets) {
      if (day.late) return { title: T("Your day"), body: TF("Nothing planned today, and {n} late.", { n: day.late }) };
      if (skip) return null;
      return { title: T("Your day is clear"), body: T("Nothing planned. A good day to get ahead.") };
    }
    var parts = [];
    if (tasks) parts.push(ydCount(tasks, "1 task", "{n} tasks"));
    if (meets) parts.push(ydCount(meets, "1 meeting", "{n} meetings"));
    var title = TF("Your day: {1}", { 1: parts.join(", ") });
    var timed = day.items.filter(function (i) { return i.kind !== "allday"; });
    var ahead = timed.filter(function (i) { return i.at >= at; });
    if (!ahead.length) ahead = timed;
    var body = [];
    if (allDay.length) body.push(TF("All day: {1}.", { 1: allDay[0].text }));
    if (ahead[0]) body.push(TF("First up: {1} at {2}.", { 1: ahead[0].text, 2: clockOf(ahead[0].at) }));
    if (ahead[2]) body.push(TF("Then {1} at {2}, and {3} at {4}.", { 1: ahead[1].text, 2: clockOf(ahead[1].at), 3: ahead[2].text, 4: clockOf(ahead[2].at) }));
    else if (ahead[1]) body.push(TF("Then {1} at {2}.", { 1: ahead[1].text, 2: clockOf(ahead[1].at) }));
    if (ahead.length > 3) body.push(TF("And {n} more.", { n: ahead.length - 3 }));
    if (day.late) body.push(day.late === 1 ? T("Plus 1 late.") : TF("Plus {n} late.", { n: day.late }));
    return { title: title, body: body.join(" ") };
  }

  // The evening words: this phone's own list tasks due that day by the
  // evening time and not yet done. Repeating ones are left out: moving one
  // a day would move every time after it.
  function ydLeft(d0, at) {
    return ydDay(d0).items.filter(function (i) { return i.kind === "task" && i.id && !i.sched && !i.rep && i.at <= at; });
  }
  function ydEvening(d0, at) {
    var left = ydLeft(d0, at);
    if (!left.length) return null;
    var names = left.slice(0, 3).map(function (i) { return i.text; }).join(" · ");
    if (left.length > 3) names += " \u00b7 " + TF("and {n} more", { n: left.length - 3 });
    return { title: left.length === 1 ? T("1 left today") : TF("{n} left today", { n: left.length }), body: names,
             tasks: left.map(function (i) { return { l: i.listId, id: i.id }; }) };
  }

  // Everything to plan from now: [{ key, at, title, body, evening, tasks }].
  function yourDayPlan(now) {
    var s = ydSettings(), out = [];
    if (!s.morning && !s.evening) return out;
    for (var k = 0; k < 6; k++) {
      var d0 = startOfDay(now, k);
      try {
        if (s.morning) {
          var ma = ydAt(d0, s.mt);
          var m = ma > now ? ydMorning(d0, ma, s.skip) : null;
          if (m) out.push({ key: "yd:m@" + d0, at: ma, title: m.title, body: m.body });
        }
        if (s.evening) {
          var ea = ydAt(d0, s.et);
          var e = ea > now ? ydEvening(d0, ea) : null;
          if (e) out.push({ key: "yd:e@" + d0, at: ea, title: e.title, body: e.body, evening: true, tasks: e.tasks });
        }
      } catch (err) {
        errRecord("native", "your day not planned: " + err.message, "yourday");
      }
    }
    return out;
  }

  // Move to tomorrow, from the evening notification: each task still open
  // and still on that day moves one day on, at the same time.
  function yourDayMove(list) {
    var byList = {}, moved = 0;
    (list || []).forEach(function (x) { if (x && x.l && x.id) (byList[x.l] = byList[x.l] || []).push(x.id); });
    Object.keys(byList).forEach(function (lid) {
      var key = keyForListId(lid);
      if (!key) return;
      var arr = loadTasks(key), touched = [];
      arr.forEach(function (t) {
        if (byList[lid].indexOf(t.id) < 0 || t.done || t.deleted || !t.due || t.rep) return;
        var d = new Date(t.due); d.setDate(d.getDate() + 1);
        t.due = d.getTime();
        delete t.notified;
        t.mt = Date.now();
        touched.push(t);
      });
      if (!touched.length) return;
      moved += touched.length;
      saveTasks(key, arr);
      var title = (taskLists().filter(function (l) { return l.id === lid; })[0] || {}).title;
      touched.forEach(function (t) {
        try { syncTaskToOutlook(t, title, function () { saveTasks(key, arr); scheduleSyncPush(); }); } catch (e) {}
      });
    });
    if (moved) {
      scheduleSyncPush();
      panelReloaders.forEach(function (r) { r(); });
      renderToday();
    }
    flashStatus(moved === 1 ? T("1 task moved to tomorrow") : moved ? TF("{n} tasks moved to tomorrow", { n: moved })
                            : T("Nothing to move: they are done or already moved"));
    return moved;
  }

  // ── Menu › Your day ──
  (function () {
    var row = document.getElementById("menu-go-yourday");
    if (!row || !NATIVE) return;
    row.style.display = "";
    var mSw = document.getElementById("yd-morning"), eSw = document.getElementById("yd-evening"), kSw = document.getElementById("yd-skip");
    var mT = document.getElementById("yd-mtime"), eT = document.getElementById("yd-etime");
    var sub = document.getElementById("yourday-sub"), prev = document.getElementById("yd-preview"), note = document.getElementById("yd-note");
    function paint() {
      var s = ydSettings();
      mSw.checked = s.morning; eSw.checked = s.evening; kSw.checked = s.skip;
      mT.value = s.mt; eT.value = s.et;
      mT.disabled = !s.morning; eT.disabled = !s.evening;
      var said = s.morning && s.evening ? TF("Morning {1} · evening {2}", { 1: clock12(s.mt), 2: clock12(s.et) })
        : s.morning ? TF("Every morning at {1}", { 1: clock12(s.mt) })
        : s.evening ? TF("Every evening at {1}", { 1: clock12(s.et) }) : T("Off");
      if (sub.textContent !== said) sub.textContent = said;
      note.textContent = remindersMuted() ? T("Reminders are off in the Menu, so these will not ring either.") : "";
      // the next morning's words, from what is in Do. now
      var now = Date.now(), d0 = startOfDay(now, ydAt(startOfDay(now, 0), s.mt) > now ? 0 : 1);
      var m = ydMorning(d0, ydAt(d0, s.mt), false);
      prev.textContent = "";
      document.getElementById("yd-prev-head").style.display = s.morning && m ? "" : "none";
      if (s.morning && m) {
        prev.appendChild(el("b", null, m.title));
        prev.appendChild(el("span", null, m.body));
      }
    }
    function save() {
      var s = ydSettings();
      s.morning = mSw.checked; s.evening = eSw.checked; s.skip = kSw.checked;
      if (mT.value) s.mt = mT.value;
      if (eT.value) s.et = eT.value;
      ydSave(s);
      paint();
    }
    [mSw, eSw, kSw, mT, eT].forEach(function (x) { x.addEventListener("change", save); });
    row.addEventListener("click", paint);
    paint();
  })();
