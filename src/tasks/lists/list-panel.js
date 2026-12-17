  // ── Panel ────────────────────────────────────────────────

  function createPanel(config) {
    var tasks = loadTasks(config.storageKey);
    var completedOpen = false;

    var panel = el("section", "panel " + config.id +
      ((config.custom || config.themed) ? " themed" : ""));
    if (config.custom || config.themed) {
      var t = tint(config.tint);
      panel.style.setProperty("--tint", t.solid);
      panel.style.setProperty("--tint-soft", softTint(t.solid));
    }

    // Header
    var header = el("div", "panel-header");
    var title = el("h2", "panel-title", config.title);
    title.appendChild(el("span", "dot", "."));
    var headCount = el("span", "panel-count", "0");
    title.appendChild(headCount);
    header.appendChild(title);
    header.appendChild(el("div", "panel-subtitle", config.subtitle));
    header.appendChild(el("div", "panel-peek"));   // "tap to open" affordance
    header.appendChild(el("div", "divider"));
    panel.appendChild(header);

    // Add row
    var addRow = el("div", "add-row");
    var addInput = el("input", "add-input");
    addInput.type = "text";
    addInput.placeholder = "What needs doing?";
    var addBtn = el("button", "add-btn", "Add");
    addRow.appendChild(addInput);
    // In the iPhone app a task can be said instead of typed (1.3).
    if (voiceBridge()) {
      var micBtn = el("button", "add-mic");
      micBtn.type = "button";
      micBtn.setAttribute("aria-label", "Add a task by voice");
      micBtn.title = "Say the task";
      micBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3z"/><path d="M6 11v1a6 6 0 0 0 12 0v-1M12 18v3"/></svg>';
      micBtn.addEventListener("click", function () { openVoice(config.id); });
      addRow.appendChild(micBtn);
    }
    // 1.8: a picture on the task, on the iPhone app only, kept on this iPhone
    var addPics = [];                     // pictures waiting for Add
    var addPicStrip = el("div", "note-pics pending task-pics-pending");
    if (notePics.available()) {
      var addPicBtn = el("button", "add-picbtn");
      addPicBtn.type = "button";
      addPicBtn.title = T("Add a picture");
      addPicBtn.setAttribute("aria-label", T("Add a picture"));
      addPicBtn.insertAdjacentHTML("beforeend", NOTE_PIC_ICON);
      addPicBtn.addEventListener("click", function () {
        if (!mayAddPicture()) return;
        notePics.pick(takeAddPic);
      });
      addRow.appendChild(addPicBtn);
    }
    function drawAddPics() {
      addPicStrip.textContent = "";
      addPics.forEach(function (p, i) {
        var t = el("span", "note-pic");
        t.style.backgroundImage = 'url("' + p.url + '")';
        var x = el("button", "note-pic-x", "\u00D7");
        x.title = "Take this picture off";
        x.setAttribute("aria-label", "Take this picture off");
        x.addEventListener("click", function () { addPics.splice(i, 1); drawAddPics(); });
        t.appendChild(x);
        addPicStrip.appendChild(t);
      });
    }
    function takeAddPic(p) {
      if (!p) { flashStatus("That picture could not be read."); return; }
      if (addPics.length >= 6) { flashStatus("Six pictures fit on one task."); return; }
      addPics.push(p); drawAddPics();
    }
    // a screenshot pasted into the add box becomes a picture on the task
    addInput.addEventListener("paste", function (e) {
      if (!notePics.available()) return;
      var items = (e.clipboardData && e.clipboardData.items) || [], files = [];
      for (var i = 0; i < items.length; i++) {
        if (items[i].kind === "file" && /^image\//.test(items[i].type)) { var f = items[i].getAsFile(); if (f) files.push(f); }
      }
      if (!files.length) return;
      e.preventDefault();
      if (!mayAddPicture()) return;
      files.forEach(function (f) { notePics.fromFile(f, takeAddPic); });
    });
    addRow.appendChild(addBtn);
    panel.appendChild(addRow);
    panel.appendChild(addPicStrip);

    // Optional due date & time for the next task added
    var dueRow = el("div", "due-row");
    dueRow.appendChild(el("label", "due-label", "Due / remind"));
    var dueInput = el("input", "due-input");
    dueInput.type = "datetime-local";
    dueInput.addEventListener("change", ensureNotifyPermission);
    dueRow.appendChild(dueInput);
    panel.appendChild(dueRow);

    // The date row belongs to the task being written, not to the list. Left
    // open it is a permanently empty dd/mm/yyyy field holding a whole row of
    // a phone screen hostage above every list, which on a folded screen is
    // most of a task. So it is there while you are writing, or while it holds
    // a date, and otherwise it is not.
    //
    // Nothing is lost by hiding it: a date can still be typed into the task
    // itself, which is the way the app wants you to do it anyway, and an
    // existing task has its own calendar button on its row.
    function syncDueRow() {
      var a = document.activeElement;
      var open = !!dueInput.value || a === addInput || a === dueInput;
      panel.classList.toggle("due-shut", !open);
    }
    addInput.addEventListener("focus", syncDueRow);
    dueInput.addEventListener("focus", syncDueRow);
    dueInput.addEventListener("change", syncDueRow);
    // A blur runs before the next focus lands, so asking straight away says
    // "nothing is focused" every time you move from the task box to the date.
    function syncSoon() { setTimeout(syncDueRow, 0); }
    addInput.addEventListener("blur", syncSoon);
    dueInput.addEventListener("blur", syncSoon);
    syncDueRow();

    // Reads a date out of what is being typed. It only ever proposes: the
    // chip states the date it would set and offers to drop it, so nothing
    // is decided behind the typist's back.
    var smartRow = el("div", "smart-due");
    var smartText = el("span", "sd-text");
    var smartOff = el("button", "sd-off", "Not a date");
    smartRow.appendChild(smartText);
    smartRow.appendChild(smartOff);
    panel.appendChild(smartRow);

    // How long it lasts (1.7), asked under the time the task is about to
    // get, whether it was picked or typed. Only there while there is a time,
    // and never in the way: Add works as before, with the 15 minutes.
    var addLen = null;          // the length the next task gets
    var addLenPicked = false;   // chosen by hand, so a typed "for an hour" no longer moves it
    var lenPick = lengthPicker(addStart, null, function (v) {
      addLen = v;
      addLenPicked = true;
    }, true);
    panel.appendChild(lenPick.node);
    function addStart() {
      if (dueInput.value) {
        var ts = new Date(dueInput.value).getTime();
        return isNaN(ts) ? null : ts;
      }
      return smart ? smart.due : null;
    }
    function syncLenRow() {
      lenPick.node.classList.toggle("show", addStart() !== null);
      if (addLenPicked) { lenPick.sync(); return; }
      addLen = (smart && !dueInput.value) ? lengthOf(smart) : null;
      lenPick.set(addLen);
    }

    var smart = null;        // the current reading of the add box, if any
    var smartWaved = "";     // a phrase waved off, so it stays off while typing

    function showSmartTip() {
      if (nlTipDone()) return false;
      smartText.textContent = "Tip: type a time into the task — \u201ccall mum tomorrow 6pm\u201d \u2014 and the date sets itself.";
      smartOff.textContent = "Got it";
      smartRow.className = "smart-due tip show";
      return true;
    }

    function refreshSmart() {
      var raw = addInput.value;
      // An explicitly picked date is a decision already made; leave it alone.
      smart = dueInput.value ? null : parseNaturalDue(raw);
      if (smart && smart.phrase.toLowerCase() === smartWaved) smart = null;
      if (!smart) {
        smartRow.className = "smart-due";
        if (!raw.trim()) showSmartTip();
        syncLenRow();
        return;
      }
      smartText.textContent = "";
      var smartZone = tzNote(smart.due, smart.tz);
      smartText.appendChild(el("span", null, "Due " + formatDateTime(smart.due) +
        (smartZone ? " (" + smartZone + ")" : "") +
        (lengthNote(smart) ? ", " + lengthNote(smart) : "") +
        (smart.rep ? " \u21bb " + repLabel(smart.rep) : "") + " "));
      smartText.appendChild(el("span", "sd-from", "\u2014 from \u201c" + smart.phrase + "\u201d"));
      smartOff.textContent = "Not a date";
      smartRow.className = "smart-due show";
      syncLenRow();
    }

    smartOff.addEventListener("click", function () {
      if (smartRow.classList.contains("tip")) {
        markNlTipDone();
        smartRow.className = "smart-due";
        return;
      }
      if (smart) smartWaved = smart.phrase.toLowerCase();
      smart = null;
      smartRow.className = "smart-due";
      addInput.focus();
    });
    addInput.addEventListener("input", refreshSmart);
    dueInput.addEventListener("change", refreshSmart);
    showSmartTip();

    // Active list
    // In a shared list tasks can be for somebody; this shows everyone's or only mine (1.3).
    var mineOnly = false;
    var mineBar = el("div", "team-mine");
    mineBar.style.display = "none";
    [["all", "Everyone"], ["mine", "Mine"]].forEach(function (m) {
      var b = el("button", "team-mine-btn", m[1]);
      b.type = "button"; b.setAttribute("data-mine", m[0]);
      b.addEventListener("click", function () { mineOnly = m[0] === "mine"; render(); });
      mineBar.appendChild(b);
    });
    panel.appendChild(mineBar);
    // a shared list that takes nothing new for now says why (1.3), and
    // (1.7) when a plan would open it, has the button to the plans
    var pausedLine = el("div", "team-paused");
    pausedLine.style.display = "none";
    var pausedText = el("p", "team-paused-text");
    pausedLine.appendChild(pausedText);
    var pausedPlan = "";
    var pausedBtn = el("button", "plan-adds-btn", "See what a plan adds");
    pausedBtn.type = "button";
    pausedBtn.addEventListener("click", function () { showPlans(pausedPlan, "list"); });
    pausedLine.appendChild(pausedBtn);
    panel.appendChild(pausedLine);
    var activeList = el("ul", "task-list");
    panel.appendChild(activeList);

    // 1.8: the list is the next 7 days (and what has no date, or is late);
    // what is further off waits, folded, below it: later this month, and later
    function makeFold(label, kind) {
      var f = { open: false, sec: el("div", "completed-section later-section " + kind) };
      var tg = el("button", "completed-toggle");
      tg.type = "button";
      tg.appendChild(el("span", "arrow", "\u25b6"));
      tg.appendChild(el("span", null, label));
      f.badge = el("span", "count-badge", "0");
      tg.appendChild(f.badge);
      f.sec.appendChild(tg);
      f.ul = el("ul", "later-list");
      f.sec.appendChild(f.ul);
      panel.appendChild(f.sec);
      tg.addEventListener("click", function () { f.open = !f.open; render(); });
      return f;
    }
    var monthFold = makeFold("Later this month", "month"), laterFold = makeFold("Later", "far");
    var bucketWas = null, lastAddedId = null;

    // Completed drawer
    var completedSection = el("div", "completed-section");
    var toggle = el("button", "completed-toggle");
    toggle.appendChild(el("span", "arrow", "▶"));
    toggle.appendChild(el("span", null, "Completed"));
    var countBadge = el("span", "count-badge", "0");
    toggle.appendChild(countBadge);
    completedSection.appendChild(toggle);
    var completedEmpty = el("div", "empty-state", "No completed tasks yet.");
    var completedList = el("ul", "completed-list");
    completedSection.appendChild(completedEmpty);
    completedSection.appendChild(completedList);
    panel.appendChild(completedSection);

    // Recently deleted (trash) drawer — × sends tasks here, kept for 30 days
    var trashOpen = false;
    var trashSection = el("div", "completed-section trash");
    var trashToggle = el("button", "completed-toggle");
    trashToggle.appendChild(el("span", "arrow", "▶"));
    trashToggle.appendChild(el("span", null, "Recently deleted"));
    var trashBadge = el("span", "count-badge", "0");
    trashToggle.appendChild(trashBadge);
    trashSection.appendChild(trashToggle);
    var trashEmpty = el("div", "empty-state", "Nothing deleted recently.");
    var trashList = el("ul", "completed-list");
    trashSection.appendChild(trashEmpty);
    trashSection.appendChild(trashList);
    panel.appendChild(trashSection);

    // Footer
    var footer = el("div", "panel-footer");
    var countLabel = el("span", null, "0 to do");
    var clearBtn = el("button", "clear-completed", "Clear completed");
    // One button for both ways of sharing (1.3): with people, who then see
    // and edit the same list, or as a copy to send. It was "Share a copy".
    var shareBtn = el("button", "share-copy-btn", "Share");
    shareBtn.setAttribute("data-list", config.id);
    shareBtn.title = "Share this list with people, or send a copy";
    shareBtn.addEventListener("click", function () { openShareSheet({ kind: "list", id: config.id }); });
    footer.classList.add("with-share");
    footer.appendChild(countLabel);
    footer.appendChild(shareBtn);
    footer.appendChild(clearBtn);
    panel.appendChild(footer);

    function persist() {
      saveTasks(config.storageKey, tasks);
      scheduleSyncPush();
      renderToday();          // no-op unless it is the view on screen
    }

    // Mirror one task into the work Outlook calendar (no-op unless connected)
    function outlook(task) {
      syncTaskToOutlook(task, config.title, function () {
        saveTasks(config.storageKey, tasks);
        scheduleSyncPush();
      });
    }

    // quiet: added for the person by the voice sheet, so the keyboard stays down
    function addTask(quiet) {
      var text = addInput.value.trim();
      if (!text && addPics.length && quiet !== true) text = T("Picture");   // a picture with no words is still a task (1.8)
      if (!text) return;
      if (!mayAdd(config.id)) { render(); return; }      // a shared list that is paused says so in the list too
      var task = {
        text: text,
        done: false,
        id: "n" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        mt: Date.now()
      };
      var read = dueInput.value ? null : smart;
      if (dueInput.value) {
        var ts = new Date(dueInput.value).getTime();
        if (!isNaN(ts)) task.due = ts;
      } else if (read) {
        task.text = read.text;      // the phrase has done its job
        task.due = read.due;
        if (read.tz) task.tz = read.tz;
        if (read.rep) task.rep = read.rep;
        // The alarm is the point of a due date, so ask for permission at the
        // moment one is first set this way rather than while typing.
        ensureNotifyPermission();
        markNlTipDone();
      }
      if (task.due) setTaskLength(task, addLen);
      var withPics = quiet === true ? [] : addPics;
      if (withPics.length) { task.pc = withPics.length; addPics = []; drawAddPics(); }
      tasks.push(task);
      usageTaskAdded();      // a count of tasks added today, never the task (1.7)
      addInput.value = "";
      dueInput.value = "";
      lastAddedId = task.id;
      smartWaved = "";
      smart = null;
      addLen = null;
      addLenPicked = false;
      refreshSmart();
      syncDueRow();          // the date it was holding has been used up
      persist();
      render();
      rateAdded();
      if (withPics.length) {
        notePics.add("t:" + task.id, withPics, function (ok) {
          if (!ok) { flashStatus("The picture could not be kept on this iPhone."); setPicCount(task, 0); }
          render();
        });
      }
      if (task.due) outlook(task);
      if (read) {
        flashStatus("Due " + formatDateTime(read.due) +
          (tzNote(read.due, read.tz) ? " (" + tzNote(read.due, read.tz) + ")" : "") +
          (lengthNote(task) ? ", " + lengthNote(task) : "") +
          (read.rep ? ", " + repLabel(read.rep) : "") +
          " \u2014 read from \u201c" + read.phrase + "\u201d");
      }
      if (quiet !== true) addInput.focus();
    }
    // A task put in from elsewhere (said aloud), exactly as if typed here:
    // the same date reading, the same plan check. Whatever was already in
    // the box stays there. Answers whether it went in.
    panelAdders[config.id] = function (text) {
      var kept = addInput.value, keptDue = dueInput.value, before = tasks.length;
      var keptLen = addLen, keptPicked = addLenPicked;
      addInput.value = text; dueInput.value = ""; smartWaved = "";
      addLen = null; addLenPicked = false;
      refreshSmart();
      addTask(true);
      var added = tasks.length > before;
      addInput.value = kept; dueInput.value = keptDue;
      addLen = keptLen; addLenPicked = keptPicked;
      refreshSmart(); syncDueRow();
      return added;
    };

    // Moving a task to another list (1.7, see move-task.js). It is looked up
    // again when the list is picked: a sync may have redrawn this one while
    // the picker was open.
    function sendTo(id, toId) {
      var task = tasks.filter(function (t) { return t.id === id && !t.done && !t.deleted; })[0];
      var to = taskLists().filter(function (l) { return l.id === toId; })[0];
      if (!task || !to || !moveTask(task, toId)) { render(); return; }
      persist();
      render();
      flashStatus(TF("Moved to \u201c{list}\u201d.", { list: to.title }));
    }
    // 1.8: to Scheduled tasks. The sheet opens with its name, its day and its
    // time, set to Once; the task leaves this list only when Add is pressed.
    function sendToScheduled(id) {
      var task = tasks.filter(function (t) { return t.id === id && !t.done && !t.deleted; })[0];
      if (!task || !mayAdd("runs")) { render(); return; }
      var opts = { once: true, from: task.id, added: function () {
        var t = tasks.filter(function (x) { return x.id === id && !x.deleted; })[0];
        if (!t) return;
        t.deleted = true;
        t.deletedAt = Date.now();
        t.mt = Math.max(Date.now(), (t.mt || 0) + 1);
        outlook(t);                    // its calendar entry goes; the scheduled one has its own
        persist();
        render();
        refreshNotesUI();              // its notes now name it under Scheduled tasks
        // where it went, in sight: the column is put back if it was put away
        if (!onPhone() && !runsShown()) { localStorage.setItem(RUNS_KEY, "1"); applyRunsVisibility(); }
        flashStatus(TF("Moved to \u201c{list}\u201d.", { list: T("Scheduled tasks") }));
      } };
      if (task.due) {
        var d = new Date(task.due);
        opts.date = repKeyOf(task.due).slice(0, 10);
        opts.time = pad2(d.getHours()) + ":" + pad2(d.getMinutes());
      }
      openRepEditor(null, task.text, opts);
    }
    panelMoves[config.id] = {
      take: function (task) {
        var before = tasks, at = -1;
        tasks.forEach(function (t, i) { if (t.id === task.id) at = i; });
        // it was here before: it takes its old place, as the newer word on it
        if (at >= 0) task.mt = Math.max(task.mt, (tasks[at].mt || 0) + 1);
        tasks = tasks.filter(function (t, i) { return i !== at; }).concat([task]);
        try { saveTasks(config.storageKey, tasks); } catch (e) { tasks = before; return false; }
        render();
        return true;
      },
      // a task made somewhere else, whole already (shared from another app, 1.7)
      add: function (task) {
        if (!panelMoves[config.id].take(task)) return false;
        persist();
        usageTaskAdded();
        if (task.due) outlook(task);
        return true;
      },
      forget: function (id) {
        if (teamIsShared(config.id) || !tasks.some(function (t) { return t.id === id && t.deleted; })) return;
        tasks = tasks.filter(function (t) { return !(t.id === id && t.deleted); });
        persist();
        render();
      }
    };

    function startEdit(task, textNode) {
      var input = el("input", "task-edit");
      input.type = "text";
      input.value = task.text;
      var finished = false;

      function commit() {
        if (finished) return;
        finished = true;
        var value = input.value.trim();
        if (value && value !== task.text) {
          task.text = value;
          task.mt = Date.now();
          outlook(task); // keep the calendar entry's title in step
        }
        persist();
        render();
      }
      function cancel() {
        if (finished) return;
        finished = true;
        render();
      }

      input.addEventListener("keydown", function (e) {
        if (e.key === "Enter") commit();
        else if (e.key === "Escape") cancel();
      });
      input.addEventListener("blur", commit);

      textNode.replaceWith(input);
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }

    function startDueEdit(task, body) {
      var existing = body.querySelector(".due-edit-row");
      if (existing) { existing.remove(); return; }

      var editRow = el("div", "due-edit-row");
      var input = el("input", "due-input");
      input.type = "datetime-local";
      if (task.due) input.value = toLocalInputValue(task.due);
      var clearBtn = el("button", "due-clear", task.due ? "Clear" : "Cancel");

      var repSelect = el("select", "rep-select");
      var current = repKey(task.rep);
      if (current === "other") {
        // typed as something the menu cannot say, e.g. "every 3 days" —
        // offered back verbatim so choosing nothing does not silently
        // rewrite the rule
        repSelect.appendChild(el("option", null, repLabel(task.rep))).value = "keep";
      }
      REP_CHOICES.forEach(function (c) {
        var o = el("option", null, c[1]);
        o.value = c[0];
        repSelect.appendChild(o);
      });
      repSelect.value = (current === "other") ? "keep" : current;

      // How long it lasts (1.7), counted from the date in the box above, so
      // moving the date keeps the length and moves the end with it.
      var editLen = lengthOf(task);
      var lenPick = lengthPicker(function () {
        var ts = input.value ? new Date(input.value).getTime() : NaN;
        return isNaN(ts) ? (task.due || null) : ts;
      }, editLen, function (v) { editLen = v; });
      lenPick.node.classList.add("show");
      input.addEventListener("input", lenPick.sync);

      // `clearing` is the Clear/Cancel button rather than Save, and the two
      // have to be told apart: an empty date box with a repeat still chosen
      // means "give this repeat a date to start from" when saving, and "I
      // want neither" when clearing. Without the distinction, Clear handed
      // the date straight back.
      function commit(clearing) {
        var dateWasSet = false;
        if (clearing) {
          delete task.due;
          delete task.tz;
          delete task.notified;
          delete task.rep;
          setTaskLength(task, null);
          task.mt = Date.now();
          persist();
          render();
          outlook(task);
          return;
        }
        if (input.value) {
          var ts = new Date(input.value).getTime();
          if (!isNaN(ts)) {
            dateWasSet = task.due !== ts;
            task.due = ts;
            delete task.notified;
            reanchorRep(task);
          }
        } else {
          delete task.due;
          delete task.tz;
          delete task.notified;
        }
        var choice = repSelect.value;
        if (choice !== "keep") {
          var picked = null;
          REP_CHOICES.forEach(function (c) { if (c[0] === choice) picked = c[2]; });
          if (picked) {
            // A repeat with no first date has nothing to count from.
            if (!task.due) { task.due = defaultDue(Date.now()); dateWasSet = true; }
            var r = { unit: picked.unit };
            if (picked.n) r.n = picked.n;
            if (r.unit === "month" || r.unit === "year") r.day = repAnchorDay(task.due, task.tz);
            task.rep = r;
          } else {
            delete task.rep;
          }
        }
        if (!task.due) delete task.rep;      // clearing the date ends the repeat
        setTaskLength(task, task.due ? editLen : null);
        task.mt = Date.now();
        persist();
        render();
        outlook(task);
      }

      input.addEventListener("change", ensureNotifyPermission);
      input.addEventListener("change", lenPick.sync);
      input.addEventListener("keydown", function (e) {
        if (e.key === "Enter") commit(false);
        else if (e.key === "Escape") render();
      });
      var saveBtn = el("button", "due-clear", "Save");
      saveBtn.addEventListener("click", function () { commit(false); });
      clearBtn.addEventListener("click", function () {
        input.value = "";
        commit(true);
      });

      editRow.appendChild(input);
      editRow.appendChild(saveBtn);
      editRow.appendChild(clearBtn);
      editRow.appendChild(lenPick.node);
      editRow.appendChild(repSelect);
      body.appendChild(editRow);
      input.focus();
    }

    // the count kept on the task (1.8), so the web and other devices can say where its pictures are
    function setPicCount(task, n) {
      if ((task.pc || 0) === n) return;
      if (n) task.pc = n; else delete task.pc;
      task.mt = Date.now();
      persist();
    }
    function addPicTo(task) {
      if (!mayAddPicture()) return;
      notePics.pick(function (p) {
        if (!p) { flashStatus("That picture could not be read."); return; }
        notePics.add("t:" + task.id, [p], function (ok) {
          if (!ok) flashStatus("The picture could not be kept on this iPhone.");
          else setPicCount(task, notePics.of("t:" + task.id).length);
          render();
        });
      });
    }

    var seenTaskIds = Object.create(null);

    function buildRow(task) {
      var row = el("li", "task-row");
      row.dataset.taskId = task.id || "";   // how search finds this row again
      if (task.id && !seenTaskIds[task.id]) {
        seenTaskIds[task.id] = true;
        row.classList.add("fresh");
      }

      var circle = el("button", "task-circle");
      circle.title = task.deleted ? "Restore task" : (task.done ? "Retrieve task" : "Complete task");
      circle.addEventListener("click", function () {
        var wasOpen = !task.done && !task.deleted;
        toggleTaskState(tasks, task);
        if (wasOpen && task.done) { rateTicked(); refTicked(task.due); }
        persist();
        render();
        outlook(task);
        if (!task.deleted) cascadeNotesToTask(task.id, !!task.done);
      });
      row.appendChild(circle);

      var body = el("div", "task-body");
      var textNode = el("div", "task-text", task.text);
      body.appendChild(textNode);
      // 1.8: the task's pictures, on this iPhone; elsewhere, where they are
      var picKey = "t:" + task.id, tPics = notePics.of(picKey);
      if (tPics.length) {
        var tStrip = el("div", "note-pics task-pics");
        tPics.forEach(function (p) {
          var t = el("button", "note-pic");
          t.style.backgroundImage = 'url("' + p.url + '")';
          t.title = "Open picture";
          t.setAttribute("aria-label", "Open picture");
          t.addEventListener("click", function () {
            openNotePicture(picKey, p.id, function () { setPicCount(task, notePics.of(picKey).length); render(); });
          });
          tStrip.appendChild(t);
        });
        body.appendChild(tStrip);
      } else if (task.pc && !teamIsShared(config.id)) {
        body.appendChild(el("div", "note-pics-away", task.pc === 1
          ? T("1 picture: check on your phone")
          : TF("{n} pictures: check on your phone", { n: task.pc })));
      }
      if (task.deleted) {
        body.appendChild(el("div", "task-meta",
          task.deletedAt ? "Deleted " + formatDateTime(task.deletedAt) : "Deleted"));
      } else if (task.done && task.completedAt) {
        body.appendChild(el("div", "task-meta", formatCompletedAt(task.completedAt)));
      }
      // In a shared list a task can be for somebody (1.3).
      var sharedWith = teamShareOfList(config.id);
      if (sharedWith && !sharedWith.over && !task.deleted) {
        body.appendChild(teamAssignChip(sharedWith, task, function () { task.mt = Date.now(); persist(); render(); }));
      }
      if (!task.done && !task.deleted && task.due) {
        var now = Date.now();
        var dueClass = "task-meta task-due";
        // one with a length (1.7) is late once it is over, not once it starts
        var lateAt = (task.mins || task.allDay) ? taskSpan(task).end : task.due;
        if (lateAt < now) dueClass += " overdue";
        else if (isSameDay(task.due, now)) dueClass += " today";
        var dueMeta = el("div", dueClass);
        var dueText = el("span", null,
          (lateAt < now ? "Overdue — was due " : "Due ") + formatDateTime(task.due));
        dueText.title = "Change date";
        // typed with a zone, and that clock reads differently from this one
        var zoneNote = tzNote(task.due, task.tz);
        if (zoneNote) dueText.appendChild(el("span", "task-tz", " \u00b7 " + zoneNote));
        // how long it lasts (1.7): "until 7pm", "all day"; nothing when it has no length
        if (lengthNote(task)) dueText.appendChild(el("span", "task-len", " \u00b7 " + lengthNote(task)));
        if (task.rep) {
          var repNote = el("span", "task-rep", " \u21bb " + repLabel(task.rep));
          repNote.title = "Repeats — ticking it off sets the next one";
          dueText.appendChild(repNote);
        }
        dueText.addEventListener("click", function () { startDueEdit(task, body); });
        dueMeta.appendChild(dueText);
        var bell = el("button", "due-bell", "🔔");
        bell.title = "Add reminder to your Calendar (fires a real iPhone notification)";
        bell.addEventListener("click", function () { onBellTap(task, config.title); });
        dueMeta.appendChild(bell);
        body.appendChild(dueMeta);
      }
      if (!task.done && !task.deleted) {
        textNode.addEventListener("click", function () { startEdit(task, textNode); });
      }
      row.appendChild(body);

      var actions = el("div", "task-actions");
      var taskNotes = notesForTask(task.id);
      var openNotes = taskNotes.filter(function (n) { return !n.done; }).length;
      if (taskNotes.length > 0) {
        var nb = el("button", "task-notebtn",
          openNotes > 0 ? "\uD83D\uDCDD " + openNotes : "\uD83D\uDCDD \u2713");
        nb.title = openNotes > 0
          ? openNotes + (openNotes === 1 ? " open note" : " open notes") + " on this task"
          : "all notes on this task are done";
        nb.addEventListener("click", function () { showNotesForTask(task.id); });
        actions.appendChild(nb);
      }
      if (!task.done && !task.deleted) {
        var dateBtn = el("button", "task-datebtn", "📅");
        dateBtn.title = task.due ? "Change due date" : "Set due date & reminder";
        dateBtn.addEventListener("click", function () { startDueEdit(task, body); });
        actions.appendChild(dateBtn);
        if (notePics.available() && notePics.room("t:" + task.id) > 0) {
          var picBtn = el("button", "task-picbtn");
          picBtn.type = "button";
          picBtn.title = T("Add a picture to this task");
          picBtn.setAttribute("aria-label", T("Add a picture to this task"));
          picBtn.insertAdjacentHTML("beforeend", NOTE_PIC_ICON);
          picBtn.addEventListener("click", function () { addPicTo(task); });
          actions.appendChild(picBtn);
        }
        var moveBtn = moveButton(config.id, function (toId) {
          if (toId === MOVE_TO_SCHEDULED) sendToScheduled(task.id); else sendTo(task.id, toId);
        });
        if (moveBtn) actions.appendChild(moveBtn);
      }

      var del = el("button", "task-delete", "×");
      del.title = task.deleted ? "Delete forever" : "Move to Recently deleted";
      del.addEventListener("click", function () {
        if (task.deleted) {
          // In a shared list a task deleted for good here would come back from somebody
          // else's copy. It stays in Recently deleted and clears by itself, for everyone.
          if (teamIsShared(config.id)) { flashStatus("In a shared list, deleted tasks clear by themselves after 30 days."); return; }
          if (!confirm("Delete forever? This cannot be undone.")) return;
          outlook({ msEventId: task.msEventId, deleted: true });
          tasks.splice(tasks.indexOf(task), 1);
          // and what it left behind in a list it was moved from, or it would turn up there (1.7)
          Object.keys(panelMoves).forEach(function (id) { if (id !== config.id) panelMoves[id].forget(task.id); });
        } else {
          task.deleted = true;
          task.deletedAt = Date.now();
          task.mt = Date.now();
          outlook(task);
        }
        persist();
        render();
      });
      actions.appendChild(del);
      row.appendChild(actions);

      return row;
    }

    function render() {
      var active = tasks.filter(function (t) { return !t.done && !t.deleted; });
      var completed = tasks.filter(function (t) { return t.done && !t.deleted; });
      var movedOn = movedAway(config.id, tasks);      // moved to another list, not deleted (1.7)
      var deleted = tasks.filter(function (t) { return t.deleted && !movedOn[t.id]; });
      // shared list: the Everyone / Mine choice appears once a task is for somebody
      var sharedNow = teamShareOfList(config.id);
      if (!sharedNow || sharedNow.over) { sharedNow = null; mineOnly = false; }
      // a shared list that is paused, or (1.5) a list the free plan does not add to
      var paused = sharedNow ? teamAddBlock(config.id)
        : (typeof freeBlock === "function" ? freeBlock(config.id) : "");
      pausedText.textContent = paused;
      pausedLine.style.display = paused ? "" : "none";
      // Which plan opens it again: the personal one for a list the free plan
      // does not add to, the team one when the owner's own team plan has
      // ended. When somebody else's plan has ended there is nothing here to
      // buy, so there is no button.
      var lapsed = sharedNow && teamLapsed(sharedNow);
      pausedPlan = !paused ? "" : lapsed ? (sharedNow.role === "owner" ? "team" : "") : "personal";
      pausedBtn.style.display = pausedPlan && plug("StoreBridge") ? "" : "none";
      var anyFor = !!sharedNow && tasks.some(function (t) { return t.to && !t.deleted; });
      var forMe = function (t) { return t.to === sharedNow.me || t.to2 === sharedNow.me; };
      if (!anyFor) mineOnly = false;
      mineBar.style.display = anyFor ? "" : "none";
      [].forEach.call(mineBar.children, function (b) { b.classList.toggle("on", (b.getAttribute("data-mine") === "mine") === mineOnly); });
      if (mineOnly) {
        active = active.filter(forMe);
        completed = completed.filter(forMe);
      }

      // Tasks with a due date float to the top, soonest first;
      // undated tasks keep their original order below them.
      active.sort(function (a, b) {
        if (a.due && b.due) return a.due - b.due;
        if (a.due) return -1;
        if (b.due) return 1;
        return 0;
      });

      // the next 7 days (today and six more), the rest of this month, later
      var d0 = new Date(); d0.setHours(0, 0, 0, 0);
      var soonEnd = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + 7).getTime();
      var monthEnd = new Date(d0.getFullYear(), d0.getMonth() + 1, 1).getTime();
      var soon = [], thisMonth = [], later = [], bucketNow = {};
      active.forEach(function (t) {
        var b = !t.due || t.due < soonEnd ? "soon" : t.due < monthEnd ? "month" : "far";
        (b === "soon" ? soon : b === "month" ? thisMonth : later).push(t);
        bucketNow[t.id] = b;
        // a task given a date further off (typed, or changed here) opens the fold it went into
        if (b !== "soon" && bucketWas && (bucketWas[t.id] === "soon" || (!bucketWas[t.id] && t.id === lastAddedId))) {
          (b === "month" ? monthFold : laterFold).open = true;
        }
      });
      bucketWas = bucketNow;
      lastAddedId = null;

      activeList.textContent = "";
      if (soon.length === 0) {
        activeList.appendChild(el("li", "empty-state", active.length ? "Nothing in the next 7 days."
          : mineOnly ? "Nothing here is for you right now." : "Nothing here yet. Add your first task above."));
      } else {
        soon.forEach(function (task) { activeList.appendChild(buildRow(task)); });
      }
      [[monthFold, thisMonth], [laterFold, later]].forEach(function (p) {
        var f = p[0], rows = p[1];
        f.ul.textContent = "";
        rows.forEach(function (task) { f.ul.appendChild(buildRow(task)); });
        f.badge.textContent = String(rows.length);
        if (!rows.length) f.open = false;
        f.sec.classList.toggle("open", f.open);
        f.sec.style.display = rows.length ? "" : "none";
      });

      completedList.textContent = "";
      completed.forEach(function (task) { completedList.appendChild(buildRow(task)); });
      completedEmpty.classList.toggle("visible", completed.length === 0);

      trashList.textContent = "";
      deleted.forEach(function (task) { trashList.appendChild(buildRow(task)); });
      trashEmpty.classList.toggle("visible", deleted.length === 0);
      trashBadge.textContent = String(deleted.length);
      trashSection.classList.toggle("open", trashOpen);
      trashSection.style.display = deleted.length === 0 && !trashOpen ? "none" : "";

      countBadge.textContent = String(completed.length);
      countLabel.textContent = active.length + " to do";
      completedSection.classList.toggle("open", completedOpen);

      var tabCount = document.getElementById("tab-count-" + config.id);
      if (tabCount) tabCount.textContent = String(active.length);
      headCount.textContent = String(active.length);
    }

    addBtn.addEventListener("click", addTask);
    addInput.addEventListener("keydown", function (e) {
      if (e.key === "Enter") addTask();
    });
    toggle.addEventListener("click", function () {
      completedOpen = !completedOpen;
      render();
    });
    trashToggle.addEventListener("click", function () {
      trashOpen = !trashOpen;
      render();
    });
    clearBtn.addEventListener("click", function () {
      // safety net: cleared tasks go to Recently deleted, not oblivion
      var now = Date.now();
      tasks.forEach(function (t) {
        if (t.done && !t.deleted) {
          t.deleted = true;
          t.deletedAt = now;
          t.mt = now;
          outlook(t);
        }
      });
      persist();
      render();
    });

    // While the page is open: fire a notification (where supported) the
    // moment a task's due time passes, and keep overdue styling fresh.
    function checkDue() {
      var now = Date.now();
      var changed = false;
      tasks.forEach(function (t) {
        if (t.done || t.deleted || !t.due || t.due > now || t.notified) return;
        // a task that is for somebody else in a shared list is theirs to be told about
        if (teamForOther(config.id, t)) return;
        t.notified = true;
        changed = true;
        // Calendar already alerted at the due moment. Only speak up if the app
        // happened to be open right as it fell due — never replay old ones on
        // open, which just reads as a late duplicate.
        if (now - t.due > 5 * 60 * 1000) return;
        if ("Notification" in window && Notification.permission === "granted") {
          try {
            // short title (iOS truncates it to one line); the full task text
            // goes in the body, which wraps
            new Notification("⏰ " + config.title + " — due now", {
              body: t.text + "\nDue " + formatDateTime(t.due),
              tag: "todo-" + t.due + "-" + textHash(t.text),
              icon: "apple-touch-icon.png"
            });
          } catch (e) { /* some platforms only allow notifications via service workers */ }
        }
        flashStatus("Due now: " + t.text);
      });
      if (changed) {
        persist();
        // Don't re-render over an open inline editor
        if (!panel.querySelector(".task-edit, .due-edit-row")) render();
      }
    }
    setInterval(checkDue, 30000);
    checkDue();

    // Lets the sync engine refresh this panel after remote data arrives
    panelReloaders.push(function () {
      tasks = loadTasks(config.storageKey);
      render();
    });
    // note badges live on task rows, so redraw when notes change
    taskBadgeRefreshers.push(render);

    // Used right after Outlook is connected: mirror every dated task up
    panelSyncers.push(function () {
      tasks.forEach(function (t) {
        if (t.due && !t.done && !t.deleted && !t.msEventId) outlook(t);
      });
    });

    render();
    return panel;
  }

  // ── Notes ────────────────────────────────────────────────
  // Free-form notes, each optionally attached to an open task. Same id + mt
  // shape as tasks so the existing merge logic syncs them unchanged.

