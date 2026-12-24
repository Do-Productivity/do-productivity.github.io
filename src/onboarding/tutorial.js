  // ── How to use Do. (1.5; step 15, Your day, in 1.6) ─────────────────────────────────
  // The steps of the walkthrough film (14, and Your day from 1.6), inside the app: a number, a
  // headline and one plain sentence over a picture of the screen. The words
  // are text, not part of the picture, so they read in the person's
  // language. The pictures are in tour/ next to index.html (01.jpg ... 16.jpg)
  // and are fetched only for the step on screen and the ones beside it.
  var TUT_STEPS = [
    ["Lists", "A card for every part of your life", "Tap the cards at the top to see them all, then tap one to open it. The arrow beside a task moves it to another list."],
    ["Add a task", "Type it the way you say it", "Write the day and time in the sentence. Do. sets the date and the reminder. From another app, highlight the words, tap Share and pick Do."],
    ["Done", "Tap the circle to tick it off", "Finished tasks move to Completed at the bottom of the list."],
    ["By voice", "Or tap the microphone", "Say the task with its day and time. Check what Do. heard, then tap Add."],
    ["Today", "Today shows just today", "What is due and your meetings, in the order they happen. Tap Today at the top."],
    ["Calendar", "Your meetings, beside your tasks", "Tap the date at the top to see the whole month and pick any day."],
    ["Notes", "Notes, beside your tasks", "For the thoughts that are not tasks yet. Link a note to the task it is about."],
    ["Scheduled tasks", "Things that repeat", "Medication every day, rent every month, the dentist every 6 months. Do. reminds you, and you tick it each time."],
    ["Search", "Find anything", "Every task and note, in every list. Tap Search at the top."],
    ["Share", "Share a list with people", "Tap Share under a list, then Share with people. Send one link; each person asks to join and you tap Let in."],
    ["Who does what", "Give a task to one person or two", "In a shared list, tap For under a task. Tap Mine to see only yours."],
    ["Notifications", "The bell tells you what changed", "Reminders that are due, tasks given to you and new tasks in shared lists. Swipe left to delete one."],
    ["Menu", "Everything else is in the Menu", "Devices and recovery is at the top: the same lists on all your devices, with no account and no sign-up."],
    ["Widgets", "See your day without opening it", "Press and hold your Home Screen or Lock Screen, tap Edit, and add Do."],
    ["Your day", "A summary each morning", "At 8 in the morning, what the day holds. At 8 in the evening, what is left, with Move to tomorrow. Change both in Menu › Your day."],
    ["Make it yours", "Your own photo on a card", "Tap the three dots on a card, then Style, colour & photo. Pick one of four looks, or use a photo: your own, or one of 16 from nature."]
  ];
  var openTutorial = (function () {
    var root = document.getElementById("tut"), track = document.getElementById("tut-track");
    if (!root || !track) return function () {};
    var back = document.getElementById("tut-back"), next = document.getElementById("tut-next");
    var count = document.getElementById("tut-count"), page = 0, built = false, lastFocus = null, ticking = false;
    function tr(s) { return typeof T === "function" ? T(s) : s; }
    function build() {
      if (built) return;
      built = true;
      TUT_STEPS.forEach(function (st, i) {
        var sec = document.createElement("section");
        sec.className = "tut-page";
        sec.setAttribute("aria-roledescription", "step");
        var tag = document.createElement("p"); tag.className = "guide-tag";
        var num = document.createElement("b"); num.className = "tut-num"; num.textContent = String(i + 1);
        var k = document.createElement("span"); k.textContent = st[0];
        tag.appendChild(num); tag.appendChild(k);
        var h = document.createElement("h3"); h.className = "guide-title";
        var ht = document.createElement("span"); ht.textContent = st[1];
        var dot = document.createElement("span"); dot.className = "dot"; dot.textContent = ".";
        h.appendChild(ht); h.appendChild(dot);
        var p = document.createElement("p"); p.className = "guide-body"; p.textContent = st[2];
        var fig = document.createElement("div"); fig.className = "tut-pic" + (i === 13 ? " wall" : "");
        var img = document.createElement("img");
        img.alt = ""; img.decoding = "async";
        img.setAttribute("data-src", "tour/" + (i < 9 ? "0" : "") + (i + 1) + ".jpg");
        fig.appendChild(img);
        sec.appendChild(tag); sec.appendChild(h); sec.appendChild(p); sec.appendChild(fig);
        track.appendChild(sec);
      });
    }
    function load(i) {
      var sec = track.children[i], img = sec && sec.querySelector("img[data-src]");
      if (img) { img.src = img.getAttribute("data-src"); img.removeAttribute("data-src"); }
    }
    function paint() {
      var n = TUT_STEPS.length;
      [page - 1, page, page + 1].forEach(function (i) { if (i >= 0 && i < n) load(i); });
      count.textContent = tr("Step") + " " + (page + 1) + " / " + n;
      back.setAttribute("aria-hidden", page === 0 ? "true" : "false");
      back.tabIndex = page === 0 ? -1 : 0;
      next.textContent = tr(page === n - 1 ? "Done" : "Next");
      Array.prototype.forEach.call(track.children, function (s, i) { s.setAttribute("aria-hidden", i === page ? "false" : "true"); });
    }
    function rtl() { return document.documentElement.dir === "rtl"; }
    function go(i, smooth) {
      page = Math.max(0, Math.min(TUT_STEPS.length - 1, i));
      var w = track.clientWidth || 1;
      track.scrollTo({ left: (rtl() ? -1 : 1) * page * w, behavior: smooth === false ? "auto" : "smooth" });
      paint();
    }
    track.addEventListener("scroll", function () {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () {
        ticking = false;
        var w = track.clientWidth || 1, at = Math.round(Math.abs(track.scrollLeft) / w);
        if (at !== page) { page = at; paint(); }
      });
    }, { passive: true });
    var after = null;   // what comes next, once, when the steps close (a first visit: the tour's welcome)
    function close() {
      var then = after; after = null;
      root.classList.remove("show");
      document.body.classList.remove("guide-open");
      document.removeEventListener("keydown", onKey, true);
      if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (e) {} }
      if (then) setTimeout(then, 0);
    }
    function onKey(e) {
      // the film, opened from the top of the steps, has the keys while it is on top (1.7)
      if (filmShown()) return;
      if (e.key === "Escape") { e.preventDefault(); close(); }
      else if (e.key === "ArrowRight") { e.preventDefault(); go(page + (rtl() ? -1 : 1)); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); go(page + (rtl() ? 1 : -1)); }
    }
    back.addEventListener("click", function () { go(page - 1); });
    next.addEventListener("click", function () { if (page >= TUT_STEPS.length - 1) close(); else go(page + 1); });
    document.getElementById("tut-close").addEventListener("click", close);
    return function open(at, then) {
      after = typeof then === "function" ? then : null;
      build();
      lastFocus = document.activeElement;
      root.classList.add("show");
      document.body.classList.add("guide-open");
      document.addEventListener("keydown", onKey, true);
      requestAnimationFrame(function () { go(at || 0, false); });
    };
  })();
  (function () {
    var row = document.getElementById("menu-tutorial");
    if (row) row.addEventListener("click", function () {
      document.getElementById("sync-modal").classList.remove("show");
      openTutorial(0);
    });
  })();
