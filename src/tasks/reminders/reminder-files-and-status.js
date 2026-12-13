  function ensureNotifyPermission() {
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission();
    }
  }

  function icsEscape(s) {
    return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
  }
  // DTSTAMP / LAST-MODIFIED must be UTC per RFC 5545
  function icsUTC(ts) {
    return new Date(ts).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  }
  // A calendar day, "20261212", for an all day event (1.7). The day is the
  // one the task is due on by this device's clock, which is how it is shown.
  function icsDay(ts) {
    var d = new Date(ts);
    return d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0");
  }
  // When a task's event starts and ends (1.7). A task with a length is a
  // block that long; an all day one is its whole day, and its alert is given
  // as the moment itself so it still rings at the due time rather than at
  // midnight. A task with a length is time really taken, so it is busy
  // (12 Dec 2026), as the Do. calendar on the iPhone marks it; an all day one
  // stays free, so a whole-day note never blocks out anyone's day. One
  // without a length is the point in time it always was.
  function icsWhen(task) {
    if (task.allDay) {
      var next = new Date(task.due);
      next.setDate(next.getDate() + 1);
      return ["DTSTART;VALUE=DATE:" + icsDay(task.due), "DTEND;VALUE=DATE:" + icsDay(next.getTime()),
              "TRANSP:TRANSPARENT"];
    }
    var out = ["DTSTART:" + icsUTC(task.due), "DTEND:" + icsUTC(task.due + (task.mins || 0) * 60000)];
    if (task.mins) out.push("TRANSP:OPAQUE");
    return out;
  }
  function icsTrigger(task) {
    return task.allDay ? "TRIGGER;VALUE=DATE-TIME:" + icsUTC(task.due) : "TRIGGER:-PT0S";
  }
  function textHash(s) {
    return Math.abs(s.split("").reduce(function (h, c) {
      return (h * 31 + c.charCodeAt(0)) | 0;
    }, 0));
  }

  // Live feed of every dated task — synced to the gist so Apple Calendar
  // can subscribe to it and pick up new reminders automatically.
  function buildRemindersICS() {
    var lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//dia-todo//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "X-WR-CALNAME:My To Do List",
      // Tells subscribing clients (Outlook, Apple) how often to re-poll.
      // Outlook in particular defaults to a very slow cycle without this.
      "REFRESH-INTERVAL;VALUE=DURATION:PT15M",
      "X-PUBLISHED-TTL:PT15M"
    ];
    // A scheduled task has no list task behind it, so it is folded in as one —
    // same shape, so the event builder below needs to know nothing about it.
    var feedItems = [];
    taskLists().forEach(function (list) {
      loadTasks(list.storageKey).forEach(function (task) {
        feedItems.push({ task: task, name: list.name });
      });
    });
    liveScheduled().forEach(function (w) {
      if (isRepeating(w) || !w.dueAt || wsFinished(w)) return;
      feedItems.push({
        task: { id: w.id, text: w.name, due: w.dueAt, mt: w.mt },
        name: "Scheduled tasks"
      });
    });
    // repeating ones (1.5): the next two weeks, each time its own event
    repDueBetween(Date.now() - 864e5, Date.now() + 15 * 864e5).forEach(function (r) {
      feedItems.push({
        task: { id: r.w.id + "-" + r.key.replace(/\D/g, ""), text: r.w.name, due: r.at, mt: r.w.mt },
        name: "Scheduled tasks"
      });
    });

    feedItems.forEach(function (entry) {
      (function (task, list) {
        if (task.done || task.deleted || !task.due) return;
        // UID must stay stable for the life of the task. If the due time is
        // part of it, rescheduling looks like "delete one event, add another"
        // and clients leave the old copy behind. SEQUENCE + LAST-MODIFIED are
        // what actually tell a subscriber "same event, it moved".
        var uid = "todo-" + (task.id || textHash(task.text)) + "@dia-todo";
        var modified = task.mt || task.due;
        lines.push(
          "BEGIN:VEVENT",
          "UID:" + uid,
          "SEQUENCE:" + Math.max(0, Math.floor((modified - 1780000000000) / 1000)),
          // Derive from the task, never from "now" — otherwise every sync push
          // rewrites the feed and makes subscribers re-process events that
          // haven't actually changed.
          "DTSTAMP:" + icsUTC(modified),
          "LAST-MODIFIED:" + icsUTC(modified)
        );
        // The instant, in UTC. These used to be written as bare local
        // times, which a subscriber reads on its own clock: a task due at
        // 2 pm in Hong Kong showed, and rang, at 2 pm in Cairo, six hours
        // late. Two devices in different zones also wrote two different
        // feeds for the same tasks.
        // With no length, zero duration: a point-in-time marker, not a
        // 30-min block. With one (1.7), that long, or the whole day.
        lines.push.apply(lines, icsWhen(task));
        lines.push(
          "SUMMARY:" + icsEscape("To do: " + task.text),
          "DESCRIPTION:" + icsEscape("From My To Do List (" + list.name + ")"),
          "BEGIN:VALARM",
          "UID:alarm-" + uid,
          "ACTION:DISPLAY",
          "DESCRIPTION:" + icsEscape(task.text),
          // Apple's own export format for "at time of event"; -PT0M is
          // accepted unevenly and can be dropped silently. An all day one
          // names the moment, so it rings at the due time, not at midnight.
          icsTrigger(task),
          "END:VALARM",
          "END:VEVENT"
        );
      })(entry.task, { name: entry.name });
    });
    lines.push("END:VCALENDAR");
    return lines.join("\r\n");
  }

  // .ics calendar event with an alert — the reliable way to get a real
  // notification on an iPhone from a serverless page.
  function downloadReminderICS(task, listTitle) {
    var uid = "task-" + task.due + "-" + textHash(task.text) + "@dia-todo";
    var lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//dia-todo//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "BEGIN:VEVENT",
      "UID:" + uid,
      "DTSTAMP:" + icsUTC(Date.now()),
      // UTC, so the reminder keeps its instant if the phone changes zones
    ].concat(icsWhen(task), [
      "SUMMARY:" + icsEscape("To do: " + task.text),
      "DESCRIPTION:" + icsEscape("From My To Do List (" + listTitle + ")"),
      "BEGIN:VALARM",
      "UID:alarm-" + uid,
      "ACTION:DISPLAY",
      "DESCRIPTION:" + icsEscape(task.text),
      icsTrigger(task),
      "END:VALARM",
      "END:VEVENT",
      "END:VCALENDAR"
    ]);
    var blob = new Blob([lines.join("\r\n")], { type: "text/calendar" });
    var url = URL.createObjectURL(blob);
    // On iOS, opening a text/calendar blob can hand straight to the Calendar
    // preview ("Add All") and skip the Files round-trip. Falls back to a normal
    // download if the browser blocks it.
    if (isIOS()) {
      var win = window.open(url, "_blank");
      if (win) {
        setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
        return;
      }
    }
    var a = document.createElement("a");
    a.href = url;
    a.download = "reminder.ics";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function isIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent);
  }

  // Quiet manual route, used only when you tap ⏰ on a task that's due
  // sooner than the calendar subscription can refresh. No dialogs.
  function onBellTap(task, listTitle) {
    downloadReminderICS(task, listTitle);
    if (!isIOS()) flashStatus("Reminder downloaded — open it to add it to your calendar.");
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  var statusTimer = null;
  function flashStatus(message) {
    var node = document.getElementById("status-msg");
    node.textContent = message;
    node.classList.add("show");
    clearTimeout(statusTimer);
    statusTimer = setTimeout(function () { node.classList.remove("show"); }, 3000);
  }

  // Offline is a normal state for this app, not an error: every edit is
  // already written to localStorage first and the sync layer is what waits.
  // The banner exists so that is visible rather than merely true.
  var netBannerTimer = null;
  function setNetBanner(offline, message) {
    var node = document.getElementById("net-banner");
    var text = document.getElementById("net-banner-text");
    if (!node || !text) return;
    clearTimeout(netBannerTimer);
    if (offline) {
      text.textContent = message ||
        "Offline — your changes are saved here and will sync when you reconnect";
      node.classList.remove("syncing");
      node.classList.add("show");
      return;
    }
    // Back online: say so briefly, then get out of the way.
    if (!node.classList.contains("show")) return;
    text.textContent = message || "Back online — syncing your changes…";
    node.classList.add("syncing");
    netBannerTimer = setTimeout(function () {
      node.classList.remove("show");
      node.classList.remove("syncing");
    }, 2600);
  }

