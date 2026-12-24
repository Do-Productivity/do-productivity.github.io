  // ── Repeating scheduled tasks on screen (1.5) ────────────
  // The rows in the Scheduled column, the sheet that adds or changes one,
  // and the sheet that shows how it has gone. The data is in 04.

  // [chip, unit, n, words]: every 2 weeks and every 3 or 6 months are
  // every week and every month with a step (see cleanEvery in data.js).
  var REP_OFTEN = [
    ["once", "once", 0, "Once"],   // 1.8: one day, not again (isOnce in data.js)
    ["day", "day", 0, "Every day"], ["day2", "day", 2, "Every other day"], ["weekday", "weekday", 0, "Weekdays"], ["days", "days", 0, "Some days"],
    ["week", "week", 0, "Every week"], ["week2", "week", 2, "Every 2 weeks"],
    ["month", "month", 0, "Every month"], ["month3", "month", 3, "Every 3 months"], ["month6", "month", 6, "Every 6 months"],
    ["year", "year", 0, "Every year"],
    ["custom", "", 0, "Custom\u2026"]   // 1.9: every N days, weeks or months
  ];
  function isPresetEvery(every) {
    var k = oftenKey(every);
    return REP_OFTEN.some(function (o) { return o[0] === k; });
  }
  function oftenKey(every) { return every.unit + (every.n || ""); }
  var WD_LETTERS = [[1, "M"], [2, "T"], [3, "W"], [4, "T"], [5, "F"], [6, "S"], [0, "S"]];
  var MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July",
                     "August", "September", "October", "November", "December"];

  // One sheet at a time, made when it is needed and gone when it closes.
  function repSheet(cls) {
    var old = document.getElementById("rep-overlay");
    if (old) old.remove();
    var overlay = el("div", "modal-overlay show");
    overlay.id = "rep-overlay";
    var sheet = el("div", "modal rep-sheet " + (cls || ""));
    // in the column's own colour, though the sheet sits outside it
    var t = tintFor("runs", "amber");
    if (t) sheet.style.setProperty("--tint", tint(t).solid);
    sheet.setAttribute("role", "dialog");
    sheet.setAttribute("aria-modal", "true");
    var top = el("div", "modal-top");
    var x = el("button", "modal-x", "×");
    x.setAttribute("aria-label", "Close");
    top.appendChild(x);
    sheet.appendChild(top);
    overlay.appendChild(sheet);
    function shut() { overlay.remove(); document.removeEventListener("keydown", onKey); }
    function onKey(e) { if (e.key === "Escape") shut(); }
    x.addEventListener("click", shut);
    // only a press that starts and ends outside the sheet closes it
    var downOutside = false;
    overlay.addEventListener("pointerdown", function (e) { downOutside = e.target === overlay; });
    overlay.addEventListener("click", function (e) { if (e.target === overlay && downOutside) shut(); });
    document.addEventListener("keydown", onKey);
    document.body.appendChild(overlay);
    return { sheet: sheet, shut: shut };
  }

  function repSaved() {
    refreshScheduled();
    renderToday();
  }

  // Adding one (w is null) or changing one. opts (1.8), for a task moved here
  // from a list: { once, date "YYYY-MM-DD", time "HH:MM", added(newOne) }.
  function openRepEditor(w, name, opts) {
    opts = opts || {};
    var s = repSheet("rep-edit");
    var editing = !!w;
    var every = cleanEvery(w ? w.every : { unit: "day" });
    var times = w ? w.times.slice() : [opts.time || defaultRepTime()];
    var miss = w ? w.miss : "skip", missTouched = editing;
    // once, on one day (1.8): no later than about two years ahead, as far as
    // the column looks for what is coming up
    var once = w ? isOnce(w) : !!opts.once;
    var custom = !once && !isPresetEvery(every);
    var onceDate = w && once ? w.until : (opts.date || repKeyOf(Date.now() + 864e5).slice(0, 10));
    var onceMax = repKeyOf(Date.now() + 760 * 864e5).slice(0, 10);
    if (once && !editing) miss = "keep";
    // how it ends: never, on a day, or after a number of times
    // (a Once has no end of its own to keep: turned into a repeat, it starts at Never)
    var wasOnce = isOnce(w);
    var endKind = w && w.until && !wasOnce ? (w.count ? "count" : "date") : "never";
    var endDate = w && w.until && !wasOnce ? w.until : "";
    var endCount = w && w.count && !wasOnce ? w.count : 12;

    s.sheet.appendChild(el("h2", null, editing ? "Change it" : "New scheduled task"));

    s.sheet.appendChild(el("div", "rep-lab", "What"));
    var what = el("input", "rep-input");
    what.type = "text";
    what.maxLength = 200;
    what.placeholder = "Take my medication";
    what.value = w ? w.name : (name || "");
    s.sheet.appendChild(what);

    s.sheet.appendChild(el("div", "rep-lab", "How often"));
    var often = el("div", "rep-chips");
    s.sheet.appendChild(often);
    var onBox = el("div", "rep-on");
    s.sheet.appendChild(onBox);

    s.sheet.appendChild(el("div", "rep-lab", "Remind me at"));
    var timeBox = el("div", "rep-times");
    s.sheet.appendChild(timeBox);

    var missLab = el("div", "rep-lab", "If I don’t tick it");
    s.sheet.appendChild(missLab);
    var missBox = el("div", "rep-miss");
    s.sheet.appendChild(missBox);

    var endLab = el("div", "rep-lab", "Ends");
    s.sheet.appendChild(endLab);
    var endBox = el("div", "rep-miss rep-ends");
    s.sheet.appendChild(endBox);

    var save = el("button", "modal-btn primary rep-save", editing ? "Save" : "Add");
    s.sheet.appendChild(save);
    if (editing) {
      var del = el("button", "modal-btn rep-delete", "Delete");
      s.sheet.appendChild(del);
      del.addEventListener("click", function () {
        if (!confirm("Delete “" + w.name + "” and its history?")) return;
        withScheduled(w.id, function (ws) { ws.deleted = true; ws.deletedAt = Date.now(); ws.mt = Date.now(); });
        s.shut();
      });
    }

    function drawOften() {
      often.textContent = "";
      REP_OFTEN.forEach(function (o) {
        var on = once ? o[0] === "once" : custom ? o[0] === "custom" : oftenKey(every) === o[0];
        var b = el("button", "rep-chip" + (on ? " on" : ""), o[3]);
        b.type = "button";
        b.setAttribute("aria-pressed", on ? "true" : "false");
        b.addEventListener("click", function () {
          if (o[0] === "custom") {
            once = false;
            if (!custom) {
              custom = true;
              // start from what was picked, if it has a step; else every 4 weeks on today
              if (!((every.unit === "day" || every.unit === "week" || every.unit === "month") && every.n)) every = anchorNext(customEvery("week", 4, every));
            }
            if (!missTouched) miss = every.unit === "day" ? "skip" : "keep";
            drawOften(); drawOn(); drawMiss(); drawEnd();
            return;
          }
          custom = false;
          if (o[0] === "once") {
            once = true;
            if (!missTouched) miss = "keep";
            drawOften(); drawOn(); drawMiss(); drawEnd();
            return;
          }
          once = false;
          var was = every;
          var month = was.unit === "year" || was.n ? was.month : new Date().getMonth();
          every = cleanEvery({ unit: o[1], n: o[2], days: was.days, day: was.day, month: month, wk0: was.wk0, d0: was.d0 });
          if (o[1] === "days" && (!was.days || was.unit !== "days")) every.days = [1, 2, 3, 4, 5];
          if ((o[1] === "month" || o[1] === "year") && !was.day) every.day = new Date().getDate();
          if (o[1] === "year" && was.unit !== "year") every.month = new Date().getMonth();
          // a bill waits for you; a pill is let go
          if (!missTouched) miss = (o[1] === "month" || o[1] === "year" || o[1] === "week") ? "keep" : "skip";
          drawOften(); drawOn(); drawMiss(); drawEnd();
        });
        often.appendChild(b);
      });
    }

    // a Custom rule in the unit u with the step n, keeping what still fits
    function customEvery(u, n, was) {
      var now = new Date();
      if (u === "day") return cleanEvery({ unit: "day", n: n, d0: was.unit === "day" && was.d0 ? was.d0 : repKeyOf(now.getTime()).slice(0, 10) });
      if (u === "week") return cleanEvery({ unit: "week", n: n, days: was.days && was.days.length ? [was.days[0]] : [now.getDay()], wk0: was.unit === "week" && was.wk0 ? was.wk0 : mondayKey(now.getTime()) });
      return cleanEvery({ unit: "month", n: n, day: was.day || now.getDate(), month: was.unit === "month" && was.n ? was.month : now.getMonth(), y0: was.unit === "month" && was.y0 ? was.y0 : now.getFullYear() });
    }
    var CUSTOM_MAX = { day: 365, week: 52, month: 24 };
    // The next n days the rule's day falls on, ignoring its step: every
    // Tuesday, every 15th, every day. Each can be the first one.
    function baseDays(e, n) {
      var out = [], d = new Date(); d.setHours(0, 0, 0, 0);
      for (var i = 0; i < 800 && out.length < n; i++) {
        var hit = e.unit === "day" ? true
          : e.unit === "week" ? e.days.indexOf(d.getDay()) >= 0
          : d.getDate() === dayOfMonthFor(e.day, d.getFullYear(), d.getMonth());
        if (hit) out.push(new Date(d.getTime()));
        d.setDate(d.getDate() + 1);
      }
      return out;
    }
    // the same rule, with its first one on the day d
    function anchoredAt(e, d) {
      var r = cleanEvery(e);
      if (!r.n) return r;
      if (r.unit === "day") r.d0 = repKeyOf(d.getTime()).slice(0, 10);
      if (r.unit === "week") r.wk0 = mondayKey(d.getTime());
      if (r.unit === "month") { r.month = d.getMonth(); r.y0 = d.getFullYear(); r = cleanEvery(r); }
      return r;
    }
    // its first one on the soonest day it can be
    function anchorNext(e) { var b = baseDays(e, 1); return b.length ? anchoredAt(e, b[0]) : e; }
    function drawCustom() {
      var u = every.unit, n = every.n || 1;
      onBox.appendChild(el("div", "rep-lab", "Repeat every"));
      var row = el("div", "rep-cx");
      var step = el("div", "rep-cx-step");
      var minus = el("button", "rep-cx-btn", "\u2212"), plus = el("button", "rep-cx-btn", "+");
      minus.type = plus.type = "button";
      minus.setAttribute("aria-label", "One fewer");
      plus.setAttribute("aria-label", "One more");
      var num = el("span", "rep-cx-n", String(n));
      num.setAttribute("aria-live", "polite");
      function setN(v) {
        v = Math.max(1, Math.min(CUSTOM_MAX[u], v));
        if (v === n) return;
        // every 1 week is every week: kept as the plain rule, shown here as 1
        every = v === 1 ? cleanEvery({ unit: u, days: every.days, day: every.day }) : customEvery(u, v, every);
        if (v === 1) every.n = 0;
        drawOn(); drawEnd();
      }
      minus.addEventListener("click", function () { setN(n - 1); });
      plus.addEventListener("click", function () { setN(n + 1); });
      minus.disabled = n <= 1;
      plus.disabled = n >= CUSTOM_MAX[u];
      step.appendChild(minus); step.appendChild(num); step.appendChild(plus);
      row.appendChild(step);
      var units = el("div", "rep-cx-units");
      units.setAttribute("role", "radiogroup");
      [["day", "Days"], ["week", "Weeks"], ["month", "Months"]].forEach(function (x) {
        var b = el("button", "rep-cx-unit" + (u === x[0] ? " on" : ""), x[1]);
        b.type = "button";
        b.setAttribute("role", "radio");
        b.setAttribute("aria-checked", u === x[0] ? "true" : "false");
        b.addEventListener("click", function () {
          if (u === x[0]) return;
          var keep = Math.min(Math.max(2, n), CUSTOM_MAX[x[0]]);
          every = anchorNext(customEvery(x[0], keep, every));
          if (!missTouched) miss = x[0] === "day" ? "skip" : "keep";
          drawOn(); drawMiss(); drawEnd();
        });
        units.appendChild(b);
      });
      row.appendChild(units);
      onBox.appendChild(row);

      if (u === "week") {
        onBox.appendChild(el("div", "rep-lab", "On"));
        var wk = el("div", "rep-week");
        WD_LETTERS.forEach(function (p) {
          var on = every.days.indexOf(p[0]) >= 0;
          var b = el("button", "rep-wd" + (on ? " on" : ""), p[1]);
          b.type = "button";
          b.setAttribute("aria-label", ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][p[0]]);
          b.setAttribute("aria-pressed", on ? "true" : "false");
          b.addEventListener("click", function () { every.days = [p[0]]; every = anchorNext(every); drawOn(); drawEnd(); });
          wk.appendChild(b);
        });
        onBox.appendChild(wk);
      } else if (u === "month") {
        onBox.appendChild(el("div", "rep-lab", "On"));
        var ds = daySelect(every.day);
        ds.addEventListener("change", function () { every.day = +ds.value; every = anchorNext(every); drawOn(); drawEnd(); });
        onBox.appendChild(ds);
      }
      // when the first one comes: the steps of the rule, from now
      if (every.n >= 2) {
        onBox.appendChild(el("div", "rep-lab", "Starting"));
        var first = el("select", "rep-pick rep-cx-start");
        first.setAttribute("aria-label", "Starting");
        var picks = baseDays(every, every.n).map(function (d) {
          return { key: repKeyOf(d.getTime()).slice(0, 10), at: d.getTime(), rule: anchoredAt(every, d) };
        });
        var nowFirst = null, d1 = new Date(); d1.setHours(0, 0, 0, 0);
        for (var q = 0; q < 800; q++) { if (repOnDay(every, d1)) { nowFirst = repKeyOf(d1.getTime()).slice(0, 10); break; } d1.setDate(d1.getDate() + 1); }
        picks.forEach(function (pk) {
          var o = el("option", null, dayName(pk.at, Date.now()) + (new Date(pk.at).getFullYear() !== new Date().getFullYear() ? " " + new Date(pk.at).getFullYear() : ""));
          o.value = pk.key;
          first.appendChild(o);
        });
        if (nowFirst) first.value = nowFirst;
        first.addEventListener("change", function () {
          var pk = picks.filter(function (x) { return x.key === first.value; })[0];
          if (!pk) return;
          every = pk.rule;
          drawOn(); drawEnd();
        });
        onBox.appendChild(first);
      }
      onBox.appendChild(el("p", "rep-falls rep-cx-sum", T(everyLabel(every)) + ". " + T(nextFew(3))));
    }

    function daySelect(value) {
      var sel = el("select", "rep-pick");
      for (var d = 1; d <= 31; d++) {
        var o = el("option", null, "the " + ordinal(d));
        o.value = String(d);
        sel.appendChild(o);
      }
      var last = el("option", null, "the last day");
      last.value = "-1";
      sel.appendChild(last);
      sel.value = String(value || 1);
      return sel;
    }

    function drawOn() {
      onBox.textContent = "";
      if (once) {
        onBox.appendChild(el("div", "rep-lab", "On"));
        var day = el("input", "rep-end-date rep-once-date");
        day.type = "date";
        day.value = onceDate;
        day.min = repKeyOf(Date.now()).slice(0, 10);
        day.max = onceMax;
        day.setAttribute("aria-label", "On");
        day.addEventListener("change", function () { if (day.value) onceDate = day.value; });
        onBox.appendChild(day);
        return;
      }
      if (custom) { drawCustom(); return; }
      if (every.unit === "day" && every.n === 2) {
        // 1.8: every other day: the first one is today or tomorrow
        onBox.appendChild(el("div", "rep-lab", "Starting"));
        var dRow = el("div", "rep-chips");
        var today0 = repKeyOf(Date.now()).slice(0, 10), tom = new Date(); tom.setDate(tom.getDate() + 1);
        var tom0 = repKeyOf(tom.getTime()).slice(0, 10);
        var isToday = repOnDay(every, new Date());
        [["Today", today0, isToday], ["Tomorrow", tom0, !isToday]].forEach(function (c) {
          var b = el("button", "rep-chip" + (c[2] ? " on" : ""), c[0]);
          b.type = "button";
          b.setAttribute("aria-pressed", c[2] ? "true" : "false");
          b.addEventListener("click", function () { every.d0 = c[1]; drawOn(); drawEnd(); });
          dRow.appendChild(b);
        });
        onBox.appendChild(dRow);
        onBox.appendChild(el("p", "rep-falls", nextFew(3)));
      } else if (every.unit === "days" || every.unit === "week") {
        onBox.appendChild(el("div", "rep-lab", every.unit === "week" ? "On" : "On these days"));
        var row = el("div", "rep-week");
        WD_LETTERS.forEach(function (p) {
          var on = every.days.indexOf(p[0]) >= 0;
          var b = el("button", "rep-wd" + (on ? " on" : ""), p[1]);
          b.type = "button";
          b.setAttribute("aria-label", ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][p[0]]);
          b.setAttribute("aria-pressed", on ? "true" : "false");
          b.addEventListener("click", function () {
            if (every.unit === "week") every.days = [p[0]];
            else if (on && every.days.length > 1) every.days = every.days.filter(function (d) { return d !== p[0]; });
            else if (!on) every.days = every.days.concat([p[0]]).sort();
            drawOn(); drawEnd();
          });
          row.appendChild(b);
        });
        onBox.appendChild(row);
        if (every.n === 2) {
          // which of the two weeks: the first one comes this week or next
          onBox.appendChild(el("div", "rep-lab", "Starting"));
          var wkRow = el("div", "rep-chips");
          var thisMon = mondayKey(Date.now()), nextMon = mondayKey(Date.now() + 7 * 864e5);
          var isThis = ((weeksFrom(every.wk0, new Date()) % 2) + 2) % 2 === 0;
          [["This week", thisMon, isThis], ["Next week", nextMon, !isThis]].forEach(function (c) {
            var b = el("button", "rep-chip" + (c[2] ? " on" : ""), c[0]);
            b.type = "button";
            b.setAttribute("aria-pressed", c[2] ? "true" : "false");
            b.addEventListener("click", function () { every.wk0 = c[1]; drawOn(); drawEnd(); });
            wkRow.appendChild(b);
          });
          onBox.appendChild(wkRow);
          onBox.appendChild(el("p", "rep-falls", nextFew(3)));
        }
      } else if (every.unit === "month") {
        onBox.appendChild(el("div", "rep-lab", "On"));
        var sel = daySelect(every.day);
        sel.addEventListener("change", function () { every.day = +sel.value; drawOn(); drawEnd(); });
        if (every.n) {
          var mline = el("div", "rep-line");
          var st = el("select", "rep-pick");
          st.setAttribute("aria-label", "Starting in");
          MONTH_NAMES.forEach(function (m, i) { var o = el("option", null, "starting in " + m); o.value = String(i); st.appendChild(o); });
          st.value = String(every.month);
          st.addEventListener("change", function () { every.month = +st.value; drawOn(); drawEnd(); });
          mline.appendChild(sel);
          mline.appendChild(st);
          onBox.appendChild(mline);
          onBox.appendChild(el("p", "rep-falls", monthsItFalls()));
        } else onBox.appendChild(sel);
      } else if (every.unit === "year") {
        onBox.appendChild(el("div", "rep-lab", "On"));
        var line = el("div", "rep-line");
        var ds = daySelect(every.day);
        ds.addEventListener("change", function () { every.day = +ds.value; });
        var ms = el("select", "rep-pick");
        MONTH_NAMES.forEach(function (m, i) { var o = el("option", null, "of " + m); o.value = String(i); ms.appendChild(o); });
        ms.value = String(every.month);
        ms.addEventListener("change", function () { every.month = +ms.value; });
        line.appendChild(ds);
        line.appendChild(ms);
        onBox.appendChild(line);
      }
    }

    // "1 Jan · 1 Apr · 1 Jul · 1 Oct": the months in a year it falls in
    function monthsItFalls() {
      var out = [];
      for (var k = 0; k < 12 / every.n; k++) {
        var m = (every.month + k * every.n) % 12;
        out.push((every.day === -1 ? "last day of " : every.day + " ") + MONTHS[m]);
      }
      return out.join(" · ");
    }
    // the next few days it falls on, from today: "Next: Mon 14 Dec · Mon 28 Dec"
    function nextFew(n) {
      var d = new Date(); d.setHours(0, 0, 0, 0);
      var out = [];
      for (var i = 0; i < 400 && out.length < n; i++) {
        if (repOnDay(every, d)) out.push(dayName(d.getTime(), Date.now()));
        d.setDate(d.getDate() + 1);
      }
      return out.length ? "Next: " + out.join(" · ") : "";
    }

    function drawEnd() {
      endBox.textContent = "";
      // once has no end to choose: it is its own last time
      endLab.style.display = endBox.style.display = once ? "none" : "";
      if (once) return;
      var since = w ? w.since : new Date().setHours(0, 0, 0, 0);
      [["never", "Never", "It keeps coming back. Right for rent and medication."],
       ["date", "On a date", ""],
       ["count", "After a number of times", ""]].forEach(function (o) {
        var picked = endKind === o[0];
        var b = el("div", "rep-opt" + (picked ? " on" : ""));
        var pick = el("button", "rep-opt-pick");
        pick.type = "button";
        pick.setAttribute("role", "radio");
        pick.setAttribute("aria-checked", picked ? "true" : "false");
        pick.appendChild(el("span", "rep-radio"));
        var t = el("span", "rep-opt-t", o[1]);
        if (o[2]) t.appendChild(el("small", null, o[2]));
        pick.appendChild(t);
        pick.addEventListener("click", function () {
          endKind = o[0];
          if (endKind === "date" && !endDate) {
            var d = new Date(); d.setMonth(d.getMonth() + 3);
            endDate = repKeyOf(d.getTime()).slice(0, 10);
          }
          drawEnd();
        });
        b.appendChild(pick);
        if (picked && o[0] === "date") {
          var inp = el("input", "rep-end-date");
          inp.type = "date";
          inp.value = endDate;
          inp.min = repKeyOf(Date.now()).slice(0, 10);
          inp.setAttribute("aria-label", "Last day");
          inp.addEventListener("change", function () { if (inp.value) endDate = inp.value; });
          b.appendChild(inp);
        }
        if (picked && o[0] === "count") {
          var line = el("div", "rep-count");
          var minus = el("button", "rep-step", "\u2212"), plus = el("button", "rep-step", "+");
          minus.type = plus.type = "button";
          minus.setAttribute("aria-label", "One fewer");
          plus.setAttribute("aria-label", "One more");
          var num = el("input", "rep-count-n");
          num.type = "number"; num.min = "1"; num.max = "999"; num.inputMode = "numeric";
          num.value = String(endCount);
          num.setAttribute("aria-label", "How many times");
          var last = el("span", "rep-falls");
          function showLast() {
            var u = repUntilForCount(cleanEvery(every), since, endCount);
            last.textContent = u ? "Last one: " + dayName(repAtOf(u + " 12:00"), Date.now()) + " " + u.slice(0, 4) : "";
          }
          function setN(v) { endCount = Math.max(1, Math.min(999, v | 0 || 1)); num.value = String(endCount); showLast(); }
          minus.addEventListener("click", function () { setN(endCount - 1); });
          plus.addEventListener("click", function () { setN(endCount + 1); });
          num.addEventListener("change", function () { setN(+num.value); });
          line.appendChild(minus); line.appendChild(num); line.appendChild(plus); line.appendChild(last);
          b.appendChild(line);
          showLast();
        }
        endBox.appendChild(b);
      });
    }

    function drawTimes() {
      timeBox.textContent = "";
      times.forEach(function (t, i) {
        var one = el("div", "rep-time");
        var input = el("input", "rep-time-input");
        input.type = "time";
        input.value = t;
        input.setAttribute("aria-label", "Reminder time " + (i + 1));
        input.addEventListener("change", function () { if (input.value) times[i] = input.value; });
        one.appendChild(input);
        if (times.length > 1) {
          var x = el("button", "rep-time-x", "×");
          x.type = "button";
          x.setAttribute("aria-label", "Remove this time");
          x.addEventListener("click", function () { times.splice(i, 1); drawTimes(); });
          one.appendChild(x);
        }
        timeBox.appendChild(one);
      });
      if (times.length < 6) {
        var more = el("button", "rep-more", "+ another time");
        more.type = "button";
        more.addEventListener("click", function () {
          var last = times[times.length - 1].split(":"), h = (+last[0] + 12) % 24;
          times.push(pad2(h) + ":" + last[1]);
          drawTimes();
        });
        timeBox.appendChild(more);
      }
    }

    function drawMiss() {
      missBox.textContent = "";
      // once has no next time to wait for: it stays until it is ticked
      missLab.style.display = missBox.style.display = once ? "none" : "";
      if (once) { miss = "keep"; return; }
      [["keep", "Keep it until I do", "It waits in Late until you tick it. Right for rent and bills."],
       ["skip", "Let it go and wait for next time", "It is counted as missed. Right for medication."]].forEach(function (o) {
        var b = el("button", "rep-opt" + (miss === o[0] ? " on" : ""));
        b.type = "button";
        b.setAttribute("role", "radio");
        b.setAttribute("aria-checked", miss === o[0] ? "true" : "false");
        b.appendChild(el("span", "rep-radio"));
        var t = el("span", "rep-opt-t", o[1]);
        t.appendChild(el("small", null, o[2]));
        b.appendChild(t);
        b.addEventListener("click", function () { miss = o[0]; missTouched = true; drawMiss(); });
        missBox.appendChild(b);
      });
    }

    save.addEventListener("click", function () {
      var text = what.value.trim();
      if (!text) { what.focus(); what.classList.add("rep-need"); return; }
      // a time box that was being typed in when Save was tapped
      Array.prototype.forEach.call(timeBox.querySelectorAll("input"), function (inp, i) { if (inp.value) times[i] = inp.value; });
      var dateBox = endBox.querySelector(".rep-end-date");
      if (dateBox && dateBox.value) endDate = dateBox.value;
      var end = endKind === "date" && endDate ? { until: endDate }
              : endKind === "count" ? { count: endCount } : null;
      if (once) {
        var oneBox = onBox.querySelector(".rep-once-date");
        if (oneBox && oneBox.value) onceDate = oneBox.value;
        if (!/^\d{4}-\d\d-\d\d$/.test(onceDate || "") || onceDate > onceMax) { if (oneBox) oneBox.focus(); return; }
        var od = new Date(repAtOf(onceDate + " 12:00"));
        every = { unit: "year", month: od.getMonth(), day: od.getDate() };
        end = { once: onceDate };
      }
      if (editing) {
        withScheduled(w.id, function (ws) {
          ws.name = text;
          ws.every = cleanEvery(every);
          if (once) {
            ws.times = cleanTimes(times);
            if (!ws.times.length) ws.times = ["09:00"];
            ws.miss = miss;
            ws.since = repAtOf(onceDate + " 00:00");
            ws.until = onceDate; ws.count = 1;
            ws.mt = Date.now();
            return;
          }
          // was once, now repeats: counted from today again
          if (isOnce(w)) ws.since = Math.min(ws.since, new Date().setHours(0, 0, 0, 0));
          ws.times = cleanTimes(times);
          if (!ws.times.length) ws.times = ["09:00"];
          ws.miss = miss;
          delete ws.until; delete ws.count;
          if (end && end.until) ws.until = end.until;
          if (end && end.count) {
            var u = repUntilForCount(ws.every, ws.since, end.count);
            if (u) { ws.until = u; ws.count = end.count; }
          }
          ws.mt = Date.now();
        });
      } else {
        if (!mayAdd("runs")) return;
        var all = loadScheduled();
        var made = newRepeating(text, every, times, miss, end);
        if (opts.from) made.from = opts.from;
        all.push(made);
        saveScheduled(all);
        repSaved();
        if (opts.added) opts.added(made);
      }
      s.shut();
    });

    drawOften(); drawOn(); drawTimes(); drawMiss(); drawEnd();
    if (!what.value) what.focus();
  }

  // The next whole hour, as "14:00": a new one has to start somewhere.
  function defaultRepTime() {
    var d = new Date(Date.now() + 36e5);
    return pad2(d.getHours()) + ":00";
  }

  function dayName(ts, now) {
    var d = new Date(ts); d.setHours(0, 0, 0, 0);
    var t = new Date(now); t.setHours(0, 0, 0, 0);
    var diff = Math.round((d - t) / 864e5);
    if (diff === 0) return "Today";
    if (diff === -1) return "Yesterday";
    if (diff === 1) return "Tomorrow";
    var dd = new Date(ts);
    return WEEKDAY_SHORT[dd.getDay()] + " " + dd.getDate() + " " + MONTHS[dd.getMonth()];
  }
  function clockOf(ts) {
    var d = new Date(ts);
    return clock12(pad2(d.getHours()) + ":" + pad2(d.getMinutes()));
  }

  // How it has gone: the run, three weeks of days, the last few times.
  function openRepHistory(id) {
    var w = liveScheduled().filter(function (x) { return x.id === id; })[0];
    if (!w) return;
    var now = Date.now();
    var s = repSheet("rep-hist");
    s.sheet.appendChild(el("h2", null, w.name));
    var endSay = repEnded(w, now) ? "Ended" : repEndLabel(w, now);
    s.sheet.appendChild(el("p", "rep-hist-sub", ruleLabel(w) + " · " + timesLabel(w.times) + (endSay ? " · " + endSay : "")));

    // three weeks, Monday first, ending with this one
    var monday = new Date(now); monday.setHours(0, 0, 0, 0);
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7) - 14);
    var gridEnd = new Date(monday); gridEnd.setDate(gridEnd.getDate() + 21);
    var hist = repHistory(w, monday.getTime(), gridEnd.getTime());
    var past = hist.filter(function (h) { return h.at <= now; });
    var doneN = past.filter(function (h) { return h.done; }).length;

    var run = repRun(w, now);
    var big = el("div", "rep-big");
    var b1 = el("div"); b1.appendChild(el("b", null, String(run.n))); b1.appendChild(el("span", null, run.unit + " in a row"));
    var b2 = el("div"); b2.appendChild(el("b", null, doneN + " of " + past.length)); b2.appendChild(el("span", null, "in three weeks"));
    big.appendChild(b1); big.appendChild(b2);
    s.sheet.appendChild(big);

    s.sheet.appendChild(el("div", "rep-lab", "The last three weeks"));
    var cal = el("div", "rep-cal");
    // Monday first; in the app's language, its own day letters (2 Nov 2026 is a Monday)
    var heads = ["M", "T", "W", "T", "F", "S", "S"];
    if (LANG_LOCALE) heads = heads.map(function (x, i) { try { return new Date(2026, 10, 2 + i).toLocaleDateString(LANG_LOCALE, { weekday: "narrow" }); } catch (e) { return x; } });
    heads.forEach(function (d) { cal.appendChild(el("span", "rep-cal-h", d)); });
    var byDay = {};
    hist.forEach(function (h) {
      var k = h.key.slice(0, 10);
      byDay[k] = byDay[k] || { all: 0, done: 0, due: 0 };
      byDay[k].all++;
      if (h.at <= now) byDay[k].due++;
      if (h.done) byDay[k].done++;
    });
    var todayKey = repKeyOf(now).slice(0, 10);
    for (var i = 0; i < 21; i++) {
      var d = new Date(monday); d.setDate(d.getDate() + i);
      var k = repKeyOf(d.getTime()).slice(0, 10), b = byDay[k], cls = "rep-day";
      var label = d.getDate() + " " + MONTHS[d.getMonth()];
      if (b) {
        if (b.done && b.done === b.all) { cls += " full"; label += ": done"; }
        else if (b.done) { cls += " half"; label += ": " + b.done + " of " + b.all + " done"; }
        else if (b.due && k !== todayKey) { cls += " miss"; label += ": missed"; }
        else { cls += " owed"; label += ": to do"; }
      } else cls += " none";
      if (k === todayKey) cls += " is-today";
      var cell = el("span", cls, String(d.getDate()));
      cell.setAttribute("aria-label", label);
      cal.appendChild(cell);
    }
    s.sheet.appendChild(cal);
    s.sheet.appendChild(el("p", "rep-legend", "Full: done · Half: some of the day · Dashed: missed"));

    s.sheet.appendChild(el("div", "rep-lab", "Lately · tap one to tick it or untick it"));
    var log = el("div", "rep-log");
    var lately = repHistory(w, now - 60 * 864e5, now + 1);
    // today's times still to come are part of today
    var t1 = new Date(now); t1.setHours(24, 0, 0, 0);
    lately = lately.concat(repHistory(w, now + 1, t1.getTime())).slice(-7).reverse();
    if (!lately.length) log.appendChild(el("p", "rep-legend", "Nothing yet. Its first time is " + (function () {
      var nx = repNext(w, now); return nx ? dayName(nx.at, now).toLowerCase() + " at " + clockOf(nx.at) : "not set";
    })() + "."));
    lately.forEach(function (h) {
      var row = el("button", "rep-log-row");
      row.type = "button";
      row.appendChild(el("span", null, dayName(h.at, now) + ", " + clockOf(h.at)));
      var st;
      if (h.done) st = el("span", "ok", "Done " + clockOf(h.done) + (repKeyOf(h.done).slice(0, 10) !== h.key.slice(0, 10) ? ", " + dayName(h.done, now).toLowerCase() : ""));
      else if (h.at > now) st = el("span", "soon", "Not yet");
      else if (w.miss === "keep") st = el("span", "late", "Not done");
      else st = el("span", "late", "Missed");
      row.appendChild(st);
      row.addEventListener("click", function () {
        withScheduled(w.id, function (ws) { repTick(ws, h.key, !repDoneAt(ws, h.key)); });
        openRepHistory(w.id);
      });
      log.appendChild(row);
    });
    s.sheet.appendChild(log);

    var edit = el("button", "modal-btn rep-edit-btn", "Change it");
    edit.addEventListener("click", function () { s.shut(); openRepEditor(w); });
    s.sheet.appendChild(edit);
  }

  // The rows in the column. Returns how many are still to do today or late.
  // 1.8: with a tab (week, month, later), the rows of the others are drawn
  // put away, and counts[tab] is filled in.
  function drawRepeating(body, reps, now, tab, counts) {
    var groups = { late: [], today: [], soon: [] };
    var ended = reps.filter(function (w) { return repEnded(w, now); });
    reps.forEach(function (w) {
      if (ended.indexOf(w) >= 0) return;
      repRows(w, now).forEach(function (r) { groups[r.state].push(r); });
    });
    var todo = 0;
    [["late", "Late"], ["today", "Today"], ["soon", "Coming up"]].forEach(function (g) {
      var rows = groups[g[0]];
      if (!rows.length) return;
      rows.sort(function (a, b) { return a.at - b.at || (a.w.name < b.w.name ? -1 : 1); });
      var inTab = rows.filter(function (r) { return whenFits(r.at, tab, now); }).length;
      var head = el("div", "rep-sec" + (g[0] === "late" ? " is-late" : "") + (inTab ? "" : " when-off"));
      head.appendChild(el("span", null, g[1]));
      head.appendChild(el("span", null, String(tab ? inTab : rows.length)));
      body.appendChild(head);
      rows.forEach(function (r) {
        if (!r.done && g[0] !== "soon") todo++;
        var row = repRow(r, now);
        row.dataset.when = whenHome(r.at, now);
        if (counts) whenCount(counts, r.at, now);
        if (!whenFits(r.at, tab, now)) row.classList.add("when-off");
        body.appendChild(row);
      });
    });
    // the ones that have run their course, newest end first; still there,
    // with how it went, until somebody deletes them
    if (ended.length) {
      ended.sort(function (a, b) { return a.until < b.until ? 1 : a.until > b.until ? -1 : 0; });
      // with the next 7 days: they are about now, not later
      var off = tab && tab !== "week" && tab !== "all";
      var head = el("div", "rep-sec is-finished" + (off ? " when-off" : ""));
      head.appendChild(el("span", null, "Finished"));
      head.appendChild(el("span", null, String(ended.length)));
      body.appendChild(head);
      ended.forEach(function (w) { var row = repFinishedRow(w, now); row.dataset.when = "week"; if (off) row.classList.add("when-off"); body.appendChild(row); });
    }
    return todo;
  }

  function repFinishedRow(w, now) {
    var row = el("div", "rep-row task-row is-done is-finished");
    row.dataset.schedId = w.id;
    var mark = el("span", "task-circle rep-finished-mark", "\u2713");
    mark.setAttribute("aria-hidden", "true");
    row.appendChild(mark);
    var main = el("div", "rep-main");
    var name = el("button", "rep-name", w.name);
    name.type = "button";
    name.title = "See how it has gone";
    name.addEventListener("click", function () { openRepHistory(w.id); });
    main.appendChild(name);
    var meta = el("div", "rep-meta");
    var hist = repHistory(w, Math.max(w.since || 0, repEndAt(w) - 800 * 864e5), repEndAt(w));
    var done = hist.filter(function (h) { return h.done; }).length;
    var last = new Date(repAtOf(w.until + " 12:00"));
    // each half on its own: "Ended {1}" would otherwise swallow the whole line, the count in English
    meta.appendChild(el("span", "rep-ok", TF("Ended {1}", { 1: last.getDate() + " " + MONTHS[last.getMonth()] }) + " \u00b7 " +
      TF("{n} of {m} done", { n: done, m: hist.length })));
    meta.appendChild(el("span", "rep-chip-s", ruleLabel(w)));
    main.appendChild(meta);
    row.appendChild(main);
    return row;
  }

  // "11 of 12 left", "Until 27 Mar", or near the end "Ends Wed 16 Dec · 6 days left"
  function repEndLabel(w, now) {
    if (!w.until || isOnce(w)) return "";
    var left = repDaysLeft(w, now);
    if (w.count) return TF("{n} of {m} left", { n: left, m: w.count });
    var end = repAtOf(w.until + " 12:00");
    var days = Math.round((new Date(end).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 864e5);
    // translated here, part by part, for the same reason as "Ended" above
    if (days <= 7) return TF("Ends {1}", { 1: T(dayName(end, now)) }) + " \u00b7 " +
      (days === 0 ? T("last day") : days === 1 ? T("1 day left") : TF("{n} days left", { n: days }));
    var d = new Date(end);
    return TF("Until {1}", { 1: d.getDate() + " " + MONTHS[d.getMonth()] + (d.getFullYear() !== new Date(now).getFullYear() ? " " + d.getFullYear() : "") });
  }

  function repRow(r, now) {
    var w = r.w;
    var row = el("div", "rep-row task-row" + (r.done ? " is-done" : ""));
    row.dataset.schedId = w.id;
    row.dataset.repKey = r.key;
    var circle = el("button", "task-circle");
    circle.title = r.done ? "Not done after all" : "Done";
    circle.setAttribute("aria-label", (r.done ? "Untick " : "Tick ") + w.name + ", " + dayName(r.at, now) + " " + clockOf(r.at));
    circle.addEventListener("click", function () {
      var on = !r.done;
      withScheduled(w.id, function (ws) { repTick(ws, r.key, on); });
      // 1.8: a one-time task moved from a list ticks its notes, as it would have there
      if (isOnce(w) && w.from) cascadeNotesToTask(w.from, on);
      if (on) { rateTicked(); refTicked(r.at); try { if (navigator.vibrate) navigator.vibrate(8); } catch (e) {} }
    });
    row.appendChild(circle);

    var main = el("div", "rep-main");
    var name = el("button", "rep-name", w.name);
    name.type = "button";
    name.title = "See how it has gone";
    name.addEventListener("click", function () { openRepHistory(w.id); });
    main.appendChild(name);

    var meta = el("div", "rep-meta");
    if (r.done) meta.appendChild(el("span", "rep-ok", "Done at " + clockOf(r.done)));
    else if (r.state === "late") {
      var days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(r.at).setHours(0, 0, 0, 0)) / 864e5);
      meta.appendChild(el("span", "rep-late", "Was due " + dayName(r.at, now) + " · " + days + (days === 1 ? " day" : " days") + " late"));
    } else if (r.state === "today") {
      meta.appendChild(el("span", r.at < now ? "rep-late" : "rep-when", clockOf(r.at)));
    } else {
      meta.appendChild(el("span", "rep-when", dayName(r.at, now) + " · " + clockOf(r.at)));
    }
    meta.appendChild(el("span", "rep-chip-s", ruleLabel(w)));
    var endsSay = repEndLabel(w, now);
    if (endsSay) meta.appendChild(el("span", "rep-chip-s rep-ends-s", endsSay));
    if (w.miss === "keep" && !r.done) {
      var last = repLastDone(w);
      if (last) {
        var said = dayName(last.done, now);      // when it was ticked, not when it was due
        said = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) /.test(said) ? said.slice(4) : said.toLowerCase();
        meta.appendChild(el("span", "rep-ok", "Done " + said + " \u2713"));
      }
    }
    main.appendChild(meta);

    // 1.8: a task moved here from a list brought its pictures and notes
    if (w.from) {
      var picKey = "t:" + w.from, pics = notePics.of(picKey);
      if (pics.length) {
        var strip = el("div", "note-pics task-pics");
        pics.forEach(function (p) {
          var t = el("button", "note-pic");
          t.style.backgroundImage = 'url("' + p.url + '")';
          t.title = "Open picture";
          t.setAttribute("aria-label", "Open picture");
          t.addEventListener("click", function () { openNotePicture(picKey, p.id, function () { refreshScheduled(); }); });
          strip.appendChild(t);
        });
        main.appendChild(strip);
      }
      var its = notesForTask(w.from), open = its.filter(function (n) { return !n.done; }).length;
      if (its.length) {
        var nb = el("button", "task-notebtn rep-notebtn", open > 0 ? "\uD83D\uDCDD " + open : "\uD83D\uDCDD \u2713");
        nb.type = "button";
        nb.title = open > 0 ? open + (open === 1 ? " open note" : " open notes") + " on this task" : "all notes on this task are done";
        nb.addEventListener("click", function () { showNotesForTask(w.from); });
        meta.appendChild(nb);
      }
    }

    // the last few times, as dots: filled done, open missed
    if (w.miss === "skip") {
      var hist = repHistory(w, now - 21 * 864e5, now + 1).filter(function (h) { return h.key.slice(11) === r.key.slice(11); }).slice(-10);
      if (hist.length >= 2) {
        var dots = el("div", "rep-dots");
        dots.setAttribute("aria-hidden", "true");
        hist.forEach(function (h) { dots.appendChild(el("i", h.done ? "" : (h.key === r.key ? "now" : "x"))); });
        main.appendChild(dots);
      }
    }
    row.appendChild(main);
    return row;
  }

  // The rows change with the clock: a time passes and goes red, midnight
  // starts a new day. Drawn again then, and when the app comes back, and
  // not while somebody is typing in the column.
  (function () {
    var checked = Date.now(), day = new Date().toDateString();
    function tick() {
      if (document.hidden) return;
      var now = Date.now(), today = new Date(now).toDateString();
      var passed = repDueBetween(checked, now + 1).length > 0;
      checked = now;
      if (!passed && today === day) return;
      day = today;
      var a = document.activeElement, panel = document.querySelector(".panel.runs");
      if (panel && a && panel.contains(a) && (a.tagName === "INPUT" || a.tagName === "TEXTAREA")) return;
      refreshScheduled();
      renderToday();
    }
    setInterval(tick, 30000);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) { checked = Math.min(checked, Date.now() - 1); day = ""; tick(); } });
  })();
