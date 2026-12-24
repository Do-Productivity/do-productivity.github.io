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
  //
  // 1.5: no more fourteen free days. Without a plan Do. is free for good
  // with one list (Personal), the calendar, notes and one scheduled task;
  // a plan opens every other list and more scheduled tasks. "entitled"
  // means everything is open (a plan, a founding seat, a browser, a test
  // build); "free" is what somebody without a plan has.
  var membership = { state: "free", entitled: true, enforced: false, storeReady: false };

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
      storeReady: m.storeReady === true,
      plan: typeof m.plan === "string" ? m.plan : "",
      team: m.team === true,             // may share a list with people as its owner (1.3)
      teamUntil: +m.teamUntil || 0       // and how long that covers the lists they share
    };
    drawMembership();
    // what may be added where can have changed, and the owner's lists want their date
    if (was.entitled !== membership.entitled || was.team !== membership.team) {
      if (typeof panelReloaders !== "undefined") panelReloaders.forEach(function (r) { r(); });
      if (typeof onSyncApplied === "function") onSyncApplied();      // the widgets and the share card say which lists are open (1.7)
    }
    if (membership.team && typeof teamSchedule === "function") teamSchedule();
    if (m.state === "lifetime" && founderSeat()) refreshMemberBox();
    if (typeof paintFounderMarks === "function") paintFounderMarks();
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
    var line = {
      lifetime: "You are a founding member. Do. is yours for good. Thank you.",
      subscribed: /^team/.test(membership.plan || "") ? "You have the team plan. Thank you." : "You are subscribed. Thank you.",
      free: membership.enforced
        ? "Free plan: one list, your calendar, notes and one scheduled task. A plan adds every other list and more scheduled tasks."
        : "Free plan. In this test build nothing is locked."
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
  // from says where it was opened (list, scheduled, menu, share, refer), for the counts (1.7).
  function showPlans(kind, from) {
    var shop = plug("StoreBridge");
    if (!shop) return;
    usagePlansSeen(from || (kind === "team" ? "share" : ""));
    var st = (typeof refState === "function") ? refState() : {};
    var ref = st.used && !st.sent ? showInviteCode(st.used) : "";
    // 1.9: with a friend's code, which plans can start with a free month
    var ask = ref && kind !== "team" && typeof refFriendFresh === "function" ? refFriendFresh() : Promise.resolve();
    ask.then(function () {
      var free = ref && kind !== "team" && typeof refFreePlans === "function" ? refFreePlans() : "";
      return shop.showPlans({ ref: ref, free: free, kind: kind === "team" ? "team" : "personal" });
    }).then(freshOnly(), function () {});
  }

  // The one question the rest of the app asks, with where the new thing
  // goes: a list's id, "notes", "runs" (a scheduled task) or "+list" (a
  // new list). True in a browser, true for anyone who has paid, and true
  // for everyone while enforcement is switched off in Swift.
  //
  // A shared list has rules of its own (1.3): the owner's plan has to
  // cover it, and it may be the one shared list somebody without a plan
  // keeps.
  function mayAdd(listId) {
    var share = listId && typeof teamShareOfList === "function" ? teamShareOfList(listId) : null;
    if (share && !share.over) {
      var block = teamAddBlock(listId);
      if (!block) return true;
      flashStatus(block);
      if (teamLapsed(share)) { if (share.role === "owner") showPlans("team", "list"); }
      else showPlans("personal", "list");
      return false;
    }
    var why = freeBlock(listId);
    if (!why) return true;
    flashStatus(why);
    showPlans("personal", listId === "runs" ? "scheduled" : listId === "personal" ? "todos" : "list");
    // 1.7: the place that was asked shows why, with a way to the plans,
    // for when the plans are closed again (see planLimitCard)
    try { document.dispatchEvent(new CustomEvent("do-plan-limit", { detail: listId })); } catch (e) {}
    return false;
  }

  // 1.7: no dead ends. Wherever the free plan holds something back, the
  // reason stands next to a button that opens the plans, so nobody is told
  // "no" without being shown what would make it "yes". The button only
  // opens the native screen; nothing can be bought from here.
  function planButton(kind, from) {
    var b = el("button", "plan-adds-btn", "See what a plan adds");
    b.type = "button";
    b.addEventListener("click", function (e) { e.stopPropagation(); showPlans(kind, from || "list"); });
    return b;
  }
  // The card for a limit that has been reached: what it is, one line on
  // what is using it, and the button. Without a store (a browser) there is
  // nothing to open, and nothing is ever held back there anyway.
  function planLimitCard(title, line, kind, from) {
    var card = el("div", "limit-card");
    if (title) card.appendChild(el("h3", "limit-title", title));
    card.appendChild(el("p", "limit-line", line));
    if (plug("StoreBridge")) card.appendChild(planButton(kind, from));
    return card;
  }

  // What the free plan holds back from here; "" when it holds nothing back.
  // Nothing already written is ever locked away: it stays, and can be
  // ticked off, changed and deleted. Only adding something new asks.
  var FREE_LIST = "personal";
  // 1.9 (Ahmed, 21 Dec 2026): Personal on the free plan takes five to-dos in
  // all, ever: ticked off and deleted ones still count, so the five are not
  // made again. Every to-do that has been in Personal is remembered by its
  // id, so a to-do that arrived by any road (typed, said, from the calendar,
  // Siri, a widget, another device) counts once. The next copy of a
  // repeating to-do is the same to-do and does not count. Nothing written
  // is ever taken away: only a sixth new one asks for a plan.
  var FREE_TODOS = 5, FREE_MADE_KEY = "dia_todo_free_made_v1";
  function freeMade() {
    var kept = {}, rep = {};
    try {
      var was = JSON.parse(localStorage.getItem(FREE_MADE_KEY) || "{}");
      (was.ids || []).forEach(function (id) { kept[id] = 1; });
      (was.rep || []).forEach(function (id) { rep[id] = 1; });
    } catch (e) {}
    var tasks = [];
    try { tasks = loadTasks(keyForListId(FREE_LIST)) || []; } catch (e) {}
    var grew = false;
    tasks.forEach(function (t) { if (t && typeof t.spawned === "string" && !rep[t.spawned]) { rep[t.spawned] = 1; grew = true; } });
    tasks.forEach(function (t) { if (t && t.id && !rep[t.id] && !kept[t.id]) { kept[t.id] = 1; grew = true; } });
    var ids = Object.keys(kept).filter(function (id) { return !rep[id]; });
    if (grew) {
      try { localStorage.setItem(FREE_MADE_KEY, JSON.stringify({ ids: ids.slice(-400), rep: Object.keys(rep).slice(-400) })); } catch (e) {}
    }
    return ids.length;
  }
  // How many of the five are used, for the line under Personal; null when
  // there is no limit (a plan, a founding seat, the web, a test build)
  function freeUsed() {
    if (typeof membership !== "object" || !membership || membership.entitled) return null;
    return { n: Math.min(freeMade(), FREE_TODOS), of: FREE_TODOS };
  }
  window.freeUsed = freeUsed;
  function freeBlock(where) {
    // the lists draw before this file has run: until then nothing is known, so nothing is held back
    if (typeof membership !== "object" || !membership || membership.entitled) return "";
    if (where === FREE_LIST) {
      return freeMade() < FREE_TODOS ? ""
        : "You have used your 5 free to-dos. A plan adds unlimited to-dos, more lists, sharing with family or work, and more scheduled tasks.";
    }
    if (where === "notes") return "";
    if (where === "runs") {
      var live = loadScheduled().filter(function (w) { return !w.deleted && !w.closedAt; });
      return live.length < 1 ? "" : "The free plan has one scheduled task. More come with a plan.";
    }
    if (where === "+list") return "The free plan has one list. More lists come with a plan.";
    return "Adding to this list needs a plan. Everything in it stays yours.";
  }

  (function () {
    var shop = plug("StoreBridge");
    if (!shop) return;
    if (shop.addListener) shop.addListener("entitlement", applyMembership);
    document.getElementById("member-plans-btn").addEventListener("click", function () { showPlans("personal", "menu"); });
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

