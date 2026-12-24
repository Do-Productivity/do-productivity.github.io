  // ── A card's own menu (1.9) ──────────────────────────────
  // Tap the three dots in a card's corner and a short menu opens under it:
  // pin it where it is, arrange the cards,
  // rename it, its colour and photo, a new list (Ahmed, 20 Dec 2026).
  // Refer a friend stays where it was, under the spread cards, and not in
  // this menu (Ahmed, 20 Dec 2026: "lets make refer a friend out of this
  // menu and keep it as it was"). The dots are the only way in: holding a
  // card did it too until Ahmed tried it on his Duo, where it froze the
  // cards (21 Dec 2026: "please remove the long press and just keep the 3
  // dots for the cards menu").
  var cardMenuOpen = null;
  var OPENS_KEY = "dia_todo_holds_v1";       // the old name: menus opened so far

  function cardMenuOpens() { try { return +localStorage.getItem(OPENS_KEY) || 0; } catch (e) { return 0; } }
  function countCardMenu() { try { localStorage.setItem(OPENS_KEY, String(cardMenuOpens() + 1)); } catch (e) {} }

  // Pinned where it is now: the order stays, this card keeps its place.
  function pinCardHere(id, on) {
    var pinned = PANEL_IDS.filter(function (x) { return x !== id && pinOf(x); });
    if (on) pinned.push(id);
    storeArrangement(PANEL_IDS.slice(), pinned);
    applyArrangement();
  }

  function closeCardMenu(now) {
    var m = cardMenuOpen;
    if (!m) return;
    cardMenuOpen = null;
    document.body.classList.remove("cm-on");
    document.removeEventListener("keydown", m.esc);
    m.ov.classList.remove("show");
    m.menu.classList.remove("show");
    if (now) { m.ov.remove(); m.menu.remove(); }
    else setTimeout(function () { m.ov.remove(); m.menu.remove(); }, 180);
  }

  // A short note at the foot of the screen, with a way back.
  function cardNote(text, undo) {
    var old = document.querySelector(".cm-note");
    if (old) old.remove();
    var n = document.createElement("div");
    n.className = "cm-note";
    n.setAttribute("role", "status");
    var s = document.createElement("span");
    s.textContent = text;
    n.appendChild(s);
    if (undo) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "cm-undo";
      b.textContent = T("Undo");
      b.addEventListener("click", function () { n.remove(); undo(); });
      n.appendChild(b);
    }
    document.body.appendChild(n);
    void n.offsetWidth;
    n.classList.add("show");
    setTimeout(function () { n.classList.remove("show"); setTimeout(function () { n.remove(); }, 250); }, 4200);
  }

  // What "add" means for a card (1.9): a task to a list, a note to Notes,
  // something on a day and hour to the calendar, a scheduled task. Private,
  // while it is locked, has nothing to add to.
  function addHere(id) {
    function focusIn(sel) {
      setMobileTab(id);
      setTimeout(function () {
        var p = panelEl(id), box = p && p.querySelector(sel);
        if (!box || !box.offsetParent) return;
        try { box.focus({ preventScroll: false }); } catch (e) { box.focus(); }
        if (box.scrollIntoView) box.scrollIntoView({ block: "nearest" });
      }, onPhone() ? 380 : 60);
    }
    if (id === "cal") {
      if (typeof window.calAddAt !== "function") return null;
      return { label: T("Add to the calendar"), go: function () {
        setMobileTab("cal");
        var next = new Date(); next.setMinutes(0, 0, 0); next.setHours(next.getHours() + 1);
        setTimeout(function () { window.calAddAt(next.getTime()); }, onPhone() ? 380 : 60);
      } };
    }
    if (id === "runs") {
      if (typeof openRepEditor !== "function") return null;
      return { label: T("Add a scheduled task"), go: function () { setMobileTab("runs"); openRepEditor(null, "", {}); } };
    }
    if (id === "notes") return { label: T("Add a note here"), go: function () { focusIn(".note-input"); } };
    if (id === "private") {
      var pp = panelEl("private"), box = pp && pp.querySelector(".add-input");
      if (!box) return null;
      return { label: T("Add a task here"), go: function () { focusIn(".add-input"); } };
    }
    if (panelMoves[id]) return { label: T("Add a task here"), go: function () { focusIn(".add-input"); } };
    return null;
  }

  // at: the card (or an iPad column's name) on the screen, to open under it.
  function openCardMenu(id, at) {
    if (cardMenuOpen || !PANEL_META[id]) return;
    endMenuCoach();
    countCardMenu();
    var meta = PANEL_META[id];
    function mk(tag, cls, text) {
      var n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text != null) n.textContent = text;
      return n;
    }
    var ov = mk("div", "cm-veil");
    var menu = mk("div", "cm-menu");
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", TF("{_1}: options", { _1: meta.title }));

    function item(label, icon, go, cls, sub) {
      var b = mk("button", "cm-item" + (cls ? " " + cls : ""));
      b.type = "button";
      b.setAttribute("role", "menuitem");
      var words = mk("span", "cm-words");
      words.appendChild(mk("span", "cm-label", label));
      if (sub) words.appendChild(mk("small", "cm-sub", sub));
      b.appendChild(words);
      var ic = mk("span", "cm-icon", icon);
      ic.setAttribute("aria-hidden", "true");
      b.appendChild(ic);
      b.addEventListener("click", function (e) {
        e.stopPropagation();
        haptic("LIGHT");
        closeCardMenu(true);
        go();
      });
      menu.appendChild(b);
      return b;
    }

    var pinned = !!pinOf(id);
    var column = !(at && at.closest && at.closest("#card-fan"));   // an iPad's column, not a phone's card
    // 1.9: first, adding something to it, with the keyboard up
    var adder = addHere(id);
    if (adder) item(adder.label, "\uFF0B", adder.go, "cm-add");
    // 1.9 (Ahmed, 23 Dec 2026): how the cards look, second, where people
    // look for what a card can do; few found Cards style at the foot of the
    // spread lists. One line for the style and this card's colour or photo.
    // Cards only: an iPad's columns have no card style, so there it stays
    // Colour & photo, below.
    var withStyle = !column && typeof openCardStyles === "function";
    if (withStyle) {
      var styleIt = item(T("Style, colour & photo"), "", function () { openCardStyles(id); }, "cm-style", T("Card style, its colour or a photo"));
      styleIt.querySelector(".cm-icon").innerHTML = '<span class="deck-style-icon cm-style-icon"><i></i><i></i><i></i></span>';
    }
    // 1.9: sharing, where people look for things to do with a list. Without
    // the team plan the share sheet says what it is and opens the plans.
    if (panelMoves[id] && id !== "private" && typeof openShareSheet === "function") {
      item(T("Share with family, friends or colleagues"), "\uD83D\uDC65", function () { openShareSheet({ kind: "list", id: id }); },
        "cm-share", T("They see it and add to it with you"));
    }
    item(pinned ? "Unpin" : (column ? "Pin this list" : "Pin this card"), "\uD83D\uDCCC", function () {
      pinCardHere(id, !pinned);
      cardNote(pinned ? TF("{_1} is no longer pinned.", { _1: meta.title }) : TF("{_1} is pinned here.", { _1: meta.title }),
        function () { pinCardHere(id, pinned); });
    }, null, pinned ? null : "It keeps its place");
    item(column ? "Arrange lists" : "Arrange cards", "\u2195\uFE0E", function () { openArrange(id); });
    if (!FIXED_NAMES[id]) item("Rename", "\u270F\uFE0F", function () { openRenameSheet(id); });
    if (!withStyle) item("Colour & photo", "\uD83C\uDFA8", function () { openTintSheet(id); });
    item("New list", "\uFF0B", function () {
      if (typeof mayAdd === "function" && !mayAdd("+list")) { openCardPicker(); return; }
      openNewListSheet();
    });
    // 1.9 (Ahmed, 21 Dec 2026): delete, last and in red, for the lists a
    // person made; the built-in ones stay. deleteList asks first, and a
    // shared list is left or stopped, never deleted from under the others.
    if (meta.custom && typeof deleteList === "function") {
      item("Delete this list", "\uD83D\uDDD1\uFE0E", function () { deleteList(id, meta.title); }, "cm-del");
    }
    ov.addEventListener("click", function () { closeCardMenu(); });
    document.body.appendChild(ov);
    // its own layer, above the cards, so no card can ever cover a line of it
    document.body.appendChild(menu);

    // under the card, below the cards peeking out under it when there is
    // room for that, or over the card when there is no room below
    var r = at && at.getBoundingClientRect ? at.getBoundingClientRect() : null;
    var vw = window.innerWidth, vh = window.innerHeight;
    var w = Math.min(300, vw - 32);
    menu.style.width = w + "px";
    var mh = menu.offsetHeight;
    var left = r ? Math.round(r.left + (r.width - w) / 2) : Math.round((vw - w) / 2);
    left = Math.max(16, Math.min(vw - w - 16, left));
    var top = r ? r.bottom + 10 : (vh - mh) / 2;
    if (r && !column) {
      var under = r.bottom;
      fanRoot.querySelectorAll(".fan-card").forEach(function (c) {
        var q = c.getBoundingClientRect();
        if (q.height && q.left < r.right && q.right > r.left) under = Math.max(under, q.bottom);
      });
      under = Math.min(under, fanRoot.getBoundingClientRect().bottom);
      if (under + 10 + mh <= vh - 16) top = under + 10;
    }
    if (r && top + mh > vh - 16) top = r.top - mh - 10;
    top = Math.max(16, Math.min(vh - mh - 16, top));
    menu.style.left = left + "px";
    menu.style.top = Math.round(top) + "px";

    var esc = function (e) { if (e.key === "Escape") closeCardMenu(); };
    document.addEventListener("keydown", esc);
    cardMenuOpen = { ov: ov, menu: menu, esc: esc, id: id };
    if (!column) document.body.classList.add("cm-on");
    void ov.offsetWidth;
    ov.classList.add("show");
    menu.classList.add("show");
    var first = menu.querySelector(".cm-item");
    if (first) first.focus({ preventScroll: true });
  }

  // ── Showing it, once (1.9) ───────────────────────────────
  // On a later visit than the one that showed the cards turning, the three
  // dots on the front card pulse: "Tap the three dots · pin, rename,
  // colours". Never over the guide, the tour, What is new or any sheet; it
  // waits for them to close. Nobody who has already opened a card's menu
  // is shown it.
  var MENU_HINT_KEY = "dia_todo_hold_hint_v1";   // the old name, so it is shown once only
  var menuHintNotYet = !fanHintSeen();     // this visit belongs to the swipe hint
  var menuHintTries = 0;

  function menuHintSeen() {
    try { return localStorage.getItem(MENU_HINT_KEY) === "1"; } catch (e) { return true; }
  }

  function menuHintBlocked() {
    return document.body.classList.contains("guide-open") || document.body.classList.contains("deck-open") ||
      !!document.querySelector(".modal-overlay.show, .cm-veil, .arrange, .guide.show, .tut.show") ||
      fanHintTimers.length > 0 || (deck.isOpen && deck.isOpen());
  }

  function playMenuHint() {
    if (menuHintNotYet || menuHintSeen() || cardMenuOpens() > 0 || PANEL_IDS.length < 2) return;
    if (fanRoot.offsetParent === null) return;               // the cards are a phone's
    var front = fanRoot.querySelector(".fan-card.pos-active");
    var dots = front && front.querySelector(".fc-more");
    if (menuHintBlocked() || !dots) {
      if (++menuHintTries < 40) setTimeout(playMenuHint, 1500);
      return;
    }
    try { localStorage.setItem(MENU_HINT_KEY, "1"); } catch (e) {}
    var caption = el("div", "fan-hint menu-hint", "Tap the three dots \u00B7 pin, rename, colours");
    fanRoot.appendChild(caption);
    var timers = [];
    function stop() {
      timers.forEach(clearTimeout);
      fanRoot.removeEventListener("pointerdown", stop, true);
      caption.classList.remove("on");
      dots.classList.remove("pulse");
      setTimeout(function () { caption.remove(); }, 400);
    }
    // a finger on the cards is somebody doing something; the lesson gets out of the way
    fanRoot.addEventListener("pointerdown", stop, true);
    [
      [0,    function () { caption.classList.add("on"); dots.classList.add("pulse"); }],
      [3900, stop]
    ].forEach(function (f) { timers.push(setTimeout(f[1], f[0])); });
  }

  // ── The same menu on an iPad (1.9) ───────────────────────
  // Wider than a phone the lists are columns side by side, not cards. Each
  // column's name carries the same three dots, for the same menu (Ahmed, 20 Dec 2026: "update that for the iphone and ipad
  // too"). On a phone the cards have them, so the names do not.
  function columnMenuWide() { return !window.matchMedia("(max-width: 600px)").matches; }

  function columnIdOf(node) {
    var panel = node && node.closest && node.closest(".panel");
    if (!panel) return null;
    for (var i = 0; i < PANEL_IDS.length; i++) if (panel.classList.contains(PANEL_IDS[i])) return PANEL_IDS[i];
    return null;
  }

  // In the column's top corner, above the name, the way the dots sit in a
  // card's corner on a phone (Ahmed, 21 Dec 2026, on the unfolded Duo: "the
  // 3 dots should be higher"). Not beside the name: a column can be too
  // narrow for a name, its count and the dots on one line.
  function dressColumnHeads() {
    PANEL_IDS.forEach(function (id) {
      var p = panelEl(id), h = p && p.querySelector(".panel-header");
      if (!h || !h.querySelector(".panel-title")) return;
      var b = h.querySelector(".ph-more");
      if (!b) {
        b = el("button", "ph-more");
        b.type = "button";
        for (var d = 0; d < 3; d++) b.appendChild(el("i"));
        h.appendChild(b);
      }
      b.setAttribute("aria-label", TF("{_1}: options", { _1: (PANEL_META[id] || {}).title || "" }));
    });
  }
  dressColumnHeads();
  // a column rebuilt or its words rewritten gets its dots back
  var dressQueued = false;
  new MutationObserver(function () {
    if (dressQueued) return;
    dressQueued = true;
    requestAnimationFrame(function () { dressQueued = false; dressColumnHeads(); });
  }).observe(panelsRoot, { childList: true, subtree: true });

  panelsRoot.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest(".ph-more");
    if (!b) return;
    e.stopPropagation();
    var id = columnIdOf(b);
    if (id) { haptic("LIGHT"); openCardMenu(id, b.closest(".panel-header")); }
  }, true);

  // ── "Try it" (1.9) ───────────────────────────────────────
  // From What is new: the sheet goes, the three dots on the front card (on
  // an iPad, at the top of the first list) pulse, and the words under them
  // say what to do. It stays until the menu is opened, or for half a minute.
  var menuCoach = null;

  function endMenuCoach() {
    var c = menuCoach;
    if (!c) return;
    menuCoach = null;
    clearTimeout(c.t);
    window.removeEventListener("resize", c.place);
    c.pill.classList.remove("on");
    c.dots.classList.remove("pulse");
    setTimeout(function () { c.pill.remove(); }, 350);
  }

  function startMenuCoach() {
    endMenuCoach();
    var onCards = fanRoot.offsetParent !== null;
    var dots = null;
    if (onCards) dots = fanRoot.querySelector(".fan-card.pos-active .fc-more");
    else PANEL_IDS.some(function (id) {
      var p = panelEl(id), d = p && p.offsetParent && p.querySelector(".panel-header .ph-more");
      if (d) dots = d;
      return !!d;
    });
    if (!dots) return;
    var target = onCards ? dots.closest(".fan-card") : dots.closest(".panel-header") || dots;
    var pill = el("div", "menu-coach", onCards ? "Tap the three dots on the card" : "Tap the three dots at the top of the list");
    pill.setAttribute("role", "status");
    document.body.appendChild(pill);
    function place() {
      var r = target.getBoundingClientRect();
      pill.style.left = Math.round(r.left + r.width / 2) + "px";
      pill.style.top = Math.round(r.bottom + 10) + "px";
    }
    place();
    window.addEventListener("resize", place);
    menuCoach = { pill: pill, dots: dots, place: place, t: setTimeout(endMenuCoach, 30000) };
    void pill.offsetWidth;
    pill.classList.add("on");
    dots.classList.add("pulse");
    if (target.scrollIntoView && !onCards) target.scrollIntoView({ block: "nearest" });
  }
