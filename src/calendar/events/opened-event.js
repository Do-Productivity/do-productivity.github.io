  // ── An event, opened ─────────────────────────────────────
  // A meeting squeezed into a column is "RE..." and a colour. Everything
  // that makes it a meeting — who called it, where it is, the dial-in in
  // the notes, who else said yes — only exists if there is somewhere to
  // read it. This is that somewhere.
  //
  // Editing stays with iOS. Do. reads calendars; the Calendar app owns
  // them, knows about invitations and replies and recurrence exceptions,
  // and is one tap away. Rebuilding that badly inside a to-do app would be
  // the wrong kind of ambition.
  function showEvent(ev) {
    if (!ev) return;
    var back = el("div", "modal-overlay ev-overlay");
    var card = el("div", "modal ev-modal");

    card.appendChild(el("h2", "ev-title", ev.subject || "(no title)"));

    var when = ev.allDay
      ? "All day"
      : evClock(ev.start) + " \u2013 " + evClock(ev.end);
    var day = new Date(ev.start).toLocaleDateString(undefined,
      { weekday: "long", day: "numeric", month: "long" });
    card.appendChild(el("div", "ev-when", day + "  \u00b7  " + when));

    // 1.9: the way into the call, first and big, when the meeting has one
    // (Zoom, Teams, Google Meet, Webex, FaceTime …): it is the reason a
    // meeting is opened five minutes before it starts.
    var call = meetingLink(ev);
    if (call) {
      var joinBtn = el("button", "ev-join", TF("Join {app}", { app: call.app }));
      joinBtn.type = "button";
      joinBtn.addEventListener("click", function () { openExternal(call.url); });
      card.appendChild(joinBtn);
      var soon = meetingSoon(ev);
      if (soon) card.appendChild(el("div", "ev-joinwhen", soon));
    }

    function row(label, value) {
      if (!value) return;
      var r = el("div", "ev-row");
      r.appendChild(el("span", "ev-label", label));
      r.appendChild(el("span", "ev-value", value));
      card.appendChild(r);
    }
    // the place, and a way to get there (1.9); a web address is the call, above
    if (ev.where && !/^https?:\/\//i.test(ev.where.trim())) {
      var place = el("div", "ev-row ev-place");
      place.appendChild(el("span", "ev-label", "Where"));
      var pv = el("span", "ev-value");
      pv.appendChild(el("span", "ev-placename", ev.where));
      place.appendChild(pv);
      var maps = el("button", "ev-maps", T("Open in Maps"));
      maps.type = "button";
      maps.addEventListener("click", function () {
        openExternal("https://maps.apple.com/?q=" + encodeURIComponent(ev.where));
      });
      pv.appendChild(maps);
      card.appendChild(place);
    }
    row("Calendar", [ev.calendar, ev.account].filter(Boolean).join("  \u00b7  "));
    row("Called by", ev.organiser);

    if (ev.attendees && ev.attendees.length) {
      var who = el("div", "ev-row");
      who.appendChild(el("span", "ev-label", "Who"));
      var list = el("span", "ev-value");
      ev.attendees.slice(0, 12).forEach(function (a) {
        var tag = el("span", "ev-who" + (a.status === "declined" ? " out" : ""),
          a.name + (a.status && a.status !== "accepted" ? " (" + a.status + ")" : ""));
        list.appendChild(tag);
      });
      if (ev.attendees.length > 12) {
        list.appendChild(el("span", "ev-who", "+" + (ev.attendees.length - 12) + " more"));
      }
      who.appendChild(list);
      card.appendChild(who);
    }

    if (ev.notes) {
      var n = el("div", "ev-notes");
      // Meeting notes are where the dial-in link lives, so the text is kept
      // whole rather than trimmed, and it scrolls if it is long.
      n.textContent = ev.notes;
      card.appendChild(el("div", "ev-label", "Notes"));
      card.appendChild(n);
    }

    var actions = el("div", "ev-actions");
    // calshow: takes seconds since Apple's 2001 reference date and opens
    // the Calendar app on that day. It is the only public way in; there is
    // no URL that opens one specific event.
    if (ev.appleTime) {
      var open = el("button", "modal-btn primary", "Open in Calendar");
      open.addEventListener("click", function () {
        window.location.href = "calshow:" + Math.round(ev.appleTime);
      });
      actions.appendChild(open);
    }
    // Only offered when the link is one we are willing to open at all -
    // a button that refuses on tap would be worse than no button.
    if (ev.url && safeLink(ev.url) && !(call && call.url === safeLink(ev.url))) {
      var join = el("button", "modal-btn", "Open the link");
      join.addEventListener("click", function () { openExternal(ev.url); });
      actions.appendChild(join);
    }
    var close = el("button", "modal-btn", "Close");
    close.addEventListener("click", function () { back.remove(); });
    actions.appendChild(close);
    card.appendChild(actions);

    if (!ev.editable) {
      card.appendChild(el("p", "modal-hint",
        "This calendar is read-only on this device, so it can be read here but changed only where it lives."));
    }

    back.appendChild(card);
    back.addEventListener("click", function (e) { if (e.target === back) back.remove(); });
    document.body.appendChild(back);
    // .modal-overlay is display:none until it is told to show, which is how
    // every other modal here works. Appending one and expecting it to
    // appear produces a sheet that exists and cannot be seen.
    back.classList.add("show");
    // Escape closes it, as it does everywhere else.
    var onKey = function (e) {
      if (e.key !== "Escape") return;
      back.remove();
      document.removeEventListener("keydown", onKey);
    };
    document.addEventListener("keydown", onKey);
  }

  // the checks open a meeting with this, as there is no phone calendar in them
  window.__doShowEvent = showEvent;

  // The call a meeting is held on, if it says: the first link to a known
  // meeting service, in its link, its place or its notes.
  var CALL_APPS = [
    [/(^|\.)zoom\.us$/i, "Zoom"],
    [/^teams\.(microsoft|live)\.com$/i, "Teams"],
    [/^meet\.google\.com$/i, "Google Meet"],
    [/(^|\.)webex\.com$/i, "Webex"],
    [/^facetime\.apple\.com$/i, "FaceTime"],
    [/(^|\.)whereby\.com$/i, "Whereby"],
    [/^meet\.jit\.si$/i, "Jitsi"]
  ];
  function meetingLink(ev) {
    if (!ev) return null;
    var text = [ev.url, ev.where, ev.notes].filter(Boolean).join(" \n ");
    var found = text.match(/https?:\/\/[^\s<>"')\]]+/gi) || [];
    for (var i = 0; i < found.length; i++) {
      var url = safeLink(found[i].replace(/[.,;:]+$/, ""));
      if (!url) continue;
      var host = "";
      try { host = new URL(url).hostname; } catch (e) { continue; }
      for (var k = 0; k < CALL_APPS.length; k++) {
        if (CALL_APPS[k][0].test(host)) return { url: url, app: CALL_APPS[k][1] };
      }
    }
    return null;
  }
  // "Starts in 5 min", "On now", or nothing once it is over or far off
  function meetingSoon(ev) {
    var now = Date.now();
    if (ev.allDay || !ev.start) return "";
    if (ev.start <= now && (ev.end || ev.start) > now) return T("On now");
    if (ev.start <= now) return "";
    var mins = Math.round((ev.start - now) / 60000);
    if (mins < 1) return T("Starting now");
    if (mins < 60) return TF("Starts in {n} min", { n: mins });
    var hrs = Math.round(mins / 60);
    if (hrs < 24) return hrs === 1 ? T("Starts in an hour") : TF("Starts in {n} hours", { n: hrs });
    return "";
  }

  function evClock(ts) {
    var d = new Date(ts);
    var h = d.getHours(), m = d.getMinutes();
    var local = l10nClock(h, m, true);
    if (local) return local;
    var ampm = h < 12 ? "am" : "pm";
    var h12 = h % 12 === 0 ? 12 : h % 12;
    return h12 + (m ? ":" + (m < 10 ? "0" + m : m) : "") + ampm;
  }

