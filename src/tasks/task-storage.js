  // Ticking a task off is no longer a one-liner — a repeat has to be carried
  // forward, and taking the tick back has to withdraw it again. It happens
  // from two places now, the list and the Today view, so it lives in one.
  // The caller owns saving, redrawing and the calendar mirror.
  function toggleTaskState(tasks, task) {
    var now = Date.now();
    if (task.deleted) {
      delete task.deleted;
      delete task.deletedAt;
    } else if (task.done) {
      task.done = false;
      delete task.completedAt;
      // Taking back a tick takes back the copy it created, as long as
      // nobody has touched it since — otherwise you are left with two open
      // copies and no way to tell which one counts.
      if (task.spawned) {
        tasks.forEach(function (t) {
          if (t.id !== task.spawned || t.done || t.deleted) return;
          t.deleted = true;
          t.deletedAt = now;
          t.mt = now;
        });
        delete task.spawned;
      }
    } else {
      task.done = true;
      task.completedAt = now;
      var next = nextTaskFor(task, now);
      if (next) {
        // The id is derived, so an existing copy may be one this very task
        // withdrew on an earlier un-tick. Skipping it would mean the repeat
        // silently never came back; it is revived instead.
        var existing = null;
        tasks.forEach(function (t) { if (t.id === next.id) existing = t; });
        if (!existing) {
          tasks.push(next);
        } else if (existing.deleted || existing.done) {
          delete existing.deleted;
          delete existing.deletedAt;
          delete existing.done;
          delete existing.completedAt;
          existing.due = next.due;
          setTaskLength(existing, lengthOf(next));
          existing.mt = now;
        }
        task.spawned = next.id;
      }
    }
    task.mt = now;
  }

  function normalizeTasks(parsed) {
    if (!Array.isArray(parsed)) return [];
    var purgeBefore = Date.now() - 30 * 24 * 3600 * 1000;
    return parsed.filter(function (t) {
      return t && typeof t.text === "string";
    }).map(function (t) {
      var task = { text: t.text, done: !!t.done };
      if (t.done && typeof t.completedAt === "number") task.completedAt = t.completedAt;
      if (typeof t.due === "number") task.due = t.due;
      // the zone a time was typed with, if one was named; see "Time zones"
      if (task.due && tzKnown(t.tz)) task.tz = t.tz;
      // how long it lasts (1.7): minutes, or all day; see "How long a task lasts"
      readLength(t, task);
      if (t.notified) task.notified = true;
      // who a task in a shared list is for (1.3): a member's id
      if (typeof t.to === "string" && /^[a-z0-9]{6,40}$/.test(t.to)) task.to = t.to;
      // and a second person, when two share it (1.4); only beside a first
      if (task.to && typeof t.to2 === "string" && /^[a-z0-9]{6,40}$/.test(t.to2) && t.to2 !== task.to) task.to2 = t.to2;
      if (t.deleted) {
        task.deleted = true;
        if (typeof t.deletedAt === "number") task.deletedAt = t.deletedAt;
      }
      task.id = (typeof t.id === "string" && t.id) ? t.id : "h" + textHash(t.text);
      if (typeof t.mt === "number") task.mt = t.mt;
      // 1.8: how many pictures it has on the iPhone that took them; only the number
      // travels, and only in the person's own copy (never in a shared list)
      if (typeof t.pc === "number" && t.pc > 0) task.pc = Math.min(6, Math.floor(t.pc));
      if (typeof t.msEventId === "string") task.msEventId = t.msEventId;
      var r = normalizeRep(t.rep);
      if (r) task.rep = r;
      // which runbook wrote this task, so a repeat can rewrite its checklist
      if (typeof t.tpl === "string") task.tpl = t.tpl;
      // which copy this one spawned, so un-ticking can take it back again
      if (typeof t.spawned === "string") task.spawned = t.spawned;
      return task;
    }).filter(function (t) {
      return !(t.deleted && t.deletedAt && t.deletedAt < purgeBefore);
    });
  }

  function loadTasks(key) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return [];
      return normalizeTasks(JSON.parse(raw));
    } catch (e) {
      return [];
    }
  }

  function saveTasks(key, tasks) {
    localStorage.setItem(key, JSON.stringify(tasks));
    // The calendar reads every list, so it is the one panel that goes stale
    // when a different panel is the one being written to. Each panel renders
    // itself after a save; this is the one that cannot.
    refreshCalendar();
  }

