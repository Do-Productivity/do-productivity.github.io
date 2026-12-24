  function fanCountText(id) {
    // The calendar card is the one place a count is the wrong answer.
    // "7 today" tells you the day is busy; "in 25 min · Team standup" tells you
    // what to do about it, which is the only reason to glance at a card.
    if (id === "cal") {
      var next = nextUpToday();
      if (next) return next;
    }
    // Private says whether it is shut, not what is in it (1.8)
    if (id === "private") return privateOpen ? "Open" : "Locked";
    return panelCount(id) + " " + PANEL_META[id].unit;
  }

  // The next thing with a time on it today, phrased the way a person would
  // say it. Returns null when there is nothing left, so the card falls back
  // to its count rather than inventing reassurance.
  function nextUpToday() {
    var now = Date.now();
    var dayStart = startOfDay(now);
    var dayEnd = startOfDay(now, 1);
    var soonest = null;

    taskLists().forEach(function (l) {
      loadTasks(l.storageKey).forEach(function (t) {
        if (t.done || t.deleted || !t.due) return;
        if (t.due < now || t.due >= dayEnd) return;
        if (!soonest || t.due < soonest.at) soonest = { at: t.due, text: t.text };
      });
    });
    msEventsFor(dayStart).forEach(function (ev) {
      if (ev.allDay) return;
      // A meeting already running is more useful than the one after it.
      var at = (ev.start <= now && ev.end > now) ? now : ev.start;
      if (ev.end <= now || ev.start >= dayEnd) return;
      if (!soonest || at < soonest.at) {
        soonest = { at: at, text: ev.subject, running: ev.start <= now };
      }
    });
    if (!soonest) return null;

    if (soonest.running) return "now \u00b7 " + soonest.text;
    var mins = Math.round((soonest.at - now) / 60000);
    var when = mins < 1 ? "now"
      : mins < 60 ? "in " + mins + " min"
      : mins < 120 ? "in an hour"
      : "in " + Math.round(mins / 60) + " hours";
    return when + " \u00b7 " + soonest.text;
  }

  // The first thing waiting in a list, for the card that is open under the
  // finger. The calendar already says what is next in its count.
  function firstIn(id) {
    var l = taskLists().filter(function (x) { return x.id === id; })[0];
    if (!l) return "";
    var t = loadTasks(l.storageKey).filter(function (x) { return !x.done && !x.deleted; })[0];
    return t ? t.text : "";
  }

  // What each card says. The count line is for the card that is face up;
  // the small number in the corner is for when the deck is spread and only
  // the top of each card can be seen.
  // Tasks past their time in a list (1.9). One with a length is late once
  // it is over, as the list itself says.
  function lateIn(id) {
    var l = taskLists().filter(function (x) { return x.id === id; })[0];
    if (!l) return 0;
    var now = Date.now(), n = 0;
    loadTasks(l.storageKey).forEach(function (t) {
      if (t.done || t.deleted || !t.due) return;
      var at = (t.mins || t.allDay) ? taskSpan(t).end : t.due;
      if (at < now) n++;
    });
    return n;
  }
  // when the next thing today is, short: "3pm", "now"
  function nextTimeToday() {
    var now = Date.now(), end = startOfDay(now, 1), at = null, running = false;
    taskLists().forEach(function (l) {
      loadTasks(l.storageKey).forEach(function (t) {
        if (t.done || t.deleted || !t.due || t.due < now || t.due >= end) return;
        if (at === null || t.due < at) at = t.due;
      });
    });
    msEventsFor(startOfDay(now)).forEach(function (ev) {
      if (ev.allDay || ev.end <= now || ev.start >= end) return;
      if (ev.start <= now) running = true;
      else if (at === null || ev.start < at) at = ev.start;
    });
    if (running) return T("now");
    if (at === null) return "";
    var d = new Date(at), h = d.getHours(), m = d.getMinutes();
    var local = l10nClock(h, m, true);
    if (local) return local;
    return (h % 12 === 0 ? 12 : h % 12) + (m ? ":" + (m < 10 ? "0" + m : m) : "") + (h < 12 ? "am" : "pm");
  }
  function sideMark(card, text, kind) {
    var back = card.querySelector(".fc-back");
    if (!back) return;
    var marks = back.querySelectorAll(".fc-mark");
    if (!text) {
      if (marks.length) { [].forEach.call(marks, function (m) { m.remove(); }); card.classList.remove("has-mark"); }
      return;
    }
    if (marks.length !== 2) {
      [].forEach.call(marks, function (m) { m.remove(); });
      for (var i = 0; i < 2; i++) back.appendChild(el("i", "fc-mark" + (i ? " fc-mark2" : "")));
      marks = back.querySelectorAll(".fc-mark");
    }
    [].forEach.call(marks, function (m) {
      if (m.textContent !== text) m.textContent = text;
      m.classList.toggle("late", kind === "late");
    });
    card.classList.add("has-mark");
  }
  function columnLate(id, n) {
    var p = panelEl(id), title = p && p.querySelector(".panel-header .panel-title");
    if (!title) return;
    var chip = title.querySelector(".panel-late");
    var said = n ? TF("{n} late", { n: n }) : "";
    if (!said) { if (chip) chip.remove(); return; }
    if (!chip) { chip = el("span", "panel-late"); title.appendChild(chip); }
    if (chip.textContent !== said) chip.textContent = said;
  }

  function refreshFanText() {
    PANEL_IDS.forEach(function (id) { if (panelMoves[id]) columnLate(id, lateIn(id)); });
    [].forEach.call(fanRoot.querySelectorAll(".fan-card"), function (card) {
      if (card._id === "cal") sideMark(card, nextTimeToday(), "time");
      else if (panelMoves[card._id]) { var late = lateIn(card._id); sideMark(card, late ? String(late) : "", "late"); }
      var line = fanCountText(card._id);
      var n = panelCount(card._id);
      var peek = card.querySelector(".fc-peek");
      // written in the app's language and only when it changed, so the watcher below is not woken by it (1.5)
      var fcc = card.querySelector(".fc-count"), said = T(line);
      // 1.9 (Ahmed chose "B", 21 Dec 2026): a list's count is a big number,
      // with what it counts beside it; the calendar's line stays words
      var big = line === n + " " + PANEL_META[card._id].unit;
      if (fcc.getAttribute("data-said") !== said + (big ? "|b" : "")) {
        fcc.setAttribute("data-said", said + (big ? "|b" : ""));
        fcc.textContent = "";
        var m = big && /\d+/.exec(said);
        if (m) {
          var before = said.slice(0, m.index).trim(), after = said.slice(m.index + m[0].length).trim();
          if (before) fcc.appendChild(el("span", "fc-unit", before));
          fcc.appendChild(el("span", "fc-num", m[0]));
          if (after) fcc.appendChild(el("span", "fc-unit", after));
          fcc.classList.add("big");
        } else {
          fcc.textContent = said;
          fcc.classList.remove("big");
        }
      }
      peek.textContent = n;
      peek.style.display = n ? "" : "none";
      card.setAttribute("aria-label", PANEL_META[card._id].title + ", " + line);
    });
  }

  function renderFan(activeId) {
    var sig = PANEL_IDS.join(",") + "/" + pinsSignature();   // a pin alone redraws too
    var first = fanBuilt === "";
    if (sig !== fanBuilt) { deck.build(); fanBuilt = sig; }
    refreshFanText();
    deck.show(activeId);
    // Only once the cards have been dealt and have settled is there
    // anything to demonstrate.
    if (first) {
      setTimeout(function () {
        playFanHint(localStorage.getItem(MTAB_KEY) || PANEL_IDS[0]);
        setTimeout(playMenuHint, 700);       // 1.9: the card's three dots, on a later visit
      }, 1050);
    }
  }

  // Adding or checking something changes a count; mirror it onto the fan
  // without having to find every place that can do so.
  (function () {
    var pending = null;
    new MutationObserver(function () {
      if (pending) return;
      pending = requestAnimationFrame(function () {
        pending = null;
        refreshFanText();
      });
    }).observe(panelsRoot, { childList: true, subtree: true, characterData: true });
  })();

  document.getElementById("fan-more").addEventListener("click", openCardPicker);

  PANEL_IDS.forEach(function (id) {
    var panel = panelEl(id);
    if (!panel) return;
    var header = panel.querySelector(".panel-header");
    if (!header) return;
    header.addEventListener("click", function () {
      // only acts as an accordion on phones; harmless elsewhere
      if (!window.matchMedia("(max-width: 600px)").matches) return;
      if (panel.classList.contains("expanded")) {
        openCardPicker();        // already open — show them all to choose from
        return;
      }
      setMobileTab(id);
      panel.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    var tab = document.getElementById("tab-" + id);
    if (tab) tab.addEventListener("click", function () { setMobileTab(id); });
  });

  setMobileTab(localStorage.getItem(MTAB_KEY) || "personal");

