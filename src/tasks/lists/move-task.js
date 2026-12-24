  // ── Moving a task to another list (1.7) ─────────────────
  // A task keeps its id when it moves, so its notes, its reminder and its
  // calendar block stay with it. Lists sync one by one and a merge only ever
  // adds, so the list it leaves cannot simply drop it: another device would
  // put it straight back. It is marked deleted there instead, which every
  // version of Do. understands, and it goes into the new list first, so if
  // anything stops halfway there are two of it and never none.
  //
  // The person moved it, they did not delete it, so it must not turn up in
  // Recently deleted in the old list. Nothing extra is stored for that: a
  // deleted task whose id is also in another list here, changed later, is
  // what a move leaves behind. In a shared list the others do see it under
  // Recently deleted, since for them that is where it went.
  var panelMoves = {};        // by list: { take(task), forget(id) }

  // The ids in `tasks` that were moved from this list to another one here.
  function movedAway(listId, tasks) {
    var gone = {}, any = false, out = {};
    tasks.forEach(function (t) { if (t.deleted && t.id) { gone[t.id] = t.mt || 0; any = true; } });
    if (!any) return out;
    // 1.8: or moved to Scheduled tasks, which notes where it came from
    loadScheduled().forEach(function (w) {
      if (w.from && Object.prototype.hasOwnProperty.call(gone, w.from)) out[w.from] = true;
    });
    // 1.9: or made into a note, which notes where it came from too
    loadNotes().forEach(function (n) {
      if (n.from && Object.prototype.hasOwnProperty.call(gone, n.from)) out[n.from] = true;
    });
    taskLists().forEach(function (l) {
      if (l.id === listId) return;
      loadTasks(l.storageKey).forEach(function (t) {
        if (Object.prototype.hasOwnProperty.call(gone, t.id) && (t.mt || 0) > gone[t.id]) out[t.id] = true;
      });
    });
    return out;
  }

  // Puts the task in the other list and marks it as gone in this one.
  // Answers whether it moved; the caller saves and draws its own list.
  function moveTask(task, toId) {
    var to = panelMoves[toId];
    if (!to || !mayAdd(toId)) return false;      // a list that takes nothing new says why
    var copy = JSON.parse(JSON.stringify(task));
    // who it is for belongs to the people of the list it leaves, and the
    // task it was repeated from stays behind
    delete copy.to; delete copy.to2; delete copy.spawned;
    // always the newest word on this task, even beside a device whose clock runs ahead
    var now = Math.max(Date.now(), (task.mt || 0) + 1);
    copy.mt = now + 1;
    if (!to.take(copy)) return false;
    task.deleted = true;
    task.deletedAt = Date.now();
    task.mt = now;
    delete task.msEventId;                       // its calendar entry went with it
    return true;
  }

  // The button beside a task. The list of lists is the phone's own picker,
  // laid invisibly over the arrow, as it is for who a task is for.
  // 1.8: and Scheduled tasks, last, for a task that belongs on one day ahead
  // rather than in the list every day ("@scheduled", see sendToScheduled)
  var MOVE_TO_SCHEDULED = "@scheduled";
  // 1.9 (Ahmed, 23 Dec 2026): and Notes, for a task that is really a thought
  var MOVE_TO_NOTES = "@notes";
  function moveButton(listId, onPick) {
    var lists = taskLists().filter(function (l) { return l.id !== listId; });
    var wrap = el("label", "task-movebtn");
    wrap.title = "Move to another list";
    wrap.innerHTML = '<svg class="task-move-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h13M11 7l5 5-5 5M21 5v14"/></svg>';
    var sel = document.createElement("select");
    sel.className = "task-move-pick";
    sel.setAttribute("aria-label", "Move to another list");
    var head = el("option", null, "Move to…");
    head.value = ""; head.disabled = true; head.selected = true;
    sel.appendChild(head);
    lists.forEach(function (l) {
      var o = el("option", null, l.title);
      o.value = l.id;
      o.setAttribute("translate", "no");         // the person's own words
      sel.appendChild(o);
    });
    var sched = el("option", null, T("Scheduled tasks"));
    sched.value = MOVE_TO_SCHEDULED;
    sel.appendChild(sched);
    var notesOpt = el("option", null, T("Notes"));
    notesOpt.value = MOVE_TO_NOTES;
    sel.appendChild(notesOpt);
    sel.addEventListener("change", function () {
      var id = sel.value;
      sel.value = "";
      if (id) onPick(id);
    });
    wrap.appendChild(sel);
    return wrap;
  }
