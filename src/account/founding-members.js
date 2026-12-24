  // ── Founding members ─────────────────────────────────────
  // The first 100 people hold a founding seat. A seat is a number and a
  // code to give to friends; an invited person holds a record that they
  // were invited. Neither has a name or an email address behind it.
  //
  // What proves a seat is yours is a key made here and kept with the other
  // secrets (the Keychain on iPhone). The server is sent only its hash, so
  // nobody who reads the server can take the seat. The invitation code is
  // the public half and is meant to be passed on.
  //
  // None of this decides what the app lets you do. Free-for-life and the
  // invited discount both arrive as Apple offer codes, redeemed in the App
  // Store, because that is the only kind of code the store allows to unlock
  // anything. Until those exist this is a seat, a badge and a code.
  var MEMBER_KEY = "dia_todo_member_v1";
  var memberSeen = { ok: false, seats: null, at: 0 };

  function loadMember() {
    try {
      var m = JSON.parse(secrets.getItem(MEMBER_KEY) || "null");
      return (m && typeof m === "object") ? m : {};
    } catch (e) { return {}; }
  }
  function saveMember(m) { secrets.setItem(MEMBER_KEY, JSON.stringify(m)); }
  function founderSeat() { var f = loadMember().founder; return (f && f.k && +f.no > 0) ? f : null; }
  // 1.9 (Ahmed, 21 Dec 2026): a founding member always sees it: who holds
  // a seat (its number) or the founding plan. Null for everyone else.
  function founderMark() {
    var f = founderSeat();
    var life = typeof membership === "object" && membership && membership.state === "lifetime";
    return (f || life) ? { no: f ? +f.no : 0 } : null;
  }
  function founderWords(mk) { return mk.no ? TF("Founding member No. {n}", { n: mk.no }) : T("Founding member"); }
  // the badge on the bar (wide screens) and on the side (the folded Duo)
  function paintFounderMarks() {
    var seal = document.getElementById("founder-seal");
    if (!seal) return;
    var mk = founderMark();
    seal.hidden = !mk;
    if (!mk) return;
    var words = founderWords(mk);
    seal.title = words;
    seal.setAttribute("aria-label", words);
    seal.setAttribute("data-label", mk.no ? TF("No. {n}", { n: mk.no }) : T("Founding member"));
    var txt = seal.querySelector(".seal-words");
    if (!txt) {
      seal.textContent = "";
      var star = el("span", "seal-star", "\u2726");
      star.setAttribute("aria-hidden", "true");
      seal.appendChild(star);
      txt = el("span", "seal-words", "");
      seal.appendChild(txt);
      seal.appendChild(el("span", "seal-short", ""));
    }
    txt.textContent = words;
    // where the bar is tight (the open Duo) the number alone
    seal.querySelector(".seal-short").textContent = mk.no ? TF("No. {n}", { n: mk.no }) : T("Founding member");
  }
  function invitedHere() { var i = loadMember().invited; return (i && i.t) ? i : null; }

  function hexOf(bytes) {
    var out = "";
    for (var i = 0; i < bytes.length; i++) out += ("0" + bytes[i].toString(16)).slice(-2);
    return out;
  }
  function randomHex() {
    var b = new Uint8Array(32);
    crypto.getRandomValues(b);
    return hexOf(b);
  }
  function sha256Hex(text) {
    return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)).then(function (buf) {
      return hexOf(new Uint8Array(buf));
    });
  }
  function showInviteCode(code) { return String(code || "").slice(0, 4) + "-" + String(code || "").slice(4, 8); }

  function memberRpc(name, body) {
    return vaultRpc(name, body || {}).then(function (res) {
      if (res.status === 404) { var gone = new Error("not installed"); gone.missing = true; throw gone; }
      if (!res.ok) throw new Error("the server answered " + res.status);
      return res.text().then(function (t) { return t ? JSON.parse(t) : null; });
    });
  }

  // The synced copy carries the seat only when it is the scrambled kind:
  // the key in it would be readable in the older kinds of sync.
  function memberForSync() {
    var m = loadMember(), out = {};
    if (founderSeat()) out.founder = m.founder;
    if (invitedHere()) out.invited = m.invited;
    if (m.ref && m.ref.k) out.ref = { k: m.ref.k, at: m.ref.at || 0, id: m.ref.id || "" };
    if (m.gone && m.gone.length) out.gone = m.gone;
    return out;
  }
  // A seat given up, or an invitation forgotten, on one device has to stay
  // gone on the others: without a note of it, the device that still held
  // it would hand it straight back through sync.
  function noteGone(m, id) {
    if (!id) return;
    m.gone = (m.gone || []).filter(function (x) { return x !== id; }).concat(id).slice(-12);
  }
  // Returns true if this device holds something the synced copy lacks.
  function adoptMember(remoteDoc) {
    var r = (remoteDoc && remoteDoc.member) || {}, m = loadMember();
    var changed = false, ahead = false;
    var theirGone = (r.gone && r.gone.slice) ? r.gone.filter(function (x) { return typeof x === "string"; }) : [];
    var myGone = m.gone || [];
    theirGone.forEach(function (id) {
      if (myGone.indexOf(id) < 0) { noteGone(m, id); changed = true; }
      if (m.founder && m.founder.id === id) { delete m.founder; changed = true; }
      if (m.invited && m.invited.id === id) { delete m.invited; changed = true; }
      if (m.ref && m.ref.k && m.ref.id === id) { delete m.ref.k; delete m.ref.at; delete m.ref.id; changed = true; }
    });
    if (myGone.some(function (id) { return theirGone.indexOf(id) < 0; })) ahead = true;
    var isGone = function (x) { return !!(x && x.id && (m.gone || []).indexOf(x.id) >= 0); };

    var mine = (m.founder && m.founder.k && +m.founder.no > 0) ? m.founder : null;
    var theirs = (r.founder && typeof r.founder.k === "string" && +r.founder.no > 0 && !isGone(r.founder)) ? r.founder : null;
    if (theirs && (!mine || +theirs.no < +mine.no)) { m.founder = theirs; changed = true; }
    else if (mine && (!theirs || +mine.no < +theirs.no)) ahead = true;
    var myInvite = (m.invited && m.invited.t) ? m.invited : null;
    var theirInvite = (r.invited && typeof r.invited.t === "string" && !isGone(r.invited)) ? r.invited : null;
    if (theirInvite && !myInvite) { m.invited = theirInvite; changed = true; }
    else if (myInvite && !theirInvite) ahead = true;
    // one referral code for all your devices: the oldest key wins
    var myRef = (m.ref && m.ref.k) ? m.ref : null;
    var theirRef = (r.ref && typeof r.ref.k === "string" && /^[0-9a-f]{32,128}$/.test(r.ref.k) && !isGone(r.ref)) ? r.ref : null;
    if (theirRef && (!myRef || (+theirRef.at || 0) < (+myRef.at || 0)) && (!myRef || theirRef.k !== myRef.k)) {
      m.ref = Object.assign({}, m.ref || {}, { k: theirRef.k, at: +theirRef.at || 0, id: typeof theirRef.id === "string" ? theirRef.id : "" });
      changed = true;
      if (typeof refSeen !== "undefined") refSeen.at = 0;
    } else if (myRef && (!theirRef || ((+myRef.at || 0) < (+theirRef.at || 0)))) ahead = true;
    if (changed) { saveMember(m); refreshMemberBox(); }
    return ahead;
  }

  function memberSay(id, text) { var e = document.getElementById(id); if (e) e.textContent = text || ""; }
  function appleRedeemLink(url) {
    return (typeof url === "string" && url.indexOf("https://apps.apple.com/redeem") === 0) ? url : "";
  }

  function refreshMemberBox() {
    var box = document.getElementById("member-box");
    if (!box) return;
    var f = founderSeat(), inv = invitedHere();
    paintFounderMarks();
    // 1.6: only for the founding members themselves (Ahmed, 10 Dec). Everyone
    // else has no Founding members page and no Menu row; the seats are closed.
    box.style.display = f ? "" : "none";
    document.getElementById("founder-none").style.display = f ? "none" : "";
    document.getElementById("founder-on").style.display = f ? "" : "none";
    document.getElementById("invite-none").style.display = (f || inv) ? "none" : "";
    document.getElementById("invite-on").style.display = (!f && inv) ? "" : "none";

    var st = memberSeen.seats;
    if (!f) {
      var full = st && +st.taken >= +st.seats, closed = st && st.open === false;
      document.getElementById("founder-claim-btn").style.display = (full || closed) ? "none" : "";
      document.getElementById("invite-or").style.display = (full || closed) ? "none" : "";
      memberSay("founder-count", !st ? "" :
        full ? "All " + (+st.seats).toLocaleString() + " founding seats are taken." :
        closed ? "Founding seats open the day Do. arrives on the App Store." :
        (+st.taken).toLocaleString() + " of " + (+st.seats).toLocaleString() + " seats taken.");
    } else {
      memberSay("founder-no", String(f.no));
      if (st && +st.seats > 0) memberSay("founder-of", (+st.seats).toLocaleString());
      memberSay("founder-invite", showInviteCode(f.invite));
      var n = +f.uses || 0;
      memberSay("founder-uses", n === 0 ? "Nobody has used your invitation yet."
        : n === 1 ? "1 person has joined with your invitation."
        : n + " people have joined with your invitation.");
      var gift = appleRedeemLink(f.gift);
      var owned = membership && membership.state === "lifetime";
      document.getElementById("founder-gift-btn").style.display = gift && !owned ? "" : "none";
      memberSay("founder-gift-line", owned ? "Your free-for-life code is redeemed. Do. is yours for good."
        : gift
        ? "Your App Store code is ready. It is yours alone and works once, so redeem it on your own iPhone."
        : "Free for life: when Do. reaches the App Store, your own App Store code appears here. Redeeming it makes Do. yours for good, at no charge.");
    }
    if (!f && inv) {
      var life = appleRedeemLink(inv.lifetime), month = appleRedeemLink(inv.monthly);
      document.getElementById("invite-life-btn").style.display = life ? "" : "none";
      document.getElementById("invite-month-btn").style.display = month ? "" : "none";
      memberSay("invite-line", (life || month)
        ? "Choose a plan. The discount is applied by the App Store."
        : "The discount is applied through the App Store when the plans open. It will appear here.");
    }
  }

  // Asks the server how things stand. Only when the Sync sheet is opened,
  // or for someone who already holds a seat or an invitation: a person who
  // has nothing to do with any of this is not announced to the server.
  function refreshMember(force) {
    var f = founderSeat(), inv = invitedHere();
    if (!force && !f && !inv) return;
    if (!force && Date.now() - memberSeen.at < 60000) return;
    memberSeen.at = Date.now();
    memberRpc("founder_seats").then(function (st) {
      memberSeen.ok = true;
      memberSeen.seats = st;
      refreshMemberBox();
    }).catch(function (err) {
      if (err && err.missing) memberSeen.ok = false;
      refreshMemberBox();
    });
    if (f) {
      sha256Hex(f.k).then(function (h) { return memberRpc("founder_status", { k: h }); }).then(function (r) {
        var m = loadMember();
        if (!m.founder || m.founder.k !== f.k) return;
        if (r && r.found) {
          m.founder.no = r.no; m.founder.invite = r.invite; m.founder.uses = r.uses;
          m.founder.gift = appleRedeemLink(r.gift) || "";
        } else if (r && r.found === false) {
          noteGone(m, m.founder.id);   // the seat was given back
          delete m.founder;
        }
        saveMember(m);
        refreshMemberBox();
      }).catch(function () { /* the badge is still true offline */ });
    } else if (inv) {
      sha256Hex(inv.t).then(function (h) { return memberRpc("invite_status", { t: h }); }).then(function (r) {
        var m = loadMember();
        if (!m.invited || m.invited.t !== inv.t || !r || !r.found) return;
        m.invited.lifetime = appleRedeemLink(r.yearly || r.lifetime) || "";
        m.invited.monthly = appleRedeemLink(r.monthly) || "";
        saveMember(m);
        refreshMemberBox();
      }).catch(function () {});
    }
  }

  function claimFounderSeat() {
    var btn = document.getElementById("founder-claim-btn");
    var m = loadMember();
    // The key is kept before it is sent, so asking twice gives the same seat.
    if (!m.founder || !m.founder.k) { m.founder = { k: randomHex() }; saveMember(m); }
    var key = m.founder.k;
    btn.disabled = true;
    memberSay("founder-msg", "Taking a seat…");
    var seatId = "";
    sha256Hex(key).then(function (h) { seatId = h.slice(0, 16); return memberRpc("founder_claim", { k: h }); }).then(function (r) {
      btn.disabled = false;
      if (r && r.ok) {
        var now = loadMember();
        now.founder = { k: key, id: seatId, no: r.no, invite: r.invite, uses: r.uses || 0, at: Date.now() };
        saveMember(now);
        memberSay("founder-msg", "");
        if (memberSeen.seats) memberSeen.seats.taken = Math.max(+memberSeen.seats.taken || 0, +r.no);
        refreshMemberBox();
        if (vaultActive()) scheduleSyncPush();
        flashStatus("You are founding member No. " + r.no + ".");
        return;
      }
      var why = r && r.reason;
      memberSay("founder-msg", why === "full" ? "All the founding seats are taken."
        : why === "closed" ? "Founding seats open the day Do. arrives on the App Store."
        : why === "busy" ? "Seats are going quickly. Try again in a few minutes."
        : "That did not work. Try again.");
      if (why === "full" && memberSeen.seats) { memberSeen.seats.taken = memberSeen.seats.seats; refreshMemberBox(); }
    }).catch(function () {
      btn.disabled = false;
      memberSay("founder-msg", "Could not reach the server. Check the connection and try again.");
    });
  }

  function useInvitation() {
    var box = document.getElementById("invite-input"), btn = document.getElementById("invite-btn");
    var code = readPairCode(box.value);
    if (code.length !== 8) { memberSay("invite-msg", "An invitation code is 8 letters and numbers."); return; }
    var m = loadMember();
    if (!m.invitePending) { m.invitePending = randomHex(); saveMember(m); }
    var token = m.invitePending;
    btn.disabled = true;
    memberSay("invite-msg", "Checking…");
    var inviteId = "";
    sha256Hex(token).then(function (h) { inviteId = h.slice(0, 16); return memberRpc("invite_use", { c: code, t: h }); }).then(function (r) {
      btn.disabled = false;
      if (r && r.ok) {
        var now = loadMember();
        now.invited = { t: token, id: inviteId, code: code, at: Date.now() };
        delete now.invitePending;
        saveMember(now);
        box.value = "";
        memberSay("invite-msg", "");
        refreshMemberBox();
        refreshMember(true);
        if (vaultActive()) scheduleSyncPush();
        flashStatus("Invitation accepted.");
        return;
      }
      memberSay("invite-msg", (r && r.reason) === "busy"
        ? "A lot of invitations are being used. Try again in a few minutes."
        : "That is not a founding member's invitation. Check the code and try again.");
    }).catch(function () {
      btn.disabled = false;
      memberSay("invite-msg", "Could not reach the server. Check the connection and try again.");
    });
  }

  function leaveFounderSeat() {
    var f = founderSeat();
    if (!f) return;
    if (!confirm("Give up founding seat No. " + f.no + "? This cannot be undone.")) return;
    memberSay("founder-leave-msg", "Removing\u2026");
    sha256Hex(f.k).then(function (h) { return memberRpc("founder_leave", { k: h }); }).then(function () {
      var m = loadMember();
      noteGone(m, m.founder && m.founder.id);
      delete m.founder;
      saveMember(m);
      memberSay("founder-leave-msg", "");
      refreshMemberBox();
      refreshMember(true);
      if (vaultActive()) scheduleSyncPush();
      flashStatus("Your founding seat was given up.");
    }).catch(function () {
      memberSay("founder-leave-msg", "Could not reach the server. Nothing was changed.");
    });
  }

  function forgetInvitation() {
    var inv = invitedHere();
    if (!inv) return;
    sha256Hex(inv.t).then(function (h) { return memberRpc("invite_forget", { t: h }); }).then(function () {
      var m = loadMember();
      noteGone(m, m.invited && m.invited.id);
      delete m.invited;
      saveMember(m);
      refreshMemberBox();
      if (vaultActive()) scheduleSyncPush();
      flashStatus("The invitation was forgotten.");
    }).catch(function () { flashStatus("Could not reach the server. Nothing was changed."); });
  }

  function shareInvitation() {
    var f = founderSeat();
    if (!f) return;
    var code = showInviteCode(f.invite);
    var link = WEB_URL + "#invite=" + code;
    var text = "I am a founding member of Do., the to-do list for iPhone. My invitation code: " + code;
    if (navigator.share) {
      navigator.share({ title: "Do.", text: text, url: link }).catch(function () { /* closed without sharing */ });
      return;
    }
    var all = text + "\n" + link;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(all).then(function () { flashStatus("Invitation copied."); },
        function () { flashStatus("Copy the code shown above."); });
    } else flashStatus("Copy the code shown above.");
  }

  // which: the id of the section to bring into view; the founding seats unless told otherwise.
  function openMemberBox(which) {
    var modal = document.getElementById("sync-modal");
    if (!modal.classList.contains("show")) document.getElementById("sync-btn").click();
    menuGo(which === "referral-box" ? "refer" : "founders");
    refreshMember(true);
    setTimeout(function () {
      var box = document.getElementById(which || "member-box");
      if (box && box.offsetParent === null) box = document.getElementById("member-box");
      if (box && box.scrollIntoView) box.scrollIntoView({ block: "start" });
    }, 350);
  }

  (function () {
    function on(id, fn) { var e = document.getElementById(id); if (e) e.addEventListener("click", fn); }
    on("founder-claim-btn", claimFounderSeat);
    on("founder-share-btn", shareInvitation);
    on("invite-btn", useInvitation);
    on("founder-seal", function () { openMemberBox(); });
    setTimeout(paintFounderMarks, 0);
    on("founder-leave-btn", leaveFounderSeat);
    on("invite-forget-btn", forgetInvitation);
    on("sync-btn", function () { refreshMember(true); });
    on("founder-gift-btn", function () { var f = founderSeat(), u = f && appleRedeemLink(f.gift); if (u) openExternal(u); });
    on("invite-life-btn", function () { var i = invitedHere(), u = i && appleRedeemLink(i.lifetime); if (u) openExternal(u); });
    on("invite-month-btn", function () { var i = invitedHere(), u = i && appleRedeemLink(i.monthly); if (u) openExternal(u); });
    var input = document.getElementById("invite-input");
    if (input) input.addEventListener("keydown", function (e) { if (e.key === "Enter") useInvitation(); });

    // A link someone was sent: #invite=CODE opens the sheet with the code
    // filled in, #founder opens it at the seats. The fragment is then
    // removed so a refresh does not do it again.
    function fromLink() {
      var frag = location.hash || "";
      var mt = /^#invite=([A-Za-z0-9-]{8,12})$/.exec(frag);
      if (!mt && frag !== "#founder") return;
      try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
      if (!founderSeat()) return;   // 1.6: the page is for founding members only
      openMemberBox();
      if (mt && input && !founderSeat() && !invitedHere()) input.value = mt[1].toUpperCase();
    }
    secrets.whenReady(function () {
      refreshMemberBox();
      refreshMember(false);
      setTimeout(fromLink, 600);
    });
  })();


