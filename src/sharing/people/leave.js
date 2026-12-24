  // ── Shared lists: leaving, removing, stopping (1.3) ──────
  // Everyone in a list holds its key, so the only way to put somebody out
  // is to change the key. The owner's phone makes a new copy with a new
  // key, tells each person who stays where it is (a sealed note only they
  // can open and only the owner could have written), and closes the old
  // copy. Whoever was removed keeps what they had already seen and nothing
  // after. The old copy is watched for a while: anyone still holding the
  // old key could write over the closing note, and it is put back.
  var TEAM_OLD_MS = 45 * 24 * 3600 * 1000;

  function teamOldOf(share, now) {
    return (share.old || []).filter(function (o) { return o && o.s && o.k && o.closed && now - (+o.at || 0) < TEAM_OLD_MS; });
  }
  // Owner: move the list to a new copy and key. removeId is the person
  // being put out, or "" when somebody has left by themselves.
  function teamRotate(u, removeId) {
    var share = teamShareByU(u), now = Date.now();
    if (!share || share.over || share.role !== "owner") return Promise.reject(new Error("Only the owner can do that."));
    if (removeId && removeId === share.me) return Promise.reject(new Error("The owner cannot be removed. Stop sharing instead."));
    var people = (share.people || []).map(function (p) {
      if (p.id !== removeId) return p;
      return { id: p.id, name: p.name, pub: p.pub, role: p.role, mt: now, gone: "removed" };
    });
    var next = { s: newVaultId(), k: toB64(randomBytes(32)) };
    return teamCloseDoc(share, people, next).then(function (closed) {
      delete teamSync[share.u];
      // everybody who is out as of this key: the next round does not change it again for them
      var outs = people.filter(function (p) { return p.gone; }).map(function (p) { return p.id; });
      var moved = teamUpdateShare(share.u, { s: next.s, k: next.k, g: share.g + 1, people: people, live: false, outs: outs,
                                             old: (share.old || []).concat([{ s: share.s, k: share.k, closed: closed, at: now }]) });
      scheduleSyncPush();
      return teamSyncOne(moved);
    }).then(function () { return teamKeepClosed(teamShareByU(u)); })
      .then(function () { var done = teamShareByU(u); teamPeopleChanged(done); return done; });
  }
  // Owner: every old copy still says "closed", and says it in the owner's words.
  function teamKeepClosed(share) {
    if (!share || share.role !== "owner") return Promise.resolve();
    return teamOldOf(share, Date.now()).reduce(function (chain, o) {
      return chain.then(function () {
        return vaultKeys({ k: o.k }).then(function (k) {
          var keys = { enc: k.enc, auth: k.auth };
          var put = function () {
            return seal(keys.enc, JSON.stringify(o.closed)).then(function (blob) { return vaultRpc("vault_put", { v: o.s, auth: keys.auth, body: blob }); });
          };
          return vaultRpc("vault_get", { v: o.s, auth: keys.auth, since: null }).then(function (res) {
            return res.ok ? res.json() : null;
          }).then(function (j) {
            if (!j) return;
            if (!j.found) return put();
            return unseal(keys.enc, j.blob).then(function (text) {
              var d = JSON.parse(text);
              if (!d || !d.closed || JSON.stringify(d.notes) !== JSON.stringify(o.closed.notes)) return put();
            }, put);
          });
        });
      }).then(null, function () { /* no connection: the next round looks again */ });
    }, Promise.resolve());
  }
  // Owner: the list stops being shared. Everyone keeps their own copy of it.
  function teamStop(u) {
    var share = teamShareByU(u), now = Date.now();
    if (!share || share.over || share.role !== "owner") return Promise.reject(new Error("Only the owner can stop sharing."));
    return teamCloseDoc(share, share.people || [], null).then(function (closed) {
      delete teamSync[share.u];
      var done = teamUpdateShare(share.u, { over: "ended", old: (share.old || []).concat([{ s: share.s, k: share.k, closed: closed, at: now }]) });
      scheduleSyncPush();            // the tasks go back into the owner's own synced copy
      return teamKeepClosed(done).then(function () { teamPeopleChanged(done); panelReloaders.forEach(function (r) { r(); }); return done; });
    });
  }
  // A member walks away: the others are told, and the list leaves this device.
  function teamLeave(u) {
    var share = teamShareByU(u), now = Date.now();
    if (!share || share.over) return Promise.reject(new Error("This list is not shared any more."));
    if (share.role === "owner") return Promise.reject(new Error("The owner cannot leave. Stop sharing instead."));
    var people = (share.people || []).map(function (p) {
      return p.id === share.me ? { id: p.id, name: p.name, pub: p.pub, role: p.role, mt: now, gone: "left" } : p;
    });
    return teamSyncOne(teamUpdateShare(u, { people: people })).then(function () {
      delete teamSync[u];
      teamUpdateShare(u, { over: "left" });
      teamDropList(share.list);
      scheduleSyncPush();
      return true;
    });
  }
  // the list a member had is taken off this device
  function teamDropList(listId) {
    var now = Date.now(), lists = loadCustomLists().map(function (l) {
      if (l.id === listId) { l.deleted = true; l.deletedAt = now; l.mt = Math.max(now, (l.mt || 0) + 1); }   // 1.9: as in reallyDeleteList
      return l;
    });
    saveCustomLists(lists);
    try { localStorage.removeItem(keyForListId(listId)); } catch (e) {}
  }
  // An old copy that has stood closed for 45 days is taken off the server
  // by the owner's phone, and then forgotten here.
  function teamClearOld(share) {
    var t = Date.now(), due = ((share && share.old) || []).filter(function (o) { return o && o.s && o.k && t - (+o.at || 0) >= TEAM_OLD_MS; });
    if (!due.length) return Promise.resolve();
    var done = {};
    return due.reduce(function (chain, o) {
      return chain.then(function () {
        return vaultKeys({ k: o.k }).then(function (k) { return vaultRpc("vault_delete", { v: o.s, auth: k.auth }); })
          .then(function (res) { if (res.ok) done[o.s] = true; }, function () {});
      });
    }, Promise.resolve()).then(function () {
      var fresh = teamShareByU(share.u);
      if (!fresh) return;
      teamUpdateShare(share.u, { old: (fresh.old || []).filter(function (o) { return !done[o.s]; }) });
    });
  }
  // The owner's phone, each round: old copies stay closed, and somebody who
  // left by themselves is answered with a new key.
  function teamOwnerRound(share) {
    if (!share || share.role !== "owner") return Promise.resolve();
    return teamKeepClosed(share).then(function () {
      return teamClearOld(teamShareByU(share.u));
    }).then(function () {
      var now = teamShareByU(share.u);
      if (!now || now.over) return;
      // somebody who left still holds the key they left with: has it been changed since?
      var outs = now.outs || [];
      var left = (now.people || []).some(function (p) { return p.gone === "left" && outs.indexOf(p.id) < 0; });
      if (left) return teamRotate(now.u, "").then(null, function () {});
    });
  }

  (function () {
    var leaveBtn = document.getElementById("team-leave-btn"), stopBtn = document.getElementById("team-stop-btn");
    if (!leaveBtn || !stopBtn) return;
    function shareOpen() { return teamShareByU(document.getElementById("team-modal").getAttribute("data-u")); }
    function say(text) { document.getElementById("team-msg").textContent = text || ""; }
    // Remove, on a person's row (the rows are drawn again each time, so the sheet listens for all of them)
    document.getElementById("team-people").addEventListener("click", function (e) {
      var btn = e.target && e.target.closest ? e.target.closest(".team-remove") : null, share = shareOpen();
      if (!btn || !share) return;
      var who = teamPerson(share.people, btn.getAttribute("data-id"));
      if (!who) return;
      if (!confirm("Remove " + who.name + " from this list?\n\nThey keep what they have already seen, and get nothing after. The list gets a new key for everyone who stays.")) return;
      btn.disabled = true; say("Changing the list's key…");
      teamRotate(share.u, who.id).then(function () { say(who.name + " has been removed. The list has a new key."); },
                                       function (err) { btn.disabled = false; say((err && err.message) || "That did not work. Nobody was removed."); });
    });
    leaveBtn.addEventListener("click", function () {
      var share = shareOpen();
      if (!share) return;
      if (!confirm("Leave this list?\n\nIt is taken off this device. The others keep it.")) return;
      leaveBtn.disabled = true; say("Leaving…");
      teamLeave(share.u).then(function () {
        try { sessionStorage.setItem("dia_todo_team_left", share.title || "the list"); } catch (e) {}
        location.reload();
      }, function (err) { leaveBtn.disabled = false; say((err && err.message) || "That did not work. You are still in the list."); });
    });
    stopBtn.addEventListener("click", function () {
      var share = shareOpen();
      if (!share) return;
      if (!confirm("Stop sharing this list?\n\nEveryone keeps the copy they have, and nobody sees each other's changes after this. It cannot be undone; you can share the list again as a new shared list.")) return;
      stopBtn.disabled = true; say("Stopping…");
      teamStop(share.u).then(function () {
        stopBtn.disabled = false;
        closeTeamSheet();
        flashStatus("“" + (share.title || "The list") + "” is no longer shared. It is yours alone again.");
      }, function (err) { stopBtn.disabled = false; say((err && err.message) || "That did not work. The list is still shared."); });
    });
    try {
      var left = sessionStorage.getItem("dia_todo_team_left");
      if (left) { sessionStorage.removeItem("dia_todo_team_left"); setTimeout(function () { flashStatus("You left “" + left + "”."); }, 600); }
    } catch (e) {}
  })();
