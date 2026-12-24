  // ── Refer a friend (1.1), Give & get (1.7) ───────────────
  // See REFERRALS-PLAN.md. This side only shows and asks: the server makes
  // the code, and a referral counts only when the server function has
  // checked Apple's signature on the friend's purchase. Every reward is an
  // Apple offer code, redeemed in the App Store.
  //
  // Kept with the seat (in the Keychain on a phone, and in the scrambled
  // synced copy): k, the key behind your code, so every device shows the
  // same code; t, the token behind a friend's code you entered; used, that
  // code; sent, whether your purchase has been passed on for it.
  //
  // 1.7 puts it in sight: a gift button with the number of friends who
  // joined in the toolbar, a line on Today, and the Give & get page (the
  // Menu's referral page, redrawn) with the count kept live while it is
  // open. The last answer from the server is kept on this device (REF_LOCAL)
  // so the button, the line and the shared-list invitation can use the code
  // and the count without asking the server while the page is being drawn.
  var refSeen = { at: 0, mine: null, friend: null, missing: false };
  var refAsking = false;     // a referral_mine call is on its way
  var REF_FN = CLOUD_URL + "/functions/v1/referral-convert";
  var REF_PUSH_FN = CLOUD_URL + "/functions/v1/referral-push";
  // On this device only: the code, the counts, when each friend joined and
  // how far they got (dates and a status, no names: the server has none),
  // which rewards' Redeem buttons were tapped, when the "All done today"
  // card was last shown, and the push address given for the code. Never the
  // Apple codes themselves: those stay with the server's answer in memory.
  var REF_LOCAL = "dia_todo_ref17_v1";
  var REF_DAY = 24 * 3600 * 1000;

  function refState() { var m = loadMember(); return m.ref || {}; }
  function refSave(patch) {
    var m = loadMember();
    m.ref = Object.assign({}, m.ref || {}, patch);
    saveMember(m);
    if (vaultActive()) scheduleSyncPush();
    return m.ref;
  }
  function refLocal() {
    try { var s = JSON.parse(localStorage.getItem(REF_LOCAL) || "null"); return (s && typeof s === "object") ? s : {}; }
    catch (e) { return {}; }
  }
  function refLocalSave(patch) {
    var s = Object.assign(refLocal(), patch);
    try { localStorage.setItem(REF_LOCAL, JSON.stringify(s)); } catch (e) {}
    return s;
  }
  // membership is set further down the file, after this first runs
  function refMember() { return (typeof membership !== "undefined" && membership) || {}; }
  function refPlan() { return refMember().plan === "yearly" ? "yearly" : "monthly"; }
  function refOn() { return !!plug("StoreBridge") && !refSeen.missing; }
  // Founding members have Do. for good, so a free month is nothing to them.
  // Their Menu page stays (a friend still gets a month), but the toolbar,
  // Today and the "All done today" card do not keep offering it to them.
  function refFounder() {
    return refMember().state === "lifetime" || (typeof founderSeat === "function" && !!founderSeat());
  }
  function refPrompts() { return refOn() && !refFounder(); }
  function refCode() { return (refSeen.mine && refSeen.mine.code) || ""; }
  function refJoined() { return Math.max(0, +((refSeen.mine || {}).joined) || 0); }

  // The last answer, kept for the next start. It belongs to one referral key:
  // a key replaced through sync, or deleted, does not inherit its count.
  function refKeep(r) {
    refLocalSave({ kid: refState().id || "", code: r.code, joined: +r.joined || 0, week: +r.joined_week || 0,
                   counted: +r.counted || 0, waiting: (r.waiting || []).length, friends: (r.friends || []).slice(0, 100),
                   at: Date.now(), missing: false });
  }
  function refFromKept() {
    var c = refLocal();
    if (c.missing) refSeen.missing = true;
    if (refSeen.mine || !c.code || !refState().k || c.kid !== (refState().id || "")) return;
    var wait = []; for (var i = 0; i < (+c.waiting || 0); i++) wait.push(0);
    refSeen.mine = { ok: true, kept: true, code: c.code, joined: +c.joined || 0, joined_week: +c.week || 0,
                     counted: +c.counted || 0, waiting: wait, friends: c.friends || [], rewards: [], redeem: "" };
  }

  function refRedeem(code, redeem) {
    return (code && redeem) ? appleRedeemLink(redeem + code) : "";
  }
  function refOpened(id) { return id != null && (refLocal().opened || []).indexOf(id) >= 0; }

  function refRewardRow(r, redeem, who) {
    var row = el("div", "ref-reward" + (r.test ? " test" : ""));
    var what = r.kind === "year" ? "free year" : "free month";
    if (r.test) {
      row.appendChild(el("span", null, "A test " + what + " from a TestFlight purchase. Test purchases are not given a real App Store code."));
      return row;
    }
    var url = refRedeem(r.code, redeem);
    if (!url) {
      row.className += " waiting";
      row.appendChild(el("span", null, "Your " + what + " is earned. Its App Store code is on its way and will appear here."));
      return row;
    }
    row.appendChild(el("span", null, who === "friend" ? "Welcome to Do. Your free month is ready."
      : r.kind === "year" ? "10 friends. Your free year is ready." : "Your free month is ready."));
    var b = el("button", "modal-btn primary", "Redeem in the App Store");
    b.addEventListener("click", function () {
      // the App Store does not say whether a code was used; a tap on Redeem
      // is what this device can know, and the friend's line says so
      if (r.id != null && !refOpened(r.id)) { refLocalSave({ opened: (refLocal().opened || []).concat([r.id]).slice(-60) }); drawReferral(); }
      openExternal(url);
    });
    row.appendChild(b);
    return row;
  }

  var REF_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  function refShortDay(ms) {
    var d = new Date(ms);
    if (LANG_LOCALE) return d.toLocaleDateString(LANG_LOCALE, { day: "numeric", month: "short" });
    return d.getDate() + " " + REF_MONTHS[d.getMonth()].slice(0, 3);
  }

  // A friend's line: when they joined, and how far they got.
  function refFriendRow(f) {
    var li = el("li", "gg-friend");
    li.appendChild(el("span", "gg-friend-when", TF("Joined {d}", { d: refShortDay(+f.at || 0) })));
    var s = f.s, text, tone = "sub";
    if (s === "waiting") text = TF("Subscribed · your month comes on {d}", { d: refShortDay(+f.on || 0) });
    else if (s === "earned") text = "Subscribed · your month is on its way";
    else if (s === "ready") text = refOpened(f.r) ? "Subscribed · month redeemed" : "Subscribed · your month is ready";
    else { text = "On the free plan"; tone = "free"; }
    li.appendChild(el("span", "gg-friend-what " + tone, text));
    return li;
  }

  function drawReferral() {
    drawGift();
    var box = document.getElementById("referral-box");
    if (!box) return;
    box.style.display = refOn() ? "" : "none";
    if (!refOn()) return;
    var st = refState(), mine = refSeen.mine, fr = refSeen.friend;
    var code = mine && mine.code;
    document.getElementById("ref-code").textContent = code ? showInviteCode(code) : "…";
    document.getElementById("ref-share-btn").disabled = !code;

    // the big number, live
    var n = (mine && mine.ok) ? (+mine.joined || 0) : 0, week = (mine && mine.ok) ? (+mine.joined_week || 0) : 0;
    var big = document.getElementById("ref-joined");
    if (big.textContent !== String(n)) big.textContent = String(n);
    document.getElementById("ref-joined-label").textContent = n === 1 ? "friend joined with your code" : "friends joined with your code";
    document.getElementById("ref-live-text").textContent = week ? TF("Live · {n} this week", { n: week }) : "Live";
    document.getElementById("ref-live").classList.toggle("off", !(mine && mine.ok && !mine.kept));

    // towards a free year: friends who subscribed (counted, or in their 14 days)
    var subs = mine && mine.ok ? (+mine.counted || 0) + ((mine.waiting || []).length) : 0;
    var goal = (Math.floor(subs / 10) + 1) * 10;
    document.getElementById("ref-progress-t").textContent = TF("{n} subscribed · a free year at {m}", { n: subs, m: goal });
    var bar = document.getElementById("ref-bar");
    bar.setAttribute("aria-valuenow", String(subs % 10));
    bar.setAttribute("aria-label", TF("{n} subscribed · a free year at {m}", { n: subs, m: goal }));
    document.getElementById("ref-bar-fill").style.width = ((subs % 10) * 10) + "%";

    // A server still on Part 6 (1.7's SQL not yet run) has no count of who
    // joined and no list of friends: the page says what it does know, as before.
    var older = !!(mine && mine.ok && !Array.isArray(mine.friends));
    document.querySelector("#ref-mine .gg-hero").style.display = older ? "none" : "";
    var tally = "";
    if (older) {
      var c = +mine.counted || 0, wait = mine.waiting || [];
      if (!c && !wait.length) tally = "No friends have subscribed with your code yet.";
      else {
        if (c) tally = c + (c === 1 ? " friend has" : " friends have") + " subscribed with your code. " +
          (10 - (c % 10)) + " more to a free year.";
        if (wait.length) tally += (tally ? " " : "") + wait.length + (wait.length === 1 ? " friend is" : " friends are") +
          " in their first 14 days. Your month arrives on " + refShortDay(wait[0]) + ".";
      }
    } else if (!(mine && mine.ok) && refSeen.at) tally = "Could not reach the server. Your code appears when it can.";
    memberSay("ref-tally", tally);

    var list = document.getElementById("ref-friends"), friends = (mine && mine.friends) || [];
    list.textContent = "";
    friends.forEach(function (f) { if (f && f.at) list.appendChild(refFriendRow(f)); });
    document.getElementById("ref-friends-box").style.display = list.children.length ? "" : "none";

    var rw = document.getElementById("ref-rewards");
    rw.textContent = "";
    ((mine && mine.rewards) || []).forEach(function (r) { rw.appendChild(refRewardRow(r, mine.redeem, "referrer")); });

    // news about the code on this iPhone: a switch, once there is a code
    var pushRow = document.getElementById("ref-push-row");
    if (pushRow) {
      pushRow.style.display = (NATIVE && plug("PushBridge") && code) ? "" : "none";
      var psw = document.getElementById("ref-push-switch");
      if (psw && psw.checked !== (refLocal().pushOff !== true)) psw.checked = refLocal().pushOff !== true;
    }

    // the friend's side: a code entered here
    var paid = refMember().state === "subscribed" || refMember().state === "lifetime";
    var fbox = document.getElementById("ref-friend");
    var fline = document.getElementById("ref-friend-line");
    var frw = document.getElementById("ref-friend-rewards");
    frw.textContent = "";
    var plansBtn = document.getElementById("ref-friend-plans");
    plansBtn.style.display = "none";
    if (st.used) {
      fbox.style.display = "";
      if (fr && fr.converted && fr.started) {
        // 1.9: began with the free month their friend's code gave them
        fline.textContent = TF("Your free month started with code {c}. Enjoy Do.", { c: showInviteCode(st.used) });
      } else if (fr && fr.converted) {
        fline.textContent = "You subscribed with code " + showInviteCode(st.used) + ".";
        (fr.rewards || []).forEach(function (r) { frw.appendChild(refRewardRow(r, fr.redeem, "friend")); });
      } else if (paid && !st.sent) {
        fline.textContent = "Passing your subscription on for code " + showInviteCode(st.used) + "…";
      } else if (refFreePlans()) {
        fline.textContent = TF("Code {c} is ready. Your first month is free.", { c: showInviteCode(st.used) });
        plansBtn.textContent = T("Start my free month");
        plansBtn.style.display = paid ? "none" : "";
      } else {
        fline.textContent = "Code " + showInviteCode(st.used) + " is ready. Subscribe and your free month appears here straight after.";
        plansBtn.textContent = T("See the plans");
        plansBtn.style.display = paid ? "none" : "";
      }
    } else fbox.style.display = "none";
    // entering a code is for before subscribing
    document.getElementById("ref-enter").style.display = (paid || (st.used && st.sent)) ? "none" : "";
  }

  // The gift in the toolbar, with the number of friends who joined; the
  // shared-list invitation's note that the gift goes with it.
  function drawGift() {
    var on = refPrompts(), n = refJoined();
    var b = document.getElementById("gift-btn");
    if (b) {
      if (b.hidden !== !on) b.hidden = !on;
      var c = b.querySelector(".gift-count"), t = !on || !n ? "" : n > 99 ? "99+" : String(n);
      if (c && c.textContent !== t) c.textContent = t;
      var label = !n ? T("Give & get") : n === 1 ? T("Give & get, 1 friend joined") : TF("Give & get, {n} friends joined", { n: n });
      if (b.getAttribute("aria-label") !== label) b.setAttribute("aria-label", label);
    }
    var gift = document.getElementById("team-gift");
    if (gift) gift.style.display = on && refCode() ? "" : "none";
  }

  function refreshReferral(force) {
    if (!plug("StoreBridge")) return;
    if (!force && Date.now() - refSeen.at < 60000) { drawReferral(); return; }
    refSeen.at = Date.now();
    var st = refState();
    if (!st.k) st = refSave({ k: randomHex(), at: Date.now(), id: "ref" + randomHex().slice(0, 13) });
    refAsking = true;
    sha256Hex(st.k).then(function (h) { return memberRpc("referral_mine", { k: h, p: refPlan() }); }).then(function (r) {
      refAsking = false;
      refSeen.missing = false;
      refSeen.mine = r && r.ok ? r : null;
      if (r && r.ok) refKeep(r);
      drawReferral();
      if (typeof renderToday === "function") renderToday();
      if (r && r.ok) refPushSync(false);
    }).catch(function (err) {
      refAsking = false;
      if (err && err.missing) { refSeen.missing = true; refLocalSave({ missing: true }); }   // not switched on on the server yet
      drawReferral();
      if (typeof renderToday === "function") renderToday();
    });
    if (st.used) {
      sha256Hex(st.t).then(function (h) { return memberRpc("referral_friend", { t: h }); }).then(function (r) {
        refSeen.friend = r && r.found ? r : null;
        drawReferral();
      }).catch(function () {});
      refRetrySend();
    }
    drawReferral();
  }

  // The Give & get page is live while it is open: asked when it opens (from
  // the Menu, the gift, the line on Today or a notification), after a push
  // about the code arrives, and every minute while it stays open.
  function referShown() {
    if (!refAsking) refreshReferral(true); else drawReferral();
  }
  function referOpen() {
    return typeof menuShown !== "undefined" && menuShown === "refer" &&
           document.getElementById("sync-modal").classList.contains("show");
  }
  function openGive() {
    if (!plug("StoreBridge")) return;
    showSyncModal("refer");
  }

  // A friend's code, entered here, typed into the first-run guide, pasted,
  // or carried by a shared-list invitation. Answers what to say.
  function refApply(text) {
    var code = readPairCode(text);
    if (code.length !== 8) return Promise.resolve({ ok: false, say: "A referral code is 8 letters and numbers." });
    if (refCode() === code) return Promise.resolve({ ok: false, say: "That is your own code. Share it with a friend instead." });
    var st = refState();
    if (!st.t) st = refSave({ t: randomHex() });
    return Promise.all([sha256Hex(st.t), st.k ? sha256Hex(st.k) : Promise.resolve(null)]).then(function (h) {
      return memberRpc("referral_use", { c: code, t: h[0], k: h[1] }).then(function (r) {
        if (r && r.ok) {
          refSave({ used: code, sent: false });
          usageCount("referral_code_used");
          drawReferral();
          // the server tells the person whose code it is ("A friend just joined"):
          // only this device's token's hash goes, and the server tells each friend once
          fetch(REF_PUSH_FN, {
            method: "POST", cache: "no-store",
            headers: { apikey: CLOUD_KEY, Authorization: "Bearer " + CLOUD_KEY, "Content-Type": "application/json" },
            body: JSON.stringify({ t: h[0] })
          }).catch(function () { /* the server's own pass tells them a little later */ });
          return { ok: true, code: code, say: "Code accepted. Subscribe and your free month appears straight after." };
        }
        var why = r && r.reason;
        return { ok: false, say: why === "own" ? "That is your own code. Share it with a friend instead."
          : why === "done" ? "Your subscription has already been counted for a code."
          : "That code was not found. Check it and try again." };
      });
    }).catch(function (err) {
      return { ok: false, say: err && err.missing ? "Referrals are not switched on yet." : "Could not reach the server. Check the connection and try again." };
    });
  }

  function useReferral() {
    var box = document.getElementById("ref-input"), btn = document.getElementById("ref-use-btn");
    if (readPairCode(box.value).length !== 8) { memberSay("ref-msg", "A referral code is 8 letters and numbers."); return; }
    btn.disabled = true;
    memberSay("ref-msg", "Checking…");
    refApply(box.value).then(function (a) {
      btn.disabled = false;
      if (a.ok) box.value = "";
      memberSay("ref-msg", a.say);
    });
  }

  // 1.7: a shared-list invitation carries the inviter's code. Asking to join
  // with it counts as entering the code, quietly, for somebody new to Do.:
  // no code entered yet, no plan yet, and not their own. Nothing is said;
  // the plans screen shows the free month when they look.
  function refQuietUse(code) {
    code = readPairCode(code);
    if (!plug("StoreBridge") || code.length !== 8 || refSeen.missing) return;
    var st = refState();
    if (st.used || refCode() === code || refMember().state !== "free") return;
    refApply(code).catch(function () {});
  }

  // The message a friend gets: what they are given, and the link. The link
  // opens Do. where it is installed (a universal link, see
  // landing/.well-known/apple-app-site-association) and otherwise the web
  // page, which shows the code and points to the App Store.
  // where (for the counts): 1 the Give & get page, 2 a prompt outside it (the All done card)
  function shareReferral(where) {
    var mine = refSeen.mine;
    if (!mine || !mine.code) return;
    usageCount("referral_sent", where === 2 ? 2 : 1);
    var code = showInviteCode(mine.code);
    var link = WEB_URL + "#ref=" + code;
    var text = T("I use Do. for my to-dos and calendar. Here's a free month of it, on me 🎁");
    var after = function () { refPushSync(true); };
    if (navigator.share) {
      navigator.share({ title: "Do.", text: text, url: link }).then(after, function () {});
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text + "\n" + link).then(function () { flashStatus("Referral link copied."); after(); },
        function () { flashStatus("Copy the code shown above."); });
    } else flashStatus("Copy the code shown above.");
  }

  // 1.7: the line on Today, in place of 1.6's one-time card. Always there
  // where referrals work, after the first launch. It is drawn from what this
  // device already knows: drawing Today never asks the server itself. Doing
  // so made a referral key and a sync push mid-render, and on a phone in a
  // shared list that chain kept the list's newest changes from being taken
  // in (t_team, 10 Dec). The count is fetched when the app starts with a
  // code, when it comes back to the front, and when the Menu opens.
  function referralCard(now) {
    if (!refPrompts() || FIRST_VISIT) return null;
    refCountDay(now);
    var tease = yearTeaser(now);          // 1.9: in its place, now and then
    if (tease) return tease;
    var n = refJoined();
    var line = el("button", "today-refer");
    line.type = "button";
    line.id = "today-refer";
    var gift = el("span", "today-refer-gift", "🎁");
    gift.setAttribute("aria-hidden", "true");
    line.appendChild(gift);
    line.appendChild(el("span", "today-refer-text", !n ? "Give a friend a free month, and get one yourself."
      : n === 1 ? "1 friend joined with your code. Give a month, get a month."
      : TF("{n} friends joined with your code. Give a month, get a month.", { n: n })));
    var chev = el("span", "today-refer-chev", "›");
    chev.setAttribute("aria-hidden", "true");
    line.appendChild(chev);
    line.addEventListener("click", openGive);
    return line;
  }

  // ── "Want Do. free for a year?" (1.9) ─────────────────────
  // A red card on Today, in place of the referral line: give 10 friends a
  // free month, and the year is yours (Ahmed, 20 Dec 2026: "a teaser to say
  // you want do free for a year then takes them to refer 10 people and walk
  // them through it"). After Do. has been used on 3 different days, at most
  // once a month; "Not now" puts it away for a month, the × for good. Never
  // to a founder, never before there is a code to send, never to somebody
  // whose 10 friends have already joined.
  var YEAR_REST = 30 * REF_DAY;
  function refCountDay(now) {
    var s = refLocal(), d = String(startOfDay(now || Date.now()));
    var days = Array.isArray(s.days) ? s.days : [];
    if (days.length >= 3 || days.indexOf(d) >= 0) return;
    refLocalSave({ days: days.concat([d]) });
  }
  function yearDue(now) {
    var s = refLocal(), today = String(startOfDay(now));
    if (!refPrompts() || !refCode() || refJoined() >= 10 || s.yearOff) return false;
    if (!Array.isArray(s.days) || s.days.length < 3) return false;
    if (typeof s.yearNext === "number" && now < s.yearNext) return false;
    // shown on a day, it stays for that day; after that, a month's rest
    if (typeof s.yearAt === "number" && s.yearDay !== today && now - s.yearAt < YEAR_REST) return false;
    return true;
  }
  function yearTeaser(now) {
    if (!yearDue(now)) return null;
    var s = refLocal(), today = String(startOfDay(now));
    if (s.yearDay !== today) refLocalSave({ yearAt: now, yearDay: today });
    var card = el("section", "year-tease");
    card.id = "year-tease";
    card.setAttribute("aria-labelledby", "year-tease-h");
    var x = el("button", "year-tease-x", "\u00D7");
    x.type = "button";
    x.setAttribute("aria-label", T("Don\u2019t show this again"));
    card.appendChild(x);
    var h = el("h3", "year-tease-title", "Want Do. free for a year?");
    h.id = "year-tease-h";
    card.appendChild(h);
    card.appendChild(el("p", "year-tease-body", "Give 10 friends a free month. When they subscribe, the year is yours, and you get a free month for each one on the way."));
    var row = el("div", "year-tease-row");
    var how = el("button", "year-tease-how", "Show me how");
    how.type = "button";
    var later = el("button", "year-tease-later", "Not now");
    later.type = "button";
    row.appendChild(how); row.appendChild(later);
    card.appendChild(row);
    function gone() { card.remove(); if (typeof renderToday === "function") renderToday(); }
    x.addEventListener("click", function () { refLocalSave({ yearOff: true }); gone(); });
    later.addEventListener("click", function () { refLocalSave({ yearNext: Date.now() + YEAR_REST }); gone(); });
    how.addEventListener("click", function () {
      refLocalSave({ yearNext: Date.now() + YEAR_REST });
      gone();
      openGive();
      yearWalk();
    });
    return card;
  }

  // The walk through Give & get: a light on one thing at a time, with a
  // few words under it. Your code; the button that sends it; the 10.
  var yearWalkOn = null;
  function yearWalk() {
    if (yearWalkOn) return;
    var steps = [
      { at: "ref-code", title: "This is your code", body: "A friend enters it in Do. and gets a free month." },
      { at: "ref-share-btn", title: "Send it to a friend", body: "Tap here to send it in a message, an email or any app." },
      { at: "ref-bar", whole: true, title: "10 friends, a free year", body: "You get a free month for each friend who subscribes. When 10 have, the year is yours.", last: true }
    ];
    var tries = 0;
    (function ready() {
      // the page is drawn once the server has answered with the code
      var c = document.getElementById("ref-code"), m = document.getElementById("ref-mine");
      if (!referOpen()) return;
      if (!c || !m || m.style.display === "none" || !/[A-Z0-9]{4}/.test(c.textContent)) {
        if (++tries < 40) setTimeout(ready, 150);
        return;
      }
      begin();
    })();
    function begin() {
      var veil = el("div", "yw-veil");
      var hole = el("div", "yw-hole");
      var tip = el("div", "yw-tip");
      tip.setAttribute("role", "dialog");
      tip.setAttribute("aria-live", "polite");
      veil.appendChild(hole); veil.appendChild(tip);
      document.body.appendChild(veil);
      var i = 0, target = null;
      function end() {
        if (!yearWalkOn) return;
        yearWalkOn = null;
        window.removeEventListener("resize", place);
        document.removeEventListener("keydown", key, true);
        veil.classList.remove("show");
        setTimeout(function () { veil.remove(); }, 220);
      }
      function key(e) { if (e.key === "Escape") { e.stopPropagation(); end(); } }
      function place() {
        if (!target) return;
        var r = target.getBoundingClientRect(), pad = 8;
        hole.style.left = (r.left - pad) + "px"; hole.style.top = (r.top - pad) + "px";
        hole.style.width = (r.width + pad * 2) + "px"; hole.style.height = (r.height + pad * 2) + "px";
        var w = Math.min(320, window.innerWidth - 32);
        tip.style.width = w + "px";
        tip.style.left = Math.max(16, Math.min(window.innerWidth - w - 16, r.left + r.width / 2 - w / 2)) + "px";
        var th = tip.offsetHeight, below = r.bottom + pad + 12;
        tip.style.top = (below + th < window.innerHeight - 16 ? below : Math.max(16, r.top - pad - 12 - th)) + "px";
      }
      function show() {
        var st = steps[i];
        target = document.getElementById(st.at);
        if (target && st.whole) target = target.parentNode;     // the bar with its words
        if (!target || !referOpen()) { end(); return; }
        target.scrollIntoView({ block: "center" });
        tip.textContent = "";
        tip.appendChild(el("p", "yw-count", TF("{n} of {m}", { n: i + 1, m: steps.length })));
        tip.appendChild(el("h3", "yw-title", st.title));
        tip.appendChild(el("p", "yw-body", st.body));
        var row = el("div", "yw-row");
        var skip = el("button", "yw-skip", "Close");
        skip.type = "button";
        skip.addEventListener("click", end);
        var next = el("button", "yw-next", st.last ? "Send my first one" : "Next");
        next.type = "button";
        next.addEventListener("click", function () {
          if (st.last) { end(); shareReferral(1); return; }
          i++; show();
        });
        row.appendChild(skip); row.appendChild(next);
        tip.appendChild(row);
        requestAnimationFrame(place);
        try { next.focus({ preventScroll: true }); } catch (e) {}
      }
      yearWalkOn = { end: end };
      window.addEventListener("resize", place);
      document.addEventListener("keydown", key, true);
      show();
      requestAnimationFrame(function () { veil.classList.add("show"); });
    }
  }

  // 1.7: a good moment to ask. The last task due today has just been ticked:
  // a card at the foot of the screen, "All done today", with Send to a
  // friend and Not now. At most once every 14 days, never in the first 3
  // days of using Do., and only once the person has a code to send.
  var REF_DONE_REST = 14 * REF_DAY, REF_DONE_NEW = 3 * REF_DAY;
  function refFirstUse() {
    var s = refLocal();
    if (typeof s.first === "number") return s.first;
    var first = Date.now();
    // the rating's own note of the first day, if it has one: an updater is no newcomer
    try { var r = JSON.parse(localStorage.getItem("dia_todo_rate_v1") || "null"); if (r && typeof r.first === "number" && r.first < first) first = r.first; } catch (e) {}
    refLocalSave({ first: first });
    return first;
  }
  // Called when a task is ticked, with when it was due.
  function refTicked(due) {
    if (!refPrompts() || !refCode() || typeof due !== "number") return;
    var now = Date.now();
    if (due < startOfDay(now) || due >= startOfDay(now, 1)) return;
    setTimeout(refAllDone, 700);
  }
  function refAllDone() {
    var now = Date.now(), s = refLocal();
    if (!refPrompts() || !refCode()) return;
    if (now - refFirstUse() < REF_DONE_NEW) return;
    if (typeof s.doneAt === "number" && now - s.doneAt < REF_DONE_REST) return;
    if (todayGroups(now).today.length) return;                // something still due today
    if (document.getElementById("ref-done") || document.querySelector(".modal-overlay.show, .guide.show, .coach.show")) return;
    refLocalSave({ doneAt: now });
    var card = el("section", "ref-done");
    card.id = "ref-done";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-labelledby", "ref-done-h");
    var h = el("h3", "ref-done-title", "All done today ✓");
    h.id = "ref-done-h";
    card.appendChild(h);
    card.appendChild(el("p", "ref-done-body", "Know someone who would like this? Give them a free month, and get one yourself."));
    var row = el("div", "ref-done-row");
    var send = el("button", "ref-done-send", "Send to a friend");
    send.type = "button";
    var later = el("button", "ref-done-later", "Not now");
    later.type = "button";
    function close() { card.classList.remove("show"); setTimeout(function () { card.remove(); }, 250); }
    send.addEventListener("click", function () { close(); shareReferral(2); });
    later.addEventListener("click", close);
    row.appendChild(send); row.appendChild(later);
    card.appendChild(row);
    document.body.appendChild(card);
    requestAnimationFrame(function () { card.classList.add("show"); });
    try { send.focus({ preventScroll: true }); } catch (e) {}
  }

  // ── the friend's first open (1.7) ──
  // The first-run guide's welcome page asks "Got a code from a friend?",
  // with Paste (the clipboard is read only when it is tapped) and a box.
  // The guide is drawn before this part of the script has run, so it leaves
  // an empty place on the page and this fills it, then and on a later tour.
  var refOffered = "";       // a code a link brought, for the guide's box
  function refGuideFill(slot) {
    if (!slot || typeof refSeen === "undefined" || slot.firstChild) return;
    var st = refState();
    if (!plug("StoreBridge") || refSeen.missing || refMember().state === "subscribed" || refMember().state === "lifetime") return;
    if (st.used && st.sent) return;
    var box = el("div", "guide-code");
    if (st.used) { box.appendChild(refGuideChip(st.used)); slot.appendChild(box); return; }
    box.appendChild(el("p", "guide-code-q", "Got a code from a friend?"));
    var row = el("div", "guide-code-row");
    var input = el("input", "guide-code-input");
    input.type = "text"; input.maxLength = 12; input.placeholder = "XXXX-XXXX";
    input.setAttribute("autocomplete", "off"); input.setAttribute("autocapitalize", "characters"); input.setAttribute("spellcheck", "false");
    input.setAttribute("aria-label", T("Code from a friend"));
    var paste = el("button", "guide-code-paste", "Paste");
    paste.type = "button";
    row.appendChild(input); row.appendChild(paste);
    box.appendChild(row);
    var msg = el("p", "guide-code-msg");
    msg.setAttribute("role", "status");
    box.appendChild(msg);
    var busy = false;
    function go(text) {
      var code = readPairCode(text);
      if (busy || code.length !== 8) return;
      busy = true; msg.textContent = T("Checking…");
      refApply(code).then(function (a) {
        busy = false;
        if (a.ok) { box.textContent = ""; box.appendChild(refGuideChip(code)); return; }
        msg.textContent = T(a.say);
      });
    }
    input.addEventListener("input", function () { msg.textContent = ""; if (readPairCode(input.value).length === 8) go(input.value); });
    input.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); go(input.value); } });
    paste.addEventListener("click", function () {
      var cb = navigator.clipboard;
      if (!cb || !cb.readText) { input.focus(); msg.textContent = T("Paste or type the code here."); return; }
      cb.readText().then(function (t) {
        // the whole message may be on the clipboard: the code is the part after #ref=,
        // or written XXXX-XXXX, or the clipboard holds the 8 letters and digits alone
        t = String(t || "");
        var m = /#ref=([A-Za-z0-9-]{8,12})/.exec(t) || /\b([A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4})\b/.exec(t) || /^\s*([A-HJ-NP-Z2-9]{8})\s*$/i.exec(t);
        if (!m) { input.focus(); msg.textContent = T("No code on the clipboard. Type it here instead."); return; }
        input.value = showInviteCode(readPairCode(m[1]));
        go(input.value);
      }, function () { input.focus(); msg.textContent = T("Paste or type the code here."); });
    });
    slot.appendChild(box);
    if (refOffered) { input.value = refOffered; go(refOffered); }
  }
  function refGuideChip(code) { return el("p", "guide-code-ok", TF("✓ Code {c}", { c: showInviteCode(code) })); }
  function refGuideSlots() { [].forEach.call(document.querySelectorAll(".guide-code-slot"), refGuideFill); }

  // ── a friend's first month, free (1.9) ──
  // A friend who entered a code and has not subscribed starts with the free
  // month: the plans screen says so, and "Start my free month" takes one of
  // Apple's offer codes for new subscribers from the server and opens
  // Apple's redeem page with it filled in. Which plans can: what the server
  // last said (a code kept for them, or one in the pool). The iPhone then
  // asks Apple whether this person is new to Do. (only they can have it).
  function refFreePlans() {
    var st = refState(), fr = refSeen.friend;
    if (!st.used || st.sent || !fr || fr.converted || !fr.free) return "";
    return ["monthly", "yearly"].filter(function (p) { return fr.free[p] === true; }).join(",");
  }
  // The friend's answer, fresh, for the plans screen that is about to open;
  // never waits more than 2 seconds.
  function refFriendFresh() {
    var st = refState();
    if (!st.used || st.sent || !st.t || refSeen.missing) return Promise.resolve();
    var ask = sha256Hex(st.t).then(function (h) { return memberRpc("referral_friend", { t: h }); })
      .then(function (r) { refSeen.friend = r && r.found ? r : null; }, function () {});
    return Promise.race([ask, new Promise(function (ok) { setTimeout(ok, 2000); })]);
  }
  function refStartFree(plan) {
    var st = refState(), shop = plug("StoreBridge");
    var say = function (ok) { try { if (shop && shop.freeResult) shop.freeResult({ ok: ok }); } catch (e) {} };
    if (!st.used || st.sent || !st.t) { say(false); return; }
    sha256Hex(st.t).then(function (h) {
      return memberRpc("referral_start", { t: h, p: plan === "yearly" ? "yearly" : "monthly" });
    }).then(function (r) {
      var url = r && r.ok ? refRedeem(r.code, r.redeem) : "";
      if (!url) {
        if (r && r.reason === "none_left" && refSeen.friend && refSeen.friend.free) refSeen.friend.free[plan] = false;
        say(false);
        return;
      }
      say(true);
      openExternal(url);
    }).catch(function () { say(false); });
  }

  // A friend who entered a code has just subscribed: pass Apple's signed
  // purchase to the server, which checks the signature itself.
  function refSend(jws) {
    var st = refState();
    if (!st.used || st.sent || !st.t || !jws) return Promise.resolve(false);
    return sha256Hex(st.t).then(function (h) {
      return fetch(REF_FN, {
        method: "POST", cache: "no-store",
        headers: { apikey: CLOUD_KEY, Authorization: "Bearer " + CLOUD_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ jws: jws, t: h })
      });
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (r) {
        // counted, or already counted: either way it is done. A refusal
        // (refunded, a free start, shared) will not change on a retry.
        if (res.ok || res.status === 422) {
          refSave({ sent: true });
          refSeen.at = 0;
          refreshReferral(true);
          if (res.ok) flashStatus(r && r.free ? "Your free month has started. Enjoy Do." : "Your free month is on its way — see Give & get.");
          return true;
        }
        return false;
      });
    }).catch(function () { return false; });
  }
  var refRetrying = false;
  function refRetrySend() {
    var st = refState(), shop = plug("StoreBridge");
    if (!shop || !shop.receipt || refRetrying || !st.used || st.sent) return;
    if (refMember().state !== "subscribed") return;
    refRetrying = true;
    shop.receipt().then(function (r) { return r && r.jws ? refSend(r.jws) : false; })
      .then(function () { refRetrying = false; }, function () { refRetrying = false; });
  }

  // ── news about the code, on this iPhone (1.7) ──
  // The phone's push address goes to the server with the code's key, so the
  // server can say "A friend just joined with your code" and "Your free
  // month is ready" (the referral-push function). It is the address shared
  // lists use, through the same bridge. iOS's question about notifications
  // is never put at launch: the address is taken quietly where they are
  // already allowed, and asked for only when the person sends their code,
  // the moment friends joining becomes news to them. The switch on the
  // page takes the address back off the server.
  var refPushBusy = false, refPushTried = false;
  function refPushSync(ask) {
    var bridge = NATIVE ? plug("PushBridge") : null, st = refState(), loc = refLocal();
    if (!bridge || !bridge.register || !st.k || refPushBusy || refSeen.missing) return Promise.resolve();
    if (!ask && refPushTried && loc.pushOff !== true) return Promise.resolve();
    refPushBusy = true; refPushTried = true;
    var done = function () { refPushBusy = false; };
    if (loc.pushOff === true) {
      if (!loc.pushToken) { done(); return Promise.resolve(); }
      return sha256Hex(st.k).then(function (h) {
        return memberRpc("referral_push_set", { k: h, token: loc.pushToken, sandbox: !!loc.pushSandbox, keep: false });
      }).then(function (r) { if (r && r.ok) refLocalSave({ pushToken: "", pushKid: "" }); }).then(done, done);
    }
    return Promise.resolve(bridge.register({ ask: !!ask })).then(function (r) {
      if (!r || !r.token) return;
      if (r.token === loc.pushToken && loc.pushKid === (st.id || "")) return;    // already with the server, for this code
      return sha256Hex(st.k).then(function (h) {
        return memberRpc("referral_push_set", { k: h, token: r.token, sandbox: !!r.sandbox, keep: true });
      }).then(function (res) {
        if (res && res.ok) refLocalSave({ pushToken: r.token, pushSandbox: !!r.sandbox, pushKid: st.id || "" });
      });
    }).then(done, done);
  }

  (function () {
    function on(id, fn) { var e = document.getElementById(id); if (e) e.addEventListener("click", fn); }
    on("ref-use-btn", useReferral);
    on("ref-share-btn", function () { shareReferral(1); });
    on("gift-btn", openGive);
    on("ref-friend-plans", function () { showPlans("personal", "refer"); });
    on("ref-forget-btn", function () {
      var st = refState(), btn = this;
      if (!st.k) return;
      if (btn.getAttribute("data-sure") !== "1") {
        btn.setAttribute("data-sure", "1");
        btn.textContent = "Tap again to stop using it";
        setTimeout(function () { btn.removeAttribute("data-sure"); btn.textContent = "Stop using my referral code"; }, 4000);
        return;
      }
      btn.removeAttribute("data-sure"); btn.textContent = "Stop using my referral code";
      btn.disabled = true;
      sha256Hex(st.k).then(function (h) { return memberRpc("referral_forget", { k: h }); }).then(function () {
        btn.disabled = false;
        var m = loadMember();
        // noted as gone, so a device that still holds it does not hand it back through sync
        if (m.ref) { noteGone(m, m.ref.id); delete m.ref.k; delete m.ref.at; delete m.ref.id; }
        saveMember(m);
        if (vaultActive()) scheduleSyncPush();
        refSeen.mine = null; refSeen.at = 0;
        // the push addresses went with the code on the server
        refLocalSave({ code: "", joined: 0, week: 0, counted: 0, waiting: 0, friends: [], kid: "", pushToken: "", pushKid: "" });
        memberSay("ref-forget-msg", "Your referral code was deleted from the server.");
        document.getElementById("ref-how").open = false;
        drawReferral();
        if (typeof renderToday === "function") renderToday();
      }).catch(function () {
        btn.disabled = false;
        memberSay("ref-forget-msg", "Could not reach the server. Nothing was changed.");
      });
    });
    on("sync-btn", function () { refreshReferral(true); });
    var psw = document.getElementById("ref-push-switch");
    if (psw) psw.addEventListener("change", function () {
      refLocalSave({ pushOff: !psw.checked });
      refPushSync(psw.checked);
    });
    var input = document.getElementById("ref-input");
    if (input) input.addEventListener("keydown", function (e) { if (e.key === "Enter") useReferral(); });
    var shop = plug("StoreBridge");
    if (shop && shop.addListener) {
      shop.addListener("purchase", function (p) { if (p && p.jws) refSend(p.jws); });
      // 1.9: "Start my free month" on the plans screen
      shop.addListener("freeMonth", function (p) { refStartFree(p && p.plan); });
      // "Have a referral code?" on the plans screen: back here, at the box
      shop.addListener("askReferral", function () {
        openMemberBox("referral-box");
        setTimeout(function () {
          var b = document.getElementById("ref-enter");
          if (b && b.scrollIntoView) b.scrollIntoView({ block: "center" });
          var i = document.getElementById("ref-input");
          if (i) i.focus();
        }, 420);
      });
    }
    // a push about the code: tapped, it opens Give & get; arriving with the
    // app on screen, the page (and the gift's number) catch up at once
    var push = NATIVE ? plug("PushBridge") : null;
    if (push && push.addListener) {
      push.addListener("open", function (ev) {
        if (!ev || !ev.r) return;
        whenClear(function () { openGive(); refreshReferral(true); });
      });
      push.addListener("arrived", function (ev) { if (ev && ev.r) refreshReferral(true); });
    }
    // live while the page is open
    setInterval(function () { if (referOpen() && !document.hidden) refreshReferral(true); }, 60000);
    // back in front: the count may have moved while the app was away
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden && refState().k && plug("StoreBridge")) refreshReferral(false);
    });

    // #ref=CODE, from a friend's message. In the app the code is offered:
    // on the first open in the guide's box, otherwise on the Give & get
    // page. On the web, where there is nothing to subscribe to, it says
    // what the friend gave and where to take it.
    function offer(raw) {
      var code = showInviteCode(readPairCode(raw));
      if (readPairCode(code).length !== 8) return;
      if (plug("StoreBridge")) {
        if (refState().used) { openGive(); return; }
        if (document.body.classList.contains("guide-open")) {
          refOffered = code;
          var slot = document.querySelector(".guide-code-slot");
          var box = slot && slot.querySelector(".guide-code-input");
          if (box && !box.value) { box.value = code; box.dispatchEvent(new Event("input")); }
          return;
        }
        // opened from a friend's link: the code is used straight away, nothing
        // to type or press (Ahmed, 13 Dec 2026); the page says how it went
        openGive();
        if (input) {
          input.value = code;
          setTimeout(function () {
            var b = document.getElementById("ref-enter");
            if (b && b.scrollIntoView) b.scrollIntoView({ block: "center" });
            useReferral();
          }, 450);
        }
        return;
      }
      webBanner(code);
    }
    function webBanner(code) {
      var b = el("div", "ref-banner");
      b.setAttribute("role", "status");
      var p = el("p", null, T("A friend gave you a free month of Do."));
      var c = el("p", "ref-banner-code");
      c.textContent = TF("Code {c}", { c: code });
      var tip = el("p", "ref-banner-tip", "Get Do. for iPhone, and paste the code when it asks.");
      var get = el("a", "modal-btn primary ref-banner-get", "Copy the code and get Do.");
      get.href = "https://apps.apple.com/app/apple-store/id6834582863?pt=117134584&ct=referral&mt=8";
      get.target = "_blank"; get.rel = "noopener noreferrer";
      get.addEventListener("click", function () {
        // the whole link, so the app finds it on its first open (StoreBridge.pastedReferral)
        try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(WEB_URL + "#ref=" + readPairCode(code)).catch(function () {}); } catch (e) {}
      });
      var x = el("button", "ref-banner-x", "×");
      x.setAttribute("aria-label", "Close");
      x.addEventListener("click", function () { b.remove(); });
      b.appendChild(p); b.appendChild(c); b.appendChild(tip); b.appendChild(get); b.appendChild(x);
      document.body.appendChild(b);
    }
    function fromHash() {
      var mt = /^#ref=([A-Za-z0-9-]{8,12})$/.exec(location.hash || "");
      if (!mt) return;
      try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
      offer(mt[1]);
    }
    // the same link, opening the installed app (a shared-list invitation has its own handler)
    onAppLink(function (url) {
      url = String(url || "");
      if (/[#&]join[=#]/.test(url)) return;
      var mt = /#ref=([A-Za-z0-9-]{8,12})$/.exec(url);
      if (mt) setTimeout(function () { offer(mt[1]); }, 650);
    });
    secrets.whenReady(function () {
      refFromKept();
      drawReferral();
      refGuideSlots();
      if (refState().used && !refState().sent) refreshReferral(true);
      // with a code already made: the count, and the push address where allowed,
      // a moment after the start and never while anything is being drawn
      else if (refState().k && plug("StoreBridge")) setTimeout(function () { refreshReferral(false); }, 4000);
      setTimeout(fromHash, 650);
      setTimeout(fromClipboard, 1200);
    });
    // The very first open after installing from a friend's link: the web
    // page left the link on the clipboard, and the code is used without
    // anything to type (Ahmed, 13 Dec 2026). Once only, and only for
    // somebody new who has not used a code.
    function fromClipboard() {
      var shop = plug("StoreBridge");
      if (!FIRST_VISIT || !shop || !shop.pastedReferral || refState().used || refSeen.missing) return;
      try { if (localStorage.getItem("dia_todo_ref_clip_v1")) return; localStorage.setItem("dia_todo_ref_clip_v1", "1"); } catch (e) { return; }
      shop.pastedReferral().then(function (r) {
        var code = readPairCode(r && r.code || "");
        if (code.length !== 8 || refState().used) return;
        refApply(code).then(function (a) {
          if (a.ok) flashStatus(T("Your friend's code is in: your first month is free when you subscribe."));
        });
      }).catch(function () {});
    }
  })();
