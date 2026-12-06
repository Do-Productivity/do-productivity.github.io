
  // ── Shared lists: who pays, and what that allows (1.3) ───
  // The owner pays for the team plan, or holds a founding seat; the people
  // they invite join free. Three rules follow, and they are all here.
  //
  //   1. The owner's iPhone writes into each list it shares how long its
  //      plan covers it ("paid"). The date travels inside the scrambled
  //      list. Once it has passed nobody can add to the list until the
  //      owner renews; everything in it stays, and can still be ticked.
  //   2. Somebody without a plan of their own keeps full use of ONE shared
  //      list they were invited to: the first they joined.
  //   3. Their own lists, and a second shared list, need the personal plan
  //      (after the fourteen free days, like everybody else).
  //
  // The plan itself is known in Swift, from what Apple has signed. What is
  // written here is drawn from that answer, never the other way round.
  var TEAM_GRACE = 14 * 86400000;      // a renewal the owner's phone has not seen yet
  var TEAM_RESTAMP = 7 * 86400000;     // say it again once it has moved this far

  function teamMember() { return (typeof membership === "object" && membership) || {}; }
  // How long this device may say its lists are covered for; 0 when it may not.
  function teamCoverNow() {
    var m = teamMember();
    if (!NATIVE || m.team !== true) return 0;
    var until = +m.teamUntil || 0;
    return until ? until + TEAM_GRACE : 0;
  }
  // the owner's iPhone renews the date on a list it shares
  function teamStamp(share) {
    if (!share || share.over || share.role !== "owner") return share;
    var cover = teamCoverNow();
    if (!cover || cover < (share.paid || 0) + TEAM_RESTAMP) return share;
    var now = teamUpdateShare(share.u, { paid: cover });
    // a list that was paused takes new things again: its panel stops saying otherwise
    if (typeof panelReloaders !== "undefined") panelReloaders.forEach(function (r) { r(); });
    return now;
  }
  // has the owner's plan run out on this list?
  function teamLapsed(share) {
    return !!share && !share.over && share.paid > 0 && share.paid < Date.now();
  }
  // the one shared list a person without a plan keeps: the first they joined
  function teamFreeList() {
    var mine = teamShares().filter(function (s) { return !s.over && s.role === "member"; });
    mine.sort(function (a, b) { return (a.joined || 0) - (b.joined || 0) || (a.u < b.u ? -1 : 1); });
    return mine.length ? mine[0].u : "";
  }
  // Why nothing can be added to this shared list right now, in words for
  // the person holding the device; "" when something can, or when the list
  // is not shared (then the usual question is asked).
  function teamAddBlock(listId) {
    var share = listId ? teamShareOfList(listId) : null;
    if (!share || share.over) return "";
    if (teamLapsed(share)) {
      return share.role === "owner"
        ? "Your team plan has ended, so this shared list takes nothing new until you renew. Everything in it is still here."
        : "The owner's team plan has ended, so this list takes nothing new for now. Everything in it is still here.";
    }
    var m = teamMember();
    if (m.entitled !== false) return "";
    if (share.role === "member" && teamFreeList() === share.u) return "";
    return share.role === "member"
      ? "Without a plan, Do. keeps one shared list open for you. Adding to a second one needs the personal plan."
      : "Your " + (m.trialDays || 14) + " free days have ended. Everything in this list is still here; adding to it needs a plan.";
  }
  // may somebody without a plan join another shared list? "" when they may
  function teamJoinBlock() {
    var m = teamMember();
    if (m.entitled !== false) return "";
    return teamFreeList()
      ? "Without a plan, Do. keeps you in one shared list. Joining another needs the personal plan."
      : "";
  }
