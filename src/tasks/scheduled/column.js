  // Runs made before this existed wrote their steps into Notes. Lift them
  // out: the run keeps its state, and the notes that were never notes are
  // withdrawn from the notebook they should not have been in.
  // Earlier shapes of this feature kept the steps in Notes, then in a run
  // that leaned on a task in a list, with a separate library of runbooks
  // behind a modal. All of it collapses into one object. Run once.
  (function migrateToScheduled() {
    var FLAG = "dia_todo_ws_migrated_v2";
    try { if (localStorage.getItem(FLAG)) return; } catch (e) { return; }
    var now = Date.now();
    var raw = [];
    try { raw = JSON.parse(localStorage.getItem(WS_KEY) || "[]") || []; } catch (e) { raw = []; }
    var all = normalizeScheduled(raw);
    var legacy = {};
    raw.forEach(function (r) {
      if (r && r.id) legacy[r.id] = { taskId: r.taskId, listId: r.listId };
    });
    var changed = false;

    // A run used to borrow its deadline and repeat from a task; take them
    // onto the scheduled task and retire the list task, always a second
    // copy of the same piece of work.
    all.forEach(function (w) {
      var link = legacy[w.id] || {};
      w.taskId = link.taskId;
      w.listId = link.listId;
      if (w.dueAt || !w.taskId || !w.listId) { delete w.taskId; delete w.listId; return; }
      var key = keyForListId(w.listId);
      var tasks = loadTasks(key);
      var task = tasks.filter(function (t) { return t.id === w.taskId; })[0];
      if (!task) return;
      w.dueAt = task.due;
      if (task.rep) w.rep = normalizeRep(task.rep);
      if (!w.startAt) w.startAt = task.due;
      w.mt = now;
      task.deleted = true;
      task.deletedAt = now;
      task.mt = now;
      saveTasks(key, tasks);
      delete w.taskId;
      delete w.listId;
      changed = true;
    });

    // Runbooks that were written but never started keep their steps.
    try {
      var books = JSON.parse(localStorage.getItem("dia_todo_runbooks_v1") || "[]");
      if (Array.isArray(books)) {
        books.forEach(function (b) {
          if (!b || b.deleted || !b.name || !Array.isArray(b.steps) || !b.steps.length) return;
          var already = all.some(function (w) { return !w.deleted && w.name === b.name; });
          if (already) return;
          var w = newScheduled(b.name);
          var days = (typeof b.days === "number" && b.days >= 1) ? Math.round(b.days) : 1;
          var end = new Date(w.startAt);
          end.setDate(end.getDate() + (days - 1));
          w.dueAt = end.getTime();
          w.steps = b.steps.map(function (t, i) { return wsStep(String(t), w.id, i); });
          var r = normalizeRep(b.rep);
          if (r) w.rep = r;
          all.push(w);
          changed = true;
        });
      }
    } catch (e) { /* nothing worth rescuing */ }

    if (changed) saveScheduled(all);
    try {
      localStorage.removeItem("dia_todo_runbooks_v1");
      localStorage.setItem(FLAG, "1");
    } catch (e) {}
  })();

  // ── Scheduled tasks: the column ──────────────────────────

  var wsReloaders = [];
  function refreshScheduled() { wsReloaders.forEach(function (fn) { fn(); }); }

  function withScheduled(id, fn) {
    var all = loadScheduled();
    var w = all.filter(function (x) { return x.id === id; })[0];
    if (!w) return;
    fn(w, all);
    saveScheduled(all);
    refreshScheduled();
    renderToday();
  }

  function createScheduledPanel() {
    // The card above this panel is amber unless told otherwise, so the
    // panel is too: a sheet in one colour under a card in another reads
    // as two different things.
    var wsTint = tintFor("runs", "amber");
    var panel = el("section", "panel runs" + (wsTint ? " themed" : ""));
    if (wsTint) {
      panel.style.setProperty("--tint", tint(wsTint).solid);
      panel.style.setProperty("--tint-soft", softTint(tint(wsTint).solid));
    }

    var header = el("div", "panel-header");
    var title = el("h2", "panel-title", builtinName("runs").title);
    title.appendChild(el("span", "dot", "."));
    var headCount = el("span", "panel-count", "0");
    title.appendChild(headCount);
    header.appendChild(title);
    header.appendChild(el("div", "panel-subtitle", builtinName("runs").sub));
    header.appendChild(el("div", "panel-peek"));
    header.appendChild(el("div", "divider"));
    panel.appendChild(header);

    var newRow = el("div", "add-row");
    var newInput = el("input", "add-input");
    newInput.type = "text";
    newInput.placeholder = "New scheduled task\u2026";   // 1.8: once or repeating
    var newBtn = el("button", "add-btn", "Add");
    newRow.appendChild(newInput);
    newRow.appendChild(newBtn);
    panel.appendChild(newRow);

    // 1.5: what is added here repeats. The sheet asks how often and when;
    // nothing is saved until it is closed with Add.
    function addScheduled() {
      if (!mayAdd("runs")) return;   // asked before the sheet, so nothing typed into it is lost
      var name = newInput.value.trim();
      newInput.value = "";
      newInput.blur();
      openRepEditor(null, name);
    }
    newBtn.addEventListener("click", addScheduled);
    newInput.addEventListener("keydown", function (e) {
      if (e.key === "Enter") addScheduled();
    });

    // 1.7: the free plan's one scheduled task is in use. Shown once adding a
    // second has been asked for, under the box where it was typed (which
    // keeps what was typed), and gone again once there is room.
    var limitSpot = el("div", "limit-spot");
    panel.appendChild(limitSpot);
    function drawLimit(show) {
      limitSpot.textContent = "";
      if (!show || !freeBlock("runs")) return;
      var used = loadScheduled().filter(function (w) { return !w.deleted && !w.closedAt; })[0];
      limitSpot.appendChild(planLimitCard("Your free scheduled task is in use",
        (used && used.name ? "\u201c" + used.name + "\u201d already uses it. " : "") +
        "A plan adds as many as you need: meds, rent, bills, check-ups.", "personal", "scheduled"));
    }
    document.addEventListener("do-plan-limit", function (e) { if (e.detail === "runs") drawLimit(true); });

    // 1.8: Next 7 days | This month | Later, as in the lists
    var whenTab = "week";
    var whenTabs = makeWhenTabs(function (k) { whenTab = k; render(); });
    whenTabsOf.runs = { get: function () { return whenTab; }, set: function (k) { whenTab = k; render(); } };
    var filters = el("div", "list-filters runs-filters");
    filters.appendChild(whenTabs.el);
    panel.appendChild(filters);

    var body = el("div", "run-list");
    panel.appendChild(body);

    var closedSection = el("div", "completed-section");
    var toggle = el("button", "completed-toggle");
    toggle.appendChild(el("span", "arrow", "\u25b6"));
    toggle.appendChild(el("span", null, "Finished"));
    var countBadge = el("span", "count-badge", "0");
    toggle.appendChild(countBadge);
    closedSection.appendChild(toggle);
    var closedList = el("div", "completed-list run-done-list");
    closedSection.appendChild(closedList);
    panel.appendChild(closedSection);

    var footer = el("div", "panel-footer");
    var countLabel = el("span", null, "0 to do");
    footer.appendChild(countLabel);
    panel.appendChild(footer);

    var drawerOpen = false;
    toggle.addEventListener("click", function () { drawerOpen = !drawerOpen; render(); });

    // The window and the repeat, edited together — they are the same
    // decision, and this is the only thing that holds them now.
    function editWindow(card, w) {
      if (card.querySelector(".run-window-edit")) return;
      var box = el("div", "run-window-edit");
      var from = el("input", "due-input");
      from.type = "datetime-local";
      if (w.startAt) from.value = toLocalInputValue(w.startAt);
      var to = el("input", "due-input");
      to.type = "datetime-local";
      if (w.dueAt) to.value = toLocalInputValue(w.dueAt);
      var repSel = el("select", "rep-select");
      REP_CHOICES.forEach(function (c) {
        var o = el("option", null, c[1]);
        o.value = c[0];
        repSel.appendChild(o);
      });
      var key = repKey(w.rep);
      repSel.value = (key === "other") ? "" : key;
      var save = el("button", "due-clear", "Save");

      box.appendChild(el("span", "run-window-label", "Starts"));
      box.appendChild(from);
      box.appendChild(el("span", "run-window-label", "Due"));
      box.appendChild(to);
      box.appendChild(repSel);
      box.appendChild(save);

      save.addEventListener("click", function () {
        var startTs = from.value ? new Date(from.value).getTime() : NaN;
        var endTs = to.value ? new Date(to.value).getTime() : NaN;
        var picked = null;
        REP_CHOICES.forEach(function (c) { if (c[0] === repSel.value) picked = c[2]; });
        withScheduled(w.id, function (ws) {
          if (!isNaN(startTs)) ws.startAt = startTs; else delete ws.startAt;
          if (!isNaN(endTs)) ws.dueAt = endTs; else delete ws.dueAt;
          if (picked) {
            ws.rep = { unit: picked.unit };
            if (picked.n) ws.rep.n = picked.n;
            if (ws.dueAt && (ws.rep.unit === "month" || ws.rep.unit === "year")) {
              ws.rep.day = new Date(ws.dueAt).getDate();
            }
          } else {
            delete ws.rep;
          }
          ws.mt = Date.now();
        });
      });

      card.appendChild(box);
      from.focus();
    }

    function card(w, finished) {
      var card = el("div", "run-card" + (finished ? " is-done" : ""));
      card.dataset.schedId = w.id;

      var head = el("div", "run-head");
      var name = el("span", "run-name", w.name);
      name.title = "Rename";
      name.addEventListener("click", function () {
        var input = el("input", "task-edit");
        input.value = w.name;
        head.replaceChild(input, name);
        input.focus();
        input.select();
        var done = false;
        function commit() {
          if (done) return;
          done = true;
          var v = input.value.trim();
          if (v && v !== w.name) {
            withScheduled(w.id, function (ws) { ws.name = v; ws.mt = Date.now(); });
          } else { refreshScheduled(); }
        }
        input.addEventListener("blur", commit);
        input.addEventListener("keydown", function (e) {
          if (e.key === "Enter") commit();
          else if (e.key === "Escape") { done = true; refreshScheduled(); }
        });
      });
      head.appendChild(name);
      head.appendChild(el("span", "run-progress", wsProgress(w) + "/" + w.steps.length));
      card.appendChild(head);

      var meta = el("div", "run-meta");
      var late = w.dueAt && w.dueAt < Date.now() && !finished;
      var when = el("span", "run-window" + (late ? " is-late" : ""),
        (w.startAt ? shortWhen(w.startAt) + " \u2192 " : "") +
        (w.dueAt ? shortWhen(w.dueAt) : "no deadline"));
      when.title = "Change the window and the repeat";
      when.addEventListener("click", function () { editWindow(card, w); });
      meta.appendChild(when);
      if (w.rep) meta.appendChild(el("span", "run-rep", "\u21bb " + repLabel(w.rep)));
      card.appendChild(meta);

      w.steps.forEach(function (st) {
        var row = el("div", "run-step" + (st.done ? " is-done" : ""));
        row.dataset.stepId = st.id;
        var circle = el("button", "task-circle");
        circle.addEventListener("click", function () {
          withScheduled(w.id, function (ws, all) {
            var target = ws.steps.filter(function (x) { return x.id === st.id; })[0];
            if (!target) return;
            if (target.done) { delete target.done; delete target.doneAt; }
            else { target.done = true; target.doneAt = Date.now(); }
            target.mt = Date.now();
            afterScheduledChange(all, ws);
          });
        });
        row.appendChild(circle);
        row.appendChild(el("span", "run-step-text", st.text));
        var kill = el("button", "task-delete", "\u00d7");
        kill.title = "Remove this step";
        kill.addEventListener("click", function () {
          // 1.9: asked first; a step that goes is gone
          askDelete({ single: true, title: T("Remove this step?"),
            note: TF("\u201c{1}\u201d is taken off \u201c{2}\u201d. This cannot be undone.", { 1: st.text, 2: w.name }),
            yes: T("Remove"), go: function () {
          withScheduled(w.id, function (ws, all) {
            ws.steps = ws.steps.filter(function (x) { return x.id !== st.id; });
            afterScheduledChange(all, ws);
          });
          } });
        });
        row.appendChild(kill);
        card.appendChild(row);
      });

      if (!finished) {
        var addStep = el("input", "run-add-step");
        addStep.type = "text";
        addStep.placeholder = "+ add a step";
        addStep.addEventListener("keydown", function (e) {
          if (e.key !== "Enter") return;
          var text = addStep.value.trim();
          if (!text) return;
          withScheduled(w.id, function (ws, all) {
            ws.steps.push(wsStep(text, ws.id, ws.steps.length + "-" + Date.now()));
            afterScheduledChange(all, ws);
          });
        });
        card.appendChild(addStep);
      }

      var acts = el("div", "run-acts");
      var dup = el("button", "runbook-act", "Duplicate");
      dup.title = "Make another just like it";
      dup.addEventListener("click", function () {
        if (!mayAdd("runs")) return;
        var all = loadScheduled();
        var copy = newScheduled(w.name, w.startAt, w.dueAt);
        copy.steps = w.steps.map(function (st, i) { return wsStep(st.text, copy.id, i); });
        if (w.rep) copy.rep = normalizeRep(w.rep);
        all.push(copy);
        saveScheduled(all);
        refreshScheduled();
        renderToday();
      });
      acts.appendChild(dup);
      var del = el("button", "runbook-act danger", "Delete");
      del.title = "Delete this scheduled task and its steps";
      del.addEventListener("click", function () {
        if (!confirm("Delete \u201c" + w.name + "\u201d and its " +
          w.steps.length + " steps?\n\nThis cannot be undone.")) return;
        withScheduled(w.id, function (ws) {
          ws.deleted = true;
          ws.deletedAt = Date.now();
          ws.mt = Date.now();
        });
      });
      acts.appendChild(del);
      card.appendChild(acts);
      return card;
    }

    function render() {
      var all = liveScheduled();
      var now = Date.now();
      var reps = all.filter(isRepeating);
      all = all.filter(function (w) { return !isRepeating(w); });   // made before 1.5, with steps
      var open = all.filter(function (w) { return !wsFinished(w); });
      var closed = all.filter(wsFinished);
      open.sort(function (a, b) { return (a.dueAt || 0) - (b.dueAt || 0); });
      closed.sort(function (a, b) { return (b.closedAt || 0) - (a.closedAt || 0); });

      body.textContent = "";
      var counts = { week: 0, month: 0, all: 0 };
      var todo = drawRepeating(body, reps, now, whenTab, counts);
      if (!open.length && !reps.length) {
        body.appendChild(el("div", "empty-state visible",
          "Nothing here yet. Add something you do again and again \u2014 your medication, the rent, the gym \u2014 or one thing on a day ahead, and tick it when it comes."));
      }
      var stepsIn = open.filter(function (w) { return whenFits(w.dueAt, whenTab, now); }).length;
      if (open.length && reps.length) body.appendChild(el("div", "rep-sec" + (stepsIn ? "" : " when-off"), "With steps"));
      open.forEach(function (w) {
        var c = card(w, false);
        c.dataset.when = whenHome(w.dueAt, now);
        whenCount(counts, w.dueAt, now);
        if (!whenFits(w.dueAt, whenTab, now)) c.classList.add("when-off");
        body.appendChild(c);
      });
      // 1.8: the tabs, once there is something in them
      var any = open.length || reps.length;
      whenTabs.paint(whenTab, counts);
      filters.style.display = any || whenTab !== "week" ? "" : "none";
      var finishedHere = (whenTab === "week" || whenTab === "all") && body.querySelector(".rep-sec.is-finished");
      if (any && !counts[whenTab] && !finishedHere) {
        body.insertBefore(el("div", "empty-state visible", whenTab === "week" ? "Nothing in the next 7 days."
          : "Nothing due this month."), body.firstChild);
      }

      closedList.textContent = "";
      closed.forEach(function (w) { closedList.appendChild(card(w, true)); });
      countBadge.textContent = String(closed.length);
      closedSection.classList.toggle("open", drawerOpen);
      closedSection.style.display = closed.length === 0 && !drawerOpen ? "none" : "";

      countLabel.textContent = (todo + open.length) + " to do";
      headCount.textContent = String(todo + open.length);
      var tabCount = document.getElementById("tab-count-runs");
      if (tabCount) tabCount.textContent = String(todo + open.length);
    }

    wsReloaders.push(render);
    // room again (a plan, or the one scheduled task finished): the card goes
    wsReloaders.push(function () { if (limitSpot.firstChild) drawLimit(true); });
    panelReloaders.push(function () { if (limitSpot.firstChild) drawLimit(true); });
    render();
    return panel;
  }

