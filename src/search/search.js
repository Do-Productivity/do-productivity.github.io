  // ── Search ───────────────────────────────────────────────
  // Three lists, a completed drawer that keeps everything, a trash that keeps
  // it for thirty days, notes hanging off tasks and steps inside scheduled
  // work: by now most of what you have written is not on screen. This reads
  // all of it in one pass — nothing is indexed ahead of time, because even a
  // few thousand rows is a millisecond and an index is one more thing that
  // can go stale.
  (function () {
    var modal = document.getElementById("search-modal");
    var input = document.getElementById("search-input");
    var listEl = document.getElementById("search-results");
    var countEl = document.getElementById("search-count");
    var btn = document.getElementById("search-btn");
    if (!modal || !input || !listEl) return;

    var results = [];
    var sel = 0;

    function phoneLayout() {
      return window.matchMedia("(max-width: 600px)").matches;
    }

    function gather() {
      var out = [];
      taskLists().forEach(function (l) {
        var mine = loadTasks(l.storageKey), movedOn = movedAway(l.id, mine);
        mine.forEach(function (t) {
          if (movedOn[t.id]) return;       // found in the list it was moved to (1.7)
          out.push({
            kind: "task", text: t.text, id: t.id, listId: l.id, listTitle: l.title,
            state: t.deleted ? "deleted" : (t.done ? "done" : "open"),
            due: t.due || null, tz: t.tz || "",
            len: lengthNote(t)       // "until 7pm", "all day" (1.7)
          });
        });
      });
      var taskText = {};
      out.forEach(function (r) { if (r.id) taskText[r.id] = r.text; });

      loadNotes().forEach(function (n) {
        out.push({
          kind: "note", text: n.text, id: n.id, listId: "notes", listTitle: builtinName("notes").title,
          state: n.deleted ? "deleted" : (n.done ? "done" : "open"),
          parent: n.taskId ? taskText[n.taskId] : null
        });
      });

      loadScheduled().forEach(function (w) {
        if (w.deleted) return;       // same: nothing renders a deleted one
        out.push({
          kind: "sched", text: w.name, id: w.id, listId: "runs", listTitle: "Scheduled",
          state: isRepeating(w) ? "open" : (wsFinished(w) ? "done" : "open"),
          due: w.dueAt || null
        });
        (w.steps || []).forEach(function (st) {
          out.push({
            kind: "step", text: st.text, id: st.id, schedId: w.id,
            listId: "runs", listTitle: "Scheduled",
            state: st.done ? "done" : "open",
            parent: w.name
          });
        });
      });
      return out;
    }

    var RANK = { open: 0, done: 1, deleted: 2 };

    function run(q) {
      var needle = q.trim().toLowerCase();
      if (!needle) return [];
      var hits = [];
      gather().forEach(function (r) {
        var at = (r.text || "").toLowerCase().indexOf(needle);
        if (at === -1) return;
        r.at = at;
        // a word that STARTS with what you typed is almost always the one
        // you meant, and an open item beats one you have already finished
        var startsWord = at === 0 || /[^a-z0-9]/.test(r.text[at - 1].toLowerCase());
        r.score = RANK[r.state] * 10 + (startsWord ? 0 : 3) + Math.min(at, 9) / 100;
        hits.push(r);
      });
      hits.sort(function (a, b) { return a.score - b.score; });
      return hits.slice(0, 60);
    }

    function highlight(text, at, len) {
      var frag = document.createDocumentFragment();
      frag.appendChild(document.createTextNode(text.slice(0, at)));
      var m = document.createElement("mark");
      m.textContent = text.slice(at, at + len);
      frag.appendChild(m);
      frag.appendChild(document.createTextNode(text.slice(at + len)));
      return frag;
    }

    function metaFor(r) {
      var bits = [r.listTitle];
      if (r.kind === "note") bits.push(r.parent ? "note on \u201c" + r.parent + "\u201d" : "loose note");
      if (r.kind === "step") bits.push("step in \u201c" + r.parent + "\u201d");
      if (r.state === "done") bits.push("completed");
      if (r.state === "deleted") bits.push("deleted");
      if (r.due) {
        var zn = tzNote(r.due, r.tz);
        bits.push("due " + formatDateTime(r.due) + (zn ? " \u00b7 " + zn : "") + (r.len ? " \u00b7 " + r.len : ""));
      }
      return bits;
    }

    function render(q) {
      listEl.textContent = "";
      sel = 0;
      if (!q.trim()) {
        countEl.textContent = "";
        listEl.appendChild(el("div", "sr-empty",
          "Everything is searched: open, completed, deleted, notes and scheduled steps."));
        return;
      }
      if (!results.length) {
        countEl.textContent = "no matches";
        listEl.appendChild(el("div", "sr-empty", "Nothing matches \u201c" + q.trim() + "\u201d."));
        return;
      }
      countEl.textContent = results.length + (results.length === 1 ? " match" : " matches");
      // grouped by list, in the lists' own order; a few each, the rest a tap away
      var order = PANEL_IDS.slice();
      var groups = {};
      results.forEach(function (r) {
        var g = r.kind === "note" ? "notes" : r.listId;
        if (!groups[g]) { groups[g] = []; if (order.indexOf(g) === -1) order.push(g); }
        groups[g].push(r);
      });
      var few = results.length > 6 ? 3 : 99;
      order.forEach(function (g) {
        var rs = groups[g];
        if (!rs) return;
        var box = el("div", "sr-group");
        var head = el("div", "sr-ghead");
        var dot = el("span", "sr-gdot");
        try { dot.style.background = tint((PANEL_META[g] || {}).tint || "amber").solid; } catch (e) {}
        head.appendChild(dot);
        head.appendChild(el("span", null, rs[0].listTitle || g));
        head.appendChild(el("span", "sr-gcount", String(rs.length)));
        box.appendChild(head);
        var showAll = !!openGroups[g] || rs.length <= few + 1;
        rs.forEach(function (r, i) { if (showAll || i < few) box.appendChild(itemFor(r, q)); });
        if (!showAll) {
          var more = el("button", "sr-more", "Show " + (rs.length - few) + " more in " + (rs[0].listTitle || g) + " \u203a");
          more.type = "button";
          more.addEventListener("click", function () {
            openGroups[g] = true;
            var keep = selKey();
            render(input.value);
            selectKey(keep);
          });
          box.appendChild(more);
        }
        listEl.appendChild(box);
      });
      var first = listEl.querySelector(".sr-item");
      if (first) first.classList.add("sel");
    }

    var openGroups = {};
    function keyOf(r) { return r.kind + ":" + r.id + ":" + r.listId; }
    function selKey() {
      var items = listEl.querySelectorAll(".sr-item");
      return items[sel] ? items[sel].getAttribute("data-key") : null;
    }
    function selectKey(k) {
      var items = listEl.querySelectorAll(".sr-item");
      [].forEach.call(items, function (x) { x.classList.remove("sel"); });
      var i = [].map.call(items, function (x) { return x.getAttribute("data-key"); }).indexOf(k);
      sel = i === -1 ? 0 : i;
      if (items[sel]) { items[sel].classList.add("sel"); items[sel].scrollIntoView({ block: "nearest" }); }
    }
    function itemFor(r, q) {
        var item = el("button", "sr-item" +
          (r.state === "done" ? " is-done" : "") +
          (r.state === "deleted" ? " is-deleted" : ""));
        item.type = "button";
        item.setAttribute("data-key", keyOf(r));
        var line = el("span", "sr-text");
        line.appendChild(highlight(r.text, r.at, q.trim().length));
        item.appendChild(line);
        // the list's name is the heading above; the line under a row says
        // only what the heading does not
        var bits = metaFor(r).slice(1);
        if (bits.length) item.appendChild(el("span", "sr-meta", bits.join("  \u00b7  ")));
        item.addEventListener("click", function () { go(r); });
        return item;
    }

    function moveSel(d) {
      var items = listEl.querySelectorAll(".sr-item");
      if (!items.length) return;
      items[sel].classList.remove("sel");
      sel = (sel + d + items.length) % items.length;
      items[sel].classList.add("sel");
      items[sel].scrollIntoView({ block: "nearest" });
    }

    // ── landing on the thing you found ──
    function flash(node) {
      if (!node) return;
      node.classList.remove("hit");
      void node.offsetWidth;           // restart the animation on a re-hit
      node.classList.add("hit");
      node.scrollIntoView({ behavior: "smooth", block: "center" });
      setTimeout(function () { node.classList.remove("hit"); }, 2000);
    }

    // A completed or deleted row is rendered but sits inside a shut drawer.
    // Clicking the drawer's own toggle is what opens it, because the panel
    // keeps that state in a closure — setting the class would be undone by
    // the next render.
    function openDrawerFor(node, listId) {
      var sec = node.closest(".completed-section");
      if (!sec || sec.classList.contains("open")) return false;
      var toggle = sec.querySelector(".completed-toggle");
      if (!toggle) return false;
      // Everything about the drawer has to be read BEFORE the click: the
      // toggle re-renders the panel, which detaches this node, and a
      // detached node's closest() is null.
      var trash = sec.classList.contains("trash");
      toggle.click();
      return { listId: listId, trash: trash,
               label: trash ? "Recently deleted" : "Completed" };
    }

    // A result takes you somewhere: another list, Today shut, sometimes a
    // drawer opened. A tester tapped one and had no way back to the
    // results, so search now keeps a short trail. Back puts away the drawer
    // it opened and brings the search back with the same words and the
    // same row picked; closing the search from there returns you to where
    // you were before you started searching. Escape is the same Back.
    var lastOpened = null;
    var undoBtn = document.getElementById("undo-drawer");
    var origin = null;      // where you were when the search first opened
    var trail = null;       // the search a result was picked from
    var returning = false;  // the sheet is open again by Back

    function showUndo(opened) { lastOpened = opened; }
    function showBack(on) { if (undoBtn) undoBtn.hidden = !on; }

    function currentTab() {
      var m = /\bshow-([\w-]+)/.exec(panelsRoot.className);
      return m ? m[1] : null;
    }
    function here() { return { tab: currentTab(), today: todayOpen, y: window.scrollY }; }
    function backTo(o) {
      if (!o) return;
      if (o.today !== todayOpen) showToday(o.today);
      if (phoneLayout() && o.tab && o.tab !== currentTab()) setMobileTab(o.tab);
      setTimeout(function () { window.scrollTo(0, o.y || 0); }, 0);
    }

    function closeLastDrawer() {
      if (!lastOpened) return false;
      // 1.8: a result in another tab opened that tab; Back goes to the one before
      if (lastOpened.whenBack) {
        var tabs = whenTabsOf[lastOpened.listId], was = lastOpened.whenBack;
        showUndo(null);
        if (tabs) tabs.set(was);
        return !!tabs;
      }
      var p = panelEl(lastOpened.listId);
      var sec = p && p.querySelector(lastOpened.trash
        ? ".completed-section.trash" : ".completed-section:not(.trash)");
      showUndo(null);
      if (!sec || !sec.classList.contains("open")) return false;
      var toggle = sec.querySelector(".completed-toggle");
      if (!toggle) return false;
      toggle.click();
      return true;
    }

    function back() {
      if (!trail) return false;
      closeLastDrawer();
      showBack(false);
      var t = trail;
      modal.classList.add("show");
      input.value = t.query;
      paintClear();
      openGroups = t.open || {};
      results = run(t.query);
      render(t.query);
      selectKey(t.key);
      returning = true;
      setTimeout(function () { input.focus(); }, 30);
      return true;
    }
    if (undoBtn) undoBtn.addEventListener("click", function () { back(); });

    function find(panel, attr, id) {
      return panel.querySelector("[data-" + attr + '="' + id + '"]');
    }

    function go(r) {
      trail = { query: input.value, key: keyOf(r), open: JSON.parse(JSON.stringify(openGroups)) };
      returning = false;
      modal.classList.remove("show");
      showBack(true);
      // the Scheduled column can be put away; a result from it brings it back
      if (r.listId === "runs" && document.body.classList.contains("hide-runs") && !phoneLayout()) {
        localStorage.setItem(RUNS_KEY, "1");
        applyRunsVisibility();
      }
      // and one from a list put away brings that list back
      showList(r.kind === "note" ? "notes" : r.listId);
      if (document.body.classList.contains("view-today")) showToday(false);
      // Notes can be filtered down to a single task by the badge on a task
      // row. A note from any other task is then not rendered, so drop the
      // filter before going looking for it.
      if (r.kind === "note" && noteFilterTaskId) {
        noteFilterTaskId = null;
        refreshNotesUI();
      }
      if (phoneLayout()) setMobileTab(r.listId);

      setTimeout(function () {
        var panel = panelEl(r.listId);
        if (!panel) return;
        panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
        var attr = r.kind === "task" ? "task-id"
                 : r.kind === "note" ? "note-id"
                 : r.kind === "step" ? "step-id" : "sched-id";
        var node = find(panel, attr, r.id);
        if (!node) { flashStatus("Opened " + r.listTitle + " \u2014 the row has moved."); return; }
        // 1.8: in another tab (This month, Later): that tab opens
        var offRow = node.closest(".when-off[data-when]") || (node.classList.contains("when-off") ? node : null);
        if (offRow && whenTabsOf[r.listId]) {
          var tabs = whenTabsOf[r.listId], was = tabs.get();
          tabs.set(offRow.dataset.when);
          showUndo({ listId: r.listId, whenBack: was, label: whenLabel(offRow.dataset.when) });
          setTimeout(function () { flash(find(panel, attr, r.id)); }, 90);
          return;
        }
        var opened = openDrawerFor(node, r.listId);
        if (opened) {
          // the chip says what happened and undoes it; a status line as well
          // was just noise, and on a phone its flex:1 wrapped the toolbar
          // onto a second row
          showUndo(opened);
          // the drawer re-rendered, so the row object is a new one
          setTimeout(function () { flash(find(panel, attr, r.id)); }, 90);
          return;
        }
        flash(node);
      }, phoneLayout() ? 230 : 40);
    }

    // ── open / close ──
    function open() {
      closeLastDrawer();     // one search, one drawer — they must not pile up
      showBack(false);
      trail = null; returning = false;
      origin = here();
      modal.classList.add("show");
      input.value = "";
      openGroups = {};
      paintClear();
      results = [];
      render("");
      setTimeout(function () { input.focus(); }, 30);
    }
    function close() {
      if (!modal.classList.contains("show")) return;
      modal.classList.remove("show");
      // shut after Back: all the way back to where the search began
      if (returning) { returning = false; trail = null; backTo(origin); }
    }
    // On a phone the sheet covers the whole screen, so the "tap the
    // backdrop" exit has no backdrop to tap, and Escape needs a keyboard
    // the device does not have. Without this the only way out was to pull
    // the page down hard enough to trigger a refresh.
    var closeBtn = document.getElementById("search-close");
    if (closeBtn) closeBtn.addEventListener("click", close);

    var clearBtn = document.getElementById("search-clear");
    function paintClear() { if (clearBtn) clearBtn.hidden = !input.value; }
    if (clearBtn) clearBtn.addEventListener("click", function () {
      input.value = ""; openGroups = {}; paintClear();
      results = []; render(""); input.focus();
    });
    input.addEventListener("input", function () {
      openGroups = {};
      paintClear();
      results = run(input.value);
      render(input.value);
    });

    input.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown") { e.preventDefault(); moveSel(1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); moveSel(-1); }
      else if (e.key === "Enter") {
        e.preventDefault();
        var picked = listEl.querySelectorAll(".sr-item")[sel];
        if (picked) picked.click();
      } else if (e.key === "Escape") { close(); }
    });

    modal.addEventListener("click", function (e) { if (e.target === modal) close(); });
    if (btn) btn.addEventListener("click", open);

    document.addEventListener("keydown", function (e) {
      if (modal.classList.contains("show")) {
        if (e.key === "Escape") close();
        return;
      }
      // Escape with the search shut is Back, while there is one
      if (e.key === "Escape" && trail && undoBtn && !undoBtn.hidden) {
        var tg = e.target;
        if (!(tg && (tg.tagName === "INPUT" || tg.tagName === "TEXTAREA"))) {
          if (back()) { e.preventDefault(); return; }
        }
      }
      var t = e.target;
      var typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && (e.key === "k" || e.key === "K")) { e.preventDefault(); open(); return; }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "/") { e.preventDefault(); open(); }
    });
  })();

