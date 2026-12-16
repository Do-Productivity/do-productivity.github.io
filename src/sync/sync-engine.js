  // ── Backend dispatch ─────────────────────────────────────

  function syncPushNow() {
    if (vaultActive()) vaultPush();
    else if (cloudSignedIn()) cloudPush();
    else if (getSyncCfg()) pushSync();
  }

  function syncPullNow() {
    if (vaultActive()) vaultPull();
    else if (cloudSignedIn()) cloudPull();
    else if (getSyncCfg()) pullSync();
  }

  function syncFlushNow() {
    if (vaultActive()) vaultFlush();
    else if (cloudSignedIn()) cloudFlush();
    else if (getSyncCfg()) flushPendingSync();
  }

  // ── Cross-device sync via a secret GitHub Gist ───────────

  var SYNC_CFG_KEY = "dia_todo_sync_v1";
  var GIST_FILE = "dia-todo.json";
  var syncState = { pushTimer: null, dirty: false, lastApplied: 0, lastRemote: null, lastError: null, loopStarted: false };

  function getSyncCfg() {
    try {
      var cfg = JSON.parse(secrets.getItem(SYNC_CFG_KEY));
      return (cfg && cfg.token && cfg.gistId) ? cfg : null;
    } catch (e) {
      return null;
    }
  }

  function saveSyncCfg(cfg) {
    secrets.setItem(SYNC_CFG_KEY, JSON.stringify(cfg));
  }

  // GitHub returns the token's expiry date in a response header. Capture it so
  // we can warn ahead of time instead of syncing silently dying on the day.
  function noteTokenExpiry(res) {
    try {
      var cfg = getSyncCfg();
      if (!cfg) return;
      var v = res.headers.get("github-authentication-token-expiration");
      var changed = false;
      if (v && cfg.tokenExpires !== v) { cfg.tokenExpires = v; changed = true; }
      if (!v && cfg.tokenExpires) { delete cfg.tokenExpires; changed = true; }
      if (changed) saveSyncCfg(cfg);
    } catch (e) { /* header unavailable */ }
  }

  function tokenExpiryWarning() {
    var cfg = getSyncCfg();
    if (!cfg || !cfg.tokenExpires) return null;
    var when = new Date(String(cfg.tokenExpires).replace(" UTC", "Z").replace(" ", "T"));
    if (isNaN(when.getTime())) return null;
    var days = Math.ceil((when.getTime() - Date.now()) / 86400000);
    if (days < 0) return "⚠️ token EXPIRED — sync is dead until you paste a new one";
    if (days <= 14) return "⚠️ token expires in " + days + " day" + (days === 1 ? "" : "s") +
      " — replace it with a No-expiration token";
    return "token expires " + when.toDateString();
  }

  function ghFetch(token, path, opts) {
    opts = opts || {};
    opts.headers = {
      "Authorization": "Bearer " + token,
      "Accept": "application/vnd.github+json"
    };
    // GitHub sends "Cache-Control: private, max-age=60" on authenticated reads.
    // Without this the browser serves a stale gist for up to a minute — which
    // also poisons the merge-before-push and can drop the other device's tasks.
    if (!opts.method || opts.method === "GET") opts.cache = "no-store";
    return fetch("https://api.github.com" + path, opts);
  }

  function buildSyncDoc() {
    return {
      app: "dia-todo",
      updatedAt: Date.now(),
      lists: listsSnapshot(),
      // a list this person was invited to is not theirs to file in their own copy
      customLists: loadCustomLists().filter(function (l) { var sh = teamShareOfList(l.id); return !(sh && sh.role === "member" && !sh.over); }),
      notes: loadNotes(),
      tints: loadTintMap(),
      names: loadNames(),
      runs: loadScheduled(),
      feed: feedChoice()
    };
  }
  // The scrambled copy also carries a founding seat or an invitation, so a
  // second device of the same person shows the same badge.
  function buildVaultDoc() {
    var doc = buildSyncDoc();
    var member = memberForSync();
    if (member.founder || member.invited || member.gone) doc.member = member;
    // Only here, in the sealed copy. buildSyncDoc, which the GitHub mirror
    // writes out as it is, never carries them.
    var meet = loadMeetingsDoc();
    if (meet) doc.meetings = meet;
    // The keys of shared lists, so this person's other devices have them.
    // The tasks of a shared list are not here: they live in its own copy.
    var shared = teamShares();
    if (shared.length) doc.shared = shared;
    // Private (1.8): only ever in the sealed copy, like the meetings
    var priv = loadPrivate();
    if (priv.length) doc.priv = priv;
    return doc;
  }

  // { listId: tasks } across every live list
  function listsSnapshot() {
    var out = {};
    taskLists().forEach(function (l) { if (!teamIsShared(l.id)) out[l.id] = loadTasks(l.storageKey); });
    return out;
  }

  // Never replace local state with remote wholesale — a device may hold changes
  // that were never uploaded (app closed before the push landed), and blind
  // application destroys them. Merging is id-based and idempotent, so it is
  // always safe in both directions.
  // Returns true when this device contributed something the remote lacked,
  // i.e. there is a reason to upload. Without that check two open devices
  // would push to each other forever, since every upload restamps updatedAt.
  function mergeRemoteIntoLocal(remoteDoc, sealed) {
    // List definitions merge first: a list made on another device has to exist
    // here before its tasks have anywhere to land.
    // shared lists first: one that arrives needs its place before anything else is read
    var teamMore = teamAdopt(remoteDoc);
    var remoteCustom = normalizeLists(remoteDoc.customLists || []);
    var mergedCustom = mergeTaskLists(loadCustomLists(), remoteCustom);

    var ids = {};
    taskLists().forEach(function (l) { ids[l.id] = true; });
    mergedCustom.forEach(function (l) { if (!l.deleted) ids[l.id] = true; });
    Object.keys(remoteDoc.lists || {}).forEach(function (k) { ids[k] = true; });
    // a shared list's tasks come from its own copy, never from this one
    Object.keys(ids).forEach(function (id) { if (teamIsShared(id)) delete ids[id]; });

    var remoteLists = {}, merged = {};
    Object.keys(ids).forEach(function (id) {
      remoteLists[id] = normalizeTasks((remoteDoc.lists || {})[id] || []);
      merged[id] = mergeTaskLists(loadTasks(keyForListId(id)), remoteLists[id]);
    });
    // notes share the id + mt shape, so the same merge applies
    var remoteNotes = normalizeNotes(remoteDoc.notes || []);
    var mergedNotes = mergeTaskLists(loadNotes(), remoteNotes);

    // scheduled tasks need their own merge: their steps merge individually
    var remoteRuns = normalizeScheduled(remoteDoc.runs || []);
    var mergedRuns = mergeScheduled(loadScheduled(), remoteRuns);

    // Colours are per-id last-write-wins rather than an item merge — there is
    // only ever one colour per list, so there is nothing to reconcile.
    var remoteTints = (remoteDoc.tints && typeof remoteDoc.tints === "object") ? remoteDoc.tints : {};
    var mergedTints = mergeTintMaps(loadTintMap(), remoteTints);
    var remoteNames = mergeNames({}, (remoteDoc.names && typeof remoteDoc.names === "object") ? remoteDoc.names : {});
    var mergedNames = mergeNames(loadNames(), remoteNames);

    // Private (1.8) travels only in the sealed copy; an older app that
    // wrote the copy without it is not a reason to forget it here
    var privMore = false;
    if (sealed && secrets.isReady()) {
      var remotePriv = normalizePrivate(remoteDoc.priv || []);
      var localPriv = loadPrivate();
      var mergedPriv = mergeTaskLists(localPriv, remotePriv);
      if (JSON.stringify(mergedPriv) !== JSON.stringify(localPriv)) {
        secrets.setItem(PRIVATE_KEY, JSON.stringify(mergedPriv));
        if (typeof refreshPrivateUI === "function") refreshPrivateUI();
      }
      privMore = JSON.stringify(mergedPriv) !== JSON.stringify(remotePriv);
    }

    applySyncDoc({ lists: merged, notes: mergedNotes, customLists: mergedCustom,
                   tints: mergedTints, runs: mergedRuns, names: mergedNames });
    teamReloadIfWanted();
    return teamMore || privMore ||
           JSON.stringify(merged) !== JSON.stringify(remoteLists) ||
           JSON.stringify(mergedNotes) !== JSON.stringify(remoteNotes) ||
           JSON.stringify(mergedCustom) !== JSON.stringify(remoteCustom) ||
           JSON.stringify(mergedTints) !== JSON.stringify(remoteTints) ||
           JSON.stringify(mergedNames) !== JSON.stringify(remoteNames) ||
           JSON.stringify(mergedRuns) !== JSON.stringify(remoteRuns);
  }

  function namesSignature() {
    return JSON.stringify(taskLists().map(function (l) { return [l.id, l.title, l.subtitle || ""]; })) +
           JSON.stringify(loadNames());
  }

  function applySyncDoc(doc) {
    var listsBefore = taskLists().map(function (l) { return l.id; }).join(",");
    var namesBefore = namesSignature();
    if (doc.customLists) saveCustomLists(doc.customLists);
    if (doc.names) saveNames(doc.names);
    Object.keys(doc.lists || {}).forEach(function (id) {
      localStorage.setItem(keyForListId(id), JSON.stringify(doc.lists[id] || []));
    });
    if (doc.notes) localStorage.setItem(NOTES_KEY, JSON.stringify(doc.notes));
    if (doc.runs) localStorage.setItem(WS_KEY, JSON.stringify(doc.runs));
    if (doc.tints) {
      var tintsAfter = JSON.stringify(doc.tints);
      if (tintsAfter !== localStorage.getItem(TINT_KEY)) {
        localStorage.setItem(TINT_KEY, tintsAfter);
        // a colour needs no reload, unlike a list appearing or leaving
        if (document.querySelector(".panel")) repaintTints();
      }
    }
    // Panels are built once, so a list arriving or leaving needs a rebuild.
    // Reloading is the honest way to do that without orphaning the per-panel
    // timers; the guard stops two devices bouncing reloads off each other.
    if (taskLists().map(function (l) { return l.id; }).join(",") !== listsBefore) {
      if (sessionStorage.getItem("dia_todo_lists_reloaded") !== listsBefore) {
        sessionStorage.setItem("dia_todo_lists_reloaded", listsBefore);
        location.reload();
        return;
      }
    }
    // a list renamed on another device: painted in place, like a colour
    if (namesSignature() !== (paintedNames || namesBefore) && document.querySelector(".panel")) repaintNames();
    panelReloaders.forEach(function (r) { r(); });
    noteReloaders.forEach(function (r) { r(); });
    refreshScheduled();
    renderToday();
    if (onSyncApplied) { try { onSyncApplied(); } catch (e) {} }
  }

  function setSyncStatusLine(override) {
    var line = document.getElementById("sync-status-line");
    if (override) { line.textContent = override; return; }
    var parts = [];
    parts.push(syncState.lastApplied
      ? "Last synced " + formatDateTime(syncState.lastApplied)
      : "Not synced yet on this device");
    if (syncState.dirty) parts.push("⚠️ changes on this device are NOT uploaded yet");
    if (syncState.lastError) parts.push("Last error: " + syncState.lastError);
    var exp = tokenExpiryWarning();
    if (exp) parts.push(exp);
    line.textContent = parts.join(" · ");
  }

  // Manual, loud version of the background loop — used to diagnose a device
  // that has quietly stopped syncing.
  function syncNow() {
    var cfg = getSyncCfg();
    if (!cfg) { setSyncStatusLine("Sync isn't set up on this device."); return; }
    setSyncStatusLine("Syncing…");
    return ghFetch(cfg.token, "/gists/" + cfg.gistId).then(function (res) {
      noteTokenExpiry(res);
      if (res.status === 401) throw new Error("token rejected (401) — it has probably expired; generate a new one with No expiration");
      if (res.status === 404) throw new Error("gist not found (404)");
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    }).then(function (gist) {
      var file = gist.files && gist.files[GIST_FILE];
      if (file && file.content && file.content !== syncState.lastRemote) {
        var doc = JSON.parse(file.content);
        if (doc && doc.lists) {
          // merge, never overwrite — this device may hold unuploaded changes
          mergeRemoteIntoLocal(doc);
          syncState.lastRemote = file.content;
          syncState.lastApplied = doc.updatedAt || Date.now();
        }
      }
      // always publish this device's state so nothing stays stranded locally
      return new Promise(function (resolve, reject) {
        var doc = buildSyncDoc();
        var files = {};
        var docJson = JSON.stringify(doc);
        files[GIST_FILE] = { content: docJson };
        files["reminders.ics"] = { content: buildRemindersICS() };
        ghFetch(cfg.token, "/gists/" + cfg.gistId, {
          method: "PATCH",
          body: JSON.stringify({ files: files })
        }).then(function (res) {
          if (!res.ok) { reject(new Error("upload failed: HTTP " + res.status)); return; }
          syncState.dirty = false;
          syncState.lastError = null;
          syncState.lastApplied = doc.updatedAt;
          syncState.lastRemote = docJson;
          resolve();
        }, reject);
      });
    }).then(function () {
      setSyncStatusLine();
      flashStatus("Synced.");
    }).catch(function (err) {
      syncState.lastError = err.message;
      setSyncStatusLine();
    });
  }

  function setSyncDot(state) {
    var dot = document.getElementById("sync-dot");
    if (!dot) return;
    if (!syncActive()) { dot.className = "sync-dot"; return; }
    dot.className = "sync-dot on " + state;
    dot.title = state === "ok" ? "Synced" :
      state === "busy" ? "Syncing…" :
      state === "bad" ? "Not synced — will retry" : "Sync";
  }

  function scheduleSyncPush() {
    teamSchedule();                    // shared lists keep their own copies, with or without sync
    if (!syncActive()) return;
    syncState.dirty = true;
    setSyncDot("busy");
    clearTimeout(syncState.pushTimer);
    syncState.pushTimer = setTimeout(syncPushNow, 1500);
  }

  // If the app is backgrounded or closed with an un-uploaded change, send it
  // straight away — keepalive lets the request outlive the page.
  function flushPendingSync() {
    var cfg = getSyncCfg();
    if (!cfg || !syncState.dirty) return;
    clearTimeout(syncState.pushTimer);
    var doc = buildSyncDoc();
    var files = {};
    files[GIST_FILE] = { content: JSON.stringify(doc) };
    files["reminders.ics"] = { content: buildRemindersICS() };
    try {
      fetch("https://api.github.com/gists/" + cfg.gistId, {
        method: "PATCH",
        keepalive: true,
        headers: {
          Authorization: "Bearer " + cfg.token,
          Accept: "application/vnd.github+json"
        },
        body: JSON.stringify({ files: files })
      });
    } catch (e) { /* nothing more we can do on the way out */ }
  }

  // Task-level merge: union by id, and where both sides have a task the copy
  // with the newer modification time (mt) wins. Prevents two devices pushing
  // near-simultaneously from erasing each other's changes.
  function mergeTaskLists(localArr, remoteArr) {
    var localById = {};
    localArr.forEach(function (t) { localById[t.id] = t; });
    var merged = remoteArr.map(function (rt) {
      var lt = localById[rt.id];
      if (!lt) return rt;
      delete localById[rt.id];
      return (lt.mt || 0) >= (rt.mt || 0) ? lt : rt;
    });
    localArr.forEach(function (lt) {
      if (localById[lt.id]) merged.push(lt);
    });
    return merged;
  }

  function pushSync() {
    var cfg = getSyncCfg();
    if (!cfg) return;
    // read remote first — if someone pushed since we last looked, merge
    ghFetch(cfg.token, "/gists/" + cfg.gistId).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    }).then(function (gist) {
      var remoteDoc = null;
      try {
        var file = gist.files && gist.files[GIST_FILE];
        if (file && file.content) remoteDoc = JSON.parse(file.content);
      } catch (e) { /* unreadable remote — push ours as-is */ }
      if (remoteDoc && remoteDoc.lists && remoteDoc.updatedAt > syncState.lastApplied) {
        var mergedLists = {};
        var seen = {};
        taskLists().forEach(function (l) { seen[l.id] = true; });
        Object.keys(remoteDoc.lists || {}).forEach(function (k) { seen[k] = true; });
        Object.keys(seen).forEach(function (id) {
          mergedLists[id] = mergeTaskLists(loadTasks(keyForListId(id)),
                                           normalizeTasks(remoteDoc.lists[id] || []));
        });
        applySyncDoc({
          lists: mergedLists,
          customLists: mergeTaskLists(loadCustomLists(), normalizeLists(remoteDoc.customLists || []))
        });
      }
      var doc = buildSyncDoc();
      var files = {};
      var docJson = JSON.stringify(doc);
      files[GIST_FILE] = { content: docJson };
      files["reminders.ics"] = { content: buildRemindersICS() };
      return ghFetch(cfg.token, "/gists/" + cfg.gistId, {
        method: "PATCH",
        body: JSON.stringify({ files: files })
      }).then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        syncState.dirty = false;
        syncState.lastError = null;
        syncState.lastApplied = doc.updatedAt;
        // remember what we just published so the next pull doesn't re-apply it
        syncState.lastRemote = docJson;
        setSyncDot("ok");
      });
    }).catch(function (err) {
      // stays dirty; the next mutation or pull tick retries
      syncState.lastError = (err && err.message) || "upload failed";
      setSyncDot("bad");
      flashStatus("Sync upload failed — open the Menu for details.");
    });
  }

  function pullSync() {
    var cfg = getSyncCfg();
    if (!cfg) return;
    if (syncState.dirty) { pushSync(); return; }
    // don't clobber an edit in progress
    if (document.querySelector(".task-edit, .due-edit-row")) return;
    ghFetch(cfg.token, "/gists/" + cfg.gistId).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    }).then(function (gist) {
      var file = gist.files && gist.files[GIST_FILE];
      if (!file || !file.content) return;
      // Compare the actual content, not timestamps. updatedAt is written by
      // whichever device saved last, so any clock skew between Mac and phone
      // made one device permanently ignore the other's changes.
      if (file.content === syncState.lastRemote) return;
      var doc = JSON.parse(file.content);
      if (!doc || !doc.lists) return;
      var weHaveMore = mergeRemoteIntoLocal(doc);
      syncState.lastRemote = file.content;
      syncState.lastApplied = doc.updatedAt || Date.now();
      // upload only if merging surfaced local tasks the remote didn't have
      if (weHaveMore) scheduleSyncPush();
      else setSyncDot("ok");
    }).catch(function () {
      setSyncDot("bad"); /* offline or transient — retry next tick */
    });
  }

  function startSyncLoop() {
    if (syncState.loopStarted) return;
    syncState.loopStarted = true;
    setInterval(syncPullNow, 20000);
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) syncFlushNow();   // leaving: don't strand a change
      else syncPullNow();                     // returning: catch up at once
    });
    window.addEventListener("focus", syncPullNow);
    window.addEventListener("pagehide", syncFlushNow);
  }

  // Registered unconditionally: offline-first behaviour belongs to the app,
  // not to whichever sync backend happens to be configured.
  window.addEventListener("offline", function () {
    setNetBanner(true);
    if (syncActive()) setSyncDot("bad");
  });
  window.addEventListener("online", function () {
    setNetBanner(false);
    // Everything edited while offline is already in localStorage; this is the
    // moment it reaches the account.
    if (!syncActive()) return;
    if (syncState.dirty) syncPushNow();
    else syncPullNow();
  });

  function enableSync(token, done) {
    ghFetch(token, "/gists?per_page=100").then(function (res) {
      if (res.status === 401) throw new Error("GitHub rejected the token — check it was copied fully.");
      if (!res.ok) throw new Error("GitHub error (HTTP " + res.status + ")");
      return res.json();
    }).then(function (gists) {
      var existing = null;
      for (var i = 0; i < gists.length; i++) {
        if (gists[i].files && gists[i].files[GIST_FILE]) { existing = gists[i]; break; }
      }
      if (existing) {
        // joining an existing sync — MERGE, never let either side win outright.
        // A device re-connecting (e.g. after its token expired) may be holding
        // days of changes that were never uploaded.
        saveSyncCfg({
          token: token, gistId: existing.id,
          owner: existing.owner && existing.owner.login
        });
        return ghFetch(token, "/gists/" + existing.id).then(function (r) { return r.json(); }).then(function (gist) {
          var doc = JSON.parse(gist.files[GIST_FILE].content);
          if (doc && doc.lists) {
            var weHaveMore = mergeRemoteIntoLocal(doc);
            syncState.lastApplied = doc.updatedAt || Date.now();
            if (weHaveMore) scheduleSyncPush();
          }
        });
      }
      // first device — create the gist from this device's data
      var doc = buildSyncDoc();
      var files = {};
      files[GIST_FILE] = { content: JSON.stringify(doc) };
      files["reminders.ics"] = { content: buildRemindersICS() };
      return ghFetch(token, "/gists", {
        method: "POST",
        body: JSON.stringify({ description: "My To Do List sync", public: false, files: files })
      }).then(function (res) {
        if (!res.ok) throw new Error("Couldn't create the gist (HTTP " + res.status + ")");
        return res.json();
      }).then(function (gist) {
        secrets.setItem(SYNC_CFG_KEY, JSON.stringify({
          token: token, gistId: gist.id,
          owner: gist.owner && gist.owner.login
        }));
        syncState.lastApplied = doc.updatedAt;
      });
    }).then(function () {
      startSyncLoop();
      done(null);
    }).catch(function (err) {
      done(err);
    });
  }

  function setCloudStatusLine() {
    var line = document.getElementById("cloud-status-line");
    if (!line) return;
    var parts = [];
    parts.push(syncState.lastApplied
      ? "Last synced " + formatDateTime(syncState.lastApplied)
      : "Not synced yet on this device");
    if (!navigator.onLine) parts.push("📴 offline — changes are saved here and upload when you reconnect");
    else if (syncState.dirty) parts.push("uploading…");
    if (syncState.lastError) parts.push("Last error: " + syncState.lastError);
    line.textContent = parts.join(" · ");
    var vaultLine = document.getElementById("vault-status-line");
    if (vaultLine) vaultLine.textContent = line.textContent;
  }

  // True only between opening a reset link and saving the new password.
  var cloudResetMode = false;

  // page: which page of the Menu to open on (1.4); its main page unless told
  function showSyncModal(page) {
    var m = document.getElementById("sync-modal");
    if (m) m.classList.add("show");
    menuGo(page || "root");
    refreshCloudAccount();
    refreshMembership();
  }

