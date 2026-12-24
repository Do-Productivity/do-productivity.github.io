  // ── Scheduled tasks ──────────────────────────────────────
  // A piece of work with several steps and a window to do it in: a month
  // close, a salary run. It is one object and one place — no library of
  // definitions behind a button, and no shadow task in a list saying the
  // same thing twice. A repeating one writes its own successor when
  // it finishes, so the procedure survives without anything holding it.

  var WS_KEY = "dia_todo_runs_v1";   // the original key; the data carries over

  function normalizeScheduled(parsed) {
    if (!Array.isArray(parsed)) return [];
    var purgeBefore = Date.now() - 60 * 24 * 3600 * 1000;
    return parsed.filter(function (w) {
      return w && typeof w.id === "string" && Array.isArray(w.steps);
    }).map(function (w) {
      var out = {
        id: w.id,
        name: typeof w.name === "string" ? w.name : "Scheduled task",
        steps: w.steps.filter(function (st) {
          return st && typeof st.id === "string" && typeof st.text === "string";
        }).map(function (st) {
          var o = { id: st.id, text: st.text };
          if (st.done) {
            o.done = true;
            if (typeof st.doneAt === "number") o.doneAt = st.doneAt;
          }
          if (typeof st.mt === "number") o.mt = st.mt;
          return o;
        })
      };
      if (typeof w.startAt === "number") out.startAt = w.startAt;
      if (typeof w.dueAt === "number") out.dueAt = w.dueAt;
      var r = normalizeRep(w.rep);
      if (r) out.rep = r;
      if (typeof w.closedAt === "number") out.closedAt = w.closedAt;
      if (w.kind === "rep") normalizeRepeating(w, out);
      if (typeof w.mt === "number") out.mt = w.mt;
      // 1.8: the list task it was moved from, so that list does not show it as deleted
      if (typeof w.from === "string" && w.from) out.from = w.from.slice(0, 80);
      if (w.deleted) {
        out.deleted = true;
        if (typeof w.deletedAt === "number") out.deletedAt = w.deletedAt;
      }
      return out;
    }).filter(function (w) {
      return !(w.deleted && w.deletedAt && w.deletedAt < purgeBefore);
    });
  }

  function loadScheduled() {
    try { return normalizeScheduled(JSON.parse(localStorage.getItem(WS_KEY) || "[]")); }
    catch (e) { return []; }
  }

  function saveScheduled(arr) {
    localStorage.setItem(WS_KEY, JSON.stringify(arr));
    scheduleSyncPush();
    refreshCalendar();          // windows are half of what the calendar shows
  }

  function liveScheduled() {
    return loadScheduled().filter(function (w) { return !w.deleted; });
  }

  function wsFinished(w) {
    return w.steps.length > 0 && w.steps.every(function (st) { return st.done; });
  }

  function wsProgress(w) {
    return w.steps.filter(function (st) { return st.done; }).length;
  }

  // Two people work one checklist by ticking DIFFERENT steps, so one of these
  // cannot be last-write-wins as a whole or one of them loses their ticks.
  // It merges by id; its steps merge by id and mt.
  function mergeScheduled(local, remote) {
    var byId = {};
    local.forEach(function (w) { byId[w.id] = w; });
    var out = remote.map(function (rw) {
      var lw = byId[rw.id];
      if (!lw) return rw;
      delete byId[rw.id];
      var winner = (lw.mt || 0) >= (rw.mt || 0) ? lw : rw;
      var merged = {};
      Object.keys(winner).forEach(function (k) { merged[k] = winner[k]; });
      merged.steps = mergeTaskLists(lw.steps, rw.steps);
      // Two phones tick different times of the same repeating task: each
      // tick is its own entry, and the newer word on each one wins.
      if (lw.log || rw.log) merged.log = mergeRepLog(lw.log, rw.log);
      return merged;
    });
    local.forEach(function (lw) { if (byId[lw.id]) out.push(lw); });
    return out;
  }

  function wsStep(text, seed, i) {
    return { id: "ws" + textHash(seed + "#" + i + text), text: text, mt: Date.now() };
  }

  function newScheduled(name, startAt, dueAt) {
    var now = Date.now();
    return {
      id: "w" + now.toString(36) + Math.random().toString(36).slice(2, 6),
      name: name,
      startAt: startAt || defaultDue(now),
      dueAt: dueAt || defaultDue(now),
      steps: [],
      mt: now
    };
  }

  // Finishing a repeating one writes the next itself: same steps,
  // unticked, the window moved on by the same span. Nothing else holds the
  // procedure, which is the point — there is no template to go stale.
  function succeedScheduled(w, now) {
    if (!w.rep || !w.dueAt) return null;
    var dueAt = nextOccurrence(w.dueAt, w.rep, now);
    if (!dueAt) return null;
    var span = (typeof w.startAt === "number") ? (w.dueAt - w.startAt) : 0;
    return {
      // derived, so two devices finishing the same one agree
      id: "w" + textHash(w.id + "@" + dueAt),
      name: w.name,
      startAt: dueAt - span,
      dueAt: dueAt,
      rep: normalizeRep(w.rep),
      steps: w.steps.map(function (st, i) { return wsStep(st.text, w.id + "@" + dueAt, i); }),
      mt: now
    };
  }

  // Ticking the last step closes it and, if it repeats, hands
  // over to the next one. Un-ticking a step reopens it and withdraws that
  // successor again, unless somebody has already started it.
  function afterScheduledChange(all, w) {
    var now = Date.now();
    var finished = wsFinished(w);
    if (finished && !w.closedAt) {
      w.closedAt = now;
      var next = succeedScheduled(w, now);
      if (next) {
        var existing = null;
        all.forEach(function (x) { if (x.id === next.id) existing = x; });
        if (!existing) all.push(next);
        else if (existing.deleted) {
          delete existing.deleted;
          delete existing.deletedAt;
          existing.mt = now;
        }
      }
    } else if (!finished && w.closedAt) {
      // Asked with the moment it was closed, not this one: the successor's
      // id is derived from the date it was given then, and a later "now"
      // can land on a different occurrence and withdraw nothing.
      var closedWhen = w.closedAt;
      delete w.closedAt;
      var heir = succeedScheduled(w, closedWhen || now);
      if (heir) {
        all.forEach(function (x) {
          if (x.id !== heir.id || x.deleted) return;
          if (wsProgress(x) > 0) return;      // somebody has started it; leave it
          x.deleted = true;
          x.deletedAt = now;
          x.mt = now;
        });
      }
    }
    w.mt = now;
  }



  // ── Repeating scheduled tasks (1.5) ──────────────────────
  // Ahmed, 6 Dec: Scheduled tasks are for things that come back, "a daily
  // medication alarm or pay rent monthly", ticked each time they are done.
  // No steps and no start and end: what it is, how often, and the time of
  // the reminder. One of these is one object with kind "rep":
  //
  //   every  { unit: day | weekday | days | week | month | year,
  //            days: [0-6] for "days" and "week", day: 1-31 or -1 (the last
  //            day) for month and year, month: 0-11 for year }
  //          1.6 adds, without a new unit so that a phone still on 1.5
  //          reads it as every week or every month rather than every day:
  //            n: 2 on "week" (every 2 weeks), with wk0 "YYYY-MM-DD", the
  //               Monday of a week it falls in
  //            n: 3 or 6 on "month" (every 3 or 6 months), with month 0-11,
  //               a month it falls in
  //          1.8 adds n: 2 on "day" (every other day), with d0 "YYYY-MM-DD",
  //               a day it falls on. A phone still on 1.7 reads it as every day.
  //   until  (1.6) "YYYY-MM-DD": the last day it falls on; none means never
  //   count  (1.6) when it was set as "after N times", that N, for "3 of 12 left"
  //   times  ["09:00", "21:00"]: one reminder, and one tick, for each
  //   miss   "keep": an untouched one waits, late, until it is ticked (rent)
  //          "skip": it is let go and counted as missed (medication)
  //   since  nothing before this moment is owed or counted as missed
  //   paid   (keep) everything up to this moment is settled
  //   log    { "2026-12-06 09:00": { at: when it was ticked, or 0, mt } }
  //
  // It has no dueAt, so a phone still on 1.4 passes over it everywhere it
  // looks for dated work. Steps stay an empty list for the same reason:
  // 1.4 drops a scheduled task without one.
  // The step-based ones made before 1.5 are left exactly as they were.

  var REP_UNITS = { day: 1, weekday: 1, days: 1, week: 1, month: 1, year: 1 };
  var REP_LOG_DAYS = 400;

  function isRepeating(w) { return !!w && w.kind === "rep"; }
  // 1.8: a scheduled task that happens once (see newRepeating)
  // 1.8: tabs that show a list, and Scheduled tasks, by when: the next 7
  // days (with what is late and what has no date), everything due this
  // month (the next 7 days among it), or all. Every row is drawn; the ones
  // not in the tab are put away (.when-off), so search can still find them
  // and open a tab that shows them.
  var WHEN_TABS = [["week", "Next 7 days"], ["month", "This month"], ["all", "All"]];
  // is something due at ts shown under the tab picked?
  function whenFits(ts, tab, now) {
    if (!tab || tab === "all") return true;
    if (tab === "week") return whenOf(ts, now) === "week";
    if (!ts) return false;
    var d0 = new Date(now || Date.now());
    d0.setHours(0, 0, 0, 0);
    return ts >= d0.getTime() && ts < new Date(d0.getFullYear(), d0.getMonth() + 1, 1).getTime();
  }
  // the first tab that shows it
  function whenHome(ts, now) {
    return whenFits(ts, "week", now) ? "week" : whenFits(ts, "month", now) ? "month" : "all";
  }
  function whenCount(counts, ts, now) {
    WHEN_TABS.forEach(function (t) { if (whenFits(ts, t[0], now)) counts[t[0]]++; });
  }
  function whenLabel(k) { for (var i = 0; i < WHEN_TABS.length; i++) if (WHEN_TABS[i][0] === k) return WHEN_TABS[i][1]; return k; }
  function whenOf(ts, now) {
    if (!ts) return "week";
    var d0 = new Date(now || Date.now());
    d0.setHours(0, 0, 0, 0);
    if (ts < new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + 7).getTime()) return "week";
    if (ts < new Date(d0.getFullYear(), d0.getMonth() + 1, 1).getTime()) return "month";
    return "later";
  }
  function makeWhenTabs(onPick) {
    var bar = el("div", "when-tabs");
    bar.setAttribute("role", "tablist");
    var btns = {};
    WHEN_TABS.forEach(function (t) {
      var b = el("button", "team-mine-btn when-tab");
      b.type = "button";
      b.setAttribute("role", "tab");
      b.dataset.when = t[0];
      b.appendChild(el("span", "when-name", t[1]));
      var n = el("span", "when-n", "");
      b.appendChild(n);
      b.addEventListener("click", function () { onPick(t[0]); });
      btns[t[0]] = { b: b, n: n };
      bar.appendChild(b);
    });
    return {
      el: bar,
      paint: function (cur, counts) {
        WHEN_TABS.forEach(function (t) {
          var x = btns[t[0]], on = t[0] === cur;
          x.b.classList.toggle("on", on);
          x.b.setAttribute("aria-selected", on ? "true" : "false");
          x.n.textContent = counts[t[0]] ? String(counts[t[0]]) : "";
        });
      },
      // a task that went to another tab: that tab says so for a moment
      nudge: function (k) {
        var b = btns[k] && btns[k].b;
        if (!b) return;
        b.classList.remove("nudge"); void b.offsetWidth; b.classList.add("nudge");
      }
    };
  }

  function isOnce(w) {
    return !!w && w.kind === "rep" && !!w.every && w.every.unit === "year" && w.count === 1 && !!w.until;
  }

  function cleanTimes(arr) {
    var seen = {};
    return (Array.isArray(arr) ? arr : []).filter(function (t) {
      if (typeof t !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(t) || seen[t]) return false;
      seen[t] = 1;
      return true;
    }).sort().slice(0, 6);
  }

  function cleanEvery(e) {
    e = e || {};
    var unit = REP_UNITS[e.unit] ? e.unit : "day";
    var out = { unit: unit };
    if (unit === "days" || unit === "week") {
      var days = (Array.isArray(e.days) ? e.days : []).filter(function (d) {
        return d === (d | 0) && d >= 0 && d <= 6;
      });
      days = days.filter(function (d, i) { return days.indexOf(d) === i; }).sort();
      if (unit === "week") days = days.slice(0, 1);
      out.days = days.length ? days : [new Date().getDay()];
    }
    if (unit === "month" || unit === "year") {
      var day = e.day | 0;
      out.day = (day === -1 || (day >= 1 && day <= 31)) ? day : 1;
    }
    var n = e.n | 0;
    // 1.9: any step, from Custom (every 4 weeks, every 10 days, every 2 months);
    // before 1.9 only every 2 days, 2 weeks, 3 and 6 months were offered
    if (unit === "week" && n >= 2 && n <= 52) {
      out.n = n;
      out.wk0 = mondayKey(typeof e.wk0 === "string" && /^\d{4}-\d\d-\d\d$/.test(e.wk0) ? repAtOf(e.wk0 + " 12:00") : Date.now());
    }
    if (unit === "month" && n >= 2 && n <= 24) {
      out.n = n;
      // the year it starts in: a step that is not a part of twelve (5, 7, 18
      // months) does not fall in the same months each year
      if (12 % n) out.y0 = (e.y0 | 0) >= 2000 && (e.y0 | 0) <= 2200 ? e.y0 | 0 : new Date().getFullYear();
    }
    if (unit === "day" && n >= 2 && n <= 365) {
      out.n = n;
      out.d0 = typeof e.d0 === "string" && /^\d{4}-\d\d-\d\d$/.test(e.d0) ? e.d0 : repKeyOf(Date.now()).slice(0, 10);
    }
    if (unit === "year" || (out.n && unit !== "day")) {
      var m = e.month | 0;
      out.month = (m >= 0 && m <= 11) ? m : (unit === "year" ? 0 : new Date().getMonth());
    }
    return out;
  }

  // "YYYY-MM-DD" of the Monday of the week ts falls in.
  function mondayKey(ts) {
    var d = new Date(ts); d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return repKeyOf(d.getTime()).slice(0, 10);
  }
  // 1.8: whole days from the day d0 ("YYYY-MM-DD") to the day d falls on
  function daysFrom(d0, d) {
    var a = repAtOf(d0 + " 12:00"), b = new Date(d.getTime()); b.setHours(12, 0, 0, 0);
    return Math.round((b.getTime() - a) / 864e5);
  }
  // Whole weeks from the Monday wk0 to the week d falls in.
  function weeksFrom(wk0, d) {
    var a = repAtOf(wk0 + " 12:00"), b = repAtOf(mondayKey(d.getTime()) + " 12:00");
    return Math.round((b - a) / (7 * 864e5));
  }

  function normalizeRepeating(w, out) {
    out.kind = "rep";
    out.every = cleanEvery(w.every);
    out.times = cleanTimes(w.times);
    if (!out.times.length) out.times = ["09:00"];
    out.miss = w.miss === "keep" ? "keep" : "skip";
    if (typeof w.until === "string" && /^\d{4}-\d\d-\d\d$/.test(w.until)) out.until = w.until;
    else delete out.until;
    if (out.until && w.count === (w.count | 0) && w.count >= 1 && w.count <= 999) out.count = w.count;
    else delete out.count;
    out.since = typeof w.since === "number" ? w.since : (typeof w.mt === "number" ? w.mt : Date.now());
    if (typeof w.paid === "number") out.paid = w.paid;
    out.log = {};
    var cut = repKeyOf(Date.now() - REP_LOG_DAYS * 864e5);
    if (w.log && typeof w.log === "object") {
      Object.keys(w.log).forEach(function (k) {
        var v = w.log[k];
        if (!/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(k) || !v || typeof v !== "object") return;
        if (k < cut) return;                      // older than anything shown
        out.log[k] = { at: typeof v.at === "number" ? v.at : 0, mt: typeof v.mt === "number" ? v.mt : 0 };
      });
    }
    delete out.startAt;
    delete out.dueAt;
    delete out.rep;
    delete out.closedAt;
    out.steps = [];
  }

  function mergeRepLog(a, b) {
    var out = {};
    [a || {}, b || {}].forEach(function (log) {
      Object.keys(log).forEach(function (k) {
        var v = log[k];
        if (!out[k] || (v && (v.mt || 0) > (out[k].mt || 0))) out[k] = v;
      });
    });
    return out;
  }

  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  // An occurrence is named by its local date and time, so two phones in the
  // same place name the same one the same way.
  function repKeyOf(ts) {
    var d = new Date(ts);
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) + " " +
      pad2(d.getHours()) + ":" + pad2(d.getMinutes());
  }
  function repAtOf(key) {
    var m = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)$/.exec(key);
    return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime() : 0;
  }

  function daysIn(y, m) { return new Date(y, m + 1, 0).getDate(); }
  function dayOfMonthFor(rule, y, m) {
    var n = daysIn(y, m);
    return rule === -1 ? n : Math.min(rule, n);   // the 31st is the 30th in November
  }
  // Does the rule fall on this calendar day?
  function repOnDay(every, d) {
    var wd = d.getDay();
    switch (every.unit) {
      case "day": return every.n >= 2 ? (daysFrom(every.d0, d) % every.n + every.n) % every.n === 0 : true;
      case "weekday": return wd >= 1 && wd <= 5;
      case "days": return (every.days || []).indexOf(wd) >= 0;
      case "week":
        if ((every.days || []).indexOf(wd) < 0) return false;
        return every.n >= 2 ? (weeksFrom(every.wk0, d) % every.n + every.n) % every.n === 0 : true;
      case "month":
        // months counted across years (1.9): the same as before for 2, 3, 4 and 6
        if (every.n && (((d.getFullYear() - (every.y0 || 2000)) * 12 + d.getMonth() - every.month) % every.n + every.n) % every.n !== 0) return false;
        return d.getDate() === dayOfMonthFor(every.day, d.getFullYear(), d.getMonth());
      case "year": return d.getMonth() === every.month &&
        d.getDate() === dayOfMonthFor(every.day, d.getFullYear(), d.getMonth());
    }
    return false;
  }

  // Every time it falls in [from, to), never before it was made.
  function repOccurrences(w, from, to, limit) {
    var out = [];
    from = Math.max(from, w.since || 0);
    if (w.until) to = Math.min(to, repEndAt(w));
    if (to <= from) return out;
    var d = new Date(from); d.setHours(0, 0, 0, 0);
    for (var i = 0; i < 800 && d.getTime() < to; i++) {
      if (repOnDay(w.every, d)) {
        for (var j = 0; j < w.times.length; j++) {
          var hm = w.times[j].split(":");
          var at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), +hm[0], +hm[1]).getTime();
          if (at < from || at >= to) continue;
          out.push({ key: repKeyOf(at), at: at });
          if (limit && out.length >= limit) return out;
        }
      }
      d.setDate(d.getDate() + 1);
    }
    return out;
  }
  // The first moment after its last day, or Infinity when it never ends.
  function repEndAt(w) {
    if (!w.until) return Infinity;
    var d = new Date(repAtOf(w.until + " 00:00")); d.setDate(d.getDate() + 1);
    return d.getTime();
  }
  // The last day of "after n times", counted from a start: the day the
  // rule falls on for the nth time, as "YYYY-MM-DD".
  function repUntilForCount(every, since, n) {
    var d = new Date(since); d.setHours(0, 0, 0, 0);
    var hits = 0;
    for (var i = 0; i < 366 * 60; i++) {
      if (repOnDay(every, d) && ++hits >= n) return repKeyOf(d.getTime()).slice(0, 10);
      d.setDate(d.getDate() + 1);
    }
    return null;
  }
  // How many days it still falls on, from today to its last day.
  function repDaysLeft(w, now) {
    if (!w.until) return null;
    var d = new Date(now); d.setHours(0, 0, 0, 0);
    var end = repEndAt(w), n = 0;
    for (var i = 0; i < 366 * 60 && d.getTime() < end; i++) {
      if (repOnDay(w.every, d)) n++;
      d.setDate(d.getDate() + 1);
    }
    return n;
  }
  // Over: its last day has gone, and nothing it asked for is still owed.
  function repEnded(w, now) {
    if (!w.until || now < repEndAt(w)) return false;
    return !repRows(w, now).some(function (r) { return !r.done; });
  }

  function repNext(w, after) {
    return repOccurrences(w, after + 1, after + 800 * 864e5, 1)[0] || null;
  }
  function repDoneAt(w, key) {
    var v = w.log && w.log[key];
    return v && v.at > 0 ? v.at : 0;
  }

  // What the list shows for one of these right now, as rows:
  //   { w, key, at, done (when, or 0), state: late | today | soon }
  // "keep": the first time not yet ticked, however long ago, and the
  // last one ticked beside it. "skip": every time today, ticked or not;
  // a day with none shows the next one coming.
  function repRows(w, now) {
    var today = new Date(now); today.setHours(0, 0, 0, 0);
    var t0 = today.getTime();
    var tomorrow = new Date(t0); tomorrow.setDate(tomorrow.getDate() + 1);   // safe across a clock change
    var t1 = tomorrow.getTime();
    var rows = [];
    function state(at) { return at < t0 ? "late" : at < t1 ? "today" : "soon"; }
    if (w.miss === "keep") {
      var from = Math.max(w.since || 0, (w.paid || 0) + 1);
      var occ = repOccurrences(w, from, now + 800 * 864e5, 400);
      var first = null;
      for (var i = 0; i < occ.length; i++) if (!repDoneAt(w, occ[i].key)) { first = occ[i]; break; }
      // ticked today, and today's other times
      repOccurrences(w, t0, t1).forEach(function (o) {
        if (repDoneAt(w, o.key) && (!first || o.at < first.at)) rows.push({ w: w, key: o.key, at: o.at, done: repDoneAt(w, o.key), state: "today" });
      });
      if (first) rows.push({ w: w, key: first.key, at: first.at, done: 0, state: state(first.at) });
      // 1.8: a Once ticked before its day stays in sight, ticked, until the day has gone
      else if (isOnce(w)) repOccurrences(w, w.since || 0, repEndAt(w)).forEach(function (o) {
        if (!rows.some(function (x) { return x.key === o.key; })) rows.push({ w: w, key: o.key, at: o.at, done: repDoneAt(w, o.key), state: state(o.at) });
      });
    } else {
      var todays = repOccurrences(w, t0, t1);
      todays.forEach(function (o) {
        rows.push({ w: w, key: o.key, at: o.at, done: repDoneAt(w, o.key), state: "today" });
      });
      if (!todays.length) {
        var nx = repNext(w, now);
        if (nx) rows.push({ w: w, key: nx.key, at: nx.at, done: repDoneAt(w, nx.key), state: "soon" });
      }
    }
    return rows;
  }

  // The last time it was ticked, for "Paid 1 Dec".
  function repLastDone(w) {
    var best = null;
    Object.keys(w.log || {}).forEach(function (k) {
      if (w.log[k].at > 0 && (!best || k > best)) best = k;
    });
    return best ? { key: best, at: repAtOf(best), done: w.log[best].at } : null;
  }

  function repTick(w, key, on, now) {
    now = now || Date.now();
    if (!w.log) w.log = {};
    w.log[key] = { at: on ? now : 0, mt: now };
    var at = repAtOf(key);
    if (w.miss === "keep") {
      if (on) {
        // everything up to the first time still owed is settled
        var occ = repOccurrences(w, Math.max(w.since || 0, (w.paid || 0) + 1), now + 800 * 864e5, 400), p = w.paid || 0;
        for (var i = 0; i < occ.length; i++) { if (repDoneAt(w, occ[i].key)) p = occ[i].at; else break; }
        w.paid = p;
      } else if ((w.paid || 0) >= at) {
        w.paid = at - 1;
      }
    }
    w.mt = now;
  }

  // Every time it fell in [from, to) and how it went, newest last.
  function repHistory(w, from, to) {
    return repOccurrences(w, from, to).map(function (o) {
      return { key: o.key, at: o.at, done: repDoneAt(w, o.key) };
    });
  }

  // How many in a row, counted back from the last one due: days for the
  // daily kinds (a day counts when every time in it was ticked), times for
  // the rest. One not yet due today does not break it.
  function repRun(w, now) {
    var hist = repHistory(w, now - REP_LOG_DAYS * 864e5, now + 1);
    var daily = w.every.unit === "day" || w.every.unit === "weekday" || w.every.unit === "days";
    if (!daily) {
      var n = 0;
      for (var i = hist.length - 1; i >= 0; i--) { if (hist[i].done) n++; else break; }
      return { n: n, unit: n === 1 ? "time" : "times" };
    }
    var byDay = {}, order = [];
    hist.forEach(function (h) {
      var k = h.key.slice(0, 10);
      if (!byDay[k]) { byDay[k] = { all: 0, done: 0 }; order.push(k); }
      byDay[k].all++;
      if (h.done) byDay[k].done++;
    });
    var todayKey = repKeyOf(now).slice(0, 10), days = 0;
    for (var j = order.length - 1; j >= 0; j--) {
      var b = byDay[order[j]];
      if (b.done === b.all) days++;
      else if (order[j] === todayKey) continue;        // today is not over
      else break;
    }
    return { n: days, unit: days === 1 ? "day" : "days" };
  }

  function newRepeating(name, every, times, miss, end) {
    var now = Date.now();
    var w = {
      id: "w" + now.toString(36) + Math.random().toString(36).slice(2, 6),
      // counted from the start of today, so medication added at ten can
      // still be ticked for nine o'clock
      name: name, kind: "rep", steps: [], since: new Date(now).setHours(0, 0, 0, 0), log: {}, mt: now
    };
    var out = {};
    var until = end && end.until, count = end && end.count;
    // 1.8: once, on one day. Kept as "every year on that day, from that day,
    // after 1 time", which every version of Do. already reads as one time,
    // so a phone or the web still on 1.7 shows it right and never repeats it.
    if (end && end.once) { w.since = repAtOf(end.once + " 00:00"); until = end.once; count = 1; }
    if (count && !until) until = repUntilForCount(cleanEvery(every), w.since, count);
    normalizeRepeating({ every: every, times: times, miss: miss, since: w.since, log: {}, until: until, count: count }, out);
    w.every = out.every; w.times = out.times; w.miss = out.miss;
    if (out.until) w.until = out.until;
    if (out.count) w.count = out.count;
    return w;
  }

  // Every time not yet ticked in [from, to), across all of them: what the
  // reminders, the calendar and the widget are told about.
  function repDueBetween(from, to) {
    var out = [];
    liveScheduled().forEach(function (w) {
      if (!isRepeating(w)) return;
      repOccurrences(w, from, to).forEach(function (o) {
        if (repDoneAt(w, o.key)) return;
        if (w.miss === "keep" && o.at <= (w.paid || 0)) return;
        out.push({ w: w, key: o.key, at: o.at });
      });
    });
    out.sort(function (a, b) { return a.at - b.at; });
    return out;
  }

  var WEEKDAY_SHORT = l10nNames(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], "weekday");
  function ordinal(n) {
    var s = (n % 100 >= 11 && n % 100 <= 13) ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th");
    return n + s;
  }
  function clock12(hm) {
    var p = hm.split(":"), h = +p[0], m = p[1];
    var local = l10nClock(h, +m, true);
    if (local) return local;
    return (h % 12 || 12) + (m === "00" ? "" : ":" + m) + " " + (h < 12 ? "AM" : "PM");
  }
  // "Every day", "Mon, Wed, Fri", "Every month on the 1st"
  function everyLabel(e) {
    switch (e.unit) {
      case "day": return e.n === 2 ? "Every other day" : e.n > 2 ? TF("Every {n} days", { n: e.n }) : "Every day";
      case "weekday": return "Weekdays";
      case "days": return e.days.length === 7 ? "Every day" : e.days.map(function (d) { return WEEKDAY_SHORT[d]; }).join(", ");
      case "week":
        if (e.n > 2) return TF("Every {n} weeks on {_1}", { n: e.n, _1: T(["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][e.days[0]]) });
        return (e.n === 2 ? "Every 2 weeks on " : "Every ") + ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][e.days[0]];
      case "month":
        if (e.n && e.n !== 3 && e.n !== 6) return e.day === -1 ? TF("Every {n} months on the last day", { n: e.n }) : TF("Every {n} months on the {_1}", { n: e.n, _1: T(ordinal(e.day)) });
        return (e.n === 3 ? "Every 3 months on the " : e.n === 6 ? "Every 6 months on the " : "Every month on the ") + (e.day === -1 ? "last day" : ordinal(e.day));
      case "year": return "Every year on " + (e.day === -1 ? "the last day of " + MONTHS[e.month] : e.day + " " + MONTHS[e.month]);
    }
    return "";
  }
  // "Once, on Wed 3 Mar 2027", or how often it comes back
  function ruleLabel(w) {
    if (!isOnce(w)) return everyLabel(w.every);
    var d = new Date(repAtOf(w.until + " 12:00"));
    return TF("Once, on {1}", { 1: WEEKDAY_SHORT[d.getDay()] + " " + d.getDate() + " " + MONTHS[d.getMonth()] + " " + d.getFullYear() });
  }
  function timesLabel(times) {
    return times.map(clock12).join(" and ");
  }
