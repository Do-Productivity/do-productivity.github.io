  // ── The first to-do (1.9) ─────────────────────────────────
  // Of the phones counted from 13 to 21 Dec 2026, most opened Do. once and
  // never wrote a single to-do, and those who left the tour mostly left it on
  // its first page, before the page where they write one. So, besides the
  // card an empty Personal list shows (list-panel.js, firstTaskCard):
  //  - leaving the first tour with nothing written puts the cursor in
  //    Personal's box (interactive-tour.js, afterFirst)
  //  - once, the morning after a fresh install with nothing written, the
  //    iPhone asks for one thing, if Do. may already send notifications.
  //    Never asked for here, never sent twice, taken back the moment a
  //    to-do exists.
  var FIRST_NUDGE_KEY = "dia_todo_first_nudge_v1";   // "fresh" on a first visit, then "planned", then "done"
  var FIRST_NUDGE_ID = 424201;   // below the reminders' ids (1000000 up), which are cancelled and written again
  if (FIRST_VISIT) { try { if (!localStorage.getItem(FIRST_NUDGE_KEY)) localStorage.setItem(FIRST_NUDGE_KEY, "fresh"); } catch (e) {} }

  function everWroteATask() {
    try {
      return taskLists().some(function (l) { return (loadTasks(l.storageKey) || []).length > 0; }) ||
        (typeof loadScheduled === "function" && loadScheduled().length > 0);
    } catch (e) { return true; }
  }

  function firstTaskFocus(always) {
    if (!always && everWroteATask()) return;
    try { if (typeof showToday === "function") showToday(false); } catch (e) {}
    try { setMobileTab("personal"); } catch (e) {}
    setTimeout(function () {
      var p = panelEl("personal"), box = p && p.querySelector(".add-input");
      if (!box || !box.offsetParent) return;
      try { box.focus({ preventScroll: false }); } catch (e) { box.focus(); }
      var card = p.querySelector(".first-task");
      if (card) { card.classList.remove("ft-pulse"); void card.offsetWidth; card.classList.add("ft-pulse"); }
    }, onPhone() ? 420 : 80);
  }
  window.firstTaskFocus = firstTaskFocus;

  function planFirstNudge() {
    var LN = NATIVE && plug("LocalNotifications");
    if (!LN) return;
    var state = "";
    try { state = localStorage.getItem(FIRST_NUDGE_KEY) || ""; } catch (e) {}
    if (!state || state === "done") return;
    if (everWroteATask()) {
      if (state === "planned") LN.cancel({ notifications: [{ id: FIRST_NUDGE_ID }] }).catch(function () {});
      try { localStorage.setItem(FIRST_NUDGE_KEY, "done"); } catch (e) {}
      return;
    }
    if (state !== "fresh") return;
    (LN.checkPermissions ? Promise.resolve(LN.checkPermissions()) : Promise.resolve({ display: "prompt" })).then(function (p) {
      if (!p || p.display !== "granted") return;
      var at = new Date(); at.setDate(at.getDate() + 1); at.setHours(9, 30, 0, 0);
      return LN.schedule({ notifications: [{ id: FIRST_NUDGE_ID,
        title: T("What is one thing you need to do today?"),
        body: T("Write it in Do. and it is off your mind."),
        schedule: { at: at, allowWhileIdle: true }, extra: { firstTask: true } }] })
        .then(function () { try { localStorage.setItem(FIRST_NUDGE_KEY, "planned"); } catch (e) {} });
    }).catch(function () {});
  }
  document.addEventListener("visibilitychange", function () { if (document.hidden) planFirstNudge(); });
  setTimeout(planFirstNudge, 5000);
