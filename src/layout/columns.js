  var panelReloaders = [];
  var whenTabsOf = {};         // 1.8: by list (and "runs"): { get, set } its Next 7 days | This month | Later tab
  var panelAdders = {};        // by list: puts a task in it as if typed into its add box (tasks by voice, 1.3)
  var panelSyncers = [];
  var panelsRoot = document.getElementById("panels");
  taskLists().forEach(function (config) {
    panelsRoot.appendChild(createPanel(config));
  });
  panelsRoot.appendChild(createNotesPanel());
  // Private (1.8): only where Face ID or the passcode can open it
  if (privateShown()) panelsRoot.appendChild(createPrivatePanel());
  // The column only exists once there is something to put in it: an empty
  // fourth panel is a column of nothing on a screen where width is scarce.
  // Always present: it is where a scheduled task is made, so hiding it until
  // one exists would leave nowhere to make the first.
  panelsRoot.appendChild(createScheduledPanel());
  panelsRoot.appendChild(createCalendarPanel());

  // Phone layout: all three cards stay on screen; tapping one opens it and
  // shrinks the others to a title + count. Keeps the whole picture visible
  // instead of hiding two thirds of it behind tabs.
  var MTAB_KEY = "dia_todo_mtab_v1";
  var PANEL_IDS = [];
  var PANEL_META = {};

  // ── Pinned lists (1.8) ───────────────────────────────────
  // A card is pinned or it is not, and a pinned card stays in the place it
  // was dragged to: other cards being moved, and lists made or removed
  // later, go round it (Ahmed, 17 Dec 2026 — before that a pin sent a card
  // to the top or the bottom). It wears a burgundy bookmark. A place is
  // kept as how far it is from the top and from the bottom, and counted
  // from the nearer end, so the first card stays first and the last stays
  // last when the number of cards changes. Kept on this device, like the
  // cards style. Set in the Arrange screen (arrange-cards.js).
  var PINS_KEY = "dia_todo_pins_v1";
  function loadPins() {
    function ids(a) { return Array.isArray(a) ? a.filter(function (s) { return typeof s === "string"; }) : []; }
    var out = { at: {}, top: [], bottom: [] };
    try {
      var v = JSON.parse(localStorage.getItem(PINS_KEY) || "{}") || {};
      if (v.at && typeof v.at === "object") {
        Object.keys(v.at).forEach(function (id) {
          var a = v.at[id];
          if (Array.isArray(a) && a[0] >= 0 && a[1] >= 0) out.at[id] = [Math.floor(a[0]), Math.floor(a[1])];
        });
      } else {
        // pins from before 17 Dec: to the top or the bottom
        out.top = ids(v.top); out.bottom = ids(v.bottom);
      }
    } catch (e) {}
    return out;
  }
  function pinOf(id) {
    var p = loadPins();
    return p.at[id] || p.top.indexOf(id) >= 0 || p.bottom.indexOf(id) >= 0 ? "pin" : "";
  }
  function pinsSignature() { var p = loadPins(); return JSON.stringify(p.at) + "|" + p.top.join(",") + "|" + p.bottom.join(","); }
  // Where each pinned card is, for keeping: [from the top, from the bottom].
  function pinPlaces(ids, pinned) {
    var at = {}, n = ids.length;
    ids.forEach(function (id, i) { if (pinned.indexOf(id) >= 0) at[id] = [i, n - 1 - i]; });
    return at;
  }
  // The cards in order, with every pinned one put back in its place and
  // the others going round them in the order they came.
  function holdPins(order, at) {
    var n = order.length, slots = new Array(n), want = [];
    order.forEach(function (id) {
      var a = at[id];
      if (a) want.push({ id: id, i: Math.max(0, Math.min(n - 1, a[1] < a[0] ? n - 1 - a[1] : a[0])) });
    });
    want.sort(function (p, q) { return p.i - q.i; });
    want.forEach(function (w) {
      var i = w.i;
      while (i < n && slots[i]) i++;
      if (i >= n) { i = w.i; while (i >= 0 && slots[i]) i--; }
      if (i >= 0) slots[i] = w.id;
    });
    var rest = order.filter(function (id) { return slots.indexOf(id) < 0; }), k = 0;
    for (var i = 0; i < n; i++) if (!slots[i]) slots[i] = rest[k++];
    return slots;
  }
  // The order the cards were arranged in (1.8), by holding one and dragging.
  // Lists made later are slotted in where they would have come anyway.
  var ORDER_KEY = "dia_todo_order_v1";
  function loadOrder() {
    try {
      var v = JSON.parse(localStorage.getItem(ORDER_KEY) || "[]");
      return Array.isArray(v) ? v.filter(function (s) { return typeof s === "string"; }) : [];
    } catch (e) { return []; }
  }
  // Kept the moment it changes; the deck and the columns are only dealt
  // again when the Arrange screen closes, so a drag never waits on them.
  function storeArrangement(ids, pinned) {
    try {
      localStorage.setItem(ORDER_KEY, JSON.stringify(ids));
      localStorage.setItem(PINS_KEY, JSON.stringify({ at: pinPlaces(ids, pinned) }));
    } catch (e) {}
  }
  function applyArrangement() {
    var cur = localStorage.getItem(MTAB_KEY) || PANEL_IDS[0];
    rebuildPanelIndex();
    setMobileTab(cur);                 // the deck is dealt again in the new order
  }

  // The columns follow the same order. Panels are only moved when they are
  // out of order: moving one loses its scroll and anything focused in it.
  function orderPanels() {
    if (!panelsRoot) return;
    var now = [].filter.call(panelsRoot.children, function (n) { return n.classList && n.classList.contains("panel"); });
    var want = PANEL_IDS.map(panelEl).filter(Boolean);
    if (now.length === want.length && now.every(function (n, i) { return n === want[i]; })) return;
    want.forEach(function (p) { panelsRoot.appendChild(p); });
  }

  // Notes always ride last, after however many task lists exist.
  function rebuildPanelIndex() {
    PANEL_IDS = [];
    PANEL_META = {};
    taskLists().forEach(function (l) {
      PANEL_IDS.push(l.id);
      PANEL_META[l.id] = {
        title: l.title,
        sub: (l.subtitle || "").toUpperCase(),
        unit: "to do",
        tint: l.tint || "amber",
        custom: !!l.custom,
        themed: !!l.themed
      };
    });
    PANEL_IDS.push("notes");
    PANEL_META.notes = {
      title: builtinName("notes").title, sub: builtinName("notes").sub.toUpperCase(), unit: "open",
      tint: tintFor("notes", "green"),
      themed: !!tintFor("notes", null)
    };
    if (privateShown()) {
      PANEL_IDS.push("private");
      PANEL_META["private"] = {
        title: builtinName("private").title, sub: builtinName("private").sub.toUpperCase(), unit: "inside",
        tint: tintFor("private", "violet"), themed: true
      };
    }
    PANEL_IDS.push("runs");
    PANEL_META.runs = {
      title: builtinName("runs").title, sub: builtinName("runs").sub.toUpperCase(), unit: "to do",
      tint: tintFor("runs", "amber"),
      themed: !!tintFor("runs", null)
    };
    // Last card in the fan: it is the one you go to to look, not to write.
    PANEL_IDS.push("cal");
    PANEL_META.cal = {
      title: builtinName("cal").title, sub: builtinName("cal").sub.toUpperCase(), unit: "today",
      tint: tintFor("cal", "teal"),
      themed: !!tintFor("cal", null)
    };
    // the order they were arranged in, new lists where they would have come
    var saved = loadOrder().filter(function (id) { return PANEL_META[id]; });
    if (saved.length) {
      var def = PANEL_IDS, out = saved.slice();
      def.forEach(function (id, i) {
        if (out.indexOf(id) !== -1) return;
        var at = 0;
        for (var j = i - 1; j >= 0; j--) { var k = out.indexOf(def[j]); if (k !== -1) { at = k + 1; break; } }
        out.splice(at, 0, id);
      });
      PANEL_IDS = out;
    }
    // pinned cards back in their places
    var pins = loadPins();
    if (pins.top.length || pins.bottom.length) {
      // pins from before 17 Dec went to the ends: they are pinned there now
      var tops = pins.top.filter(function (id) { return PANEL_META[id]; });
      var bots = pins.bottom.filter(function (id) { return PANEL_META[id]; });
      PANEL_IDS = tops.concat(PANEL_IDS.filter(function (id) {
        return tops.indexOf(id) === -1 && bots.indexOf(id) === -1;
      }), bots);
      storeArrangement(PANEL_IDS, tops.concat(bots));
    } else {
      PANEL_IDS = holdPins(PANEL_IDS, pins.at);
    }
    orderPanels();
  }
  rebuildPanelIndex();

  // The column floor is chosen from the width actually available and the
  // number of columns, so a panel arriving never pushes the row off screen.
  function fitPanelTracks() {
    // the visible ones: the Scheduled column can be put away, and the three
    // that remain should take its width rather than leave a gap
    var seen = [].filter.call(panelsRoot.querySelectorAll(".panel"), function (p) {
      return getComputedStyle(p).display !== "none";
    });
    var n = seen.length;
    // where the lists are tiles two across, an odd one out takes the row
    [].forEach.call(panelsRoot.querySelectorAll(".panel.span-all"), function (p) { p.classList.remove("span-all"); });
    if (n % 2) seen[n - 1].classList.add("span-all");
    panelsRoot.style.setProperty("--tile-rows", String(Math.max(1, Math.floor(n / 2))));
    if (!n) return;
    var w = panelsRoot.clientWidth;
    if (!w) return;
    // The gap is read, not assumed. It was hard-coded at 12 while the
    // stylesheet said 28, which four columns had enough slack to absorb and
    // five did not: the tracks were sized for 1194px of room and asked for
    // 1257, so the last column hung off the right edge.
    // Many lists in one window make columns too narrow for the desktop's
    // type: at six lists a 34px title and 34px of padding left 140px for
    // the words, and "Updates" broke as "Updat / es". So the columns step
    // down, "narrow" then "tight", with a smaller title, less padding and a
    // smaller gap (the stylesheet has the same numbers, on wide screens).
    panelsRoot.classList.remove("narrow", "tight");
    var cs = getComputedStyle(panelsRoot);
    var gap = parseFloat(cs.columnGap || cs.gap || "") || 12;
    var fit = function (g) { return Math.floor((w - (n - 1) * g) / n); };
    var ideal = fit(gap);
    // 320, not 300, since 1.8: the 13-inch iPads held sideways (307px
    // columns) put "Scheduled tasks." on two lines at the full-size title
    if (n > 1 && ideal < 320) {
      panelsRoot.classList.add("narrow");
      gap = Math.min(gap, 20); ideal = fit(gap);
      // 280, not 240, since 1.8: at 277px (an iPad Pro 11 held sideways)
      // the narrow step's 27px title pushed "Scheduled tasks." onto two lines
      if (ideal < 280) {
        panelsRoot.classList.remove("narrow");
        panelsRoot.classList.add("tight");
        gap = Math.min(gap, 14); ideal = fit(gap);
      }
    }
    // The 240px cap keeps columns from sprawling when there are several.
    // With one panel filling the screen on purpose it would do the
    // opposite — pin the calendar to 240px in the corner of a 1250px
    // window — so the cap does not apply to a solo panel.
    if (n === 1) {
      panelsRoot.style.setProperty("--track-min", Math.max(132, ideal) + "px");
      return;
    }
    // On a wide screen a column under 185px cannot hold a word like
    // "confirmation" beside its tick circle, so below that the row keeps
    // 185px columns and scrolls sideways. Unfolded phones keep their own
    // floor: there every column must stay on the one screen.
    var floor = (panelsRoot.classList.contains("tight") &&
                 window.matchMedia("(min-width: 1201px) and (min-height: 520px)").matches) ? 185 : 132;
    panelsRoot.style.setProperty("--track-min",
      Math.max(floor, Math.min(240, ideal)) + "px");
  }
  fitPanelTracks();
  window.addEventListener("resize", fitPanelTracks);
  // 1.8: a column that arrives later (Private, on iPad) counts too; it was
  // left out, so five columns were sized as three or four and the add box
  // beside the microphone shrank to two letters
  if (window.MutationObserver) {
    var refit = null;
    new MutationObserver(function () {
      if (refit) return;
      refit = requestAnimationFrame(function () { refit = null; fitPanelTracks(); });
    }).observe(panelsRoot, { childList: true });
    // 1.8: a column that is already there but shown or hidden later (the
    // page's own classes arrive after the first fit) counts too. On an iPad
    // Pro 11 held sideways the first fit saw three of the four columns, so
    // the four kept the large titles and the add box read "What needs d".
    // Only a change in how many columns show, or in the room they share,
    // refits; the classes fitPanelTracks sets itself do not start it again.
    var lastFit = "";
    var fitSig = function () {
      return panelsRoot.clientWidth + ":" + [].filter.call(panelsRoot.children, function (p) {
        return p.classList.contains("panel") && getComputedStyle(p).display !== "none";
      }).length;
    };
    var refitIfChanged = function () {
      if (refit) return;
      refit = requestAnimationFrame(function () {
        refit = null;
        var s = fitSig();
        if (s !== lastFit) { lastFit = s; fitPanelTracks(); }
      });
    };
    lastFit = fitSig();
    var shown = new MutationObserver(refitIfChanged);
    shown.observe(panelsRoot, { attributes: true, subtree: true, attributeFilter: ["class", "style"] });
    shown.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    shown.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  }
  // a list added or removed changes which tile is the odd one out
  if (window.MutationObserver) new MutationObserver(function () { applyListVisibility(); }).observe(panelsRoot, { childList: true });

  function panelEl(id) {
    return panelsRoot.querySelector(".panel." + id);
  }

  // ── The Scheduled column is optional ─────────────────────
  // Four columns in a 900px window are 202px each and every task breaks over
  // four lines. Stacking them two by two fixed the width and ruined the
  // layout, so the width comes from here instead: put Scheduled away and the
  // other three get about 70px each. Only above 720px — on a phone one card
  // is open at a time anyway, and hiding it would just make it unreachable.
  var RUNS_KEY = "dia_todo_showruns_v1";

  function runsShown() {
    var saved = localStorage.getItem(RUNS_KEY);
    if (saved === null) return window.innerWidth > 980;   // narrow: away by default
    return saved === "1";
  }

  // ── The Calendar column is optional too ──────────────────
  // Five columns on an unfolded phone is 215px each, which is enough but
  // not generous. This is how you ask for four. Phones never hide it: there
  // it is one card in the fan and nothing is competing for width.
  var CAL_SHOW_KEY = "dia_todo_showcal_v1";

  // Pressing Calendar opens the calendar, by itself, filling the screen.
  // As a sixth column it was 215px of hour grid, which is enough to see
  // that a day is busy and not enough to read it. A calendar wants width
  // more than it wants company, and the lists are one press away.
  function calSolo() { return localStorage.getItem(CAL_SHOW_KEY) === "solo"; }

  // On a phone the calendar is a card, not a column: Calendar goes to it,
  // and pressed again goes back to the list you came from. Today is shut
  // on the way, so the two never stand on top of each other.
  var calFromTab = null;
  function onPhone() { return window.matchMedia("(max-width: 600px)").matches; }
  function phoneTab() {
    var m = /\bshow-([\w-]+)/.exec(panelsRoot.className);
    return m ? m[1] : null;
  }
  function paintCalBtn() {
    var btn = document.getElementById("cal-btn");
    if (!btn) return;
    var on = onPhone() ? (phoneTab() === "cal" && !todayOpen) : calSolo();
    btn.classList.toggle("on", on);
    btn.classList.toggle("off", !on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    btn.title = on ? "Back to the lists" : (onPhone() ? "Open the Calendar" : "Open the calendar on its own");
  }
  function applyCalVisibility() {
    var solo = calSolo();
    document.body.classList.toggle("cal-solo", solo);
    document.body.classList.toggle("hide-cal", !solo);
    paintCalBtn();
    fitPanelTracks();
  }

  (function () {
    var btn = document.getElementById("cal-btn");
    if (btn) {
      btn.addEventListener("click", function () {
        if (onPhone()) {
          if (PANEL_IDS.indexOf("cal") === -1) return;
          if (phoneTab() === "cal" && !todayOpen) {
            setMobileTab(calFromTab && calFromTab !== "cal" ? calFromTab : PANEL_IDS[0]);
          } else {
            if (phoneTab() !== "cal") calFromTab = phoneTab();
            if (todayOpen) showToday(false);
            setMobileTab("cal");
          }
          paintCalBtn();
          return;
        }
        localStorage.setItem(CAL_SHOW_KEY, calSolo() ? "0" : "solo");
        applyCalVisibility();
      });
    }
    applyCalVisibility();
    window.addEventListener("resize", paintCalBtn);
  })();

  function applyRunsVisibility() {
    var on = runsShown();
    document.body.classList.toggle("hide-runs", !on);
    var btn = document.getElementById("runs-btn");
    if (btn) {
      btn.classList.toggle("on", on);
      btn.classList.toggle("off", !on);
      btn.title = on ? "Hide the Scheduled tasks column"
                     : "Show the Scheduled tasks column";
    }
    fitPanelTracks();
  }

  (function () {
    var btn = document.getElementById("runs-btn");
    if (btn) {
      btn.addEventListener("click", function () {
        localStorage.setItem(RUNS_KEY, runsShown() ? "0" : "1");
        applyRunsVisibility();
      });
    }
    applyRunsVisibility();
    // a window dragged wider than 980 with no saved preference should show it
    window.addEventListener("resize", function () {
      if (localStorage.getItem(RUNS_KEY) === null) applyRunsVisibility();
    });
  })();

  // ── Which lists show as columns ──────────────────────────
  // Six lists in a laptop window are six narrow columns. Any of them can be
  // put away with the Lists button: it stays in Search, Today and the
  // Calendar and keeps its reminders; only its column goes. Kept per
  // device, because a laptop and a phone are different screens. A new
  // list shows, and one list always stays.
  var HIDDEN_LISTS_KEY = "dia_todo_hiddenlists_v1";
  function hiddenLists() {
    try { var v = JSON.parse(localStorage.getItem(HIDDEN_LISTS_KEY) || "[]"); return v.slice ? v : []; }
    catch (e) { return []; }
  }
  function setHiddenLists(v) {
    try { localStorage.setItem(HIDDEN_LISTS_KEY, JSON.stringify(v)); } catch (e) {}
  }
  function hideableLists() {
    var out = taskLists().map(function (l) { return { id: l.id, title: l.title }; });
    out.push({ id: "notes", title: builtinName("notes").title });
    if (privateShown()) out.push({ id: "private", title: builtinName("private").title });
    return out;
  }
  function listHidden(id) {
    var ids = hideableLists().map(function (l) { return l.id; });
    var hidden = hiddenLists();
    if (ids.every(function (x) { return hidden.indexOf(x) !== -1; })) return false;
    return hidden.indexOf(id) !== -1;
  }
  function showList(id) {
    if (hiddenLists().indexOf(id) === -1) return;
    setHiddenLists(hiddenLists().filter(function (x) { return x !== id; }));
    applyListVisibility();
  }
  function applyListVisibility() {
    var lists = hideableLists(), n = 0;
    lists.forEach(function (l) {
      var off = listHidden(l.id);
      if (off) n++;
      var pn = panelEl(l.id);
      if (pn) pn.classList.toggle("list-hidden", off);
    });
    var btn = document.getElementById("lists-btn");
    if (btn) {
      btn.classList.toggle("on", n > 0);
      btn.textContent = n ? "Lists \u00b7 " + n + " hidden" : "Lists";
      btn.appendChild(el("span", "lists-n", n ? String(n) : ""));
      btn.setAttribute("aria-label", n ? "Lists, " + n + " hidden" : "Lists");
      btn.title = n ? n + (n === 1 ? " list is" : " lists are") + " hidden. Choose which lists show as columns"
                    : "Choose which lists show as columns";
    }
    fitPanelTracks();
  }

  (function () {
    var btn = document.getElementById("lists-btn");
    if (!btn) return;
    var pop = null;
    function close() {
      if (!pop) return;
      pop.remove(); pop = null;
      btn.setAttribute("aria-expanded", "false");
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", onKey, true);
    }
    function outside(e) { if (pop && !pop.contains(e.target) && !btn.contains(e.target)) close(); }
    function onKey(e) { if (e.key === "Escape") { close(); btn.focus(); } }
    function row(label, colour, checked, locked, onChange) {
      var r = el("label", "lists-pop-row" + (locked ? " locked" : ""));
      var box = el("input");
      box.type = "checkbox";
      box.checked = checked;
      box.disabled = !!locked;
      if (locked) r.title = "One list always stays on screen";
      box.addEventListener("change", function () { onChange(box.checked); });
      r.appendChild(box);
      if (colour) { var d = el("span", "lists-pop-dot"); d.style.background = colour; r.appendChild(d); }
      r.appendChild(el("span", null, label));
      return r;
    }
    function paint() {
      pop.textContent = "";
      pop.appendChild(el("div", "lists-pop-head", "Show as columns"));
      var lists = hideableLists();
      var shown = lists.filter(function (l) { return !listHidden(l.id); }).length;
      lists.forEach(function (l) {
        var on = !listHidden(l.id);
        var meta = PANEL_META[l.id] || {};
        var colour = "";
        try { colour = tint(meta.tint || "amber").solid; } catch (e) {}
        pop.appendChild(row(l.title, colour, on, on && shown === 1, function (want) {
          var h = hiddenLists().filter(function (x) { return x !== l.id; });
          if (!want) h.push(l.id);
          setHiddenLists(h);
          applyListVisibility();
          paint();
        }));
      });
      pop.appendChild(el("div", "lists-pop-sep"));
      pop.appendChild(row("Scheduled tasks", "", runsShown(), false, function (want) {
        localStorage.setItem(RUNS_KEY, want ? "1" : "0");
        applyRunsVisibility();
        paint();
      }));
      pop.appendChild(el("p", "lists-pop-note", "A hidden list stays in Search, Today and the Calendar, and keeps its reminders. Only its column goes, on this device."));
    }
    btn.addEventListener("click", function () {
      if (pop) { close(); return; }
      pop = el("div", "lists-pop");
      pop.setAttribute("role", "dialog");
      pop.setAttribute("aria-label", "Which lists show as columns");
      document.body.appendChild(pop);
      paint();
      var r = btn.getBoundingClientRect();
      var left = Math.max(12, Math.min(window.innerWidth - pop.offsetWidth - 12, r.left));
      var top = r.bottom + 8;
      if (top + pop.offsetHeight > window.innerHeight - 12) top = Math.max(12, r.top - pop.offsetHeight - 8);
      if (left + pop.offsetWidth > r.left && r.left > window.innerWidth - 120) left = Math.max(12, r.left - pop.offsetWidth - 10);
      pop.style.left = (left + window.scrollX) + "px";
      pop.style.top = (top + window.scrollY) + "px";
      btn.setAttribute("aria-expanded", "true");
      document.addEventListener("pointerdown", outside, true);
      document.addEventListener("keydown", onKey, true);
      var first = pop.querySelector("input:not([disabled])");
      if (first) first.focus();
    });
    applyListVisibility();
  })();

  function setMobileTab(id) {
    if (PANEL_IDS.indexOf(id) === -1) id = "personal";
    cancelFanHint();              // a pending nudge would fight the new card
    untuckFan();                  // a different list starts at its own top
    // The cards STAY on arrival, however long the list is. Tucking them
    // automatically was tried and it was wrong: the fan is what the app
    // looks like and it is how you change list, so a list that opens with
    // no cards reads as the app having lost them. The fan goes away when
    // the reader pushes the list up and asks for the room, and not before.
    panelsRoot.className = "panels show-" + id;
    PANEL_IDS.forEach(function (t) {
      var el2 = panelEl(t);
      if (el2) {
        el2.classList.toggle("expanded", t === id);
        el2.classList.toggle("collapsed", t !== id);
      }
      var tab = document.getElementById("tab-" + t);
      if (tab) tab.classList.toggle("active", t === id);
    });
    localStorage.setItem(MTAB_KEY, id);
    if (typeof paintCalBtn === "function") paintCalBtn();
    renderFan(id);
  }

