  // ── Holding a task and dropping it on another list (1.9) ──────────
  // Ahmed, 21 Dec 2026, from the ideas for the cards: "Drag a task onto a
  // card". Hold a task still for a moment and it lifts off the list; a row
  // of the other lists, each a small card in its colour, comes down over
  // the top of the screen. Drop the task on one and it moves there, as the
  // → button beside it does. On a wide screen (the open Duo, an iPad, a
  // computer) the other columns take it too. Let go anywhere else and it
  // goes back. A mouse needs no wait: press and drag.
  (function () {
    var HOLD = 420;
    var g = null;            // the drag under way, if any

    function haptic(style) {
      var H = plug("Haptics");
      if (!H || !H.impact) return;
      try { var p = H.impact({ style: style }); if (p && p.catch) p.catch(function () {}); } catch (e) {}
    }

    // the row's list and task, if it is an open task that could move
    function source(row) {
      if (!row || !row.dataset || !row.dataset.taskId) return null;
      var panel = row.closest(".panel");
      if (!panel) return null;
      var id = null;
      PANEL_IDS.forEach(function (k) { if (panelEl(k) === panel) id = k; });
      var pm = id && panelMoves[id];
      if (!pm || !pm.send || !pm.isOpen(row.dataset.taskId)) return null;
      var others = taskLists().filter(function (l) { return l.id !== id && panelMoves[l.id]; });
      if (!others.length) return null;
      var text = row.querySelector(".task-text");
      return { from: id, task: row.dataset.taskId, text: text ? text.textContent : "", others: others };
    }

    function lift(row, src, x, y) {
      window.__doDragging = true;
      document.body.classList.add("do-dragging");
      haptic("MEDIUM");
      row.classList.add("td-lifted");
      var ghost = el("div", "td-ghost", src.text);
      document.body.appendChild(ghost);
      // the other lists, as small cards across the top
      var bar = el("div", "td-bar");
      bar.setAttribute("role", "list");
      bar.appendChild(el("div", "td-bartitle", T("Drop on a list to move it there")));
      var row2 = el("div", "td-cards");
      src.others.forEach(function (l) {
        var c = el("div", "td-card");
        c.setAttribute("role", "listitem");
        var t = tint(l.tint || "amber");
        c.style.setProperty("--ca", t.a || t.solid);
        c.style.setProperty("--cb", t.b || t.solid);
        c.appendChild(el("span", "td-cardname", l.title));
        c._to = l.id;
        row2.appendChild(c);
      });
      bar.appendChild(row2);
      document.body.appendChild(bar);
      void bar.offsetWidth;
      bar.classList.add("show");
      g.row = row; g.src = src; g.ghost = ghost; g.bar = bar; g.lifted = true; g.over = null;
      move(x, y);
    }

    function targetAt(x, y) {
      var hit = null;
      [].forEach.call(g.bar.querySelectorAll(".td-card"), function (c) {
        var r = c.getBoundingClientRect();
        if (x >= r.left - 6 && x <= r.right + 6 && y >= r.top - 10 && y <= r.bottom + 10) hit = { el: c, to: c._to };
      });
      if (hit) return hit;
      // wide screens: another list's column
      if (!onPhone()) {
        g.src.others.forEach(function (l) {
          var p = panelEl(l.id);
          if (!p || !p.offsetParent) return;
          var r = p.getBoundingClientRect();
          if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) hit = { el: p, to: l.id };
        });
      }
      return hit;
    }

    function move(x, y) {
      g.x = x; g.y = y;
      g.ghost.style.transform = "translate3d(" + Math.round(x - 30) + "px," + Math.round(y - 26) + "px,0) rotate(-3deg)";
      var t = targetAt(x, y);
      var was = g.over;
      if ((t && t.el) !== (was && was.el)) {
        if (was) was.el.classList.remove("td-over");
        if (t) { t.el.classList.add("td-over"); haptic("LIGHT"); }
        g.over = t;
      }
    }

    function end(drop) {
      var d = g;
      g = null;
      document.removeEventListener("touchmove", block, { passive: false });
      if (!d || !d.lifted) return;
      window.__doDragging = false;
      document.body.classList.remove("do-dragging");
      d.row.classList.remove("td-lifted");
      d.row._dropped = Date.now();
      if (d.over) d.over.el.classList.remove("td-over");
      d.ghost.remove();
      d.bar.classList.remove("show");
      setTimeout(function () { d.bar.remove(); }, 220);
      if (drop && d.over) {
        haptic("LIGHT");
        panelMoves[d.src.from].send(d.src.task, d.over.to);
      }
    }

    function block(e) { if (g && g.lifted) e.preventDefault(); }

    // where a finger or a mouse can start it: the words of a task, not its
    // buttons and not a box being typed in
    function startRow(t) {
      if (!t || !t.closest) return null;
      if (t.closest("input, textarea, select, button, .task-actions, .task-circle, .due-bell, .note-pic, .team-chip")) {
        // the words of the task are a <div>; its circle and buttons stay theirs
        if (!t.closest(".task-text")) return null;
      }
      var row = t.closest(".task-row");
      if (!row || row.closest(".completed-list, .deleted-list, .done-drawer")) return null;
      return row;
    }

    panelsRoot.addEventListener("touchstart", function (e) {
      if (g || e.touches.length !== 1) return;
      var row = startRow(e.target);
      if (!row) return;
      var src = source(row);
      if (!src) return;
      var t0 = e.touches[0];
      g = { sx: t0.clientX, sy: t0.clientY, lifted: false };
      document.addEventListener("touchmove", block, { passive: false });
      g.timer = setTimeout(function () {
        if (!g || g.lifted) return;
        lift(row, src, g.sx, g.sy);
      }, HOLD);
    }, { passive: true });

    panelsRoot.addEventListener("touchmove", function (e) {
      if (!g) return;
      var t = e.touches[0];
      if (!g.lifted) {
        if (Math.abs(t.clientX - g.sx) > 8 || Math.abs(t.clientY - g.sy) > 8) { clearTimeout(g.timer); end(false); }
        return;
      }
      e.preventDefault();
      move(t.clientX, t.clientY);
    }, { passive: false });

    function touchDone(drop) {
      return function () {
        if (!g) return;
        clearTimeout(g.timer);
        end(drop);
      };
    }
    panelsRoot.addEventListener("touchend", touchDone(true));
    panelsRoot.addEventListener("touchcancel", touchDone(false));

    // a lifted row does not also open its words for editing, or a menu
    panelsRoot.addEventListener("click", function (e) {
      var row = e.target.closest && e.target.closest(".task-row");
      if (row && row._dropped && Date.now() - row._dropped < 600) { e.stopPropagation(); e.preventDefault(); }
    }, true);
    panelsRoot.addEventListener("contextmenu", function (e) {
      if (g || (e.target.closest && e.target.closest(".task-row.td-lifted"))) e.preventDefault();
    });

    // the mouse: press on a task's words and drag
    panelsRoot.addEventListener("mousedown", function (e) {
      if (g || e.button !== 0) return;
      if (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) return;
      var row = startRow(e.target);
      if (!row) return;
      var src = source(row);
      if (!src) return;
      var sx = e.clientX, sy = e.clientY;
      function mm(ev) {
        if (!g) {
          if (Math.abs(ev.clientX - sx) < 6 && Math.abs(ev.clientY - sy) < 6) return;
          g = { sx: sx, sy: sy, lifted: false };
          lift(row, src, ev.clientX, ev.clientY);
        }
        ev.preventDefault();
        move(ev.clientX, ev.clientY);
      }
      function mu() {
        document.removeEventListener("mousemove", mm);
        document.removeEventListener("mouseup", mu);
        if (g) end(true);
      }
      document.addEventListener("mousemove", mm);
      document.addEventListener("mouseup", mu);
    });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && g) end(false); });
  })();
