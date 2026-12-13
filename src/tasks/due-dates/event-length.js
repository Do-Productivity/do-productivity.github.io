  // ── How long a task lasts (1.7) ──────────────────────────
  // A task with a time used to be a moment: a dot in the calendar here, and a
  // fixed 15-minute entry in Apple Calendar. That is right for "call mum" and
  // wrong for "dentist 3pm", which takes the afternoon's middle hour whatever
  // Do. says. So a time can now have a length.
  //
  // It is kept on the task as one of two fields, never both:
  //   mins    whole minutes, 1 to 1440: "1 hour" is 60
  //   allDay  true: the whole of the due date's day
  // Neither means what it always meant, a moment that Apple Calendar shows as
  // 15 minutes, so the 15-minute choice is stored as nothing at all. The due
  // time stays the start, and the reminder still rings then, all day or not.
  //
  // Older versions of Do. keep only the fields they know (normalizeTasks), so
  // they drop these quietly and see the task as it was before 1.7.
  var LEN_DEFAULT = 15;
  var LEN_MAX = 1440;
  var LEN_CHOICES = [[15, "15 min"], [30, "30 min"], [60, "1 hour"], [120, "2 hours"]];

  // The fields as they are read back from storage or from another device:
  // anything that is not a sensible length is left off rather than guessed at.
  function readLength(t, task) {
    if (!task.due || !t) return;
    if (t.allDay === true) { task.allDay = true; return; }
    var m = t.mins;
    if (typeof m === "number" && isFinite(m)) {
      m = Math.round(m);
      if (m >= 1 && m <= LEN_MAX && m !== LEN_DEFAULT) task.mins = m;
    }
  }

  // What a task's length is, as the picker holds it: { mins }, { allDay }, or
  // null for the default.
  function lengthOf(t) {
    if (!t || !t.due) return null;
    if (t.allDay) return { allDay: true };
    if (t.mins) return { mins: t.mins };
    return null;
  }

  // Gives a task a length, or takes it back to the default.
  function setTaskLength(task, v) {
    delete task.mins;
    delete task.allDay;
    if (!v || !task.due) return;
    if (v.allDay) task.allDay = true;
    else if (v.mins && v.mins !== LEN_DEFAULT) task.mins = Math.max(1, Math.min(LEN_MAX, Math.round(v.mins)));
  }

  function lenDayStart(ts) {
    var d = new Date(ts);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }

  // Where a task sits in time, for drawing it: a task with no length is still
  // a moment (start and end the same), one with a length a block, and an all
  // day one its whole day.
  function taskSpan(t) {
    if (!t || !t.due) return null;
    if (t.allDay) {
      var d0 = lenDayStart(t.due), d1 = new Date(d0);
      d1.setDate(d1.getDate() + 1);
      return { start: d0, end: d1.getTime(), allDay: true };
    }
    return { start: t.due, end: t.due + (t.mins || 0) * 60000, allDay: false };
  }

  // The short note a task carries after its due time: "until 7pm", or "all
  // day". Nothing for a task without a length, which reads as it always did.
  function lengthNote(t) {
    if (!t || !t.due) return "";
    if (t.allDay) return T("all day");
    if (!t.mins) return "";
    return TF("until {1}", { 1: lenClock(t.due + t.mins * 60000) });
  }

  // "7pm", "7:30pm", or the app language's own way of writing it.
  function lenClock(ts) {
    var d = new Date(ts);
    var h = d.getHours(), m = d.getMinutes();
    var local = l10nClock(h, m, true);
    if (local) return local;
    var h12 = h % 12 === 0 ? 12 : h % 12;
    return h12 + (m ? ":" + (m < 10 ? "0" + m : m) : "") + (h < 12 ? "am" : "pm");
  }

  function lenHHMM(ts) {
    var d = new Date(ts);
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }

  // The choice itself: a line of small buttons under a due time, "Lasts 15
  // min · 30 min · 1 hour · 2 hours · All day · End time…". It never stops
  // anything: whoever does not care types on and gets the 15 minutes they
  // always had. End time opens a clock; choosing a length moves the clock,
  // and setting the clock chooses the length, so the two never disagree.
  //
  //   startOf()   the start the length is counted from (ms), or null
  //   value       the length to begin with ({ mins } / { allDay } / null)
  //   onPick(v)   told each time the person changes it
  //   keepFocus   the add row and the calendar's new task box: the buttons
  //               leave the keyboard where it is
  function lengthPicker(startOf, value, onPick, keepFocus) {
    var cur = value || null;
    var row = el("div", "len-row");
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", "How long it lasts");
    row.appendChild(el("span", "len-label", "Lasts"));
    var chips = el("div", "len-chips");
    row.appendChild(chips);
    var endBox = el("input", "len-end");
    endBox.type = "time";
    endBox.setAttribute("aria-label", "End time");
    var endOpen = false;

    function chip(label, key) {
      var b = el("button", "len-chip", label);
      b.type = "button";
      b.setAttribute("data-len", key);
      if (keepFocus && key !== "end") b.addEventListener("mousedown", function (e) { e.preventDefault(); });
      chips.appendChild(b);
      return b;
    }
    LEN_CHOICES.forEach(function (c) {
      chip(c[1], String(c[0])).addEventListener("click", function () {
        pick(c[0] === LEN_DEFAULT ? null : { mins: c[0] });
      });
    });
    chip("All day", "day").addEventListener("click", function () {
      endOpen = false;
      pick({ allDay: true });
    });
    chip("End time…", "end").addEventListener("click", function () {
      endOpen = true;
      if (cur && cur.allDay) cur = null;
      paint();
      try { endBox.focus(); if (endBox.showPicker) endBox.showPicker(); } catch (e) {}
    });
    chips.appendChild(endBox);

    function mins() { return cur && cur.mins ? cur.mins : LEN_DEFAULT; }

    function paint() {
      var key = cur && cur.allDay ? "day" : String(mins());
      var preset = LEN_CHOICES.some(function (c) { return String(c[0]) === key; }) || key === "day";
      // A length no button names (45 minutes, 3 hours) can only have come
      // from an end time, so that is how it is shown.
      if (!preset) endOpen = true;
      [].forEach.call(chips.querySelectorAll(".len-chip"), function (b) {
        var k = b.getAttribute("data-len");
        var on = k === "end" ? (endOpen && !preset) : k === key;
        b.classList.toggle("on", on);
        b.setAttribute("aria-pressed", on ? "true" : "false");
      });
      chips.querySelector('[data-len="end"]').classList.toggle("open", endOpen);
      endBox.hidden = !endOpen;
      var s = startOf();
      if (endOpen && s) endBox.value = lenHHMM(s + mins() * 60000);
    }

    function pick(v) {
      cur = v;
      paint();
      if (onPick) onPick(cur);
    }

    // The clock read back as a length: the first time it reads so after the
    // start, which is the next day when it is earlier ("10pm until 1am").
    endBox.addEventListener("change", function () {
      var s = startOf();
      var hm = /^(\d{1,2}):(\d{2})/.exec(endBox.value || "");
      if (!s || !hm) return;
      var end = new Date(s);
      end.setHours(+hm[1], +hm[2], 0, 0);
      if (end.getTime() <= s) end.setDate(end.getDate() + 1);
      var m = Math.round((end.getTime() - s) / 60000);
      m = Math.max(1, Math.min(LEN_MAX, m));
      endOpen = true;
      pick(m === LEN_DEFAULT ? null : { mins: m });
    });

    paint();
    return {
      node: row,
      get: function () { return cur; },
      // set from outside (a typed "for an hour"): not a pick, so not reported
      set: function (v) { cur = v || null; if (!cur || cur.allDay) endOpen = false; paint(); },
      // the start moved: the length stays, so the end moves with it
      sync: paint
    };
  }
