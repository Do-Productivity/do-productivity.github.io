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
      // 1.8: how many pictures it has on the iPhone that took them; only the number travels
      if (typeof n.pc === "number" && n.pc > 0) note.pc = Math.min(6, Math.floor(n.pc));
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

  // 1.8: the iPhone with the pictures keeps the count on the note, so the
  // web and other devices can say where the pictures are
  function setNotePicCount(noteId, count) {
    var all = loadNotes(), changed = false;
    all.forEach(function (n) {
      if (n.id !== noteId || (n.pc || 0) === count) return;
      if (count) n.pc = count; else delete n.pc;
      n.mt = Date.now(); changed = true;
    });
    if (changed) persistNotes(all);
  }

  function liveNotes() {
    return loadNotes().filter(function (n) { return !n.deleted; });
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
    // 1.8: a task moved to Scheduled tasks keeps its notes, by the id it had
    if (!found && id) liveScheduled().forEach(function (w) {
      if (w.from === id) found = { id: id, text: w.name, list: "runs", title: T("Scheduled tasks") };
    });
    return found;
  }

  function refreshNotesUI() {
    noteReloaders.forEach(function (fn) { fn(); });
    taskBadgeRefreshers.forEach(function (fn) { fn(); });
    // 1.8: a task in Scheduled tasks can have notes and pictures too
    if (typeof refreshScheduled === "function") refreshScheduled();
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

    var compose = el("div", "note-compose");
    var input = el("textarea", "note-input");
    input.placeholder = "Write a note… each line becomes its own check point";
    input.rows = 2;
    compose.appendChild(input);
    var composeRow = el("div", "note-compose-row");
    var select = el("select", "note-link-select");
    var addBtn = el("button", "note-add-btn", "Add");
    composeRow.appendChild(select);
    // 1.8: a picture on the note, on the iPhone app only
    var picBtn = el("button", "note-picbtn");
    picBtn.type = "button";
    picBtn.title = "Add a picture";
    picBtn.setAttribute("aria-label", "Add a picture");
    picBtn.insertAdjacentHTML("beforeend", NOTE_PIC_ICON);
    if (notePics.available()) composeRow.appendChild(picBtn);
    composeRow.appendChild(addBtn);
    compose.appendChild(composeRow);
    var pending = [];                     // pictures waiting for Add
    var pendingStrip = el("div", "note-pics pending");
    compose.appendChild(pendingStrip);
    function drawPending() {
      pendingStrip.textContent = "";
      pending.forEach(function (p, i) {
        var t = el("span", "note-pic");
        t.style.backgroundImage = 'url("' + p.url + '")';
        var x = el("button", "note-pic-x", "\u00D7");
        x.title = "Take this picture off";
        x.setAttribute("aria-label", "Take this picture off");
        x.addEventListener("click", function () { pending.splice(i, 1); drawPending(); syncComposeState(); });
        t.appendChild(x);
        pendingStrip.appendChild(t);
      });
    }
    function takePending(p) {
      if (!p) { flashStatus("That picture could not be read."); return; }
      if (pending.length >= 6) { flashStatus("Six pictures fit on one note."); return; }
      pending.push(p); drawPending(); syncComposeState();
    }
    picBtn.addEventListener("click", function () {
      if (!mayAddPicture()) return;
      notePics.pick(takePending);
    });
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
        if (n.done && !n.deleted) { n.deleted = true; n.deletedAt = now; n.mt = now; }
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
      var ready = !!select.value;
      addBtn.disabled = !ready;
      picBtn.disabled = !has;
      select.disabled = !has;
      input.disabled = !has;
      input.placeholder = has
        ? "Write a note… each line becomes its own check point"
        : "Add a task first — every note hangs off one";
      composeHint.textContent = (has && !ready)
        ? "Pick the task this note belongs to."
        : "";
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

        var circle = el("button", "note-circle");
        circle.title = note.deleted ? "Restore note"
                                    : (note.done ? "Mark as not done" : "Mark as done");
        circle.addEventListener("click", function () {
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
        var textNode = el("div", "note-text", note.text);
        if (!note.done) {
          textNode.title = "Click to edit";
          textNode.addEventListener("click", function () { startEdit(note, textNode); });
        }
        body.appendChild(textNode);

        // 1.8: the note's pictures, on this iPhone
        var pics = notePics.of(note.id);
        if (pics.length) {
          var strip = el("div", "note-pics");
          pics.forEach(function (p) {
            var t = el("button", "note-pic");
            t.style.backgroundImage = 'url("' + p.url + '")';
            t.title = "Open picture";
            t.setAttribute("aria-label", "Open picture");
            t.addEventListener("click", function () { openNotePicture(note.id, p.id); });
            strip.appendChild(t);
          });
          body.appendChild(strip);
        } else if (note.pc) {
          // the pictures stay on the iPhone that took them
          body.appendChild(el("div", "note-pics-away", note.pc === 1
            ? T("1 picture: check on your phone")
            : TF("{n} pictures: check on your phone", { n: note.pc })));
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
        if (!note.deleted) {
          var shareNote = el("button", "note-sharebtn", "Share");
          shareNote.title = "Send someone a copy of this note";
          shareNote.addEventListener("click", function () { openShareSheet({ kind: "note", id: note.id }); });
          foot.appendChild(shareNote);
          if (notePics.available() && !note.done && notePics.room(note.id) > 0) {
            var addPic = el("button", "note-sharebtn note-addpic");
            addPic.insertAdjacentHTML("beforeend", NOTE_PIC_ICON);
            addPic.appendChild(el("span", null, "Picture"));
            addPic.title = "Add a picture to this note";
            addPic.addEventListener("click", function () {
              if (!mayAddPicture()) return;
              notePics.pick(function (p) {
                if (!p) { flashStatus("That picture could not be read."); return; }
                notePics.add(note.id, [p], function (ok) {
                  if (!ok) flashStatus("The picture could not be kept on this iPhone.");
                  refreshNotesUI();
                });
              });
            });
            foot.appendChild(addPic);
          }
        }
        body.appendChild(foot);
        row.appendChild(body);

        if (note.deleted) return row;   // nothing to delete twice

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
          var key = n.taskId || "__none";
          if (!index[key]) {
            index[key] = { key: key, task: n.taskId ? taskById(n.taskId) : null, notes: [] };
            groups.push(index[key]);
          }
          index[key].notes.push(n);
        });
        // linked groups first, unlinked last
        groups.sort(function (a, b) {
          if (a.key === "__none") return 1;
          if (b.key === "__none") return -1;
          return 0;
        });

        groups.forEach(function (g) {
          var cls = g.key === "__none" ? "none" : (g.task ? g.task.list : "none");
          var head = el("li", "note-group-head " + cls);
          head.appendChild(el("span", "gbar"));
          head.appendChild(el("span", null,
            g.key === "__none" ? "Not linked"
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
      // a picture with no words still makes a note (1.8)
      if (lines.length === 0 && pending.length) lines = [T("Picture")];
      if (lines.length === 0) { input.focus(); return; }
      if (!select.value) {        // nothing to hang it off — don't lose it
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
        all.push({
          text: text,
          id: "n" + stamp.toString(36) + Math.random().toString(36).slice(2, 6),
          created: stamp,
          mt: stamp,
          taskId: linkTo
        });
      });
      persistNotes(all);
      input.value = "";
      if (pending.length) {
        // the pictures go on the first line's note
        var firstId = all[all.length - lines.length].id;
        var pics = pending; pending = []; drawPending();
        notePics.add(firstId, pics, function (ok) {
          if (!ok) flashStatus("The picture could not be kept on this iPhone.");
          refreshNotesUI();
        });
      }
      refreshNotesUI();
      input.focus();
      if (lines.length > 1) flashStatus("Added " + lines.length + " check points.");
    }

    addBtn.addEventListener("click", addNote);
    // 1.8: a screenshot pasted into the note box becomes a picture on it
    input.addEventListener("paste", function (e) {
      if (!notePics.available()) return;
      var items = (e.clipboardData && e.clipboardData.items) || [];
      var files = [];
      for (var i = 0; i < items.length; i++) {
        if (items[i].kind === "file" && /^image\//.test(items[i].type)) { var f = items[i].getAsFile(); if (f) files.push(f); }
      }
      if (!files.length) return;
      e.preventDefault();
      if (!mayAddPicture()) return;
      files.forEach(function (f) { notePics.fromFile(f, takePending); });
    });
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

