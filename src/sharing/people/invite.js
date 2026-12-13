  // ── Shared lists: inviting and joining (1.4) ─────────────
  // Each shared list has one invitation, made once on the owner's phone
  // and sent to as many people as the owner likes: a 12-character code,
  // as a link or typed. Whoever opens it types the name the others will
  // see and asks to join. The ask waits on the server, scrambled with the
  // code, until the owner's phone next looks: hours later is fine. The
  // owner lets each person in, or not. Letting someone in sends them the
  // list's key sealed for their device alone (their public key and the
  // owner's private one), so nobody else who has the code can open it.
  // There is no number to read out any more: somebody let in by mistake
  // is removed, and the list gets a new key. The link also carries a
  // fingerprint of the owner's public key, so a phone that opens it can
  // tell the answer really came from the owner.
  var TEAM_PENDING = "dia_todo_team_pending_v1";     // the joins this device is waiting on (in the Keychain)
  var TEAM_ASK_DAYS = 14, TEAM_ASKS_MAX = 20;
  var teamCodeKeys = {};                              // a code's stretched keys, made once (they are slow to make)

  function teamUuidOf(hex) { return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) + "-" + hex.slice(16, 20) + "-" + hex.slice(20, 32); }
  // A box on the server, opened by the code (and by the code with a joiner's
  // own number, for that joiner's answer): where it is, the word to reach
  // it, and the key that scrambles what is in it.
  function teamCodeBox(code) {
    if (!teamCodeKeys[code]) teamCodeKeys[code] = teamInviteKeys(code).then(function (k) {
      return { id: teamUuidOf(k.ask), auth: k.answer + k.ask, key: k.key };
    }, function (err) { delete teamCodeKeys[code]; throw err; });
    return teamCodeKeys[code];
  }
  function teamBoxRead(box) {
    return vaultRpc("vault_get", { v: box.id, auth: box.auth }).then(function (res) {
      if (!res.ok) throw new Error(vaultProblem(res));
      return res.json();
    }).then(function (j) {
      if (!j || !j.found) return null;
      return unseal(box.key, j.blob).then(function (t) { return JSON.parse(t); });
    });
  }
  function teamBoxWrite(box, obj) {
    return seal(box.key, JSON.stringify(obj)).then(function (blob) {
      return vaultRpc("vault_put", { v: box.id, auth: box.auth, body: blob });
    }).then(function (res) { if (!res.ok) throw new Error(vaultProblem(res)); return true; });
  }
  function teamBoxDrop(box) {
    return vaultRpc("vault_delete", { v: box.id, auth: box.auth }).then(function () {}, function () {});
  }
  function teamFingerprint(pub) {
    return crypto.subtle.digest("SHA-256", utf8.encode(String(pub))).then(function (b) { return toHex(new Uint8Array(b)).slice(0, 12); });
  }
  // what waits in a list's box: the people asking, newest kept
  function teamAsksOf(doc) {
    var now = Date.now();
    return (doc && Array.isArray(doc.asks) ? doc.asks : []).filter(function (a) {
      return a && typeof a.r === "string" && /^[0-9a-f]{16}$/.test(a.r) && typeof a.pub === "string" && a.pub.length >= 80 && a.pub.length <= 200 &&
             typeof a.name === "string" && now - (+a.at || 0) < TEAM_ASK_DAYS * 86400000;
    }).map(function (a) {
      return { r: a.r, name: String(a.name).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 40) || "Someone", pub: a.pub, at: +a.at || now };
    });
  }

  // ── the owner's side ──
  // The list's invitation, made the first time it is asked for. It goes
  // with the list's record to the owner's other devices, which listen too.
  function teamInvitation(share) {
    if (!share || share.over || share.role !== "owner") return Promise.reject(new Error("Only the owner invites people to this list."));
    if (share.inv && share.inv.c && share.inv.fp) return Promise.resolve(share.inv);
    var code = newPairCode();
    return teamFingerprint(share.op).then(function (fp) {
      var inv = { c: code, fp: fp, at: Date.now() };
      teamUpdateShare(share.u, { inv: inv });
      scheduleSyncPush();
      return inv;
    });
  }
  // The inviter's referral code rides along (1.7: from what this device
  // keeps, so it is there without the Menu having been opened first).
  // Somebody new to Do. who asks to join with it has entered it.
  function teamInviteLink(inv) {
    var ref = "";
    try { if (typeof refCode === "function" && refCode()) ref = "&ref=" + encodeURIComponent(showInviteCode(refCode())); } catch (e) {}
    return WEB_URL + "#join=" + showPairCode(inv.c) + "&o=" + inv.fp + ref;
  }
  // A new invitation: the old link and code stop working. People already
  // waiting on the old one are let go.
  function teamInviteRenew(share) {
    var old = share && share.inv;
    teamUpdateShare(share.u, { inv: null, asks: [] });
    if (old && old.c) teamCodeBox(old.c).then(teamBoxDrop, function () {});
    return teamInvitation(teamShareByU(share.u));
  }
  // The owner's phone looks for people asking, each round.
  function teamAsksRound(share) {
    if (!share || share.over || share.role !== "owner" || !share.inv || !share.inv.c) return Promise.resolve();
    return teamCodeBox(share.inv.c).then(teamBoxRead).then(function (doc) {
      var now = teamShareByU(share.u);
      if (!now || now.over || !now.inv || now.inv.c !== share.inv.c) return;
      var done = now.done || [], had = now.asks || [], live = teamAsksOf(doc).filter(function (a) { return done.indexOf(a.r) < 0; });
      var mine = {};
      had.forEach(function (a) { mine[a.r] = a; });
      live.forEach(function (a) { if (!mine[a.r]) mine[a.r] = a; });
      // someone who asked here and then gave up is no longer waiting
      var still = {};
      live.forEach(function (a) { still[a.r] = true; });
      var next = Object.keys(mine).map(function (r) { return mine[r]; }).filter(function (a) { return still[a.r]; });
      if (JSON.stringify(next) !== JSON.stringify(had)) {
        teamUpdateShare(share.u, { asks: next });
        if (typeof teamAsksChanged === "function") teamAsksChanged();
      }
    }).catch(function () { /* the next round looks again */ });
  }
  // Yes or no to one person asking. Yes is the only moment the list's key
  // leaves this device, sealed for that person's device alone.
  function teamAnswer(u, r, yes) {
    var share = teamShareByU(u), ask = share && (share.asks || []).filter(function (a) { return a.r === r; })[0];
    if (!share || !ask || !share.inv) return Promise.reject(new Error("That request is no longer waiting."));
    if (yes) {
      if (!teamOwnerMayShare() || teamLapsed(share)) { showPlans("team"); return Promise.reject(new Error("Letting someone in needs the team plan. The people already in the list stay.")); }
      if (teamLivePeople(share.people).length >= TEAM_MAX) return Promise.reject(new Error("This list is full: " + TEAM_MAX + " people is the most a shared list holds."));
    }
    var code = share.inv.c, who = yes ? teamCleanPerson({ id: "m" + toHex(randomBytes(8)), name: ask.name, pub: ask.pub, role: "member", mt: Date.now() }) : null;
    if (yes && !who) return Promise.reject(new Error("That request could not be read."));
    var def = teamListDef(share) || {};
    var reply = yes
      ? teamBox(share.kp.priv, ask.pub, { u: share.u, s: share.s, k: share.k, g: share.g, title: def.title || share.title || "Shared list",
                                          ow: share.ow, op: share.op, me: who.id }).then(function (box) { return { ok: true, op: share.op, box: box }; })
      : Promise.resolve({ ok: false });
    return Promise.all([reply, teamCodeBox(code + "#" + r)]).then(function (both) {
      return teamBoxWrite(both[1], both[0]);
    }).then(function () {
      var now = teamShareByU(u), change = {
        asks: (now.asks || []).filter(function (a) { return a.r !== r; }),
        done: (now.done || []).concat([r]).slice(-100)
      };
      if (yes) change.people = teamMergePeople(now.people || [], [who]);
      teamUpdateShare(u, change);
      // the request leaves the list's box too, so it is not asked again
      teamCodeBox(code).then(function (box) {
        return teamBoxRead(box).then(function (doc) {
          var asks = teamAsksOf(doc).filter(function (a) { return a.r !== r; });
          return teamBoxWrite(box, { v: 1, asks: asks });
        });
      }).catch(function () {});
      teamSchedule();
      scheduleSyncPush();
      if (yes && typeof teamPeopleChanged === "function") teamPeopleChanged(teamShareByU(u));
      if (typeof teamAsksChanged === "function") teamAsksChanged();
      return yes ? who.name : "";
    });
  }

  // ── the joiner's side ──
  function teamPendings() {
    try { var a = JSON.parse(secrets.getItem(TEAM_PENDING) || "[]"); return Array.isArray(a) ? a.filter(function (p) { return p && p.c && p.r && p.kp; }) : []; }
    catch (e) { return []; }
  }
  function teamSavePendings(all) { secrets.setItem(TEAM_PENDING, JSON.stringify(all)); }
  // Ask to join. Settles once the ask is on the server; the answer comes
  // later, on this device's own rounds (teamJoinRound).
  function teamAskJoin(text, name, fp) {
    var code = readPairCode(text), who = String(name || "").replace(/\s+/g, " ").trim();
    if (code.length !== 12) return Promise.reject(new Error("The code has 12 letters and digits. Check it and try again."));
    if (!who) return Promise.reject(new Error("Type the name the others will see."));
    // somebody without a plan keeps one shared list; a second needs the personal plan
    var blocked = teamJoinBlock();
    if (blocked) { showPlans("personal", "share"); return Promise.reject(new Error(blocked)); }
    if (teamPendings().some(function (p) { return p.c === code; })) return Promise.reject(new Error("You have already asked to join with this code. You are in as soon as the owner lets you in."));
    return teamNewPair().then(function (kp) {
      var p = { c: code, r: toHex(randomBytes(8)), name: who.slice(0, 40), kp: kp, at: Date.now(), fp: /^[0-9a-f]{12}$/.test(fp || "") ? fp : "" };
      return teamAskPlace(p).then(function () {
        teamSavePendings(teamPendings().concat([p]));
        try { localStorage.setItem("dia_todo_team_name_v1", p.name); } catch (e) {}
        teamStartLoop();
        return p;
      });
    }).catch(function (err) {
      throw new Error((err && err.message && /^(You|The code|Type)/.test(err.message)) ? err.message : "The request could not be sent: " + ((err && err.message) || "no connection") + ".");
    });
  }
  // the ask is in the list's box (written again if somebody else's write lost it)
  function teamAskPlace(p) {
    return teamCodeBox(p.c).then(function (box) {
      return teamBoxRead(box).then(function (doc) {
        var asks = teamAsksOf(doc);
        if (asks.some(function (a) { return a.r === p.r; })) return;
        asks = asks.concat([{ r: p.r, name: p.name, pub: p.kp.pub, at: p.at }]).slice(-TEAM_ASKS_MAX);
        return teamBoxWrite(box, { v: 1, asks: asks });
      });
    });
  }
  function teamAskCancel(code) {
    var p = teamPendings().filter(function (x) { return x.c === code; })[0];
    teamSavePendings(teamPendings().filter(function (x) { return x.c !== code; }));
    if (!p) return Promise.resolve();
    return teamCodeBox(p.c).then(function (box) {
      return teamBoxRead(box).then(function (doc) {
        return teamBoxWrite(box, { v: 1, asks: teamAsksOf(doc).filter(function (a) { return a.r !== p.r; }) });
      });
    }).catch(function () {});
  }
  // Each round: an answer for any ask this device is waiting on. Answers
  // with the lists joined, so the page can be drawn again for them.
  function teamJoinRound() {
    var joinedIds = [];
    return teamPendings().reduce(function (chain, p) {
      return chain.then(function () {
        if (Date.now() - p.at > TEAM_ASK_DAYS * 86400000) {
          teamSavePendings(teamPendings().filter(function (x) { return x.r !== p.r; }));
          return;
        }
        return teamCodeBox(p.c + "#" + p.r).then(function (box) {
          return teamBoxRead(box).then(function (ans) {
            if (!ans) return teamAskPlace(p);                 // still waiting: make sure the ask is there
            teamSavePendings(teamPendings().filter(function (x) { return x.r !== p.r; }));
            teamBoxDrop(box);
            if (!ans.ok) {
              inboxAdd({ kind: "declined", text: "Your request to join a shared list was not accepted." });
              return;
            }
            if (typeof ans.op !== "string" || typeof ans.box !== "string") return;
            return (p.fp ? teamFingerprint(ans.op) : Promise.resolve("")).then(function (fp) {
              if (p.fp && fp !== p.fp) throw new Error("not the owner");
              return teamUnbox(p.kp.priv, ans.op, ans.box);
            }).then(function (word) {
              if (!word || word.op !== ans.op) throw new Error("not the owner");
              var listId = teamJoined(word, p.kp, p.name);
              joinedIds.push(listId);
              inboxAdd({ kind: "joined", list: listId, text: "You are in \u201c" + String(word.title || "the list").slice(0, 80) + "\u201d." });
            }).catch(function () {
              inboxAdd({ kind: "declined", text: "An answer to your request to join could not be opened. Ask the owner for a new invitation." });
            });
          });
        }).catch(function () { /* the next round asks again */ });
      });
    }, Promise.resolve()).then(function () { return joinedIds; });
  }

  // The key has arrived: the list gets a place on this device and a record.
  function teamJoined(word, kp, name) {
    if (!word || typeof word.u !== "string" || typeof word.s !== "string" || typeof word.k !== "string" ||
        typeof word.ow !== "string" || typeof word.op !== "string" || typeof word.me !== "string") throw new Error("That invitation was not for a shared list.");
    var had = teamShareByU(word.u);
    if (had && !had.over) throw new Error("This device is already in that list.");
    var now = Date.now(), listId = teamListIdFor(word.u), title = String(word.title || "Shared list").slice(0, 80);
    var share = { u: word.u, s: word.s, k: word.k, g: +word.g || 1, list: listId, title: title, role: "member",
                  me: word.me, ow: word.ow, op: word.op, kp: kp, joined: now, mt: now, live: true, paid: 0, over: "",
                  people: [teamCleanPerson({ id: word.me, name: name, pub: kp.pub, role: "member", mt: now })] };
    var lists = loadCustomLists();
    if (!lists.some(function (l) { return l.id === listId && !l.deleted; })) {
      lists = lists.filter(function (l) { return l.id !== listId; });
      lists.push({ id: listId, title: title, sub: "", tint: "amber", mt: now });
      saveCustomLists(lists);
    }
    teamSaveShares(teamShares().filter(function (s) { return s.u !== word.u; }).concat([share]));
    try { localStorage.setItem("dia_todo_team_name_v1", name); } catch (e) {}
    teamStartLoop();
    scheduleSyncPush();              // the person's own copy carries the key to their other devices
    return listId;
  }

  // An ask has been answered on one of this device's rounds: the new list
  // needs its panel, so the page is drawn again once nothing is in hand.
  var teamJoinBusy = false;
  function teamJoinCheck() {
    if (teamJoinBusy || !teamPendings().length) return Promise.resolve();
    teamJoinBusy = true;
    return teamJoinRound().then(function (ids) {
      teamJoinBusy = false;
      teamPendingRepaint();
      if (!ids.length) return;
      try { sessionStorage.setItem("dia_todo_team_joined", ids[0]); } catch (e) {}
      return teamSyncAll().then(teamReloadWhenFree);
    }, function () { teamJoinBusy = false; });
  }
  function teamReloadWhenFree() {
    var a = document.activeElement;
    var busy = document.querySelector(".modal-overlay.show:not(#sync-modal)") || (a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA") && a.value);
    if (busy) { setTimeout(teamReloadWhenFree, 3000); return; }
    location.reload();
  }
  // while this device waits to be let in, it looks every few seconds when Do. is on screen
  setInterval(function () { if (!document.hidden && teamPendings().length) teamJoinCheck(); }, 5000);

  // Numbered steps (1.4): each step sits beside the box or button it is about.
  // done: ticked; now: the one to do next, marked so it is plain where to tap.
  function howSteps(ol, done, now) {
    Array.prototype.forEach.call(ol.querySelectorAll(".how-step"), function (li) {
      var k = li.getAttribute("data-step"), isNow = k === now && !done[k];
      li.classList.toggle("done", !!done[k]);
      li.classList.toggle("now", isNow);
      if (isNow) li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current");
    });
  }

  (function () {
    function el2(id) { return document.getElementById(id); }
    function say(id, text) { var e = el2(id); if (e) e.textContent = text || ""; }
    var sendBtn = el2("team-send-btn"), joinBtn = el2("team-join-btn");
    if (!sendBtn || !joinBtn) return;

    // ── the owner's side, in the people sheet ──
    function shareOpen() { return teamShareByU(el2("team-modal").getAttribute("data-u")); }
    function when(at) {
      var d = Date.now() - at;
      return d < 60000 ? "just now" : d < 3600000 ? Math.round(d / 60000) + " min ago" : d < 86400000 ? Math.round(d / 3600000) + " h ago" : formatDateTime(at);
    }
    // the people asking, each with Let in and No
    function paintAsks() {
      var share = shareOpen(), box = el2("team-asks"), ul = el2("team-ask-list");
      if (!share || !box) return;
      var asks = (share.role === "owner" && !share.over) ? (share.asks || []) : [];
      box.style.display = asks.length ? "" : "none";
      ul.textContent = "";
      paintInviteSteps();
      asks.forEach(function (a) {
        var li = el("li", "team-ask");
        var who = el("span", "team-ask-who");
        who.appendChild(el("b", null, a.name));
        who.appendChild(el("span", "team-ask-when", " \u00b7 " + when(a.at)));
        li.appendChild(who);
        var yes = el("button", "team-ask-yes", "Let in"), no = el("button", "team-ask-no", "No");
        yes.type = no.type = "button";
        yes.setAttribute("data-r", a.r); no.setAttribute("data-r", a.r);
        yes.setAttribute("aria-label", "Let " + a.name + " into this list");
        no.setAttribute("aria-label", "Do not let " + a.name + " in");
        li.appendChild(yes); li.appendChild(no);
        ul.appendChild(li);
      });
    }
    function answer(r, yes) {
      var share = shareOpen();
      if (!share) return;
      say("team-msg", yes ? "Letting them in\u2026" : "");
      teamAnswer(share.u, r, yes).then(function (name) {
        say("team-msg", yes ? name + " is in. If that was a mistake, tap Remove beside their name." : "Not let in.");
        paintAsks();
      }, function (err) { say("team-msg", (err && err.message) || "That did not work."); });
    }
    el2("team-ask-list").addEventListener("click", function (e) {
      var b = e.target && e.target.closest ? e.target.closest("button[data-r]") : null;
      if (b) answer(b.getAttribute("data-r"), b.classList.contains("team-ask-yes"));
    });
    // the invitation: one per list, made the first time the sheet shows it
    function paintInvite() {
      var share = shareOpen();
      if (!share || share.role !== "owner" || share.over) return;
      var inv = share.inv;
      el2("team-code-text").textContent = inv && inv.c ? showPairCode(inv.c) : "";
      el2("team-code-line").style.display = inv && inv.c ? "" : "none";
      paintInviteSteps();
    }
    // the owner's three steps: the one to do now is marked, the ones done are ticked
    var SENT_KEY = "dia_todo_inv_sent_v1";
    function sentFor(u) { try { return !!JSON.parse(localStorage.getItem(SENT_KEY) || "{}")[u]; } catch (e) { return false; } }
    function markSent(u) { try { var m = JSON.parse(localStorage.getItem(SENT_KEY) || "{}"); m[u] = Date.now(); localStorage.setItem(SENT_KEY, JSON.stringify(m)); } catch (e) {} }
    function paintInviteSteps() {
      var share = shareOpen(), ol = el2("team-invite-steps");
      if (!share || !ol) return;
      var asks = (share.asks || []).length > 0, sent = sentFor(share.u) || asks;
      howSteps(ol, { send: sent, ask: asks }, asks ? "letin" : sent ? "ask" : "send");
    }
    var fast = 0;
    teamInviteReset = function () { clearInterval(fast); fast = 0; };
    teamInviteShow = function () {
      var share = shareOpen();
      paintAsks();
      if (!share || share.role !== "owner" || share.over || !NATIVE) return;
      teamInvitation(share).then(function () { paintInvite(); }, function () {});
      paintInvite();
      // while the sheet is open, look for people asking every few seconds
      clearInterval(fast);
      fast = setInterval(function () {
        var now = shareOpen();
        if (!now || !el2("team-modal").classList.contains("show")) { clearInterval(fast); fast = 0; return; }
        teamAsksRound(now);
      }, 4000);
      teamAsksRound(share);
    };
    teamAsksChanged = function () {
      if (el2("team-modal").classList.contains("show")) paintAsks();
      if (typeof inboxRepaint === "function") inboxRepaint();
    };
    sendBtn.addEventListener("click", function () {
      var share = shareOpen();
      if (!share) return;
      say("team-msg", "");
      // inviting is the owner's, and the owner's plan has to be running
      if (!teamOwnerMayShare() || teamLapsed(share)) {
        say("team-msg", "Inviting someone needs the team plan. The people already here stay.");
        showPlans("team");
        return;
      }
      teamInvitation(share).then(function (inv) {
        markSent(share.u);
        paintInvite();
        var def = teamListDef(share) || {};
        copyHand({ title: "Join my list on Do.",
                   text: "Join \u201c" + (def.title || share.title || "my list") + "\u201d on Do., the to-do list for iPhone:\n" + teamInviteLink(inv) +
                         "\nOr open Do., go to Menu, Join a shared list, and type the code " + showPairCode(inv.c) + "." },
                 function (text) { say("team-msg", text); });
      }, function (err) { say("team-msg", (err && err.message) || "The invitation could not be made."); });
    });
    el2("team-renew-btn").addEventListener("click", function () {
      var share = shareOpen();
      if (!share || !confirm("Make a new invitation?\n\nThe old link and code stop working. People already in the list stay.")) return;
      teamInviteRenew(share).then(function () { paintInvite(); paintAsks(); say("team-msg", "A new invitation is ready. The old one no longer works."); },
                                  function (err) { say("team-msg", (err && err.message) || "That did not work."); });
    });

    // ── the joiner's side, in the Menu ──
    var joinFp = "", joinRef = "";
    function paintPending() {
      var ul = el2("team-pending");
      if (!ul) return;
      ul.textContent = "";
      teamPendings().forEach(function (p) {
        var li = el("li", "team-pend");
        li.appendChild(el("span", "team-pend-what", "Asked as " + p.name + ", with " + showPairCode(p.c) + ". Waiting for the owner\u2026"));
        var x = el("button", "team-pend-cancel", "Cancel");
        x.type = "button"; x.setAttribute("data-c", p.c);
        li.appendChild(x);
        ul.appendChild(li);
      });
    }
    teamPendingRepaint = function () { paintPending(); paintJoinSteps(); };
    // the joiner's steps: code, name, Ask to join, wait. What is filled in is ticked;
    // the next thing to do is marked, so it is plain where to tap.
    function paintJoinSteps() {
      var ol = el2("team-join-steps");
      if (!ol) return;
      var code = readPairCode(el2("team-join-code").value || "").length >= 12;
      var name = !!(el2("team-join-name").value || "").trim();
      var waiting = teamPendings().length > 0 && !code;
      // waiting: the boxes fold away and the steps read as done
      ol.classList.toggle("waiting", waiting);
      howSteps(ol, { code: code || waiting, name: name || waiting, ask: waiting },
               waiting ? "wait" : !code ? "code" : !name ? "name" : "ask");
    }
    el2("team-join-code").addEventListener("input", paintJoinSteps);
    el2("team-join-name").addEventListener("input", paintJoinSteps);
    el2("team-pending").addEventListener("click", function (e) {
      var b = e.target && e.target.closest ? e.target.closest("button[data-c]") : null;
      if (!b) return;
      teamAskCancel(b.getAttribute("data-c")).then(function () { paintPending(); say("team-join-msg", "Request cancelled."); });
    });
    function join() {
      say("team-join-msg", "");
      joinBtn.disabled = true; joinBtn.textContent = "Asking\u2026";
      teamAskJoin(el2("team-join-code").value, el2("team-join-name").value, joinFp).then(function () {
        joinBtn.disabled = false; joinBtn.textContent = "Ask to join";
        el2("team-join-code").value = ""; joinFp = "";
        // the inviter's code, for somebody new to Do. (1.7; refQuietUse decides)
        if (joinRef && typeof refQuietUse === "function") refQuietUse(joinRef);
        joinRef = "";
        el2("team-join-invited").style.display = "none";
        paintPending(); paintJoinSteps();
        say("team-join-msg", "Asked. You are in as soon as the owner lets you in. You can close Do. meanwhile.");
        teamJoinCheck();
      }, function (err) {
        joinBtn.disabled = false; joinBtn.textContent = "Ask to join";
        say("team-join-msg", (err && err.message) || "That code did not work.");
      });
    }
    joinBtn.addEventListener("click", join);
    try { el2("team-join-name").value = localStorage.getItem("dia_todo_team_name_v1") || ""; } catch (e) {}
    secrets.whenReady(function () { paintPending(); paintJoinSteps(); });

    // An invitation link: the code goes into the box, in the Menu, and the
    // person adds their name and asks. Nothing is sent by opening a link.
    function fromLink(url) {
      var m = /[#&]join[=#]([A-Za-z0-9-]{12,16})/.exec(String(url || "")) || /^doproductivity:\/\/join#([A-Za-z0-9-]{12,16})/.exec(String(url || ""));
      if (!m) return false;
      var code = readPairCode(m[1]), ref = /[&#]ref=([A-Za-z0-9-]{8,12})/.exec(String(url || "")), o = /[&#]o=([0-9a-f]{12})/.exec(String(url || ""));
      whenClear(function () {
        showSyncModal("join");
        el2("team-join-code").value = showPairCode(code);
        joinFp = o ? o[1] : "";
        joinRef = ref ? ref[1] : "";
        say("team-join-msg", "");
        // from a link the code is already in: it says so, and the name is next
        el2("team-join-invited").style.display = "";
        el2("team-join-lead").style.display = "none";
        el2("team-join-code-d").textContent = "Filled in from your link.";
        paintJoinSteps();
        // In a browser on an iPhone (1.5): invitations belong in the app. The
        // link opens Do. by itself where it is installed; here it was not, or
        // the link was opened in the browser on purpose. So the App Store
        // comes first, then a way to hand the invitation to the app, and the
        // browser's own steps only if asked for. Elsewhere (a computer, an
        // Android phone) the steps are the way in, as before.
        var onIphone = !NATIVE && /iPhone|iPad|iPod/.test(navigator.userAgent || "");
        el2("team-join-getapp").style.display = onIphone ? "" : "none";
        el2("team-join-box").classList.toggle("join-elsewhere", onIphone);
        el2("team-join-app-btn").setAttribute("data-link", "doproductivity://join#" + showPairCode(code) + (o ? "&o=" + o[1] : "") + (ref ? "&ref=" + ref[1] : ""));

        // the inviter's referral code rides along: offered in the box, and
        // entered for somebody new to Do. once they ask to join (1.7)
        var box = el2("ref-input");
        if (ref && box && !box.value && plug("StoreBridge")) { try { if (!refState().used) box.value = ref[1].toUpperCase(); } catch (e) {} }
      });
      return true;
    }
    if (el2("team-join-app-btn")) el2("team-join-app-btn").addEventListener("click", function () {
      var link = this.getAttribute("data-link");
      if (link) location.href = link;
    });
    el2("team-join-here").addEventListener("click", function () {
      el2("team-join-getapp").style.display = "none";
      el2("team-join-box").classList.remove("join-elsewhere");
      var c = el2("team-join-name"); if (c) { try { c.focus(); } catch (e) {} }
    });
    onAppLink(fromLink);
    if (/[#&]join=/.test(location.hash || "")) {
      var hash = location.hash;
      try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
      setTimeout(function () { fromLink(hash); }, 0);
    }
    // back from the reload after joining: open the list and say so
    try {
      var joined = sessionStorage.getItem("dia_todo_team_joined");
      if (joined) {
        sessionStorage.removeItem("dia_todo_team_joined");
        setTimeout(function () {
          var share = teamShareOfList(joined);
          if (typeof setMobileTab === "function") { try { setMobileTab(joined); } catch (e) {} }
          flashStatus("You are in “" + ((share && share.title) || "the list") + "”. It stays in step with everyone in it.");
        }, 600);
      }
    } catch (e) {}
  })();
