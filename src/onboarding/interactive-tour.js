  // ── The tour over the real app (1.7) ─────────────────────
  // For somebody new, and on demand (Menu › How to use Do. › Show me in the
  // app, and Menu › About › Show the quick tour again). Instead of picture
  // cards it dims the app, cuts a hole round the one thing to use next, and
  // draws the arrow Ahmed picked for the films: a red marker loop round the
  // button, an arrow, and a few handwritten words ("write here", "tap Add").
  // Then it waits for the person to do it, in the real app: they write their
  // first task, add it, tick it off, open the cards, Today and the calendar.
  //
  // Every step has Back and Next (Ahmed 13 Dec: Next, not Skip, also on the
  // steps that wait for a tap), and the × leaves the tour at any moment.
  // 1.8 (Ahmed, 17 Dec): for somebody new it is the way in, not a choice:
  // no Not now, no ×, Escape does nothing; Next on every step, so nobody is
  // ever stuck. If the app is closed half way, it starts again the next time,
  // until Finish. Opened again from the Menu, it has its × as before.
  // The steps follow the screen: one card at a time on a phone (the Duo
  // folded too), the lists side by side on the Duo unfolded and on a wide
  // window, the buttons of the round rail down the Duo's side. Only what
  // this device has: the gift (Give & get) only where referrals are.
  //
  // It is not a modal: the person must reach the real button through the
  // hole, so the card is a dialog that does not hide the app from VoiceOver;
  // each step is announced, and its title takes the focus unless the step
  // is about typing.
  //
  // Counted (counts.js) like the picture tour before it: each step reached
  // (tour_step, with the step's own number in USAGE_TOUR_PAGES), finished or
  // left early (tour_finished / tour_skipped).
  var openCoach = (function () {
    var root = null, card, hole, ink, note, live, blockers = [], timer = null;
    var steps = [], at = 0, from = "first", lastFocus = null, furthest = -1, skipped = false, mandatory = false;
    var panel = null, baseline = 0, typed = "", lastInput = 0, tickRow = null, ticked = false, sawFan = false, startTab = "";
    var wasPhone = null, lastBox = "", drawnFor = -1, calAsked = null;

    function phone() { return window.matchMedia("(max-width: 600px)").matches; }
    function visible(e) {
      if (!e || !e.isConnected || e.hidden) return false;
      var r = e.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return false;
      var cs = getComputedStyle(e);
      return cs.display !== "none" && cs.visibility !== "hidden" && +cs.opacity !== 0 &&
        r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
    }
    function $(id) { return document.getElementById(id); }
    function fanOpen() { var f = $("card-fan"); return !!(f && f.classList.contains("open")); }
    function curTab() { var p = $("panels"), m = p && /\bshow-([\w-]+)/.exec(p.className); return m ? m[1] : ""; }
    function todayOn() { return document.body.classList.contains("view-today"); }
    function calOn() { var b = $("cal-btn"); return !!(b && b.classList.contains("on")); }
    function calConnected() { try { return localStorage.getItem(CAL_PERM_KEY) === "1"; } catch (e) { return false; } }
    function giftOn() { return visible($("gift-btn")); }
    function rtl() { return document.documentElement.getAttribute("dir") === "rtl"; }

    // the list the person writes into: the first one whose add box is on screen
    function findPanel() {
      var boxes = [].slice.call(document.querySelectorAll(".panel .add-input")).filter(visible);
      var pick = boxes.filter(function (b) { return b.closest(".panel.personal"); })[0] || boxes[0];
      return pick ? pick.closest(".panel") : null;
    }
    function openRows(p) {
      return p ? [].slice.call(p.querySelectorAll(".task-list > .task-row")) : [];
    }
    function q(sel) { return panel ? panel.querySelector(sel) : null; }

    // ── the steps ──
    // target: what the hole is round (one element or several); label: the
    // handwritten words; wait: true once the person has done it; sub: part of
    // the step before it (no number of its own)
    function build() {
      var out = [];
      out.push({ id: "hello", page: "coach_hello", hello: true,
        title: "Welcome to Do<span class=\"dot\">.</span>",
        body: "Let us show you around, on your own screen. It takes a minute, and you write your first task as you go." });
      out.push({ id: "write", page: "coach_write", label: "write here", typing: true,
        target: function () { return q(".add-input"); },
        title: "Write something you need to do",
        body: "Tap the box and type a task. Add a day or a time in plain words, like <b translate=\"no\">tomorrow 6pm</b>, and Do. sets the date.",
        start: function () {
          panel = panel && visible(panel.querySelector(".add-input")) ? panel : findPanel();
          baseline = openRows(panel).length;
        },
        wait: function () {
          var box = q(".add-input");
          if (openRows(panel).length > baseline) return true;      // added already (Return)
          return !!box && box.value.trim().length >= 3 && performance.now() - lastInput > 1400;
        } });
      out.push({ id: "add", page: "coach_add", label: "tap Add",
        target: function () {
          var chips = q(".len-chips");
          return [q(".add-btn")].concat(visible(chips) ? [chips] : []);
        },
        title: "Now tap Add",
        body: function () {
          return visible(q(".len-chips"))
            ? "Under the box, pick <b>how long</b> it takes, like 1 hour. Then tap <b>Add</b>."
            : "Your task goes on the list. With a time, Do. reminds you when it is due.";
        },
        wait: function () { return openRows(panel).length > baseline; } });
      out.push({ id: "tick", page: "coach_tick", label: "tap here",
        start: function () {
          ticked = false;
          var rows = openRows(panel), t = typed.replace(/\s+/g, " ").trim().toLowerCase();
          tickRow = rows.filter(function (r) { var x = r.querySelector(".task-text"); return x && t && t.indexOf(x.textContent.replace(/\s+/g, " ").trim().toLowerCase().slice(0, 12)) === 0; })[0] || rows[0] || null;
        },
        target: function () { return tickRow && tickRow.isConnected ? tickRow.querySelector(".task-circle") : null; },
        title: "Tick it off",
        body: "Done? Tap the circle. Finished tasks wait under <b>Completed</b>, and you can bring one back.",
        wait: function () { return ticked; } });
      if (phone()) {
        out.push({ id: "cards", page: "coach_cards", label: "tap or swipe",
          start: function () { sawFan = false; startTab = curTab(); },
          target: function () { return $("card-fan"); },
          title: "A card for each list",
          body: "Swipe the cards to move between your lists, or tap them to see every list at once.",
          wait: function () { if (fanOpen()) sawFan = true; return sawFan || (startTab && curTab() !== startTab); } });
        out.push({ id: "pick", page: "coach_cards", sub: true, free: true,
          skipIf: function () { return !fanOpen(); },
          title: "Tap a list to open it",
          body: "From here you can also add a list of your own. <b>Cards style</b> changes the look. Later, the <b>three dots</b> on any card take you there too.",
          wait: function () { return !fanOpen(); } });
      } else {
        out.push({ id: "columns", page: "coach_cards", label: "your lists",
          target: function () { var b = $("lists-btn"); return visible(b) ? b : $("panels"); },
          title: "Every list side by side",
          // 1.8: an iPad's lists all fit, so there may be no Lists button to point at
          body: visible($("lists-btn")) ? "Your lists stand in columns. <b>Tap a list’s name</b> to rename it, and choose which lists show with this button."
                                       : "Your lists stand in columns. <b>Tap a list’s name</b> to rename it." });
      }
      out.push({ id: "today", page: "coach_today", label: "tap Today",
        target: function () { return $("today-btn"); },
        title: "See just today",
        body: "Tap <b>Today</b>: what is due and your meetings, in the order they happen.",
        wait: todayOn });
      out.push({ id: "back", page: "coach_today", sub: true, label: "tap to go back",
        skipIf: function () { return !todayOn(); },
        target: function () { return $("today-btn"); },
        title: "And back to your lists",
        body: "The same button takes you back.",
        wait: function () { return !todayOn(); } });
      out.push({ id: "cal", page: "coach_cal", label: "tap Calendar",
        start: function () { this.was = calOn(); },
        target: function () { return $("cal-btn"); },
        title: "Your calendar",
        body: "Tap <b>Calendar</b> to see your meetings beside your tasks. A task with a time and a length, like <b>Dentist 3pm, 1 hour</b>, fills that hour.",
        connect: function () { return !!calBridge() && !calConnected() && calAsked !== "no"; },
        wait: function () { return calOn() !== this.was; } });
      // 1.8: two things only the iPhone app has. Pointed at where they
      // stand when the lists are side by side; on a phone they are on cards
      // of their own, so the words say where.
      if (NATIVE && typeof privateShown === "function" && privateShown()) {
        out.push({ id: "private", page: "coach_private", label: "Private",
          target: function () {
            var p = document.querySelector(".panel.private"), c = document.querySelector("#card-fan .fan-card.private");
            return visible(p) ? p : visible(c) ? c : null;
          },
          title: "A card only you open",
          body: typeof privateKind !== "undefined" && privateKind === "touch"
            ? "<b>Private</b> keeps the gate code, the Wi-Fi password, the locker number. It opens with <b>Touch ID</b> and shuts when you leave Do."
            : "<b>Private</b> keeps the gate code, the Wi-Fi password, the locker number. It opens with <b>Face ID</b> and shuts when you leave Do." });
      }
      if (typeof notePics === "object" && notePics.available()) {
        out.push({ id: "pics", page: "coach_pics", label: "add a picture",
          target: function () { var b = document.querySelector(".note-picbtn"); return visible(b) ? b : null; },
          title: "Pictures on your notes",
          body: "In <b>Notes</b>, the picture button adds a photo or a screenshot. You can also share one to <b>Do.</b> from any app." });
      }
      // 1.8 (17 Dec): the cards can be put in order and pinned; on a phone
      // the front card is what you hold. 1.9: its three dots open the
      // card's own menu (card-menu.js); no holding since 21 Dec
      if (phone()) {
        out.push({ id: "arrange", page: "coach_arrange", label: "your cards",
          target: function () { var c = document.querySelector("#card-fan .fan-card.pos-active"); return visible(c) ? c : null; },
          title: "Each card has a menu",
          body: "Tap the <b>three dots</b> on a card for its menu: pin it where it is, put your cards in order, rename it or change its colour." });
      }
      if (giftOn()) {
        out.push({ id: "give", page: "coach_give", label: "tap the gift",
          target: function () { return $("gift-btn"); },
          title: "Give a month, get a month",
          body: "Tap the gift any time to send a friend your code. When they subscribe, you both get a free month." });
      }
      out.push({ id: "menu", page: "coach_menu", label: "Menu", last: true,
        target: function () { return $("sync-btn"); },
        title: "Everything else is in the Menu",
        body: "Settings, help, and this tour again under <b>How to use Do.</b>" });
      return out;
    }
    function numbered() { return steps.filter(function (s) { return !s.sub && !s.hello; }); }
    function numberOf(s) {
      var main = s;
      for (var k = steps.indexOf(s); main.sub && k > 0; k--) main = steps[k - 1];
      return numbered().indexOf(main) + 1;
    }

    // ── the overlay ──
    function make() {
      if (root) return;
      root = el("div", "coach");
      root.id = "coach";
      hole = el("div", "coach-hole"); hole.setAttribute("aria-hidden", "true");
      root.appendChild(hole);
      for (var b = 0; b < 4; b++) {
        var x = el("div", "coach-block"); x.setAttribute("aria-hidden", "true");
        x.addEventListener("click", nudge);
        blockers.push(x); root.appendChild(x);
      }
      var NS = "http://www.w3.org/2000/svg";
      ink = document.createElementNS(NS, "svg"); ink.setAttribute("class", "coach-ink"); ink.setAttribute("aria-hidden", "true");
      ["u", "t"].forEach(function (layer) { ["c", "a", "h"].forEach(function (k) { var p = document.createElementNS(NS, "path"); p.setAttribute("class", "ink " + k + " " + layer); ink.appendChild(p); }); });
      root.appendChild(ink);
      note = el("div", "coach-note"); note.setAttribute("aria-hidden", "true");
      root.appendChild(note);
      card = el("div", "coach-card");
      card.setAttribute("role", "dialog");
      card.setAttribute("aria-modal", "false");
      card.setAttribute("aria-labelledby", "coach-title");
      card.setAttribute("aria-describedby", "coach-body");
      root.appendChild(card);
      live = el("div", "coach-live"); live.setAttribute("aria-live", "polite");
      root.appendChild(live);
      document.body.appendChild(root);
    }
    function nudge() {
      card.classList.remove("nudge"); void card.offsetWidth; card.classList.add("nudge");
    }

    function btn(cls, text, fn, label) {
      var b = el("button", cls, text);
      b.type = "button";
      if (label) b.setAttribute("aria-label", label);
      b.addEventListener("click", fn);
      return b;
    }
    function draw() {
      var s = steps[at];
      card.textContent = "";
      card.classList.toggle("hello", !!s.hello);
      var top = el("div", "coach-top");
      var n = numberOf(s);
      // (already in the app's language: the page's translator would read the numbers as a date and add dots)
      var count = el("span", "coach-count", s.hello ? T("Tour") : TF("Step {n} of {m}", { n: n, m: numbered().length }));
      count.setAttribute("translate", "no");
      top.appendChild(count);
      if (!mandatory) top.appendChild(btn("coach-x", "×", function () { leave(); }, "Leave the tour"));
      card.appendChild(top);
      var h = el("h2", "coach-title"); h.id = "coach-title"; h.tabIndex = -1;
      h.innerHTML = s.title.indexOf("dot") > 0 ? s.title : s.title + "<span class=\"dot\">.</span>";
      card.appendChild(h);
      var p = el("p", "coach-body"); p.id = "coach-body";
      p.innerHTML = typeof s.body === "function" ? s.body() : s.body;
      card.appendChild(p);
      s.shownBody = p.innerHTML;
      // (13 Dec, Ahmed: no friend's-code box on the tour's first card; a code
      // is entered under Refer a friend, and a friend's link applies it itself)
      var extra = el("div", "coach-extra");
      if (s.typing) extra.appendChild(btn("coach-text", "Use an example", function () {
        var box = q(".add-input");
        if (!box) return;
        box.value = T("Call the bank tomorrow 3pm");
        box.dispatchEvent(new Event("input", { bubbles: true }));
        typed = box.value; lastInput = 0;
        // an example chosen: nothing to wait for, straight on to Add
        go(at + 1);
      }));
      if (s.connect && s.connect.call(s)) extra.appendChild(btn("coach-text strong", "Connect calendar", connectCalendar));
      if (extra.firstChild) card.appendChild(extra);
      var nav = el("div", "coach-nav");
      if (s.hello) {
        if (!mandatory) nav.appendChild(btn("coach-text", "Not now", function () { leave(); }));
        nav.appendChild(btn("coach-next", "Show me", function () { go(at + 1); }));
      } else {
        var back = btn("coach-text", "Back", function () { go(prevIndex(), -1); });
        nav.appendChild(back);
        var waits = !!s.wait;
        nav.appendChild(s.last ? btn("coach-next", "Finish", finish)
          : waits ? btn("coach-next", "Next", function () { skipped = true; go(at + 1); })
          : btn("coach-next", "Next", function () { go(at + 1); }));
      }
      card.appendChild(nav);
      if (live) live.textContent = (s.hello ? "" : TF("Step {n} of {m}", { n: n, m: numbered().length }) + ": ") + h.textContent;
    }
    function prevIndex() {
      var k = at - 1;
      while (k > 0 && (steps[k].sub || (steps[k].skipIf && steps[k].skipIf()))) k--;
      return Math.max(0, k);
    }

    // the hand-drawn loop round a box, the arrow from the words to it
    function f(n) { return n.toFixed(1); }
    function setPath(k, d) {
      [].forEach.call(ink.querySelectorAll("." + k), function (e) {
        e.setAttribute("d", d);
        var L = 400;
        try { L = Math.ceil(e.getTotalLength() + 2); } catch (er) {}
        e.style.setProperty("--L", L);
      });
    }
    function loopPath(r) {
      var cx = r.x + r.w / 2, cy = r.y + r.h / 2, big = r.w > 130;
      var rx = r.w / 2 + (big ? 6 : 9), ry = r.h / 2 + (big ? 6 : 8), e = big ? 0.45 : 1;
      function pw(v) { return (v < 0 ? -1 : 1) * Math.pow(Math.abs(v), e); }
      var a0 = -2.5, turn = 2 * Math.PI + 0.55, n = 64, d = "";
      for (var i = 0; i <= n; i++) {
        var t = i / n, a = a0 + t * turn, s = 0.98 + (big ? 0.03 : 0.08) * t + 0.012 * Math.sin(t * 11);
        d += (i ? " L" : "M") + f(cx + rx * s * pw(Math.cos(a))) + " " + f(cy + ry * s * pw(Math.sin(a)) - 2 * t);
      }
      return { d: d, cx: cx, cy: cy, rx: rx, ry: ry };
    }
    function arrowTo(sx, sy, lp, bend) {
      var ang = Math.atan2((sy - lp.cy) / lp.ry, (sx - lp.cx) / lp.rx);
      var ex = lp.cx + (lp.rx + 7) * Math.cos(ang), ey = lp.cy + (lp.ry + 7) * Math.sin(ang);
      var vx = ex - sx, vy = ey - sy, len = Math.hypot(vx, vy) || 1, px = -vy / len, py = vx / len, bow = bend * Math.min(28, len * 0.3);
      var c1x = sx + vx * 0.3 + px * bow, c1y = sy + vy * 0.3 + py * bow, c2x = sx + vx * 0.75 + px * bow * 0.5, c2y = sy + vy * 0.75 + py * bow * 0.5;
      setPath("a", "M" + f(sx) + " " + f(sy) + " C" + f(c1x) + " " + f(c1y) + ", " + f(c2x) + " " + f(c2y) + ", " + f(ex) + " " + f(ey));
      var hx = ex - c2x, hy = ey - c2y, hl = Math.hypot(hx, hy) || 1; hx /= hl; hy /= hl;
      var H = 12, sp = 0.5;
      setPath("h", "M" + f(ex - H * (hx * Math.cos(sp) - hy * Math.sin(sp))) + " " + f(ey - H * (hy * Math.cos(sp) + hx * Math.sin(sp))) +
        " L" + f(ex) + " " + f(ey) + " L" + f(ex - H * (hx * Math.cos(-sp) - hy * Math.sin(-sp))) + " " + f(ey - H * (hy * Math.cos(-sp) + hx * Math.sin(-sp))));
    }

    function targets(s) {
      if (!s.target) return [];
      var t = s.target.call(s);
      return (Array.isArray(t) ? t : [t]).filter(visible);
    }
    // the room the card may use: the screen, less the Duo's status pill down
    // the side, less the keyboard (the visual viewport)
    function area() {
      var vv = window.visualViewport;
      var top = vv ? vv.offsetTop : 0, bottom = vv ? vv.offsetTop + vv.height : innerHeight;
      var side = 0;
      try { side = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--side")) || 0; } catch (e) {}
      if (!document.documentElement.classList.contains("has-pill")) side = 0;
      var pillTop = 0;
      if (document.documentElement.classList.contains("pill-top")) {
        try { pillTop = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--occl-b")) || 0; } catch (e) {}
      }
      return { top: Math.max(top, pillTop) + 8, bottom: bottom - 8, left: 10, right: innerWidth - 10 - side };
    }

    function place() {
      if (!root || !root.classList.contains("show")) return;
      var s = steps[at], els = targets(s), A = area();
      var r = null;
      els.forEach(function (e) {
        var b = e.getBoundingClientRect();
        if (!r) r = { l: b.left, t: b.top, r: b.right, b: b.bottom };
        else { r.l = Math.min(r.l, b.left); r.t = Math.min(r.t, b.top); r.r = Math.max(r.r, b.right); r.b = Math.max(r.b, b.bottom); }
      });
      var key = JSON.stringify([at, r && [Math.round(r.l), Math.round(r.t), Math.round(r.r), Math.round(r.b)], innerWidth, innerHeight, A.bottom, card.offsetHeight]);
      if (key === lastBox) return;
      lastBox = key;
      root.classList.toggle("free", !!s.free);
      root.classList.toggle("open-hole", !!r);
      var pad = 6;
      if (r) { r.l -= pad; r.t -= pad; r.r += pad; r.b += pad; }
      // the dim with a hole in it, and the four sides that keep taps off the rest
      if (r && !s.free) {
        hole.style.cssText = "left:" + r.l + "px;top:" + r.t + "px;width:" + (r.r - r.l) + "px;height:" + (r.b - r.t) + "px";
        var W = innerWidth, H = Math.max(innerHeight, document.documentElement.clientHeight);
        var sides = [[0, 0, W, Math.max(0, r.t)], [0, r.b, W, Math.max(0, H - r.b)], [0, r.t, Math.max(0, r.l), r.b - r.t], [r.r, r.t, Math.max(0, W - r.r), r.b - r.t]];
        blockers.forEach(function (x, i) { var v = sides[i]; x.style.cssText = "left:" + v[0] + "px;top:" + v[1] + "px;width:" + v[2] + "px;height:" + v[3] + "px"; });
      } else {
        hole.style.cssText = s.free ? "display:none" : "left:50%;top:50%;width:0;height:0";
        blockers.forEach(function (x, i) { x.style.cssText = s.free ? "display:none" : (i ? "display:none" : "left:0;top:0;width:100%;height:100%"); });
      }
      // the card: beside the hole, on the side with room, out of the keyboard's way
      var cw = Math.min(380, A.right - A.left), ch = card.offsetHeight || 180, GAP = r ? 58 : 0, cy, below = true;
      var cx = r ? (r.l + r.r) / 2 - cw / 2 : (A.left + A.right) / 2 - cw / 2;
      cx = Math.max(A.left, Math.min(A.right - cw, cx));
      if (!r || s.free) { cy = s.free ? A.bottom - ch : (A.top + A.bottom) / 2 - ch / 2; }
      else {
        var roomBelow = A.bottom - r.b, roomAbove = r.t - A.top;
        if (roomBelow >= ch + GAP) cy = r.b + GAP;
        else if (roomAbove >= ch + GAP) { cy = r.t - GAP - ch; below = false; }
        else if (roomBelow >= roomAbove) { GAP = Math.max(10, roomBelow - ch); cy = Math.min(r.b + GAP, A.bottom - ch); }
        else { GAP = Math.max(10, roomAbove - ch); cy = Math.max(A.top, r.t - GAP - ch); below = false; }
        // a wide hole beside the rail (the Duo): the card beside it instead of under it
        // (1.8: only on the Duo; an iPad's gift and Menu sit in the bar at the top)
        if (document.documentElement.classList.contains("has-pill") && r.r - r.l < 90 && r.l > innerWidth * 0.6 && innerWidth > 600) {
          cx = Math.max(A.left, r.l - 60 - cw); below = null;
          // the words sit just above the button; the card under them (or over them), never on them
          note.textContent = s.label ? T(s.label) : "";
          var railY = Math.max(A.top, r.t - note.offsetHeight - 4), railB = railY + note.offsetHeight + 14;
          cy = railB + ch <= A.bottom ? railB : railY - 14 - ch >= A.top ? railY - 14 - ch : Math.max(A.top, Math.min(A.bottom - ch, (r.t + r.b) / 2 - ch / 2));
        }
      }
      card.style.left = Math.round(cx) + "px"; card.style.top = Math.round(Math.max(A.top, cy)) + "px"; card.style.width = Math.round(cw) + "px";
      // the loop, the arrow and the words
      var showInk = !!r && !!s.label && !s.free;
      root.classList.toggle("inked", showInk);
      if (!showInk) return;
      // the loop goes round the first of the things in the hole (Add, not the lengths beside it)
      var b0 = els[0].getBoundingClientRect();
      var box = { x: b0.left, y: b0.top, w: b0.width, h: b0.height };
      var lp = loopPath(box);
      setPath("c", lp.d);
      note.textContent = T(s.label);
      var nw = note.offsetWidth, nh = note.offsetHeight, nx, ny, sx, sy, bend;
      var mid = (r.l + r.r) / 2, rightRoom = innerWidth - r.r, leftRoom = r.l;
      if (below === null) {
        // beside a round button of the rail: the words to its left, above the card
        nx = r.l - 26 - nw; ny = Math.max(A.top, r.t - nh - 4); sx = nx + nw; sy = ny + nh * 0.6; bend = -1;
      } else {
        var toRight = (lp.cx < innerWidth / 2) !== rtl() ? true : false;
        if (rtl()) toRight = lp.cx < innerWidth / 2;
        nx = toRight ? Math.min(innerWidth - nw - 12, mid + 18) : Math.max(12, mid - 18 - nw);
        if (r.r - r.l > innerWidth * 0.6) nx = toRight ? innerWidth - nw - 24 : 24;
        ny = below ? r.b + (GAP - nh) / 2 + 4 : r.t - GAP + (GAP - nh) / 2 - 4;
        if (GAP < nh + 12) {
          // no room between the hole and the card: the words beside the hole, where there is room
          ny = (r.t + r.b) / 2 - nh / 2;
          nx = rightRoom > nw + 40 ? r.r + 26 : leftRoom > nw + 40 ? r.l - 26 - nw : null;
        }
        // no room beside it either (long words, a small screen): over the hole, on the side away from the card
        var over = nx === null;
        if (over) {
          nx = toRight ? Math.min(innerWidth - nw - 12, mid + 18) : Math.max(12, mid - 18 - nw);
          ny = below ? Math.max(4, r.t - nh - 12) : r.b + 12;
        }
        sx = nx + (toRight ? nw * 0.15 : nw * 0.85); sy = below ? ny : ny + nh;
        if (over) sy = below ? ny + nh : ny;
        else if (GAP < nh + 12) { sx = nx > lp.cx ? nx - 4 : nx + nw + 4; sy = ny + nh / 2; }
        bend = (toRight ? 1 : -1) * (below ? 1 : -1);
      }
      // whatever happened above, the words stay whole on the screen
      var cnx = Math.max(8, Math.min(innerWidth - nw - 8, nx)); sx += cnx - nx; nx = cnx;
      var cny = Math.max(A.top, Math.min(innerHeight - nh - 8, ny)); sy += cny - ny; ny = cny;
      note.style.left = Math.round(nx) + "px"; note.style.top = Math.round(ny) + "px";
      arrowTo(sx, sy, lp, bend);
      if (drawnFor !== at) {
        drawnFor = at;
        root.classList.remove("drawing"); void root.offsetWidth; root.classList.add("drawing");
      }
    }

    function go(i, dir) {
      if (i >= steps.length) { finish(); return; }
      dir = dir || 1;
      // a step that does not apply now (the cards were swiped, not spread): pass it
      while (i > 0 && i < steps.length && steps[i].skipIf && steps[i].skipIf()) i += dir;
      if (i >= steps.length) { finish(); return; }
      at = Math.max(0, i);
      var s = steps[at];
      if (s.start) s.start.call(s);
      if (from !== "none" && at > furthest) {
        furthest = at;
        if (!s.sub) usageCount("tour_step", numberOf(s) + 1, usageTourPage({ art: s.page }));
      }
      lastBox = ""; drawnFor = -1;
      root.classList.remove("drawing");
      draw();
      place();
      // the title takes the focus, so VoiceOver reads the step; not while typing
      var f = document.activeElement;
      if (!(s.typing && f && f.classList && f.classList.contains("add-input")) && !(f && f.closest && f.closest(".panel") && s.id === "add")) {
        try { card.querySelector(".coach-title").focus({ preventScroll: true }); } catch (e) {}
      }
    }
    function tick() {
      if (!root || !root.classList.contains("show")) return;
      if (document.querySelector("#film.show")) return;
      var p = phone();
      if (wasPhone !== null && p !== wasPhone) {
        // folded or unfolded (the Duo): the steps of the new screen, from the same place
        var id = steps[at].id;
        steps = build();
        var k = steps.map(function (s) { return s.id; }).indexOf(id);
        wasPhone = p;
        go(k >= 0 ? k : Math.min(at, steps.length - 1));
        return;
      }
      wasPhone = p;
      var s = steps[at];
      // a step whose words change with the screen (the length under the box)
      if (typeof s.body === "function") {
        var b = s.body();
        var pEl = card.querySelector(".coach-body");
        if (pEl && b !== s.shownBody) { pEl.innerHTML = b; s.shownBody = b; }
      }
      place();
      if (s.wait && s.wait.call(s)) {
        var was = at;
        clearInterval(timer);
        setTimeout(function () {
          if (!root.classList.contains("show") || at !== was) { restart(); return; }
          restart();
          go(at + 1);
        }, s.typing ? 0 : 450);
      }
    }
    function restart() { clearInterval(timer); timer = setInterval(tick, 250); }

    function connectCalendar() {
      var cb = calBridge();
      if (!cb) return;
      cb.access().then(function (res) {
        nativeAsked = true;
        if (res && res.granted) {
          calAsked = "yes";
          try { localStorage.setItem(CAL_PERM_KEY, "1"); } catch (e) {}
          for (var k in msEventsAt) if (Object.prototype.hasOwnProperty.call(msEventsAt, k)) delete msEventsAt[k];
          if (typeof refreshCalendar === "function") refreshCalendar();
          flashStatus("Reading your calendars…");
        } else {
          calAsked = "no";
          msEvNote("no calendar permission");
          flashStatus("No problem. You can turn it on any time in Settings › Do. › Calendars.");
        }
        lastBox = ""; draw(); place();
      }).catch(function () { calAsked = "no"; lastBox = ""; draw(); place(); });
    }

    // what the person does, noticed as it happens
    function onInput(e) {
      if (!root || !root.classList.contains("show")) return;
      var t = e.target;
      if (t && t.classList && t.classList.contains("add-input") && (!panel || panel.contains(t))) { typed = t.value; lastInput = performance.now(); if (!panel) panel = t.closest(".panel"); }
    }
    function onClick(e) {
      if (!root || !root.classList.contains("show")) return;
      var s = steps[at];
      if (s.id === "tick" && e.target && e.target.closest) {
        var c = e.target.closest(".task-circle");
        if (c && tickRow && tickRow.contains(c)) ticked = true;
      }
      if (s.id === "add" && e.target && e.target.closest && e.target.closest(".add-btn")) {
        var box = q(".add-input"); if (box && box.value) typed = box.value;
      }
    }
    function onKey(e) {
      if (!root || !root.classList.contains("show") || document.querySelector("#film.show")) return;
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (!mandatory) leave(); return; }
      var t = e.target;
      if (e.key === "Enter" && t && t.classList && t.classList.contains("add-input")) typed = t.value;
    }

    function close() {
      clearInterval(timer); timer = null;
      root.classList.remove("show", "drawing", "inked");
      document.body.classList.remove("coach-open");
      if (!document.querySelector(".guide.show, .tut.show, #film.show")) document.body.classList.remove("guide-open");
      document.removeEventListener("input", onInput, true);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", place);
      if (window.visualViewport) window.visualViewport.removeEventListener("resize", place);
      // either way they have now seen the tour, and this version with it
      try { localStorage.setItem(GUIDE_KEY, "1"); localStorage.setItem(NEWS_KEY, NEWS_VERSION); } catch (e) {}
      if (lastFocus && lastFocus.focus && lastFocus !== document.body) { try { lastFocus.focus({ preventScroll: true }); } catch (e) {} }
    }
    function finish() {
      if (root.classList.contains("show")) usageCount("tour_finished", numbered().length, skipped ? 1 : 0);
      try { localStorage.removeItem("dia_todo_tour_due_v1"); } catch (e) {}
      close();
      afterFirst();
    }
    function leave() {
      if (root.classList.contains("show")) usageCount("tour_skipped", Math.max(1, numberOf(steps[at]) + 1), numbered().length + 1);
      close();
      afterFirst();
    }
    // 1.9: the first tour, left either way with nothing written, ends in
    // Personal with the cursor in its box (first-task.js)
    function afterFirst() {
      if (from === "first" && typeof window.firstTaskFocus === "function") window.firstTaskFocus();
    }

    return function open(why) {
      make();
      from = why || "first";
      mandatory = from === "first";
      // somebody new: owed the tour until they reach Finish
      if (mandatory) { try { localStorage.setItem("dia_todo_tour_due_v1", "1"); } catch (e) {} }
      lastFocus = document.activeElement;
      // a sheet, the picture steps or the Menu would stand over the app being shown
      [].forEach.call(document.querySelectorAll(".modal-overlay.show"), function (m) { m.classList.remove("show"); });
      var tut = $("tut"); if (tut && tut.classList.contains("show")) { tut.classList.remove("show"); }
      if (todayOn() && typeof showToday === "function") showToday(false);
      panel = null; typed = ""; furthest = -1; skipped = false; calAsked = null; wasPhone = phone();
      steps = build();
      root.classList.add("show");
      document.body.classList.add("coach-open", "guide-open");
      document.addEventListener("input", onInput, true);
      document.addEventListener("click", onClick, true);
      document.addEventListener("keydown", onKey, true);
      window.addEventListener("resize", place);
      if (window.visualViewport) window.visualViewport.addEventListener("resize", place);
      go(0);
      restart();
    };
  })();

  // Menu › How to use Do. › Show me in the app; Menu › About › Show the quick tour again
  (function () {
    var b = document.getElementById("tut-coach");
    if (b) b.addEventListener("click", function () { openCoach("menu"); });
  })();
