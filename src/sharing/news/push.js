  // ── Shared lists ring the other iPhones (1.5) ────────────
  // When this device adds tasks to a shared list, the other iPhones in it
  // get a notification: "Lina added “Milk”", under the list's name.
  //
  // The server cannot read a shared list, and it does not learn what was
  // added either. This device seals a short note with the list's key (who,
  // which list, the first few tasks) and asks the team-push function to
  // hand it to Apple for each iPhone that asked to be told. On each phone
  // Do.'s notification extension opens the note with the list's key, which
  // the app keeps for it in the Keychain (PushBridge.keys).
  //
  // An iPhone asks to be told by giving the server its push address for the
  // list's copy, with the same proof of holding the key that syncing asks
  // for. The Menu switch "Shared list news" takes it back off. Leaving a
  // list takes it off too; a list moved to a new key is a new copy, asked
  // for again, and the old copy's addresses are deleted with it.
  var TEAMPUSH_KEY = "dia_todo_teampush_v1";
  var teamPushBridge = NATIVE ? plug("PushBridge") : null;
  var teamPushKeysSent = null, teamPushBusy = false, teamPushFresh = false;
  function teamPushState() {
    var st = null;
    try { st = JSON.parse(localStorage.getItem(TEAMPUSH_KEY) || "null"); } catch (e) {}
    if (!st || typeof st !== "object") st = {};
    if (!Array.isArray(st.reg)) st.reg = [];
    return st;
  }
  function teamPushSave(st) { try { localStorage.setItem(TEAMPUSH_KEY, JSON.stringify(st)); } catch (e) {} }
  function teamPushWanted() { return teamPushState().off !== true; }

  // The note for the others, sealed with the list's key. Only tasks that are
  // new to the copy and not the next round of a repeating one: ticking off
  // "Pay rent" makes next month's, and that is nobody's news.
  function teamPushTell(share, doc, known, keys) {
    if (!known || !share || share.over || !keys) return;
    var tasks = (doc && doc.tasks) || [], next = {};
    tasks.forEach(function (t) { if (t && typeof t.spawned === "string") next[t.spawned] = true; });
    var fresh = tasks.filter(function (t) { return t && !known[t.id] && !t.deleted && !t.done && !next[t.id] && String(t.text || "").trim(); });
    if (!fresh.length) return;
    var me = teamPerson(share.people || [], share.me), to = {};
    fresh.forEach(function (t) { if (t.to) to[t.to] = true; if (t.to2) to[t.to2] = true; });
    var def = teamListDef(share) || {};
    var note = { w: String((me && me.name) || "Someone").slice(0, 40), l: String(def.title || share.title || "").slice(0, 60),
                 t: fresh.slice(0, 3).map(function (t) { return String(t.text).replace(/\s+/g, " ").trim().slice(0, 60); }),
                 n: fresh.length, to: Object.keys(to).slice(0, 10) };
    var skip = teamPushState().token || null;
    seal(keys.enc, JSON.stringify(note)).then(function (blob) {
      return fetch(CLOUD_URL + "/functions/v1/team-push", {
        method: "POST", cache: "no-store",
        headers: { apikey: CLOUD_KEY, Authorization: "Bearer " + CLOUD_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ v: share.s, auth: keys.auth, note: blob, skip: skip })
      });
    }).catch(function () { /* a notification missed is not a task lost: the list itself is synced */ });
  }

  // Each round: the keys for the extension, then this iPhone's address on
  // every shared list it is in, and off the ones it is no longer in.
  function teamPushRound() {
    if (!teamPushBridge || teamPushBusy) return Promise.resolve();
    var live = teamActive().filter(function (s) { return s.s && s.k; });
    teamPushRow(live.length > 0);
    var items = teamPushWanted() ? live.map(function (s) { return { v: s.s, k: s.k, me: s.me || "" }; }) : [];
    var sig = JSON.stringify(items);
    if (sig !== teamPushKeysSent) {
      teamPushKeysSent = sig;
      Promise.resolve(teamPushBridge.keys({ items: items })).catch(function () { teamPushKeysSent = null; });
    }
    // Once each launch, the address is asked of iOS before anything is
    // compared with it (1.8). iOS hands out a new one after Do. is reinstalled
    // or an iPhone is restored onto a new phone, while the old one is still
    // saved here: every list would look registered under an address that no
    // longer reaches this phone, and its notifications would quietly stop.
    // A new address makes every list "missing" below, and the old ones
    // "stale", so this same round moves them over. Only once there is an
    // address already, so this never asks for permission by itself.
    if (!teamPushFresh && teamPushState().token && teamPushWanted() && live.length) {
      teamPushFresh = true;
      teamPushBusy = true;
      return teamPushAddress().then(function () { teamPushBusy = false; return teamPushRound(); },
                                    function () { teamPushBusy = false; });
    }
    var st = teamPushState(), want = teamPushWanted() ? live : [];
    var wantS = {}; want.forEach(function (s) { wantS[s.s] = s; });
    var stale = st.reg.filter(function (r) { return !wantS[r.s] || r.token !== st.token; });
    var missing = want.filter(function (s) { return !st.reg.some(function (r) { return r.s === s.s && r.token === st.token; }); });
    if (!stale.length && !missing.length) return Promise.resolve();
    teamPushBusy = true;
    var chain = Promise.resolve();
    stale.forEach(function (r) {
      chain = chain.then(function () {
        return vaultRpc("vault_push_drop", { v: r.s, auth: r.auth, token: r.token }).then(function (res) {
          // gone from the server either way once it answers; kept to try again if it could not be reached
          if (res && (res.ok || res.status === 403 || res.status === 404 || res.status === 400)) {
            var now = teamPushState(); now.reg = now.reg.filter(function (x) { return !(x.s === r.s && x.token === r.token); }); teamPushSave(now);
          }
        }, function () {});
      });
    });
    if (missing.length) {
      chain = chain.then(function () { return teamPushAddress(); }).then(function (addr) {
        if (!addr) return;
        return missing.reduce(function (c, share) {
          return c.then(function () {
            return vaultKeys({ k: share.k }).then(function (keys) {
              return vaultRpc("vault_push_add", { v: share.s, auth: keys.auth, token: addr.token, sandbox: !!addr.sandbox }).then(function (res) {
                if (!res || !res.ok) return;
                var now = teamPushState();
                now.reg = now.reg.filter(function (x) { return x.s !== share.s; }).concat([{ s: share.s, auth: keys.auth, token: addr.token }]);
                teamPushSave(now);
              });
            });
          }).catch(function () { /* asked again next round */ });
        }, Promise.resolve());
      });
    }
    return chain.then(function () { teamPushBusy = false; }, function () { teamPushBusy = false; });
  }
  // This iPhone's push address. Asking for it asks iOS for permission to
  // notify, if that was never asked; a "no" is remembered by iOS, not here.
  function teamPushAddress() {
    var st = teamPushState();
    return Promise.resolve(teamPushBridge.register()).then(function (r) {
      if (!r || !r.token) return null;
      if (r.token !== st.token || !!r.sandbox !== !!st.sandbox) {
        var now = teamPushState(); now.token = r.token; now.sandbox = !!r.sandbox; teamPushSave(now);
      }
      return { token: r.token, sandbox: !!r.sandbox };
    }, function () { return null; });
  }

  // The Menu's switch, shown on an iPhone that is in a shared list.
  function teamPushRow(any) {
    var row = document.getElementById("teampush-row"), sw = document.getElementById("teampush-switch");
    if (!row || !sw) return;
    var v = any ? "" : "none";
    if (row.style.display !== v) row.style.display = v;
    if (sw.checked !== teamPushWanted()) sw.checked = teamPushWanted();
  }
  (function () {
    var sw = document.getElementById("teampush-switch");
    if (sw) sw.addEventListener("change", function () {
      var st = teamPushState(); st.off = !sw.checked; teamPushSave(st);
      teamPushRound();
    });
    if (!teamPushBridge) return;
    // a tapped notification opens its list
    if (teamPushBridge.addListener) teamPushBridge.addListener("open", function (ev) {
      if (ev && ev.r) return;   // about a referral code (1.7): refer-a-friend.js opens Give & get
      var v = ev && ev.v, share = teamShares().filter(function (s) { return s.s === v; })[0];
      whenClear(function () {
        if (share && typeof setMobileTab === "function") { try { setMobileTab(share.list); } catch (e) {} }
        teamSyncAll();
      });
    });
  })();
