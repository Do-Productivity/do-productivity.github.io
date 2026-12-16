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
  function refreshFanText() {
    [].forEach.call(fanRoot.querySelectorAll(".fan-card"), function (card) {
      var line = fanCountText(card._id);
      var n = panelCount(card._id);
      var peek = card.querySelector(".fc-peek");
      // written in the app's language and only when it changed, so the watcher below is not woken by it (1.5)
      var fcc = card.querySelector(".fc-count"), said = T(line);
      if (fcc.textContent !== said) fcc.textContent = said;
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

