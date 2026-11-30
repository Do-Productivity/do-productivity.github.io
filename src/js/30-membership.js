  // ── Membership ───────────────────────────────────────────
  // This is a display, not a decision. Whether somebody has paid is worked
  // out in Swift from transactions Apple has signed; what arrives here is
  // the answer, to be drawn. Nothing below can grant anything — changing
  // `membership` in a web inspector changes what this screen says and not
  // what the app will do on its next launch, because the next launch asks
  // Swift again. There is no purchase call to make from here either: the
  // only thing the web layer can do is open the native screen.
  //
  // In a browser there is no store, so there is no membership and nothing
  // is ever held back.
  var membership = { state: "trial", entitled: true, enforced: false, trialDaysLeft: 14, trialDays: 14, storeReady: false };

  // An answer that was asked for before a newer one arrived is out of date
  // by the time it lands, and must not paint over the newer one.
  var memberSeq = 0;
  function freshOnly() {
    var asked = memberSeq;
    return function (m) { if (asked === memberSeq) applyMembership(m); };
  }

  function applyMembership(m) {
    if (!m || typeof m.state !== "string") return;
    memberSeq++;
    var was = membership;
    membership = {
      state: m.state,
      entitled: m.entitled !== false,
      enforced: m.enforced === true,
      trialDaysLeft: +m.trialDaysLeft || 0,
      trialDays: +m.trialDays || 14,
      storeReady: m.storeReady === true,
      plan: typeof m.plan === "string" ? m.plan : "",
      team: m.team === true,             // may share a list with people as its owner (1.3)
      teamUntil: +m.teamUntil || 0       // and how long that covers the lists they share
    };
    drawMembership();
    // what may be added where can have changed, and the owner's lists want their date
    if (was.entitled !== membership.entitled || was.team !== membership.team) {
      if (typeof panelReloaders !== "undefined") panelReloaders.forEach(function (r) { r(); });
    }
    if (membership.team && typeof teamSchedule === "function") teamSchedule();
    if (m.state === "lifetime" && founderSeat()) refreshMemberBox();
  }

  function drawMembership() {
    var box = document.getElementById("membership");
    if (!box) return;
    var shop = plug("StoreBridge");
    box.style.display = shop ? "" : "none";
    var note = document.getElementById("secrets-line");
    if (note) {
      var w = secrets.where();
      note.style.display = w === "browser" ? "none" : "";
      note.textContent = w === "keychain"
        ? "Sign-in details on this iPhone are kept in the Keychain, not in the app's files."
        : "The Keychain refused a write, so a sign-in detail is being kept in the app's own storage for now.";
    }
    if (!shop) return;
    var d = membership.trialDaysLeft;
    var free = "your " + membership.trialDays + " free days";
    var line = {
      lifetime: "You are a founding member. Do. is yours for good. Thank you.",
      subscribed: /^team/.test(membership.plan || "") ? "You have the team plan. Thank you." : "You are subscribed. Thank you.",
      trial: (d === 1 ? "One day" : d + " days") + " left of " + free + ". Everything works.",
      expired: membership.enforced
        ? "Y" + free.slice(1) + " have ended. Your lists are all still here; adding to them needs a plan."
        : "Y" + free.slice(1) + " have ended. Nothing is locked."
    }[membership.state] || "";
    document.getElementById("member-line").textContent = line;
    var paid = membership.state === "lifetime" || membership.state === "subscribed";
    document.getElementById("member-plans-btn").style.display = membership.state === "lifetime" ? "none" : "";
    document.getElementById("member-plans-btn").textContent = "See the plans";
    document.getElementById("member-manage-btn").style.display = membership.state === "subscribed" ? "" : "none";
    document.getElementById("member-restore-btn").style.display = paid ? "none" : "";
    if (typeof drawReferral === "function") drawReferral();
    if (paid && typeof refRetrySend === "function") refRetrySend();
  }

  function refreshMembership() {
    drawMembership();
    var shop = plug("StoreBridge");
    if (!shop) return;
    shop.status().then(freshOnly(), function () {});
  }

  // "team" opens the screen on the team plans; anything else, the personal ones.
  function showPlans(kind) {
    var shop = plug("StoreBridge");
    if (!shop) return;
    var st = (typeof refState === "function") ? refState() : {};
    var ref = st.used && !st.sent ? showInviteCode(st.used) : "";
    shop.showPlans({ ref: ref, kind: kind === "team" ? "team" : "personal" }).then(freshOnly(), function () {});
  }

  // The one question the rest of the app asks. True in a browser, true
  // during the free trial, true for anyone who has paid, and true for
  // everyone while enforcement is switched off in Swift.
  //
  // A shared list has rules of its own (1.3), so the list being added to
  // is named when there is one: the owner's plan has to cover it, and it
  // may be the one shared list somebody without a plan keeps.
  function mayAdd(listId) {
    var share = listId && typeof teamShareOfList === "function" ? teamShareOfList(listId) : null;
    if (share && !share.over) {
      var block = teamAddBlock(listId);
      if (!block) return true;
      flashStatus(block);
      if (teamLapsed(share)) { if (share.role === "owner") showPlans("team"); }
      else showPlans();
      return false;
    }
    if (membership.entitled) return true;
    flashStatus("Your " + membership.trialDays + " free days have ended — everything you wrote is still here.");
    showPlans();
    return false;
  }

  (function () {
    var shop = plug("StoreBridge");
    if (!shop) return;
    if (shop.addListener) shop.addListener("entitlement", applyMembership);
    document.getElementById("member-plans-btn").addEventListener("click", showPlans);
    document.getElementById("member-manage-btn").addEventListener("click", function () {
      shop.manage().catch(function () {});
    });
    document.getElementById("member-restore-btn").addEventListener("click", function () {
      var b = this; b.disabled = true;
      shop.restore().then(function (m) {
        b.disabled = false;
        applyMembership(m);
        flashStatus(m && (m.state === "lifetime" || m.state === "subscribed")
          ? "Purchase restored." : "No earlier purchase found for this Apple ID.");
      }, function () { b.disabled = false; });
    });
    refreshMembership();
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) refreshMembership();
    });
  })();

