  // ── Shared lists: keeping them in step (1.3) ─────────────
  // Each shared list syncs by itself, to its own scrambled copy, with the
  // same three server calls private sync uses. A person's own synced copy
  // lets go of a shared list's tasks and carries its key instead, so their
  // other devices pick the list up and then sync it the same way.
  var teamSync = {};                 // per shared list (by u): { at, sent, busy, again }
  var teamTimer = 0, teamLoop = false, teamReloadWanted = false;
  function teamSt(u) { return teamSync[u] || (teamSync[u] = { at: null, sent: "", busy: false, again: false }); }
  function teamActive() { return teamShares().filter(function (s) { return !s.over; }); }

  function teamListDef(share) {
    var all = taskLists();
    for (var i = 0; i < all.length; i++) if (all[i].id === share.list) return all[i];
    return null;
  }
  // The document as this device would write it now. The owner names and
  // colours the list; a member passes on what the owner last said.
  function teamDocNow(share) {
    var def = teamListDef(share) || {};
    var list = share.role === "owner" ? { title: def.title, sub: def.subtitle, tint: def.tint, mt: 0 } : (share.listDef || { title: share.title });
    return teamDocOf(share, list, loadTasks(keyForListId(share.list)), share.people || [], share.paid || 0);
  }
  function teamSig(doc) {
    var out = {}, k;
    for (k in doc) if (Object.prototype.hasOwnProperty.call(doc, k) && k !== "updatedAt") out[k] = doc[k];
    return JSON.stringify(out);
  }

  // What came from the copy, merged into this device: tasks by id and time,
  // as sync does, and people one by one. Answers whether this device holds
  // something the copy lacks.
  function teamApply(share, remote) {
    var key = keyForListId(share.list), local = loadTasks(key), byId = {};
    local.forEach(function (t) { byId[t.id] = t; });
    var landed = normalizeTasks(remote.tasks.map(function (t) { return teamLandTask(t, byId[t.id]); }));
    var merged = mergeTaskLists(local, landed);
    var tasksMoved = JSON.stringify(merged) !== JSON.stringify(local);
    if (tasksMoved) teamTell(share, byId, merged);
    if (tasksMoved) localStorage.setItem(key, JSON.stringify(merged));
    var change = {}, people = teamMergePeople(share.people || [], remote.people);
    if (JSON.stringify(people) !== JSON.stringify(share.people || [])) change.people = people;
    if (remote.paid > (share.paid || 0)) change.paid = remote.paid;
    if (share.role !== "owner" && remote.list && typeof remote.list.title === "string") {
      var def = { title: remote.list.title.slice(0, 80), sub: String(remote.list.sub || "").slice(0, 80), tint: remote.list.tint || "", mt: +remote.list.mt || 0 };
      if (JSON.stringify(def) !== JSON.stringify(share.listDef || null)) { change.listDef = def; change.title = def.title; teamNameList(share, def); }
    }
    if (!share.live) change.live = true;
    var now = Object.keys(change).length ? teamUpdateShare(share.u, change) : share;
    if (tasksMoved || change.paid) { panelReloaders.forEach(function (r) { r(); }); renderToday(); }
    // What arrived may be due: the phone plans its reminders, widgets and calendar again, exactly as it
    // does when the person's own sync brings something in. Without this a task somebody else added to a
    // shared list did not ring here until the app was next opened.
    if (tasksMoved && onSyncApplied) { try { onSyncApplied(); } catch (e) {} }
    if (change.people && typeof teamPeopleChanged === "function") teamPeopleChanged(now);
    return { share: now, theirs: teamSig(teamDocOf(now, remote.list, remote.tasks, remote.people, remote.paid)) };
  }
  // What changed in a shared list because of somebody else goes into the
  // notifications inside the app (1.4): a task given to this person, new
  // tasks, tasks ticked off. Only what came from the others: everything
  // compared here arrived in the copy. Not on the very first round, when
  // the whole list is new to this device.
  function teamTell(share, before, after) {
    // the first round on this device brings the whole list: nothing to tell yet
    var told = [];
    try { told = JSON.parse(localStorage.getItem("dia_todo_team_told_v1") || "[]"); } catch (e) {}
    if (told.indexOf(share.u) < 0) {
      try { localStorage.setItem("dia_todo_team_told_v1", JSON.stringify(told.concat([share.u]).slice(-100))); } catch (e) {}
      return;
    }
    var me = share.me, title = "\u201c" + ((teamListDef(share) || {}).title || share.title || "a shared list") + "\u201d";
    var day = new Date().toDateString(), fresh = 0, ticked = 0;
    var forMe = function (t) { return !!t && (t.to === me || t.to2 === me); };
    after.forEach(function (t) {
      var was = before[t.id];
      if (!was && !t.deleted) fresh++;
      if (was && !was.done && t.done && !t.deleted) ticked++;
      if (forMe(t) && !forMe(was) && !t.done && !t.deleted) {
        inboxAdd({ kind: "given", list: share.list, text: "For you: \u201c" + String(t.text || "").slice(0, 80) + "\u201d in " + title + "." });
      }
    });
    if (fresh) inboxAdd({ kind: "new", list: share.list, key: "new:" + share.u + ":" + day, n: fresh,
                          make: function (n) { return (n === 1 ? "A new task" : n + " new tasks") + " in " + title + "."; } });
    if (ticked) inboxAdd({ kind: "done", list: share.list, key: "done:" + share.u + ":" + day, n: ticked,
                           make: function (n) { return (n === 1 ? "A task" : n + " tasks") + " ticked off in " + title + "."; } });
  }
  // a member's copy of the list takes the owner's name for it
  function teamNameList(share, def) {
    var lists = loadCustomLists(), moved = false;
    lists.forEach(function (l) {
      if (l.id !== share.list || l.deleted) return;
      if (l.title !== def.title || l.sub !== def.sub) { l.title = def.title || l.title; l.sub = def.sub; l.mt = Date.now(); moved = true; }
    });
    if (moved) { saveCustomLists(lists); if (document.querySelector(".panel")) repaintNames(); }
  }

  // One round for one shared list: read the copy, merge, and write back if
  // this device has something new. Returns a promise that never rejects.
  function teamSyncOne(share) {
    var st = teamSt(share.u);
    if (st.busy) { st.again = true; return Promise.resolve(); }
    st.busy = true;
    teamStamp(share);                  // the owner's iPhone says again how long its plan covers the list
    var keys = null;
    return vaultKeys({ k: share.k }).then(function (k) {
      keys = { enc: k.enc, auth: k.auth };
      return vaultRpc("vault_get", { v: share.s, auth: keys.auth, since: st.at || null });
    }).then(function (res) {
      if (!res.ok) throw new Error(vaultProblem(res));
      return res.json();
    }).then(function (j) {
      var now = teamShareByU(share.u);
      if (!now || now.over || now.s !== share.s) return null;         // changed under us: the next round sees it
      if (!j || !j.found) {
        if (now.live) { teamOver(now, "lost"); return null; }          // the copy is gone
        st.known = null;                                               // nobody else to tell yet (1.5)
        return { share: now, theirs: "" };                             // brand new: ours is its start
      }
      if (!j.changed) return { share: now, theirs: st.sent };
      return unseal(keys.enc, j.blob).then(function (text) {
        var read = teamReadDoc(now, JSON.parse(text));
        st.at = j.at;
        // what the shared copy already holds, so what this device adds can be told (1.5)
        if (read && read.tasks) { st.known = {}; read.tasks.forEach(function (t) { st.known[t.id] = true; }); }
        if (!read) { teamOver(now, "lost"); return null; }
        if (read.kind === "closed") return teamClosed(now, read).then(function () { return null; });
        return teamApply(now, read);
      });
    }).then(function (state) {
      if (!state) return;
      var doc = teamDocNow(state.share), mine = teamSig(doc);
      if (mine === state.theirs) { st.sent = mine; return; }
      return seal(keys.enc, JSON.stringify(doc)).then(function (blob) {
        return vaultRpc("vault_put", { v: state.share.s, auth: keys.auth, body: blob });
      }).then(function (res) {
        if (!res.ok) throw new Error(vaultProblem(res));
        return res.json();
      }).then(function (at) {
        st.at = at; st.sent = mine;
        // the others' iPhones are told what this device added (1.5)
        if (typeof teamPushTell === "function") teamPushTell(state.share, doc, st.known, keys);
        st.known = {}; (doc.tasks || []).forEach(function (t) { st.known[t.id] = true; });
        if (!state.share.live && teamShareByU(state.share.u)) teamUpdateShare(state.share.u, { live: true });
      });
    }).then(function () { st.error = null; }, function (err) { st.error = (err && err.message) || "could not sync"; })
      .then(function () {
        st.busy = false;
        if (st.again) { st.again = false; var again = teamShareByU(share.u); if (again && !again.over) return teamSyncOne(again); }
      });
  }
  // A shared list never vanishes from a device that is still in it (1.4).
  // Its place among the lists is kept in this device's ordinary storage, its
  // key in the Keychain. If the storage is lost (the app deleted and put back,
  // a phone restored, iOS making room) while the key stays, the list is put
  // back here, and its tasks come back in full from the shared copy. Only
  // leaving it takes it away; a list whose sharing ended or that this person
  // was taken out of stays as their own copy, as it always has (and is theirs
  // to delete like any other).
  function teamEnsurePlaces() {
    var lists = loadCustomLists(), live = {}, put = false;
    taskLists().forEach(function (l) { live[l.id] = true; });
    teamShares().forEach(function (s) {
      // only lists still shared: once sharing ended the list is the person's own, and theirs to delete
      if (!s || !s.list || s.over || live[s.list]) return;
      var def = s.listDef || {}, at = -1;
      lists.forEach(function (l, i) { if (l.id === s.list) at = i; });
      var rec = { id: s.list, title: String(def.title || s.title || "Shared list").slice(0, 80), sub: String(def.sub || "").slice(0, 80),
                  tint: def.tint || (at >= 0 && lists[at].tint) || "amber", mt: Date.now() };
      if (at >= 0) lists[at] = rec; else lists.push(rec);
      live[s.list] = true; put = true;
      delete teamSync[s.u];            // the next round reads the whole copy, not only what changed
    });
    if (!put) return false;
    saveCustomLists(lists);
    teamReloadWanted = true;
    return true;
  }
  function teamSyncAll() {
    clearTimeout(teamTimer);
    if (teamEnsurePlaces()) {
      // the list is drawn once its tasks are here
      return teamActive().reduce(function (chain, share) {
        return chain.then(function () { return teamSyncOne(share); });
      }, Promise.resolve()).then(teamReloadIfWanted);
    }
    return teamActive().reduce(function (chain, share) {
      return chain.then(function () { return teamSyncOne(share); });
    }, Promise.resolve()).then(function () {
      // the owner's housekeeping, for lists still shared and ones just stopped
      return teamShares().filter(function (s) { return s.role === "owner"; }).reduce(function (chain, share) {
        return chain.then(function () { return teamOwnerRound(teamShareByU(share.u)); });
      }, Promise.resolve());
    }).then(function () {
      // people asking to join the owner's lists, and answers to this device's own asks (1.4)
      return teamShares().filter(function (s) { return s.role === "owner" && !s.over && s.inv; }).reduce(function (chain, share) {
        return chain.then(function () { return teamAsksRound(teamShareByU(share.u)); });
      }, Promise.resolve());
    }).then(teamJoinCheck).then(function () {
      if (typeof teamPushRound === "function") return teamPushRound();
    });
  }
  // something on this device changed: look again shortly
  function teamSchedule() {
    if (!teamShares().length && !teamPendings().length) return;
    clearTimeout(teamTimer);
    teamTimer = setTimeout(teamSyncAll, 1500);
  }
  function teamStartLoop() {
    if (teamLoop) return;
    teamLoop = true;
    setInterval(teamSyncAll, 20000);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) teamSyncAll(); });
    window.addEventListener("focus", teamSyncAll);
  }

  // The list is no longer shared for this device: it stays where it is, as
  // an ordinary list of this person's, and nothing in it is deleted.
  function teamOver(share, why) {
    var now = teamUpdateShare(share.u, { over: why });
    if (why === "ended" || why === "lost") {
      var t = "\u201c" + (share.title || "A list") + "\u201d";
      inboxAdd({ kind: why === "ended" ? "ended" : "removed", list: share.list,
                 text: why === "ended" ? t + " is no longer shared. Your copy is still here."
                                       : "You are no longer in " + t + ". Your copy is still here." });
    }
    delete teamSync[share.u];
    scheduleSyncPush();
    if (typeof teamPeopleChanged === "function") teamPeopleChanged(now);
    panelReloaders.forEach(function (r) { r(); });
    flashStatus(why === "ended" ? "“" + (share.title || "A list") + "” is no longer shared. Your copy is still here."
                                : "“" + (share.title || "A list") + "” can no longer be reached. Your copy is still here.");
  }
  // The copy this device was reading has been closed by the owner.
  function teamClosed(share, closed) {
    if (share.role === "owner") return Promise.resolve();              // the owner's own doing; their phone already moved
    return teamReadClosed(share, closed).then(function (word) {
      if (word.moved) {
        delete teamSync[share.u];
        teamUpdateShare(share.u, { s: word.moved.s, k: word.moved.k, g: word.moved.g, live: true });
        scheduleSyncPush();
        teamSchedule();
        return;
      }
      teamOver(share, word.ended ? "ended" : "lost");
    });
  }

  // The owner turns one of their lists into a shared one.
  function teamShareList(listId, name) {
    if (teamIsShared(listId)) return Promise.reject(new Error("This list is already shared."));
    var def = null;
    taskLists().forEach(function (l) { if (l.id === listId) def = l; });
    if (!def) return Promise.reject(new Error("That list is not on this device."));
    return teamNewPair().then(function (kp) {
      var now = Date.now(), me = "m" + toHex(randomBytes(8));
      var share = { u: newVaultId(), s: newVaultId(), k: toB64(randomBytes(32)), g: 1, list: listId, title: def.title,
                    role: "owner", me: me, ow: me, op: kp.pub, kp: kp, joined: now, mt: now, live: false, paid: teamCoverNow(), over: "",
                    people: [teamCleanPerson({ id: me, name: name, pub: kp.pub, role: "owner", mt: now })] };
      teamSaveShares(teamShares().filter(function (s) { return s.list !== listId; }).concat([share]));
      teamStartLoop();
      scheduleSyncPush();              // the person's own copy lets go of the tasks and carries the key
      return teamSyncOne(share).then(function () { return teamShareByU(share.u); });
    });
  }

  // Shared lists arriving from this person's own synced copy (another of
  // their devices shared or joined one). Answers whether this device holds
  // a record the copy lacks. Only the sealed copy ever carries these.
  function teamAdopt(remoteDoc) {
    var theirs = Array.isArray(remoteDoc && remoteDoc.shared) ? remoteDoc.shared.filter(function (r) { return r && r.u && r.s && r.k && r.list && r.me; }) : [];
    var mine = teamShares(), by = {}, order = [], more = false, moved = false;
    mine.forEach(function (s) { by[s.u] = s; order.push(s.u); });
    theirs.forEach(function (r) {
      var l = by[r.u];
      if (!l) { by[r.u] = r; order.push(r.u); moved = true; return; }
      var newer = (+r.g || 0) > (+l.g || 0) || ((+r.g || 0) === (+l.g || 0) && (+r.mt || 0) > (+l.mt || 0));
      if (newer) { by[r.u] = r; moved = true; }
      else if (JSON.stringify(r) !== JSON.stringify(l)) more = true;
    });
    mine.forEach(function (s) { if (!theirs.some(function (r) { return r.u === s.u; })) more = true; });
    if (moved) {
      teamSaveShares(order.map(function (u) { return by[u]; }));
      // a list this device has never had gets a place to live
      var lists = loadCustomLists(), have = {}, added = false;
      taskLists().forEach(function (l) { have[l.id] = true; });
      teamShares().forEach(function (s) {
        // only lists still shared (1.5): once sharing ended the list is the
        // person's own, and one they deleted stays deleted. Making it again
        // put an empty twin beside the real list, same name and colour.
        if (have[s.list] || s.over) return;
        var rec = { id: s.list, title: s.title || "Shared list", sub: (s.listDef && s.listDef.sub) || "", tint: "amber", mt: Date.now() };
        var at = -1;
        lists.forEach(function (l, i) { if (l.id === s.list) at = i; });
        if (at >= 0) lists[at] = rec; else lists.push(rec);
        have[s.list] = true; added = true;
      });
      if (added) { saveCustomLists(lists); teamReloadWanted = true; }
      // a list this person left on another device leaves this one too
      teamShares().forEach(function (s) {
        if (s.over !== "left" || !have[s.list] || s.role !== "member") return;
        teamDropList(s.list); teamReloadWanted = true;
      });
      teamStartLoop();
      teamSchedule();
      // the lists already on screen say so at once
      if (typeof teamPaintButtons === "function") setTimeout(teamPaintButtons, 0);
    }
    return vaultActive() && more;
  }
  // a list that has just been given a place needs its panel: the page is
  // drawn again, once (as sync does when a list arrives)
  function teamReloadIfWanted() {
    if (!teamReloadWanted) return;
    teamReloadWanted = false;
    var ids = taskLists().map(function (l) { return l.id; }).join(",");
    if (sessionStorage.getItem("dia_todo_team_reloaded") === ids) return;
    sessionStorage.setItem("dia_todo_team_reloaded", ids);
    location.reload();
  }

  secrets.whenReady(function () {
    if (teamShares().length || teamPendings().length) { teamStartLoop(); setTimeout(teamSyncAll, 1200); }
  });
