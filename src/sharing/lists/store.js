  // ── Shared lists: what this device holds (1.3) ───────────
  // One record per shared list, kept with the other secrets (the Keychain on
  // an iPhone), because it holds the list's key:
  //   u      the shared list's own name, the same for everyone and for good
  //   s, k   where the scrambled copy is filed, and the key that opens it
  //   g      which key this is: it goes up each time the owner changes it
  //   list   the list on this device that it is
  //   role   "owner" or "member";  me  my id among the people
  //   ow, op the owner's id and public key AS THEY WERE WHEN I JOINED
  //   kp     my own key pair for this list
  //   people who is in it, as last read;  paid  how long the owner's plan covers it
  //   over   "" while it is shared; "ended", "lost" or "left" once it is not
  // The panels are built before the sync code runs, so this sits early.
  var TEAM_KEY = "dia_todo_shared_v1";
  var teamCache = null, teamReady = false;
  secrets.whenReady(function () { teamReady = true; teamCache = null; });

  function teamShares() {
    if (teamCache) return teamCache;
    var out = [];
    try {
      var raw = JSON.parse(secrets.getItem(TEAM_KEY) || "[]");
      if (Array.isArray(raw)) out = raw.filter(function (s) { return s && s.u && s.s && s.k && s.list && s.me; });
    } catch (e) { out = []; }
    if (teamReady) teamCache = out;        // before the Keychain has answered, nothing is settled
    return out;
  }
  function teamSaveShares(all) {
    teamCache = all;
    secrets.setItem(TEAM_KEY, JSON.stringify(all));
  }
  function teamShareByU(u) {
    var all = teamShares();
    for (var i = 0; i < all.length; i++) if (all[i].u === u) return all[i];
    return null;
  }
  // the record for a list on this device, shared now or once shared
  function teamShareOfList(listId) {
    var all = teamShares(), ended = null;
    // 1.9 (Ahmed's "Family", 23 Dec 2026): a list can have an ended record and
    // a later live one. The live one is the truth; reading the ended one
    // first made Share and Delete say "not shared" while the shared-list
    // round, which reads them all, put the deleted list straight back.
    for (var i = 0; i < all.length; i++) {
      if (all[i].list !== listId) continue;
      if (!all[i].over) return all[i];
      if (!ended) ended = all[i];
    }
    return ended;
  }
  // every live record a list has (normally one)
  function teamLiveSharesOfList(listId) {
    return teamShares().filter(function (s) { return s.list === listId && !s.over; });
  }
  // is this list shared with people right now?
  function teamIsShared(listId) {
    var s = teamShareOfList(listId);
    return !!s && !s.over;
  }
  // A member's list is named after the shared list, so that their second
  // device, told of it by their own sync, makes the same list and not another.
  function teamListIdFor(u) { return "ls" + String(u).replace(/-/g, "").slice(0, 16); }
  function teamUpdateShare(u, change) {
    var all = teamShares().map(function (s) {
      if (s.u !== u) return s;
      var out = {}, k;
      for (k in s) if (Object.prototype.hasOwnProperty.call(s, k)) out[k] = s[k];
      for (k in change) if (Object.prototype.hasOwnProperty.call(change, k)) out[k] = change[k];
      out.mt = Date.now();
      return out;
    });
    teamSaveShares(all);
    return teamShareByU(u);
  }
