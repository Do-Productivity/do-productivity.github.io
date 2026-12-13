  // ── Shared lists: the screens (1.3) ──────────────────────
  // The Share sheet offers two things for a list: "Share with people", who
  // then see and edit the same list, and "Send a copy". Starting to share
  // is in the iPhone app, where the team plan is known; a list that is
  // already shared shows its people on any device that has it.
  var teamSheetList = null;          // the list the Share sheet is open on
  var teamInviteReset = function () {};   // set by the inviting code, which comes after this
  var teamInviteShow = function () {};    // the same: the invitation and the people asking (1.4)
  var teamAsksChanged = null;
  var teamPendingRepaint = function () {};

  function teamOwnerMayShare() { return NATIVE && membership.team === true; }
  function teamCount(share) { return teamLivePeople(share.people).length; }

  // The Share sheet's top part, drawn for the list it was opened on.
  function teamPaintShareSheet(what) {
    var live = document.getElementById("share-live"), head = document.getElementById("share-head");
    if (!live) return;
    teamSheetList = what.kind === "list" ? what.id : null;
    document.getElementById("share-start").style.display = "none";
    document.getElementById("share-live-msg").textContent = "";
    var share = teamSheetList ? teamShareOfList(teamSheetList) : null;
    var shared = !!share && !share.over;
    // a note has no people; a browser can show a shared list's people but cannot start one
    var show = !!teamSheetList && (shared || NATIVE);
    live.style.display = show ? "" : "none";
    head.textContent = show ? "Share" : "Share a copy";
    if (!show) return;
    var n = shared ? teamCount(share) : 0;
    document.getElementById("share-people-t").textContent = shared ? "People in this list (" + n + ")" : "Share with people";
    document.getElementById("share-people-d").textContent = shared
      ? (share.role === "owner" ? "See who is in it. You are the owner." : "See who is in it.")
      : "They see this list and can add, tick and edit. You approve each person.";
  }
  // every list's Share button says how many people are in it, once it is shared
  function teamPaintButtons() {
    [].forEach.call(document.querySelectorAll(".share-copy-btn[data-list]"), function (b) {
      var share = teamShareOfList(b.getAttribute("data-list"));
      var shared = !!share && !share.over;
      b.textContent = shared ? "Shared · " + teamCount(share) : "Share";
      b.classList.toggle("shared", shared);
    });
  }
  function teamPeopleChanged(share) {
    teamPaintButtons();
    // the rows say who each task is for, and offer the people who are in the list now
    if (typeof panelReloaders !== "undefined") panelReloaders.forEach(function (r) { r(); });
    var m = document.getElementById("team-modal");
    if (m && m.classList.contains("show") && share && m.getAttribute("data-u") === share.u) teamPaintPeople(share);
  }

  // Who a task is for: a small label on the row that opens the list of
  // people. "Nobody" is a choice too. Anyone in the list can change it.
  // Two people can share a task (1.4): once it is for somebody, a second
  // small label beside it adds or changes the other one.
  function teamWho(share, id) {
    if (id === share.me) return "me";
    var p = teamPerson(share.people, id);
    return p && !p.gone ? p.name : "someone who left";
  }
  function teamPickOne(share, current, skip, cls, aria, label) {
    var wrap = el("label", cls);
    wrap.appendChild(el("span", "task-to-label", label));
    var sel = document.createElement("select");
    sel.className = cls.indexOf("task-to2") >= 0 ? "task-to-pick task-to2-pick" : "task-to-pick";
    sel.setAttribute("aria-label", aria);
    var none = document.createElement("option");
    none.value = ""; none.textContent = "Nobody";
    sel.appendChild(none);
    teamLivePeople(share.people).forEach(function (p) {
      if (p.id === skip) return;
      var o = document.createElement("option");
      o.value = p.id; o.textContent = p.id === share.me ? p.name + " (me)" : p.name;
      sel.appendChild(o);
    });
    var live = current && teamLivePeople(share.people).some(function (p) { return p.id === current; });
    sel.value = live ? current : "";
    wrap.appendChild(sel);
    return { wrap: wrap, sel: sel };
  }
  function teamAssignChip(share, task, onChange) {
    var box = el("span", "task-to-box");
    var one = task.to ? teamWho(share, task.to) : "";
    var first = teamPickOne(share, task.to, null,
      "task-to" + (task.to ? " set" : "") + (task.to === share.me ? " mine" : ""),
      "Who is this task for?", !task.to ? "Assign" : one === "me" ? "For me" : "For " + one);
    first.sel.addEventListener("change", function () {
      if (first.sel.value) task.to = first.sel.value; else delete task.to;
      if (!task.to || task.to2 === task.to) delete task.to2;
      onChange();
    });
    box.appendChild(first.wrap);
    if (task.to) {
      var two = task.to2 ? teamWho(share, task.to2) : "";
      var second = teamPickOne(share, task.to2, task.to,
        "task-to task-to2" + (task.to2 ? " set" : "") + (task.to2 === share.me ? " mine" : ""),
        "A second person for this task", !task.to2 ? "+ Add" : "& " + two);
      second.sel.addEventListener("change", function () {
        if (second.sel.value) task.to2 = second.sel.value; else delete task.to2;
        onChange();
      });
      box.appendChild(second.wrap);
    }
    return box;
  }
  // is this task, in a shared list, for somebody other than the person holding this device?
  function teamForOther(listId, task) {
    if (!task || !task.to) return false;
    var share = teamShareOfList(listId);
    return !!share && !share.over && task.to !== share.me && task.to2 !== share.me;
  }

  // The people sheet.
  function teamPaintPeople(share) {
    var def = teamListDef(share);
    document.getElementById("team-what").textContent = "“" + ((def && def.title) || share.title || "List") + "”";
    var ul = document.getElementById("team-people");
    ul.textContent = "";
    teamLivePeople(share.people).forEach(function (p) {
      var li = el("li", "team-person");
      li.appendChild(el("span", "team-name", p.name));
      var tags = [];
      if (p.role === "owner") tags.push("Owner");
      if (p.id === share.me) tags.push("You");
      if (tags.length) li.appendChild(el("span", "team-tag", tags.join(" · ")));
      // the owner can put a member out; nobody else can
      if (!share.over && share.role === "owner" && p.id !== share.me) {
        var rm = el("button", "team-remove", "Remove");
        rm.type = "button"; rm.setAttribute("data-id", p.id);
        rm.setAttribute("aria-label", "Remove " + p.name + " from this list");
        li.appendChild(rm);
      }
      ul.appendChild(li);
    });
    // inviting is the owner's, and in the iPhone app (where the plan is known)
    document.getElementById("team-invite").style.display = (!share.over && share.role === "owner" && NATIVE) ? "" : "none";
    document.getElementById("team-asks").style.display = (!share.over && share.role === "owner" && (share.asks || []).length) ? "" : "none";
    document.getElementById("team-leave-btn").style.display = (!share.over && share.role === "member") ? "" : "none";
    document.getElementById("team-stop-btn").style.display = (!share.over && share.role === "owner") ? "" : "none";
    document.getElementById("team-note").textContent = share.over
      ? "This list is no longer shared. Your copy of it stays on this device."
      : teamLapsed(share) ? teamAddBlock(share.list)
      : "Everyone here holds the key to this list. It is scrambled before it leaves a device, and the server cannot read it or the names.";
  }
  function openTeamSheet(listId) {
    var share = teamShareOfList(listId), m = document.getElementById("team-modal");
    if (!share || !m) return;
    m.setAttribute("data-u", share.u);
    document.getElementById("team-msg").textContent = "";
    teamInviteReset();
    teamPaintPeople(share);
    m.classList.add("show");
    teamInviteShow();
  }
  // closing the sheet stops the quick look for people asking (the slower rounds go on)
  function closeTeamSheet() { teamInviteReset(); document.getElementById("team-modal").classList.remove("show"); }

  (function () {
    var m = document.getElementById("team-modal"), live = document.getElementById("share-live");
    if (!m || !live) return;
    function say(text) { document.getElementById("share-live-msg").textContent = text || ""; }
    document.getElementById("team-x").addEventListener("click", closeTeamSheet);
    document.getElementById("team-close").addEventListener("click", closeTeamSheet);
    var downOutside = false;
    m.addEventListener("pointerdown", function (e) { downOutside = e.target === m; });
    m.addEventListener("click", function (e) { if (e.target === m && downOutside) closeTeamSheet(); downOutside = false; });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && m.classList.contains("show")) closeTeamSheet(); });

    document.getElementById("share-people-btn").addEventListener("click", function () {
      if (!teamSheetList) return;
      if (teamIsShared(teamSheetList)) { var id = teamSheetList; closeShareSheet(); openTeamSheet(id); return; }
      if (!teamOwnerMayShare()) {
        say(NATIVE ? "Sharing a list with people is part of the team plan. The people you invite join free."
                   : "Sharing a list with people starts in the iPhone app.");
        if (NATIVE) showPlans("team");
        return;
      }
      say("");
      var box = document.getElementById("share-start");
      box.style.display = "";
      var name = document.getElementById("share-name");
      try { name.value = localStorage.getItem("dia_todo_team_name_v1") || ""; } catch (e) {}
      if (!window.matchMedia("(pointer: coarse)").matches) name.focus();
    });
    function start() {
      var id = teamSheetList, name = document.getElementById("share-name").value.replace(/\s+/g, " ").trim(), btn = document.getElementById("share-start-btn");
      if (!id) return;
      if (!name) { say("Type the name the others will see."); return; }
      if (!teamOwnerMayShare()) { say("Sharing a list with people is part of the team plan."); showPlans("team"); return; }
      btn.disabled = true; say("Making the shared list…");
      teamShareList(id, name).then(function (share) {
        btn.disabled = false;
        try { localStorage.setItem("dia_todo_team_name_v1", name); } catch (e) {}
        teamPaintButtons();
        closeShareSheet();
        openTeamSheet(id);
        usageCount("shared_list_created");
        flashStatus("“" + (share && share.title || "The list") + "” is now a shared list.");
      }, function (err) {
        btn.disabled = false;
        say((err && err.message) || "The list could not be shared. Nothing was changed.");
      });
    }
    document.getElementById("share-start-btn").addEventListener("click", start);
    document.getElementById("share-name").addEventListener("keydown", function (e) { if (e.key === "Enter") start(); });

    secrets.whenReady(function () { setTimeout(teamPaintButtons, 0); });
  })();
