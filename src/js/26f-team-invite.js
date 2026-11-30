  // ── Shared lists: inviting and joining (1.3) ─────────────
  // The same back-and-forth as linking a device, with words of its own.
  // The owner shows a one-time code. The person joining types it (or opens
  // the invitation link, which carries the code and nothing else), with the
  // name the others will see. That request waits on the server sealed with
  // the code. The owner approves on their own phone, which shows a 4-digit
  // number; the list's key is sealed with the code AND that number, so a
  // code that leaked or was guessed opens nothing. The server only ever
  // holds sealed notes that expire in ten minutes.
  var teamInviting = null;       // on the owner's device: { u, code, keys, until, asked, timer }
  var teamJoining = null;        // on the joiner's device: { timer }

  function teamInviteStop() {
    if (teamInviting) clearInterval(teamInviting.timer);
    teamInviting = null;
  }
  function teamJoinStop() {
    if (teamJoining) clearInterval(teamJoining.timer);
    teamJoining = null;
  }
  function teamInviteLink(code) {
    var ref = "";
    try { if (refSeen && refSeen.mine && refSeen.mine.code) ref = "&ref=" + encodeURIComponent(showInviteCode(refSeen.mine.code)); } catch (e) {}
    return WEB_URL + "#join=" + showPairCode(code) + ref;
  }

  // Owner: make a code and wait for somebody to ask. onAsk(name) runs when
  // they have; onEnd(message) when the code runs out.
  function teamInviteOffer(share, onAsk, onEnd) {
    if (!share || share.over || share.role !== "owner") return Promise.reject(new Error("Only the owner invites people to this list."));
    if (teamLivePeople(share.people).length >= TEAM_MAX) return Promise.reject(new Error("This list is full: " + TEAM_MAX + " people is the most a shared list holds."));
    teamInviteStop();
    var code = newPairCode();
    return teamInviteKeys(code).then(function (keys) {
      return pairTake(keys.ask).then(function () {
        var mine = teamInviting = { u: share.u, code: code, keys: keys, until: Date.now() + 10 * 60000, asked: null, timer: 0 };
        mine.timer = setInterval(function () {
          if (teamInviting !== mine) return;
          if (Date.now() > mine.until || !teamIsShared(share.list)) { teamInviteStop(); if (onEnd) onEnd("The code has expired. Make a new one."); return; }
          if (mine.asked) return;
          pairTake(keys.ask).then(function (blob) {
            if (!blob || teamInviting !== mine || mine.asked) return;
            return unseal(keys.key, blob).then(function (text) {
              var ask = JSON.parse(text);
              // a name and a public key, and nothing else is believed
              var who = ask && ask.join ? teamCleanPerson({ id: "m" + toHex(randomBytes(8)), name: ask.name, pub: ask.pub, role: "member", mt: Date.now() }) : null;
              if (!who || typeof ask.pub !== "string" || ask.pub.length < 80) return;
              mine.asked = who;
              onAsk(who.name);
            });
          }).catch(function () { /* a missed tick; the next one asks again */ });
        }, 2000);
        return code;
      });
    }).catch(function (err) {
      throw new Error("The code could not be made: " + ((err && err.message) || "no connection") + ".");
    });
  }
  // Owner: yes or no. Yes is the only moment the list's key leaves this
  // device, sealed with the code and the number together. Answers the
  // number to read out, or "" after a refusal.
  function teamInviteAnswer(approve) {
    var mine = teamInviting, share = mine && teamShareByU(mine.u);
    if (!mine || !mine.asked) return Promise.reject(new Error("Nobody is asking."));
    teamInviteStop();
    if (!approve || !share || share.over) {
      return pairPut(mine.keys.answer, mine.keys.key, { ok: false }).then(function () { return ""; });
    }
    if (teamLivePeople(share.people).length >= TEAM_MAX) {
      return pairPut(mine.keys.answer, mine.keys.key, { ok: false }).then(function () { throw new Error("This list is full."); });
    }
    var r = randomBytes(2), number = String(1000 + ((r[0] * 256 + r[1]) % 9000));
    var def = teamListDef(share) || {};
    var word = { u: share.u, s: share.s, k: share.k, g: share.g, title: def.title || share.title || "Shared list",
                 ow: share.ow, op: share.op, me: mine.asked.id };
    return teamInviteKeys(mine.code + "#" + number).then(function (nk) {
      return seal(nk.key, JSON.stringify(word));
    }).then(function (box) {
      return pairPut(mine.keys.answer, mine.keys.key, { ok: true, box: box });
    }).then(function () {
      // they are in the list from now: the others see the name once this reaches the copy
      var now = teamShareByU(share.u);
      teamUpdateShare(share.u, { people: teamMergePeople(now.people || [], [mine.asked]) });
      teamSchedule();
      if (typeof teamPeopleChanged === "function") teamPeopleChanged(teamShareByU(share.u));
      return number;
    });
  }

  // Joiner. onSent() runs once the request is out; askNumber(message) must
  // resolve with the number the owner reads out. Settles with the new list's
  // id on this device once that number has opened the key.
  function teamJoin(text, name, onSent, askNumber) {
    var code = readPairCode(text), who = String(name || "").replace(/\s+/g, " ").trim();
    if (code.length !== 12) return Promise.reject(new Error("The code has 12 letters and digits. Check it and try again."));
    if (!who) return Promise.reject(new Error("Type the name the others will see."));
    // somebody without a plan keeps one shared list; a second needs the personal plan
    var blocked = teamJoinBlock();
    if (blocked) { showPlans(); return Promise.reject(new Error(blocked)); }
    teamJoinStop();
    var kp = null;
    return teamNewPair().then(function (pair) {
      kp = pair;
      return teamInviteKeys(code);
    }).then(function (keys) {
      return pairPut(keys.ask, keys.key, { join: 1, name: who.slice(0, 40), pub: kp.pub }).then(function () {
        onSent();
        return new Promise(function (resolve, reject) {
          var mine = teamJoining = { timer: 0 }, until = Date.now() + 10 * 60000;
          mine.timer = setInterval(function () {
            if (teamJoining !== mine) { clearInterval(mine.timer); reject(new Error("Stopped.")); return; }
            if (Date.now() > until) { teamJoinStop(); reject(new Error("Nobody approved it in time. Ask for a new code and try again.")); return; }
            pairTake(keys.answer).then(function (blob) {
              if (!blob || teamJoining !== mine) return;
              teamJoinStop();
              return unseal(keys.key, blob).then(function (json) {
                var got = JSON.parse(json);
                if (!got || !got.ok || !got.box) { reject(new Error("The owner did not approve. Nothing was shared.")); return; }
                var tries = 0;
                (function ask(message) {
                  askNumber(message).then(function (typed) {
                    var number = String(typed || "").replace(/\D/g, "");
                    return teamInviteKeys(code + "#" + number).then(function (nk) {
                      return unseal(nk.key, got.box);
                    }).then(function (inner) {
                      resolve(teamJoined(JSON.parse(inner), kp, who));
                    }, function () {
                      tries++;
                      if (tries >= 5) { reject(new Error("The number did not match five times. Ask for a new code and start again.")); return; }
                      ask("That number does not match. Check with the owner and try again.");
                    });
                  }, reject);
                })("");
              });
            }).catch(function () { /* a missed tick; the next one asks again */ });
          }, 2000);
        });
      }, function (err) {
        throw new Error("The request could not be sent: " + ((err && err.message) || "no connection") + ".");
      });
    });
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

  (function () {
    function el2(id) { return document.getElementById(id); }
    function say(id, text) { var e = el2(id); if (e) e.textContent = text || ""; }
    var inviteBtn = el2("team-invite-btn"), joinBtn = el2("team-join-btn");
    if (!inviteBtn || !joinBtn) return;

    // ── the owner's side, in the people sheet ──
    function shareOpen() { return teamShareByU(el2("team-modal").getAttribute("data-u")); }
    function resetInvite() {
      el2("team-code-out").style.display = "none"; el2("team-ask").style.display = "none"; el2("team-number-out").style.display = "none";
      el2("team-code-text").textContent = ""; inviteBtn.disabled = false; inviteBtn.textContent = "Invite someone";
    }
    teamInviteReset = function () { teamInviteStop(); resetInvite(); };
    inviteBtn.addEventListener("click", function () {
      var share = shareOpen();
      if (!share) return;
      say("team-msg", "");
      // inviting is the owner's, and the owner's plan has to be running
      if (!teamOwnerMayShare() || teamLapsed(share)) {
        say("team-msg", "Inviting someone needs the team plan. The people already here stay.");
        showPlans("team");
        return;
      }
      inviteBtn.disabled = true; inviteBtn.textContent = "Making a code…";
      teamInviteOffer(share, function (name) {
        el2("team-ask-line").textContent = name + " is asking to join. Approve only if this is the person you invited.";
        el2("team-ask").style.display = "";
        el2("team-wait").style.display = "none";
      }, function (message) { resetInvite(); say("team-msg", message); }).then(function (code) {
        inviteBtn.textContent = "Invite someone";
        el2("team-code-text").textContent = showPairCode(code);
        el2("team-code-text").setAttribute("data-code", code);
        el2("team-wait").style.display = "";
        el2("team-code-out").style.display = "";
      }, function (err) { resetInvite(); say("team-msg", (err && err.message) || "The code could not be made."); });
    });
    el2("team-send-btn").addEventListener("click", function () {
      var code = el2("team-code-text").getAttribute("data-code"), share = shareOpen();
      if (!code || !share) return;
      var def = teamListDef(share) || {};
      copyHand({ title: "Join my list on Do.",
                 text: "Join “" + (def.title || share.title || "my list") + "” on Do., the to-do list for iPhone. Open this within 10 minutes and I will approve you:\n" + teamInviteLink(code) +
                       "\nOr open Do., go to Menu, Join a shared list, and type the code " + showPairCode(code) + "." },
               function (text) { say("team-msg", text); });
    });
    el2("team-approve-btn").addEventListener("click", function () {
      var who = teamInviting && teamInviting.asked ? teamInviting.asked.name : "them";
      el2("team-ask").style.display = "none";
      teamInviteAnswer(true).then(function (number) {
        el2("team-number-line").textContent = "Approved. Tell " + who + " this number to finish:";
        el2("team-number-text").textContent = number;
        el2("team-number-out").style.display = "";
        inviteBtn.disabled = false;
      }, function (err) { resetInvite(); say("team-msg", (err && err.message) || "That did not work. Nothing was shared."); });
    });
    el2("team-refuse-btn").addEventListener("click", function () {
      teamInviteAnswer(false).then(function () { resetInvite(); say("team-msg", "Refused. Nothing was shared."); },
                                   function () { resetInvite(); });
    });

    // ── the joiner's side, in the Menu ──
    var numberWaiter = null;
    function idle() { joinBtn.disabled = false; joinBtn.textContent = "Ask to join"; el2("team-join-number").style.display = "none"; numberWaiter = null; }
    function join() {
      say("team-join-msg", "");
      joinBtn.disabled = true; joinBtn.textContent = "Checking the code…";
      teamJoin(el2("team-join-code").value, el2("team-join-name").value, function () {
        joinBtn.textContent = "Waiting for the owner…";
        say("team-join-msg", "Asked. The owner now approves you on their phone.");
      }, function (message) {
        joinBtn.textContent = "Approved";
        say("team-join-msg", message || "Approved. Now type the 4-digit number the owner tells you.");
        el2("team-join-number").style.display = "";
        el2("team-join-number-input").value = "";
        if (!window.matchMedia("(pointer: coarse)").matches) el2("team-join-number-input").focus();
        return new Promise(function (resolve) { numberWaiter = resolve; });
      }).then(function (listId) {
        idle();
        el2("team-join-code").value = "";
        // the new list needs its panel: the page is drawn again, and says so when it is back
        try { sessionStorage.setItem("dia_todo_team_joined", listId); } catch (e) {}
        teamSyncAll().then(function () { location.reload(); });
      }, function (err) {
        idle();
        say("team-join-msg", (err && err.message) || "That code did not work.");
      });
    }
    function giveNumber() {
      if (!numberWaiter) return;
      var done = numberWaiter;
      numberWaiter = null;
      say("team-join-msg", "Checking the number…");
      done(el2("team-join-number-input").value);
    }
    joinBtn.addEventListener("click", join);
    el2("team-join-number-btn").addEventListener("click", giveNumber);
    el2("team-join-number-input").addEventListener("keydown", function (e) { if (e.key === "Enter") giveNumber(); });
    try { el2("team-join-name").value = localStorage.getItem("dia_todo_team_name_v1") || ""; } catch (e) {}

    // An invitation link: the code goes into the box, in the Menu, and the
    // person adds their name and asks. Nothing is sent by opening a link.
    function fromLink(url) {
      var m = /[#&]join[=#]([A-Za-z0-9-]{12,16})/.exec(String(url || "")) || /^doproductivity:\/\/join#([A-Za-z0-9-]{12,16})/.exec(String(url || ""));
      if (!m) return false;
      var code = readPairCode(m[1]), ref = /[&#]ref=([A-Za-z0-9-]{8,12})/.exec(String(url || ""));
      whenClear(function () {
        showSyncModal();
        el2("team-join-code").value = showPairCode(code);
        say("team-join-msg", "You were invited to a shared list. Type the name the others will see, then Ask to join.");
        // In a browser on an iPhone the person may well have the app: the same
        // invitation can be handed to it, so the list lands there and not here.
        var appBtn = el2("team-join-app-btn");
        if (appBtn) {
          var onIphone = !NATIVE && /iPhone|iPad|iPod/.test(navigator.userAgent || "");
          appBtn.style.display = onIphone ? "" : "none";
          appBtn.setAttribute("data-link", "doproductivity://join#" + showPairCode(code) + (ref ? "&ref=" + ref[1] : ""));
        }
        try { el2("team-join-box").scrollIntoView({ block: "center" }); } catch (e) {}
        // the inviter's referral code rides along: it is offered, never applied by itself
        var box = el2("ref-input");
        if (ref && box && !box.value && plug("StoreBridge")) { try { if (!refState().used) box.value = ref[1].toUpperCase(); } catch (e) {} }
      });
      return true;
    }
    if (el2("team-join-app-btn")) el2("team-join-app-btn").addEventListener("click", function () {
      var link = this.getAttribute("data-link");
      if (link) location.href = link;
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
