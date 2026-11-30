  // ── Scheduled tasks ──────────────────────────────────────
  // A piece of work with several steps and a window to do it in: a month
  // close, a salary run. It is one object and one place — no library of
  // definitions behind a button, and no shadow task in a list saying the
  // same thing twice. A repeating one writes its own successor when
  // it finishes, so the procedure survives without anything holding it.

  var WS_KEY = "dia_todo_runs_v1";   // the original key; the data carries over

  function normalizeScheduled(parsed) {
    if (!Array.isArray(parsed)) return [];
    var purgeBefore = Date.now() - 60 * 24 * 3600 * 1000;
    return parsed.filter(function (w) {
      return w && typeof w.id === "string" && Array.isArray(w.steps);
    }).map(function (w) {
      var out = {
        id: w.id,
        name: typeof w.name === "string" ? w.name : "Scheduled task",
        steps: w.steps.filter(function (st) {
          return st && typeof st.id === "string" && typeof st.text === "string";
        }).map(function (st) {
          var o = { id: st.id, text: st.text };
          if (st.done) {
            o.done = true;
            if (typeof st.doneAt === "number") o.doneAt = st.doneAt;
          }
          if (typeof st.mt === "number") o.mt = st.mt;
          return o;
        })
      };
      if (typeof w.startAt === "number") out.startAt = w.startAt;
      if (typeof w.dueAt === "number") out.dueAt = w.dueAt;
      var r = normalizeRep(w.rep);
      if (r) out.rep = r;
      if (typeof w.closedAt === "number") out.closedAt = w.closedAt;
      if (typeof w.mt === "number") out.mt = w.mt;
      if (w.deleted) {
        out.deleted = true;
        if (typeof w.deletedAt === "number") out.deletedAt = w.deletedAt;
      }
      return out;
    }).filter(function (w) {
      return !(w.deleted && w.deletedAt && w.deletedAt < purgeBefore);
    });
  }

  function loadScheduled() {
    try { return normalizeScheduled(JSON.parse(localStorage.getItem(WS_KEY) || "[]")); }
    catch (e) { return []; }
  }

  function saveScheduled(arr) {
    localStorage.setItem(WS_KEY, JSON.stringify(arr));
    scheduleSyncPush();
    refreshCalendar();          // windows are half of what the calendar shows
  }

  function liveScheduled() {
    return loadScheduled().filter(function (w) { return !w.deleted; });
  }

  function wsFinished(w) {
    return w.steps.length > 0 && w.steps.every(function (st) { return st.done; });
  }

  function wsProgress(w) {
    return w.steps.filter(function (st) { return st.done; }).length;
  }

  // Two people work one checklist by ticking DIFFERENT steps, so one of these
  // cannot be last-write-wins as a whole or one of them loses their ticks.
  // It merges by id; its steps merge by id and mt.
  function mergeScheduled(local, remote) {
    var byId = {};
    local.forEach(function (w) { byId[w.id] = w; });
    var out = remote.map(function (rw) {
      var lw = byId[rw.id];
      if (!lw) return rw;
      delete byId[rw.id];
      var winner = (lw.mt || 0) >= (rw.mt || 0) ? lw : rw;
      var merged = {};
      Object.keys(winner).forEach(function (k) { merged[k] = winner[k]; });
      merged.steps = mergeTaskLists(lw.steps, rw.steps);
      return merged;
    });
    local.forEach(function (lw) { if (byId[lw.id]) out.push(lw); });
    return out;
  }

  function wsStep(text, seed, i) {
    return { id: "ws" + textHash(seed + "#" + i + text), text: text, mt: Date.now() };
  }

  function newScheduled(name, startAt, dueAt) {
    var now = Date.now();
    return {
      id: "w" + now.toString(36) + Math.random().toString(36).slice(2, 6),
      name: name,
      startAt: startAt || defaultDue(now),
      dueAt: dueAt || defaultDue(now),
      steps: [],
      mt: now
    };
  }

  // Finishing a repeating one writes the next itself: same steps,
  // unticked, the window moved on by the same span. Nothing else holds the
  // procedure, which is the point — there is no template to go stale.
  function succeedScheduled(w, now) {
    if (!w.rep || !w.dueAt) return null;
    var dueAt = nextOccurrence(w.dueAt, w.rep, now);
    if (!dueAt) return null;
    var span = (typeof w.startAt === "number") ? (w.dueAt - w.startAt) : 0;
    return {
      // derived, so two devices finishing the same one agree
      id: "w" + textHash(w.id + "@" + dueAt),
      name: w.name,
      startAt: dueAt - span,
      dueAt: dueAt,
      rep: normalizeRep(w.rep),
      steps: w.steps.map(function (st, i) { return wsStep(st.text, w.id + "@" + dueAt, i); }),
      mt: now
    };
  }

  // Ticking the last step closes it and, if it repeats, hands
  // over to the next one. Un-ticking a step reopens it and withdraws that
  // successor again, unless somebody has already started it.
  function afterScheduledChange(all, w) {
    var now = Date.now();
    var finished = wsFinished(w);
    if (finished && !w.closedAt) {
      w.closedAt = now;
      var next = succeedScheduled(w, now);
      if (next) {
        var existing = null;
        all.forEach(function (x) { if (x.id === next.id) existing = x; });
        if (!existing) all.push(next);
        else if (existing.deleted) {
          delete existing.deleted;
          delete existing.deletedAt;
          existing.mt = now;
        }
      }
    } else if (!finished && w.closedAt) {
      // Asked with the moment it was closed, not this one: the successor's
      // id is derived from the date it was given then, and a later "now"
      // can land on a different occurrence and withdraw nothing.
      var closedWhen = w.closedAt;
      delete w.closedAt;
      var heir = succeedScheduled(w, closedWhen || now);
      if (heir) {
        all.forEach(function (x) {
          if (x.id !== heir.id || x.deleted) return;
          if (wsProgress(x) > 0) return;      // somebody has started it; leave it
          x.deleted = true;
          x.deletedAt = now;
          x.mt = now;
        });
      }
    }
    w.mt = now;
  }

