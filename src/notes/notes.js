  var NOTES_KEY = "dia_todo_notes_v1";
  var noteReloaders = [];
  var taskBadgeRefreshers = [];
  var noteFilterTaskId = null;

  function normalizeNotes(parsed) {
    if (!Array.isArray(parsed)) return [];
    var purgeBefore = Date.now() - 30 * 24 * 3600 * 1000;
    return parsed.filter(function (n) {
      return n && typeof n.text === "string";
    }).map(function (n) {
      var note = { text: n.text };
      note.id = (typeof n.id === "string" && n.id) ? n.id : "n" + textHash(n.text);
      note.created = typeof n.created === "number" ? n.created : Date.now();
      if (typeof n.taskId === "string" && n.taskId) note.taskId = n.taskId;
      if (n.done) {
        note.done = true;
        if (typeof n.doneAt === "number") note.doneAt = n.doneAt;
        if (n.byTask) note.byTask = true;
      }
      if (typeof n.mt === "number") note.mt = n.mt;
      if (n.locked) note.locked = true;          // 1.8: opens with Face ID
      if (n.deleted) {
        note.deleted = true;
        if (typeof n.deletedAt === "number") note.deletedAt = n.deletedAt;
      }
      return note;
    }).filter(function (n) {
      return !(n.deleted && n.deletedAt && n.deletedAt < purgeBefore);
    });
  }

  function loadNotes() {
    try { return normalizeNotes(JSON.parse(localStorage.getItem(NOTES_KEY))); }
    catch (e) { return []; }
  }

  function persistNotes(notes) {
    localStorage.setItem(NOTES_KEY, JSON.stringify(notes));
    scheduleSyncPush();
  }

  function liveNotes() {
    return loadNotes().filter(function (n) { return !n.deleted; });
  }

  // ── Locked notes (1.8) ───────────────────────────────────
  // A note can be locked: on screen it says only "Locked note" under its
  // task, and its words show after Face ID (or the phone's passcode, which
  // iOS offers when Face ID fails). The words are opened by the iPhone
  // itself; Do. never sees a face or a passcode, only "yes" or "no".
  //
  // What the lock is, stated exactly: it keeps the words off the screen for
  // somebody holding the person's unlocked phone. The note travels in sync
  // like any other, encrypted, so the person's other devices still have it;
  // the web shows it locked, because a browser has no Face ID to ask.
  //
  // Locked notes are left out of search, of share a copy, and of anything
  // shown outside the Notes column. Locking one needs a plan; opening and
  // taking the lock off never do, so nobody is ever shut out of their own
  // words. Everything opened closes again when Do. leaves the screen.
  var notesUnlocked = false;
  var noteLockKind = "";               // "face", "touch", "optic", "passcode" or "none", once asked
  function noteLocker() {
    var s = NATIVE ? plug("SecureStore") : null;
    return s && typeof s.unlock === "function" ? s : null;
  }
  function noteIsHidden(n) { return !!(n && n.locked && !notesUnlocked); }
  function noteOpenLabel() {
    return noteLockKind === "touch" ? "Open with Touch ID"
         : noteLockKind === "optic" ? "Open with Optic ID"
         : noteLockKind === "face" ? "Open with Face ID" : "Open with passcode";
  }
  (function () {
    var s = noteLocker();
    if (s && typeof s.lockKind === "function") {
      s.lockKind().then(function (r) {
        noteLockKind = (r && r.kind) || "";
        if (typeof refreshNotesUI === "function") refreshNotesUI();
      }, function () {});
    }
    document.addEventListener("visibilitychange", function () {
      if (document.hidden && notesUnlocked) { notesUnlocked = false; refreshNotesUI(); }
    });
  })();
  // Face ID, then `then`. Nothing happens on a no: the person chose it.
  function openLockedNotes(then) {
    if (notesUnlocked) { if (then) then(); return; }
    var s = noteLocker();
    if (!s) { flashStatus("Locked notes open in Do. on your iPhone."); return; }
    s.unlock({ reason: T("Open your locked notes"), cancel: T("Cancel") }).then(function (r) {
      if (r && r.ok) {
        notesUnlocked = true;
        refreshNotesUI();
        if (then) then();
      } else if (r && r.why === "nopasscode") {
        flashStatus("Locked notes need a passcode on this iPhone. Set one in Settings › Face ID & Passcode.");
      }
    }, function () {});
  }
  function closeLockedNotes() {
    if (!notesUnlocked) return;
    notesUnlocked = false;
    refreshNotesUI();
  }
  // Lock or unlock one note. Locking asks for Face ID first, which also
  // proves this iPhone can open it again.
  function setNoteLocked(noteId, lock) {
    function apply() {
      var all = loadNotes();
      all.forEach(function (n) {
        if (n.id !== noteId) return;
        if (lock) n.locked = true; else delete n.locked;
        n.mt = Date.now();
      });
      persistNotes(all);
      refreshNotesUI();
      flashStatus(lock ? "Note locked." : "Lock taken off.");
    }
    if (lock && !mayLockNotes()) return;
    openLockedNotes(apply);
  }
  function mayLockNotes() {
    if (!noteLocker()) { flashStatus("Locked notes open in Do. on your iPhone."); return false; }
    if (typeof membership === "object" && membership && !membership.entitled) {
      flashStatus("Locking notes comes with a plan.");
      if (typeof showPlans === "function") showPlans("personal", "lock");
      return false;
    }
    return true;
  }

  // Ticking a task ticks the notes hanging off it — they describe work that
  // is now finished. The reverse is deliberately not true: a note is a
  // detail of the task, so finishing one says nothing about the task itself.
  //
  // `byTask` remembers that the cascade is what closed a note, so un-ticking
  // the task reopens exactly those and leaves alone any note the person had
  // already ticked off by hand.
  function cascadeNotesToTask(taskId, done) {
    if (!taskId) return;
    var all = loadNotes();
    var changed = false;
    all.forEach(function (n) {
      if (n.deleted || n.taskId !== taskId) return;
      if (n.locked) return;          // 1.8: a locked note (a code, a password) outlives its task
      if (done) {
        if (n.done) return;          // already finished on its own — leave it
        n.done = true;
        n.doneAt = Date.now();
        n.byTask = true;
      } else {
        if (!n.done || !n.byTask) return;
        delete n.done;
        delete n.doneAt;
        delete n.byTask;
      }
      n.mt = Date.now();
      changed = true;
    });
    if (!changed) return;
    persistNotes(all);
    refreshNotesUI();
  }

  function notesForTask(taskId) {
    if (!taskId) return [];
    return liveNotes().filter(function (n) { return n.taskId === taskId; });
  }

  // every open task across both lists, for the "link to" picker
  function openTasks() {
    var out = [];
    taskLists().forEach(function (list) {
      loadTasks(list.storageKey).forEach(function (t) {
        if (!t.done && !t.deleted) {
          out.push({ id: t.id, text: t.text, list: list.id, title: list.title });
        }
      });
    });
    return out;
  }

  function taskById(id) {
    var found = null;
    openTasks().forEach(function (t) { if (t.id === id) found = t; });
    return found;
  }

  function refreshNotesUI() {
    noteReloaders.forEach(function (fn) { fn(); });
    taskBadgeRefreshers.forEach(function (fn) { fn(); });
  }

  // jump to Notes filtered to one task (used by the badge on a task row)
  function showNotesForTask(taskId) {
    noteFilterTaskId = taskId;
    if (window.matchMedia("(max-width: 600px)").matches) setMobileTab("notes");
    refreshNotesUI();
    var panel = document.querySelector(".panel.notes");
    if (panel) panel.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function createNotesPanel() {
    var notesTint = tintFor("notes", null);
    var panel = el("section", "panel notes" + (notesTint ? " themed" : ""));
    if (notesTint) {
      panel.style.setProperty("--tint", tint(notesTint).solid);
      panel.style.setProperty("--tint-soft", softTint(tint(notesTint).solid));
    }

    var header = el("div", "panel-header");
    var title = el("h2", "panel-title", builtinName("notes").title);
    title.appendChild(el("span", "dot", "."));
    var headCount = el("span", "panel-count", "0");
    title.appendChild(headCount);
    header.appendChild(title);
    header.appendChild(el("div", "panel-subtitle", builtinName("notes").sub));
    header.appendChild(el("div", "panel-peek"));
    header.appendChild(el("div", "divider"));
    panel.appendChild(header);

    var filter = el("div", "note-filter");
    var filterLabel = el("span", null, "");
    var filterClear = el("button", null, "Show all notes");
    filter.appendChild(filterLabel);
    filter.appendChild(filterClear);
    panel.appendChild(filter);

    // 1.8: how many notes are locked, and the one button that opens or
    // closes them all
    var lockBar = el("div", "note-lockbar");
    var lockBarIcon = el("span", "note-lockbar-icon", "\uD83D\uDD12");
    var lockBarText = el("span", "note-lockbar-text", "");
    var lockBarBtn = el("button", "note-lockbar-btn", "");
    lockBar.appendChild(lockBarIcon);
    lockBar.appendChild(lockBarText);
    lockBar.appendChild(lockBarBtn);
    lockBarBtn.addEventListener("click", function () {
      if (notesUnlocked) closeLockedNotes(); else openLockedNotes();
    });
    panel.appendChild(lockBar);

    var compose = el("div", "note-compose");
    var input = el("textarea", "note-input");
    input.placeholder = "Write a note… each line becomes its own check point";
    input.rows = 2;
    compose.appendChild(input);
    var composeRow = el("div", "note-compose-row");
    var select = el("select", "note-link-select");
    var addBtn = el("button", "note-add-btn", "Add");
    // 1.8: the notes about to be added are locked as they are added
    var lockNew = false;
    var lockNewBtn = el("button", "note-locknew", "🔒");
    lockNewBtn.title = "Lock the notes you add";
    lockNewBtn.setAttribute("aria-label", "Lock the notes you add");
    lockNewBtn.setAttribute("aria-pressed", "false");
    function showLockNew() {
      if (typeof syncComposeState === "function" && lockNewBtn.isConnected) syncComposeState();
      lockNewBtn.classList.toggle("on", lockNew);
      lockNewBtn.setAttribute("aria-pressed", lockNew ? "true" : "false");
      lockNewBtn.textContent = lockNew ? "🔒" : "🔓";
    }
    lockNewBtn.addEventListener("click", function () {
      if (lockNew) { lockNew = false; showLockNew(); return; }
      if (!mayLockNotes()) return;
      openLockedNotes(function () {
        lockNew = true;
        showLockNew();
        flashStatus("The notes you add now will be locked.");
      });
    });
    showLockNew();
    lockNewBtn.style.display = noteLocker() ? "" : "none";
    composeRow.appendChild(select);
    composeRow.appendChild(lockNewBtn);
    composeRow.appendChild(addBtn);
    compose.appendChild(composeRow);
    var composeHint = el("div", "note-hint");
    compose.appendChild(composeHint);
    select.addEventListener("change", function () { syncComposeState(); });
    panel.appendChild(compose);

    var list = el("ul", "note-list");
    panel.appendChild(list);

    // checked notes collect here, same pattern as the task lists
    var doneOpen = false;
    var doneSection = el("div", "completed-section notes-done");
    var doneToggle = el("button", "completed-toggle");
    doneToggle.appendChild(el("span", "arrow", "\u25B6"));
    doneToggle.appendChild(el("span", null, "Completed"));
    var doneBadge = el("span", "count-badge", "0");
    doneToggle.appendChild(doneBadge);
    doneSection.appendChild(doneToggle);
    var doneEmpty = el("div", "empty-state", "Nothing checked off yet.");
    var doneList = el("ul", "completed-list");
    doneSection.appendChild(doneEmpty);
    doneSection.appendChild(doneList);
    panel.appendChild(doneSection);

    // Deleted notes were already kept for thirty days — normalizeNotes only
    // purges them after that — but nothing on screen ever showed them, so a
    // note deleted by mistake was gone as far as anyone could tell, and a
    // search result pointing at one had nowhere to land. Same drawer the
    // task lists have.
    var trashOpen = false;
    var trashSection = el("div", "completed-section trash");
    var trashToggle = el("button", "completed-toggle");
    trashToggle.appendChild(el("span", "arrow", "\u25B6"));
    trashToggle.appendChild(el("span", null, "Recently deleted"));
    var trashBadge = el("span", "count-badge", "0");
    trashToggle.appendChild(trashBadge);
    trashSection.appendChild(trashToggle);
    var trashEmpty = el("div", "empty-state", "Nothing deleted in the last 30 days.");
    var trashList = el("ul", "completed-list");
    trashSection.appendChild(trashEmpty);
    trashSection.appendChild(trashList);
    panel.appendChild(trashSection);

    var footer = el("div", "panel-footer");
    var countLabel = el("span", null, "0 notes");
    var clearDone = el("button", "clear-completed", "Clear completed");
    footer.appendChild(countLabel);
    footer.appendChild(clearDone);
    panel.appendChild(footer);

    doneToggle.addEventListener("click", function () {
      doneOpen = !doneOpen;
      refreshNotesUI();
    });

    trashToggle.addEventListener("click", function () {
      trashOpen = !trashOpen;
      refreshNotesUI();
    });
    clearDone.addEventListener("click", function () {
      var all = loadNotes();
      var now = Date.now();
      all.forEach(function (n) {
        // 1.8: a locked note is never thrown away by a sweep, only one at a time
        if (n.done && !n.deleted && !n.locked) { n.deleted = true; n.deletedAt = now; n.mt = now; }
      });
      persistNotes(all);
      refreshNotesUI();
    });

    // A note has to belong to something — an unattached one is a scrap you
    // never find again. The placeholder is unselectable, so the Add button
    // stays off until a task is chosen.
    function fillSelect(keepValue) {
      var prev = keepValue !== undefined ? keepValue : select.value;
      var tasks = openTasks();
      select.textContent = "";

      var none = el("option", null,
        tasks.length ? "Which task is this about?" : "No open tasks to attach to");
      none.value = "";
      none.disabled = true;
      select.appendChild(none);

      tasks.forEach(function (t) {
        var opt = el("option", null, t.title + " — " + t.text.slice(0, 48));
        opt.value = t.id;
        select.appendChild(opt);
      });

      select.value = (prev && tasks.some(function (t) { return t.id === prev; })) ? prev : "";
      syncComposeState(tasks.length);
    }

    function syncComposeState(taskCount) {
      var has = taskCount === undefined ? openTasks().length : taskCount;
      // 1.8: a locked note needs no task; it can live in Notes alone
      var ready = !!select.value || lockNew;
      addBtn.disabled = !ready;
      select.disabled = !has;
      input.disabled = !has && !lockNew;
      input.placeholder = (has || lockNew)
        ? "Write a note… each line becomes its own check point"
        : "Add a task first — every note hangs off one";
      composeHint.textContent = lockNew
        ? (select.value ? "Locked, under this task." : "Locked. A task is optional: without one it stays only in Notes.")
        : (has && !ready) ? "Pick the task this note belongs to." : "";
    }

    function startEdit(note, textNode) {
      var box = el("textarea", "note-edit");
      box.value = note.text;
      var finished = false;
      function commit() {
        if (finished) return;
        finished = true;
        var value = box.value.trim();
        if (value && value !== note.text) {
          var all = loadNotes();
          all.forEach(function (n) {
            if (n.id === note.id) { n.text = value; n.mt = Date.now(); }
          });
          persistNotes(all);
        }
        refreshNotesUI();
      }
      box.addEventListener("keydown", function (e) {
        if (e.key === "Escape") { finished = true; refreshNotesUI(); }
      });
      box.addEventListener("blur", commit);
      textNode.replaceWith(box);
      box.focus();
      box.setSelectionRange(box.value.length, box.value.length);
    }

    var seenNoteIds = Object.create(null);

    function render() {
      fillSelect();

      var notes = liveNotes().sort(function (a, b) {
        // open ones on top, each group newest first
        if (!!a.done !== !!b.done) return a.done ? 1 : -1;
        if (a.done && b.done) return (b.doneAt || 0) - (a.doneAt || 0);
        return (b.mt || b.created || 0) - (a.mt || a.created || 0);
      });

      if (noteFilterTaskId) {
        var t = taskById(noteFilterTaskId);
        filter.classList.add("on");
        filterLabel.textContent = "Notes on: " + (t ? t.text.slice(0, 40) : "(task is gone)");
        notes = notes.filter(function (n) { return n.taskId === noteFilterTaskId; });
      } else {
        filter.classList.remove("on");
      }

      var openNotes = notes.filter(function (n) { return !n.done; });
      var doneNotes = notes.filter(function (n) { return n.done; })
        .sort(function (a, b) { return (b.doneAt || 0) - (a.doneAt || 0); });

      list.textContent = "";
      if (openNotes.length === 0) {
        list.appendChild(el("li", "empty-state",
          noteFilterTaskId ? "No notes on this task yet."
            : openTasks().length ? "Nothing written down yet. Add a note above."
            : "Notes hang off a task, and there are no open ones yet."));
      }

      // swap the chip / link button for a picker so a note can be attached
      // (or moved, or unlinked) long after it was written
      function openRelink(note, holder) {
        var sel = el("select", "note-relink");
        var none = el("option", null, "Move to which task?");
        none.value = "";
        none.disabled = true;
        sel.appendChild(none);
        openTasks().forEach(function (t) {
          var opt = el("option", null, t.title + " — " + t.text.slice(0, 44));
          opt.value = t.id;
          sel.appendChild(opt);
        });
        sel.value = note.taskId || "";
        var done = false;
        function apply() {
          if (done) return;
          done = true;
          var chosen = sel.value;
          if (chosen && (note.taskId || "") !== chosen) {
            var all = loadNotes();
            all.forEach(function (n) {
              if (n.id !== note.id) return;
              if (chosen) n.taskId = chosen; else delete n.taskId;
              n.mt = Date.now();
            });
            persistNotes(all);
          }
          refreshNotesUI();
        }
        sel.addEventListener("change", apply);
        sel.addEventListener("blur", apply);
        holder.replaceWith(sel);
        sel.focus();
      }

      function buildNoteRow(note) {
        var row = el("li", "note-row" + (note.done ? " done" : "") +
                                        (note.deleted ? " deleted" : ""));
        row.dataset.noteId = note.id || "";
        if (!seenNoteIds[note.id]) {
          seenNoteIds[note.id] = true;
          row.classList.add("fresh");
        }

        var hidden = noteIsHidden(note);
        if (note.locked) row.classList.add(hidden ? "locked" : "locked-open");

        var circle = el("button", "note-circle");
        circle.title = note.deleted ? "Restore note"
                                    : (note.done ? "Mark as not done" : "Mark as done");
        circle.addEventListener("click", function () {
          if (hidden) { openLockedNotes(); return; }   // nothing changes unseen
          var all = loadNotes();
          all.forEach(function (n) {
            if (n.id !== note.id) return;
            if (note.deleted) {            // out of the drawer, back where it was
              delete n.deleted;
              delete n.deletedAt;
            } else if (n.done) { delete n.done; delete n.doneAt; }
            else { n.done = true; n.doneAt = Date.now(); }
            delete n.byTask;   // done by hand either way, so the task no longer owns it
            n.mt = Date.now();
          });
          persistNotes(all);
          refreshNotesUI();
        });
        row.appendChild(circle);

        var body = el("div", "note-body");
        if (hidden) {
          // the words are not on the page at all until Face ID says yes
          var shut = el("button", "note-lockedline");
          shut.appendChild(el("span", "note-lockedline-icon", "\uD83D\uDD12"));
          shut.appendChild(el("span", null, "Locked note"));
          shut.title = noteLocker() ? noteOpenLabel() : "Locked notes open in Do. on your iPhone.";
          shut.addEventListener("click", function () { openLockedNotes(); });
          body.appendChild(shut);
        } else {
          var textNode = el("div", "note-text", note.text);
          if (!note.done) {
            textNode.title = "Click to edit";
            textNode.addEventListener("click", function () { startEdit(note, textNode); });
          }
          body.appendChild(textNode);
        }

        var foot = el("div", "note-foot");
        if (note.taskId) {
          var linked = taskById(note.taskId);
          var chip = el("span", "note-chip " + (linked ? linked.list : "gone"),
            linked ? linked.text.slice(0, 34) : "task closed or removed");
          chip.title = "Change which task this belongs to";
          chip.addEventListener("click", function () { openRelink(note, chip); });
          foot.appendChild(chip);
        } else {
          var linkBtn = el("button", "note-linkbtn", "+ link to a task");
          linkBtn.title = "Attach this note to one of your tasks";
          linkBtn.addEventListener("click", function () { openRelink(note, linkBtn); });
          foot.appendChild(linkBtn);
        }
        foot.appendChild(el("span", "note-date",
          note.done && note.doneAt ? "Done " + formatDateTime(note.doneAt)
                                   : formatDateTime(note.created)));
        if (!note.deleted && !note.locked) {
          var shareNote = el("button", "note-sharebtn", "Share");
          shareNote.title = "Send someone a copy of this note";
          shareNote.addEventListener("click", function () { openShareSheet({ kind: "note", id: note.id }); });
          foot.appendChild(shareNote);
        }
        // 1.8: Lock, or take the lock off (only once it is open)
        if (!note.deleted && noteLocker() && !hidden) {
          var lockBtn = el("button", "note-sharebtn note-lockbtn", note.locked ? "Remove lock" : "Lock");
          lockBtn.title = note.locked ? "Take the lock off this note" : "Lock this note";
          lockBtn.addEventListener("click", function () { setNoteLocked(note.id, !note.locked); });
          foot.appendChild(lockBtn);
        }
        body.appendChild(foot);
        row.appendChild(body);

        if (note.deleted) return row;   // nothing to delete twice
        if (hidden) return row;         // nor anything thrown away unseen

        var del = el("button", "task-delete", "×");
        del.title = "Delete note";
        del.addEventListener("click", function () {
          var all = loadNotes();
          all.forEach(function (n) {
            if (n.id === note.id) {
              n.deleted = true;
              n.deletedAt = Date.now();
              n.mt = Date.now();
            }
          });
          persistNotes(all);
          refreshNotesUI();
        });
        row.appendChild(del);
        return row;
      }

      if (noteFilterTaskId) {
        // already narrowed to one task — headings would just repeat it
        openNotes.forEach(function (note) { list.appendChild(buildNoteRow(note)); });
      } else {
        // gather every note for the same task under one heading
        var groups = [];
        var index = {};
        openNotes.forEach(function (n) {
          var key = n.taskId || (n.locked ? "__locked" : "__none");
          if (!index[key]) {
            index[key] = { key: key, task: n.taskId ? taskById(n.taskId) : null, notes: [] };
            groups.push(index[key]);
          }
          index[key].notes.push(n);
        });
        // linked groups first, unlinked last
        groups.sort(function (a, b) {
          // 1.8: then the locked notes that hang off no task
          var rank = function (k) { return k === "__none" ? 2 : k === "__locked" ? 1 : 0; };
          return rank(a.key) - rank(b.key);
        });

        groups.forEach(function (g) {
          var cls = (g.key === "__none" || g.key === "__locked") ? "none" : (g.task ? g.task.list : "none");
          var head = el("li", "note-group-head " + cls);
          head.appendChild(el("span", "gbar"));
          head.appendChild(el("span", null,
            g.key === "__none" ? "Not linked"
              : g.key === "__locked" ? "Locked"
                               : (g.task ? g.task.text.slice(0, 38) : "Task closed or removed")));
          head.appendChild(el("span", "gcount", g.notes.length + " open"));
          if (g.task) {
            head.style.cursor = "pointer";
            head.title = "Show only this task's notes";
            head.addEventListener("click", function () { showNotesForTask(g.key); });
          }
          list.appendChild(head);
          g.notes.forEach(function (note) { list.appendChild(buildNoteRow(note)); });
        });
      }

      doneList.textContent = "";
      doneNotes.forEach(function (note) { doneList.appendChild(buildNoteRow(note)); });
      doneEmpty.classList.toggle("visible", doneNotes.length === 0);
      doneBadge.textContent = String(doneNotes.length);
      doneSection.classList.toggle("open", doneOpen);

      // The trash ignores the one-task filter on purpose: you come here to
      // find something you lost, and narrowing it is the opposite of that.
      var deletedNotes = loadNotes().filter(function (n) { return n.deleted; })
        .sort(function (a, b) { return (b.deletedAt || 0) - (a.deletedAt || 0); });
      trashList.textContent = "";
      deletedNotes.forEach(function (note) { trashList.appendChild(buildNoteRow(note)); });
      trashEmpty.classList.toggle("visible", deletedNotes.length === 0);
      trashBadge.textContent = String(deletedNotes.length);
      trashSection.classList.toggle("open", trashOpen);
      trashSection.style.display = deletedNotes.length === 0 && !trashOpen ? "none" : "";

      var all = liveNotes();
      var lockedCount = all.filter(function (n) { return n.locked; }).length;
      lockBar.classList.toggle("on", lockedCount > 0);
      lockBar.classList.toggle("open", notesUnlocked);
      lockBarIcon.textContent = notesUnlocked ? "\uD83D\uDD13" : "\uD83D\uDD12";
      lockBarText.textContent = notesUnlocked ? "Locked notes are open"
        : (lockedCount === 1 ? "1 locked note" : lockedCount + " locked notes");
      lockBarBtn.textContent = notesUnlocked ? "Lock now" : (noteLocker() ? noteOpenLabel() : "Opens on your iPhone");
      lockBarBtn.disabled = !notesUnlocked && !noteLocker();
      if (lockNew && !notesUnlocked) { lockNew = false; showLockNew(); }
      lockNewBtn.style.display = noteLocker() ? "" : "none";

      var openCount = all.filter(function (n) { return !n.done; }).length;
      countLabel.textContent = openCount + (openCount === 1 ? " note" : " notes");
      var tabCount = document.getElementById("tab-count-notes");
      if (tabCount) tabCount.textContent = String(openCount);
      headCount.textContent = String(openCount);
    }

    function addNote() {
      // One line = one check point. Pasting a list makes each line its own
      // tickable note, with any bullet marker stripped off the front.
      var BULLET = /^\s*[-*\u2022\u2013\u2014\u00b7]\s+/;
      var lines = [];
      input.value.split(/\r?\n/).forEach(function (line) {
        // Some apps flatten a bullet list onto one line when you copy it.
        // If a line starts with a bullet, treat later bullets as separators
        // too — but only ones surrounded by spaces, so "doc-score" is safe.
        if (BULLET.test(line)) {
          line.split(/\s+[-*\u2022\u2013\u2014]\s+/).forEach(function (part) {
            lines.push(part);
          });
        } else {
          lines.push(line);
        }
      });
      lines = lines
        .map(function (l) { return l.replace(BULLET, "").replace(/^\s*[-*\u2022]\s*/, "").trim(); })
        .filter(function (l) { return l.length > 0; });
      if (lines.length === 0) { input.focus(); return; }
      if (!select.value && !lockNew) {        // nothing to hang it off — don't lose it
        composeHint.textContent = "Pick the task this note belongs to.";
        select.focus();
        return;
      }
      if (!mayAdd("notes")) return;

      var all = loadNotes();
      var now = Date.now();
      var linkTo = select.value;
      lines.forEach(function (text, i) {
        // count down so the list keeps the order they were pasted in
        var stamp = now + (lines.length - 1 - i);
        var made = {
          text: text,
          id: "n" + stamp.toString(36) + Math.random().toString(36).slice(2, 6),
          created: stamp,
          mt: stamp
        };
        if (linkTo) made.taskId = linkTo;
        if (lockNew) made.locked = true;
        all.push(made);
      });
      persistNotes(all);
      input.value = "";
      refreshNotesUI();
      input.focus();
      if (lines.length > 1) flashStatus("Added " + lines.length + " check points.");
    }

    addBtn.addEventListener("click", addNote);
    input.addEventListener("keydown", function (e) {
      // Cmd/Ctrl+Enter adds, plain Enter keeps writing
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) addNote();
    });
    filterClear.addEventListener("click", function () {
      noteFilterTaskId = null;
      refreshNotesUI();
    });

    noteReloaders.push(render);
    render();
    return panel;
  }

