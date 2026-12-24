  // ── An iPhone on its side: which edge has the island ─────
  // The safe-area insets are the same on both sides, so CSS cannot tell
  // which one the island is on. The way the phone is turned can: turned to
  // the left (90) its top, and the island, is on the left; turned to the
  // right (-90) it is on the right. Unknown leaves the layout as it was.
  (function () {
    var root = document.documentElement;
    function mark() {
      var t = (window.screen && screen.orientation && screen.orientation.type) || "";
      var a = typeof window.orientation === "number" ? window.orientation : null;
      var side = a === 90 ? "left" : a === -90 ? "right"
               : a === null && /landscape-primary/.test(t) ? "left"
               : a === null && /landscape-secondary/.test(t) ? "right" : "";
      root.classList.toggle("island-left", side === "left");
      root.classList.toggle("island-right", side === "right");
    }
    mark();
    window.addEventListener("orientationchange", mark);
    window.addEventListener("resize", mark);
    try { if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener("change", mark); } catch (e) {}
  })();

  // ── The folded iPhone Duo's status pill ─────────────────
  // The shell sets --occl-w and --occl-b and fires "occlusion". This marks
  // whether the open list has risen under the pill, and keeps a measured
  // fallback for a folded Duo whose pill iOS did not describe.
  (function () {
    var root = document.documentElement;
    function px(name) { return parseFloat(getComputedStyle(root).getPropertyValue(name)) || 0; }
    function check() {
      if (NATIVE && !px("--occl-w") && innerWidth >= 460 && innerWidth <= 472 && innerHeight <= 700) {
        root.style.setProperty("--occl-w", "78px");
        root.style.setProperty("--occl-b", "168px");
        root.setAttribute("data-pill", "measured");
      }
      // A status area taller than it is wide is the pill down the side
      // (closed, or open in landscape): the controls go under it. Wider
      // than tall is the bar across the top (open and upright): the
      // controls go in a row beside it.
      var reach = px("--occl-w"), depth = px("--occl-b");
      var had = root.classList.contains("has-pill"), has = reach > 0 && depth >= reach;
      var hadTop = root.classList.contains("pill-top"), top = reach > 0 && depth < reach;
      root.classList.toggle("has-pill", has);
      root.classList.toggle("pill-top", top);
      if (hadTop !== top) setTimeout(function () { window.dispatchEvent(new Event("resize")); }, 0);
      // remembered per screen size, so the next launch starts in the right
      // layout instead of moving into it
      try {
        var seen = JSON.parse(localStorage.getItem("dia_todo_pill_v1") || "{}");
        var key = innerWidth + "x" + innerHeight, old = JSON.stringify(seen[key] || null);
        if (reach > 0) seen[key] = { w: reach, b: depth }; else delete seen[key];
        if (JSON.stringify(seen[key] || null) !== old) localStorage.setItem("dia_todo_pill_v1", JSON.stringify(seen));
      } catch (e) { /* storage blocked: it just is not remembered */ }
      // the deck measures its cards on resize; their height just changed
      if (had !== has) setTimeout(function () { window.dispatchEvent(new Event("resize")); }, 0);
      fitRail(has, top, reach, depth);
      var layout = document.querySelector(".layout");
      var panel = document.querySelector(".panel.expanded");
      if (layout) {
        root.classList.toggle("pill-panel", !!panel && px("--occl-w") > 0 && panel.getBoundingClientRect().top < px("--occl-b") - 14);
        layout.classList.toggle("pill-over-panel",
          // a few points of overlap only touch the two rounded corners
          !!panel && px("--occl-w") > 0 && panel.getBoundingClientRect().top < px("--occl-b") - 14);
      }
      var note = document.getElementById("pill-text");
      if (note) {
        note.textContent = px("--occl-w")
          ? "Covered corner: " + px("--occl-w") + " × " + px("--occl-b") + (root.getAttribute("data-pill") ? " (fallback)" : "") + ". "
          : "";
      }
    }
    // The round buttons beside the status area (the Duo open) take the
    // room there is. In a column they stand under it and must all fit above
    // the bottom of the screen; in a row they stand to the left of it and
    // must all fit before it. A tall status area (a Live Activity, the
    // clock and Wi-Fi) left Menu off the bottom in 1.4, with the bell as a
    // seventh button. Up to the full size (52 in a column, 46 in a row),
    // smaller when it does not fit, and never under the status icons.
    var railWas = "";
    function fitRail(has, top, reach, depth) {
      var bar = document.querySelector(".toolbar");
      if (!bar) return;
      var n = [].filter.call(bar.querySelectorAll(".toolbar-btn"), function (b) {
        return getComputedStyle(b).display !== "none";
      }).length || 1;
      var b, g, want;
      if (has) {
        var room = innerHeight - (depth + 14) - 24;   // the last name, and a margin, under the last button
        b = Math.min(52, room / (n + (n - 1) * 0.365));
        g = Math.max(14, b * 0.365);
        b = Math.max(30, Math.min(b, (room - (n - 1) * g) / n));
        want = b.toFixed(1) + "|" + g.toFixed(1);
      } else if (top) {
        // the row also holds the title ("My lists") and the small marks
        // beside it: each takes its width and a gap
        var across = innerWidth - 24 - (reach + 10), others = 0;
        [].forEach.call(bar.children, function (c) {
          var cs = getComputedStyle(c);
          if (c.classList.contains("toolbar-btn") || c.hidden || cs.display === "none" || cs.position === "fixed" || cs.position === "absolute") return;
          across -= c.getBoundingClientRect().width; others++;
        });
        g = 12;
        across -= others * g;
        b = Math.min(46, (across - (n - 1) * g) / n);
        if (b < 34) { g = 6; b = Math.min(46, (across - (n - 1) * g) / n); }
        b = Math.max(28, b);
        want = b.toFixed(1) + "|" + g.toFixed(1);
      } else want = "";
      if (want === railWas) return;
      railWas = want;
      // so small that the names under them would run into each other: the
      // symbols alone (each still has its name for VoiceOver)
      root.classList.toggle("rail-tight", !!want && top && b < 36);
      if (!want) { root.style.removeProperty("--rail-b"); root.style.removeProperty("--rail-g"); return; }
      root.style.setProperty("--rail-b", b.toFixed(1) + "px");
      root.style.setProperty("--rail-g", g.toFixed(1) + "px");
    }
    // a button that comes and goes (Undo) changes how many have to fit
    try {
      var barEl = document.querySelector(".toolbar");
      if (barEl && window.MutationObserver) new MutationObserver(function () { check(); })
        .observe(barEl, { attributes: true, subtree: true, attributeFilter: ["hidden", "style", "class"] });
    } catch (e) {}

    // Partly folded, the screen has a fold down the middle. The lists are
    // dealt out to the two halves so that none of them sits on it: the
    // shell hands over where the fold starts and ends (--fold-l, --fold-r).
    function fitFold() {
      var grid = document.querySelector(".panels");
      if (!grid) return;
      var fl = px("--fold-l"), fr = px("--fold-r");
      var shown = [].filter.call(grid.children, function (el) { return el.offsetWidth > 0 || el.style.marginLeft; });
      shown.forEach(function (el) { el.style.marginLeft = ""; });
      var box = grid.getBoundingClientRect();
      var n = shown.length, gap = parseFloat(getComputedStyle(grid).columnGap) || 0;
      var left = fl - box.left, right = box.right - fr;
      if (!(fr > fl) || innerWidth <= 600 || n < 2 || left < 120 || right < 120) {
        grid.style.gridTemplateColumns = "";
        root.classList.remove("has-fold");
        return;
      }
      var k = Math.min(n - 1, Math.max(1, Math.round(n * left / (left + right))));
      var wl = (left - gap * (k - 1)) / k, wr = (right - gap * (n - k - 1)) / (n - k);
      grid.style.gridTemplateColumns = "repeat(" + k + ", " + wl.toFixed(1) + "px) repeat(" + (n - k) + ", " + wr.toFixed(1) + "px)";
      shown[k].style.marginLeft = Math.max(0, fr - fl - gap).toFixed(1) + "px";
      root.classList.add("has-fold");
    }
    window.addEventListener("occlusion", function () { root.removeAttribute("data-pill"); check(); fitFold(); });
    window.addEventListener("resize", function () { setTimeout(fitFold, 0); });
    // a column shown or hidden changes how the lists divide
    document.addEventListener("click", function () { setTimeout(fitFold, 80); }, true);
    setTimeout(fitFold, 900);
    window.addEventListener("resize", check);
    window.addEventListener("deck-moved", function () { check(); setTimeout(check, 350); });
    document.addEventListener("transitionend", check, true);
    setTimeout(check, 800);
    setTimeout(check, 3000);
  })();

  // ── Pull-to-refresh (touch devices) ──────────────────────

  (function () {
    var THRESHOLD = 75; // px of pull needed to trigger a refresh
    var indicator = document.getElementById("ptr-indicator");
    var arrow = indicator.querySelector(".ptr-arrow");
    var startY = null;
    var pulling = false;
    var refreshing = false;

    // The page itself barely scrolls: the calendar, Today and the lists each
    // scroll inside their own box. A pull only means "refresh" when the page,
    // every box under the finger, and every box in the open card are at their
    // top. Otherwise a finger moving down is scrolling back up through the
    // day, and reloading there threw people out of the calendar mid-scroll.
    // The open card counts wherever the finger lands, because the date strip
    // sits above the hours and a drag that starts on it is still a scroll.
    var pullFrom = null;
    var openViews = [document.getElementById("panels"), document.getElementById("today")];
    function scrolledWithin(root) {
      if (!root) return false;
      if (root.scrollTop > 0) return true;
      var all = root.getElementsByTagName("*");
      for (var i = 0; i < all.length; i++) if (all[i].scrollTop > 0) return true;
      return false;
    }
    function atTop() {
      if ((document.scrollingElement || document.documentElement).scrollTop > 0) return false;
      for (var n = pullFrom; n && n.nodeType === 1 && n !== document.body; n = n.parentElement) {
        if (n.scrollTop > 0) return false;
      }
      return !openViews.some(scrolledWithin);
    }

    document.addEventListener("touchstart", function (e) {
      pullFrom = e.target;
      if (refreshing || !atTop()) return;
      // Down on the cards spreads the deck. Without this, the same pull
      // would also reload the app out from under it.
      if (e.target && e.target.closest && e.target.closest("#card-fan")) return;
      // A sheet over the app (Sync, Search, the list pickers, the guide, a
      // new calendar entry) is its own page: pulling it down means scrolling
      // it or nothing, never reloading the app underneath and losing it.
      if (document.querySelector(".modal-overlay.show, .guide.show, .coach.show")) return;
      if (e.target && e.target.closest && e.target.closest(".modal-overlay, .guide, .cal-new")) return;
      startY = e.touches[0].clientY;
      pulling = true;
      indicator.classList.remove("snap");
    }, { passive: true });

    document.addEventListener("touchmove", function (e) {
      if (!pulling || refreshing || startY === null) return;
      // 1.9: a task being dragged down a list is not a pull to reload
      if (window.__doDragging) { pulling = false; startY = null; indicator.style.top = "-54px"; indicator.classList.remove("ready"); return; }
      var dy = e.touches[0].clientY - startY;
      if (dy <= 0 || !atTop()) {
        indicator.style.top = "-54px";
        indicator.classList.remove("ready");
        return;
      }
      var pull = Math.min(dy * 0.5, 110);
      indicator.style.top = (pull - 48) + "px";
      arrow.style.transform = "rotate(" + pull * 3 + "deg)";
      indicator.classList.toggle("ready", dy >= THRESHOLD);
    }, { passive: true });

    document.addEventListener("touchend", function (e) {
      if (!pulling || refreshing || startY === null) return;
      var dy = e.changedTouches[0].clientY - startY;
      pulling = false;
      startY = null;
      indicator.classList.add("snap");
      if (dy >= THRESHOLD && atTop()) {
        refreshing = true;
        indicator.classList.add("spinning");
        indicator.style.top = "14px";
        setTimeout(function () { location.reload(); }, 350);
      } else {
        indicator.classList.remove("ready");
        indicator.style.top = "-54px";
      }
    }, { passive: true });
  })();

