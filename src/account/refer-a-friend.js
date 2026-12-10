  // ── Refer a friend (1.1) ─────────────────────────────────
  // See REFERRALS-PLAN.md. This side only shows and asks: the server makes
  // the code, and a referral counts only when the server function has
  // checked Apple's signature on the friend's purchase. Every reward is an
  // Apple offer code, redeemed in the App Store.
  //
  // Kept with the seat (in the Keychain on a phone, and in the scrambled
  // synced copy): k, the key behind your code, so every device shows the
  // same code; t, the token behind a friend's code you entered; used, that
  // code; sent, whether your purchase has been passed on for it.
  var refSeen = { at: 0, mine: null, friend: null, missing: false };
  var REF_FN = CLOUD_URL + "/functions/v1/referral-convert";

  function refState() { var m = loadMember(); return m.ref || {}; }
  function refSave(patch) {
    var m = loadMember();
    m.ref = Object.assign({}, m.ref || {}, patch);
    saveMember(m);
    if (vaultActive()) scheduleSyncPush();
    return m.ref;
  }
  // membership is set further down the file, after this first runs
  function refMember() { return (typeof membership !== "undefined" && membership) || {}; }
  function refPlan() { return refMember().plan === "yearly" ? "yearly" : "monthly"; }
  function refOn() { return !!plug("StoreBridge") && !refSeen.missing; }

  function refRedeem(code, redeem) {
    return (code && redeem) ? appleRedeemLink(redeem + code) : "";
  }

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
    b.addEventListener("click", function () { openExternal(url); });
    row.appendChild(b);
    return row;
  }

  function refDay(ms) {
    var d = new Date(ms);
    if (LANG_LOCALE) return d.toLocaleDateString(LANG_LOCALE, { day: "numeric", month: "long" });
    return d.getDate() + " " + ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][d.getMonth()];
  }

  function drawReferral() {
    var box = document.getElementById("referral-box");
    if (!box) return;
    box.style.display = refOn() ? "" : "none";
    if (!refOn()) return;
    var st = refState(), mine = refSeen.mine, fr = refSeen.friend;
    document.getElementById("ref-code").textContent = mine && mine.code ? showInviteCode(mine.code) : "…";
    document.getElementById("ref-share-btn").disabled = !(mine && mine.code);
    var tally = "";
    if (mine && mine.ok) {
      var n = +mine.counted || 0, wait = mine.waiting || [];
      if (!n && !wait.length) tally = "No friends have subscribed with your code yet.";
      else {
        if (n) tally = n + (n === 1 ? " friend has" : " friends have") + " subscribed with your code. " +
          (10 - (n % 10)) + " more to a free year.";
        if (wait.length) tally += (tally ? " " : "") + wait.length + (wait.length === 1 ? " friend is" : " friends are") +
          " in their first 14 days. Your month arrives on " + refDay(wait[0]) + ".";
      }
    } else if (refSeen.at) tally = "Could not reach the server. Your code appears when it can.";
    memberSay("ref-tally", tally);
    var rw = document.getElementById("ref-rewards");
    rw.textContent = "";
    ((mine && mine.rewards) || []).forEach(function (r) { rw.appendChild(refRewardRow(r, mine.redeem, "referrer")); });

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
      if (fr && fr.converted) {
        fline.textContent = "You subscribed with code " + showInviteCode(st.used) + ".";
        (fr.rewards || []).forEach(function (r) { frw.appendChild(refRewardRow(r, fr.redeem, "friend")); });
      } else if (paid && !st.sent) {
        fline.textContent = "Passing your subscription on for code " + showInviteCode(st.used) + "…";
      } else {
        fline.textContent = "Code " + showInviteCode(st.used) + " is ready. Subscribe and your free month appears here straight after.";
        plansBtn.style.display = paid ? "none" : "";
      }
    } else fbox.style.display = "none";
    // entering a code is for before subscribing
    document.getElementById("ref-enter").style.display = (paid || (st.used && st.sent)) ? "none" : "";
  }

  function refreshReferral(force) {
    if (!plug("StoreBridge")) return;
    if (!force && Date.now() - refSeen.at < 60000) { drawReferral(); return; }
    refSeen.at = Date.now();
    var st = refState();
    if (!st.k) st = refSave({ k: randomHex(), at: Date.now(), id: "ref" + randomHex().slice(0, 13) });
    sha256Hex(st.k).then(function (h) { return memberRpc("referral_mine", { k: h, p: refPlan() }); }).then(function (r) {
      refSeen.missing = false;
      refSeen.mine = r && r.ok ? r : null;
      drawReferral();
      if (typeof renderToday === "function") renderToday();
    }).catch(function (err) {
      if (err && err.missing) refSeen.missing = true;   // not switched on on the server yet
      drawReferral();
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

  function useReferral() {
    var box = document.getElementById("ref-input"), btn = document.getElementById("ref-use-btn");
    var code = readPairCode(box.value);
    if (code.length !== 8) { memberSay("ref-msg", "A referral code is 8 letters and numbers."); return; }
    if (refSeen.mine && refSeen.mine.code === code) { memberSay("ref-msg", "That is your own code. Share it with a friend instead."); return; }
    var st = refState();
    if (!st.t) st = refSave({ t: randomHex() });
    btn.disabled = true;
    memberSay("ref-msg", "Checking…");
    Promise.all([sha256Hex(st.t), st.k ? sha256Hex(st.k) : Promise.resolve(null)]).then(function (h) {
      return memberRpc("referral_use", { c: code, t: h[0], k: h[1] });
    }).then(function (r) {
      btn.disabled = false;
      if (r && r.ok) {
        refSave({ used: code, sent: false });
        box.value = "";
        memberSay("ref-msg", "Code accepted. Subscribe and your free month appears straight after.");
        drawReferral();
        return;
      }
      var why = r && r.reason;
      memberSay("ref-msg", why === "own" ? "That is your own code. Share it with a friend instead."
        : why === "done" ? "Your subscription has already been counted for a code."
        : "That code was not found. Check it and try again.");
    }).catch(function (err) {
      btn.disabled = false;
      memberSay("ref-msg", err && err.missing ? "Referrals are not switched on yet." : "Could not reach the server. Check the connection and try again.");
    });
  }

  function shareReferral() {
    var mine = refSeen.mine;
    if (!mine || !mine.code) return;
    var code = showInviteCode(mine.code);
    var link = WEB_URL + "#ref=" + code;
    var text = "I use Do. for my to-dos and calendar. Use my code " + code + " when you subscribe and we both get a free month.";
    if (navigator.share) {
      navigator.share({ title: "Do.", text: text, url: link }).catch(function () {});
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text + "\n" + link).then(function () { flashStatus("Referral code copied."); },
        function () { flashStatus("Copy the code shown above."); });
    } else flashStatus("Copy the code shown above.");
  }

  // 1.6: once, a card on Today about the code. Most people with a code
  // never open the Menu page where it lives. It shows on one day only, not
  // on the first launch, and goes for good when any of its buttons is tapped.
  var REF_CARD_KEY = "dia_todo_refcard_v1";
  function refCardDay(ms) { var d = new Date(ms); return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate(); }
  function refCardDone() { try { localStorage.setItem(REF_CARD_KEY, "done"); } catch (e) {} }
  function referralCard(now) {
    if (!refOn() || FIRST_VISIT) return null;
    var seen = "";
    try { seen = localStorage.getItem(REF_CARD_KEY) || ""; } catch (e) { return null; }
    if (seen === "done" || (seen && seen !== refCardDay(now))) return null;
    var mine = refSeen.mine;
    // Only once the code is known (it is fetched when the Menu opens). Drawing
    // Today never asks the server itself: doing so made a referral key and a
    // sync push mid-render, and on a phone in a shared list that chain kept the
    // list's newest changes from being taken in (t_team, 10 Dec).
    if (!mine || !mine.code) return null;
    if (!seen) { try { localStorage.setItem(REF_CARD_KEY, refCardDay(now)); } catch (e) {} }
    var card = el("section", "today-refer");
    card.id = "today-refer";
    card.setAttribute("aria-labelledby", "today-refer-h");
    var h = el("h3", "today-refer-title", "Give a friend a free month");
    h.id = "today-refer-h";
    card.appendChild(h);
    card.appendChild(el("p", "today-refer-body", "Share your code. When a friend subscribes with it, you both get a month of Do. free."));
    var row = el("div", "today-refer-row");
    var share = el("button", "today-refer-share", "Share my code");
    share.type = "button";
    share.addEventListener("click", function () { refCardDone(); shareReferral(); renderToday(); });
    var later = el("button", "today-refer-later", "Not now");
    later.type = "button";
    later.addEventListener("click", function () { refCardDone(); renderToday(); });
    row.appendChild(share); row.appendChild(later);
    card.appendChild(row);
    var x = el("button", "today-refer-x", "\u00d7");
    x.type = "button";
    x.setAttribute("aria-label", "Close");
    x.addEventListener("click", function () { refCardDone(); renderToday(); });
    card.appendChild(x);
    return card;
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
          if (res.ok) flashStatus("Your free month is on its way — see Sync.");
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

  (function () {
    function on(id, fn) { var e = document.getElementById(id); if (e) e.addEventListener("click", fn); }
    on("ref-use-btn", useReferral);
    on("ref-share-btn", shareReferral);
    on("ref-friend-plans", function () { showPlans(); });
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
        memberSay("ref-forget-msg", "Your referral code was deleted from the server.");
        document.getElementById("ref-how").open = false;
        drawReferral();
      }).catch(function () {
        btn.disabled = false;
        memberSay("ref-forget-msg", "Could not reach the server. Nothing was changed.");
      });
    });
    on("sync-btn", function () { refreshReferral(true); });
    var input = document.getElementById("ref-input");
    if (input) input.addEventListener("keydown", function (e) { if (e.key === "Enter") useReferral(); });
    var shop = plug("StoreBridge");
    if (shop && shop.addListener) {
      shop.addListener("purchase", function (p) { if (p && p.jws) refSend(p.jws); });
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
    // #ref=CODE, from a friend's message. In the app the code is filled in;
    // on the web, where there is nothing to subscribe to, it says where to
    // take it.
    function fromLink() {
      var mt = /^#ref=([A-Za-z0-9-]{8,12})$/.exec(location.hash || "");
      if (!mt) return;
      try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
      var code = showInviteCode(readPairCode(mt[1]));
      if (plug("StoreBridge")) {
        openMemberBox("referral-box");
        if (input && !refState().used) input.value = code;
        return;
      }
      var b = el("div", "ref-banner");
      b.setAttribute("role", "status");
      b.innerHTML = "A friend shared Do. with you. On iPhone, enter <b></b> in the Menu before you subscribe and you both get a free month.";
      b.querySelector("b").textContent = code;
      var x = el("button", null, "×");
      x.setAttribute("aria-label", "Close");
      x.addEventListener("click", function () { b.remove(); });
      b.appendChild(x);
      document.body.appendChild(b);
    }
    secrets.whenReady(function () {
      drawReferral();
      if (refState().used && !refState().sent) refreshReferral(true);
      setTimeout(fromLink, 650);
    });
  })();

