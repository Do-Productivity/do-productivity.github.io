  // 1.8: the day a week starts on, Sunday (as in Egypt) or Monday (as in
  // much of the world). Until chosen, it follows the phone's region: Monday
  // where weeks start on Monday, Sunday everywhere else.
  var WEEKSTART_KEY = "dia_todo_weekstart_v1";
  function weekStartDay() {
    var v = null;
    try { v = localStorage.getItem(WEEKSTART_KEY); } catch (e) {}
    if (v === "0" || v === "1") return +v;
    try {
      var loc = new Intl.Locale(navigator.language || "en-US");
      var wi = typeof loc.getWeekInfo === "function" ? loc.getWeekInfo() : loc.weekInfo;
      if (wi && wi.firstDay === 1) return 1;
    } catch (e) {}
    return 0;
  }

  function createCalendarPanel() {
    var cTint = tintFor("cal", "teal");
    var panel = el("section", "panel cal" + (cTint ? " themed" : ""));
    if (cTint) {
      panel.style.setProperty("--tint", tint(cTint).solid);
      panel.style.setProperty("--tint-soft", softTint(tint(cTint).solid));
    }

    var header = el("div", "panel-header");
    var title = el("h2", "panel-title", builtinName("cal").title);
    title.appendChild(el("span", "dot", "."));
    var headCount = el("span", "panel-count", "0");
    title.appendChild(headCount);
    header.appendChild(title);
    header.appendChild(el("div", "panel-subtitle", builtinName("cal").sub));
    header.appendChild(el("div", "panel-peek"));
    header.appendChild(el("div", "divider"));
    panel.appendChild(header);

    var nav = el("div", "cal-nav");
    var prev = el("button", "cal-step", "\u2039");
    prev.title = "Previous day";
    var dayBtn = el("button", "cal-day", "");
    dayBtn.title = "Pick a date";
    var next = el("button", "cal-step", "\u203a");
    next.title = "Next day";
    nav.appendChild(prev);
    nav.appendChild(dayBtn);
    nav.appendChild(next);
    // Tapping the date already went back to today, but nothing said so:
    // moved to the middle of February, people stepped back one day at a
    // time. A button that says Today, there only while you are away.
    var todayBtn = el("button", "cal-today", "Today");
    todayBtn.title = "Back to today";
    todayBtn.hidden = true;
    nav.appendChild(todayBtn);
    panel.appendChild(nav);
    // The whole month, opened from the date (1.4): a day weeks away is one
    // tap, not a row of arrows. Its own arrows turn the months.
    var month = el("div", "cal-month");
    month.hidden = true;
    month.setAttribute("role", "dialog");
    month.setAttribute("aria-label", "Pick a date");
    panel.appendChild(month);
    dayBtn.setAttribute("aria-haspopup", "dialog");
    dayBtn.setAttribute("aria-expanded", "false");

    // Day or week. A week of seven columns needs about 90px each before the
    // writing stops being readable, which a phone does not have and a
    // column of five does not have either — so the week is an agenda, seven
    // days stacked, rather than a grid turned on its side. It answers the
    // question a week view is actually asked: what is coming.
    // The week, as seven numbers. Both the calendars worth copying put this
    // at the top, and the reason is that a date is a place: you do not step
    // to Thursday one arrow at a time, you look at the week and point at
    // it. The arrows remain for crossing a week boundary.
    var strip = el("div", "cal-strip");
    panel.appendChild(strip);

    function paintStrip() {
      strip.textContent = "";
      var from = startOfWeek(day);
      var now = Date.now();
      for (var i = 0; i < 7; i++) {
        var d0 = startOfDay(from, i);
        var dd = new Date(d0);
        var cell = el("button", "cal-sday");
        if (isSameDay(d0, now)) cell.classList.add("today");
        if (isSameDay(d0, day) && mode === "day") cell.classList.add("on");
        cell.appendChild(el("span", "cal-sdow",
          dd.toLocaleDateString(undefined, { weekday: "narrow" })));
        cell.appendChild(el("span", "cal-snum", String(dd.getDate())));
        // A dot rather than a number: how busy, without the arithmetic.
        var load = itemsFor(d0).length;
        var dots = el("span", "cal-sdots");
        for (var k = 0; k < Math.min(load, 3); k++) dots.appendChild(el("i", null));
        cell.appendChild(dots);
        (function (target) {
          cell.addEventListener("click", function () {
            day = target;
            if (mode !== "day") setMode("day");
            else { render(); landSomewhereUseful(); }
          });
        })(d0);
        strip.appendChild(cell);
      }
    }

    var modes = el("div", "cal-modes");
    var dayTab = el("button", "cal-mode", "Day");
    var weekTab = el("button", "cal-mode", "Week");
    modes.appendChild(dayTab);
    modes.appendChild(weekTab);
    var keyHint = el("span", "cal-keys", "D  W  T  \u2190 \u2192");
    keyHint.title = "D day \u00b7 W week \u00b7 T today \u00b7 arrows to step";
    modes.appendChild(keyHint);
    var modesRow = el("div", "cal-modesrow");
    modesRow.appendChild(modes);
    // Only in the app: the web follows the iPhone and connects nothing.
    var connectBtn = el("button", "cal-connect", "+ Connect a calendar");
    connectBtn.type = "button";
    connectBtn.style.display = "none";
    modesRow.appendChild(connectBtn);
    panel.appendChild(modesRow);

    // Things with a date but no hour. They have no place on an hour grid
    // and squeezing them in as a block from midnight to midnight would bury
    // the day under them, so they sit above it.
    // Where the meetings come from, and why they are missing when they are.
    var source = el("button", "cal-source", "");
    source.addEventListener("click", function () {
      // On the phone, before permission, the tap IS the request.
      var cb = calBridge();
      if (cb && !nativeAsked && localStorage.getItem(CAL_PERM_KEY) !== "1") {
        cb.access().then(function (res) {
          nativeAsked = true;
          if (res && res.granted) {
            try { localStorage.setItem(CAL_PERM_KEY, "1"); } catch (e) {}
            for (var k in msEventsAt) {
              if (Object.prototype.hasOwnProperty.call(msEventsAt, k)) delete msEventsAt[k];
            }
            flashStatus("Reading your calendars\u2026");
          } else {
            msEvNote("no calendar permission");
          }
          render();
        }).catch(function () { msEvNote("no calendar permission"); render(); });
        return;
      }
      // In the app this box is the whole calendar settings panel — which
      // calendars show, plus links and files. On the web it only says
      // where the meetings come from: the iPhone.
      var open = feedBox.style.display === "none";
      feedBox.style.display = open ? "" : "none";
      if (open) openCalBox();
    });
    panel.appendChild(source);

    // Paste a published calendar link. Deliberately here rather than
    // buried in settings: this is the moment someone wants it, having just
    // been told the calendar is showing half their day.
    var feedBox = el("div", "cal-feedbox");
    feedBox.style.display = "none";
    var writeBox = el("div", "cal-writebox");
    writeBox.style.display = "none";
    feedBox.appendChild(writeBox);
    var shareBox = el("div", "cal-writebox");
    shareBox.style.display = "none";
    feedBox.appendChild(shareBox);
    var calList = el("div", "cal-callist");
    calList.style.display = "none";
    feedBox.appendChild(calList);
    var feedList = el("div", "cal-feedlist");
    feedBox.appendChild(feedList);
    var feedRow = el("div", "cal-feedrow");
    var feedInput = el("input", "cal-feedinput");
    feedInput.type = "url";
    feedInput.placeholder = "Paste a calendar link (.ics)";
    var feedAdd = el("button", "cal-feedadd", "Add");
    feedRow.appendChild(feedInput);
    feedRow.appendChild(feedAdd);
    feedBox.appendChild(feedRow);
    // The file route. On a Mac the work calendar is already in Apple
    // Calendar, so File > Export writes it out and this reads it — no
    // server, no permission, nothing leaving the machine.
    var importRow = el("div", "cal-feedrow");
    var importLabel = el("label", "cal-feedadd alt", "Import .ics file");
    var importInput = el("input", "cal-feedfile");
    importInput.type = "file";
    importInput.accept = ".ics,text/calendar";
    // Several at once. Apple Calendar disables File > Export for Exchange
    // accounts, and the way round it is to select the events and drag them
    // to the Finder — which writes one .ics per event. Accepting a single
    // file would make that workaround useless.
    importInput.multiple = true;
    importLabel.appendChild(importInput);
    importRow.appendChild(importLabel);
    feedBox.appendChild(importRow);
    // In a browser: where the iPhone's meetings come from, and that a file
    // imported before is now a second, frozen copy of the same calendar.
    var meetNote = el("p", "cal-writenote", "");
    meetNote.style.display = "none";
    feedBox.insertBefore(meetNote, importRow);
    var importCard = el("div", "cal-srccard");
    importCard.style.display = "none";
    feedBox.insertBefore(importCard, importRow);

    // "Remove", then "Tap again to remove" for a few seconds: one tap is
    // easy to find, and a slip does not throw a calendar away.
    function removeButton(label, onRemove) {
      var b = el("button", "cal-remove", label || "Remove");
      var timer = null;
      b.addEventListener("click", function () {
        if (!b.classList.contains("sure")) {
          b.classList.add("sure");
          b.textContent = "Tap again to remove";
          timer = setTimeout(function () { b.classList.remove("sure"); b.textContent = label || "Remove"; }, 4000);
          return;
        }
        clearTimeout(timer);
        onRemove();
      });
      return b;
    }

    function paintImport() {
      var shared = sharedMeetings();
      var web = !calBridge();
      meetNote.style.display = (shared || web) ? "" : "none";
      if (shared) {
        meetNote.textContent = "Meetings from your iPhone: " + shared.events.length +
          " in the coming weeks, sealed in your synced copy. They update whenever Do. is open on the phone.";
      } else if (web) {
        meetNote.textContent = "Your meetings come from Do. on your iPhone, which shows every calendar connected to Apple Calendar: Outlook, Google, Yahoo or any other email account. On the iPhone, open the Calendar, tap the line under Day and Week, and turn on \u201cShow my meetings on my other devices\u201d. Calendars are connected on the phone, not here.";
      }
      var got = importedEvents();
      importCard.textContent = "";
      importCard.style.display = got ? "" : "none";
      if (!got) return;
      var words = el("span", "cal-srcwords");
      words.appendChild(el("b", null, "Imported file \u00b7 " + got.events.length + (got.events.length === 1 ? " meeting" : " meetings")));
      var when = got.at ? new Date(got.at).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "";
      words.appendChild(el("small", null, "\u201c" + (got.name || "Calendar") + "\u201d" + (when ? ", imported " + when : "") +
        ". A copy of that day: it does not update." + (shared ? " Hidden while your iPhone\u2019s meetings arrive." : "")));
      importCard.appendChild(words);
      importCard.appendChild(removeButton("Remove", function () {
        try { localStorage.removeItem(ICS_IMPORT_KEY); } catch (e) {}
        flashStatus(shared ? "Imported file removed. Your iPhone\u2019s meetings are not affected." : "Imported file removed.");
        paintImport();
        render();
      }));
    }

    function readOne(file) {
      return new Promise(function (done) {
        var reader = new FileReader();
        reader.onload = function () { done(String(reader.result || "")); };
        reader.onerror = function () { done(""); };
        reader.readAsText(file);
      });
    }

    importInput.addEventListener("change", function () {
      var files = [].slice.call(importInput.files || []);
      if (!files.length) return;
      Promise.all(files.map(readOne)).then(function (texts) {
        var all = [];
        texts.forEach(function (t) { all = all.concat(icsParse(t)); });
        var parsed = trimForImport(all);
        if (!parsed.length) { flashStatus("No events found in that file."); return; }
        // Dragging from the Finder can produce the same event twice; the
        // uid and the start together are what make an occurrence unique.
        var seen = {};
        parsed = parsed.filter(function (ev) {
          var k = (ev.uid || ev.summary) + ":" + ev.start;
          if (seen[k]) return false;
          seen[k] = 1;
          return true;
        });
        var label = files.length === 1
          ? files[0].name.replace(/\.ics$/i, "")
          : files.length + " files";
        if (!saveImported(label, parsed)) return;
        importInput.value = "";
        paintImport();
        flashStatus(parsed.length + " events imported.");
        render();
      });
    });

    var feedHint = el("div", "cal-feedhint", "");
    feedHint.innerHTML = "<b>On this Mac:</b> your work calendar is already in Apple Calendar \u2014 " +
      "select it, <b>File \u203a Export \u203a Export\u2026</b>, then import the file here. " +
      "Nothing is uploaded.<br><b>Or a link:</b> Outlook, Google and iCloud can each publish a " +
      "calendar as a URL. The link is a secret \u2014 it stays on this device.";
    feedBox.appendChild(feedHint);
    // On the phone the calendars listed above arrive by themselves; a link
    // or a file is only for a calendar that is not on it, which is rare. So
    // there it is folded away, with words for a phone rather than a tip
    // about File > Export on a Mac.
    if (calBridge()) {
      feedHint.textContent = "Your iPhone\u2019s calendars appear above by themselves. A link or a file is only for a calendar that is not on this iPhone. Nothing is uploaded.";
      var addMore = el("button", "cal-moretoggle", "Add a calendar from a link or a file \u203a");
      feedBox.insertBefore(addMore, feedRow);
      [feedRow, importRow, feedHint].forEach(function (n) { n.style.display = "none"; });
      addMore.addEventListener("click", function () {
        addMore.style.display = "none";
        [feedRow, importRow, feedHint].forEach(function (n) { n.style.display = ""; });
      });
    } else {
      // The web follows the iPhone: no links, no files, no tip about them.
      [feedRow, importRow, feedHint].forEach(function (n) { n.style.display = "none"; });
    }
    // In the app the panel reads top to bottom as: the calendars on this
    // iPhone, then a link for one that is not on it, then the rest.
    var linkHead = el("div", "cal-feedhead", "Connect another calendar");
    var otherHead = el("div", "cal-feedhead", "Other options");
    linkHead.style.display = "none";
    otherHead.style.display = "none";
    if (calBridge()) {
      // Google and Outlook calendars reach Do. through this iPhone's own
      // Calendar. These walk through adding the account there (1.3); Do.
      // itself never signs in to either.
      var acctRow = el("div", "cal-acctrow");
      acctRow.appendChild(el("div", "cal-feedhead", "Add an account to this iPhone"));
      var acctBtns = el("div", "cal-acctbtns");
      [["google", "Add Google"], ["outlook", "Add Outlook"]].forEach(function (a) {
        var b = el("button", "cal-acctbtn", a[1]);
        b.type = "button";
        b.addEventListener("click", function () {
          openCalGuide(a[0], function () { paintCalendars(); paintSource(); },
            // "Calendar link" (1.5): straight to the paste box below
            function () { try { feedInput.scrollIntoView({ block: "center" }); } catch (e) {} feedInput.focus(); });
        });
        acctBtns.appendChild(b);
      });
      acctRow.appendChild(acctBtns);
      feedBox.insertBefore(acctRow, feedList);
      feedBox.insertBefore(linkHead, feedList);
      feedBox.appendChild(otherHead);
      feedBox.appendChild(writeBox);
      feedBox.appendChild(shareBox);
      writeBox.classList.add("low");
      shareBox.classList.add("low");
    }
    function openCalBox() {
      feedBox.style.display = "";
      paintFeeds(); paintImport(); paintCalWrite(); paintMeetShare(); paintCalendars();
      if (calBridge()) {
        // The link field is shown, not folded away: this is where the
        // button said it would lead.
        if (typeof addMore !== "undefined" && addMore) addMore.style.display = "none";
        [feedRow, importRow, feedHint].forEach(function (n) { n.style.display = ""; });
        linkHead.style.display = "";
        otherHead.style.display = (writeBox.style.display !== "none" || shareBox.style.display !== "none") ? "" : "none";
      }
    }
    connectBtn.addEventListener("click", function () {
      var cb = calBridge();
      if (!cb) return;
      if (feedBox.style.display !== "none") { feedBox.style.display = "none"; return; }
      // Before the first Allow the tap is also the request for this
      // iPhone's own calendars, which is what most people mean by it.
      if (!nativeAsked && localStorage.getItem(CAL_PERM_KEY) !== "1") {
        source.click();
        setTimeout(function () { if (feedBox.style.display !== "none") paintCalendars(); }, 1500);
        setTimeout(function () { if (feedBox.style.display !== "none") paintCalendars(); }, 5000);
      }
      openCalBox();
    });
    panel.appendChild(feedBox);

    // The tick list of calendars on this phone. Grouped by the account
    // they came from, because "Calendar" means nothing on its own when
    // three accounts each have one.
    // The switch for writing dated tasks into Apple Calendar. Only in the
    // app: a browser cannot write to anybody's calendar.
    function paintCalWrite() {
      var cb = calBridge();
      if (!cb || !cb.writeTasks) { writeBox.style.display = "none"; return; }
      writeBox.style.display = "";
      writeBox.textContent = "";
      var cw = calWrite();

      var row = el("label", "cal-writerow");
      var words = el("span", "cal-writewords");
      words.appendChild(el("b", null, "Add my dated tasks to Apple Calendar"));
      words.appendChild(el("small", null, "Into a calendar of their own, called Do. Do. never changes any other calendar."));
      row.appendChild(words);
      var sw = el("input", "cal-switch");
      sw.type = "checkbox";
      sw.setAttribute("role", "switch");
      sw.checked = cw.on;
      sw.disabled = calWriteState.busy;
      row.appendChild(sw);
      writeBox.appendChild(row);

      sw.addEventListener("change", function () {
        if (sw.checked) {
          calWriteState.busy = true;
          paintCalWrite();
          cb.access().then(function (res) {
            calWriteState.busy = false;
            if (res && res.granted) {
              try { localStorage.setItem(CAL_PERM_KEY, "1"); } catch (e) {}
              calWriteState.result = null;
              setCalWrite({ on: true, alerts: calWrite().alerts });
            } else {
              calWriteState.result = { ok: false, reason: "permission" };
              setCalWrite({ on: false, alerts: calWrite().alerts });
              msEvNote("no calendar permission");
            }
          }).catch(function () { calWriteState.busy = false; paintCalWrite(); });
          return;
        }
        // Off: the Do. calendar goes, and only it. The tasks stay in Do.
        calWriteState.busy = true;
        paintCalWrite();
        var done = function () {
          calWriteState.busy = false;
          calWriteState.result = null;
          setCalWrite({ on: false, alerts: calWrite().alerts });
          flashStatus("The Do. calendar was removed. Your tasks are all still here.");
        };
        (cb.removeCalendar ? cb.removeCalendar() : Promise.resolve()).then(done, done);
      });

      if (!cw.on) {
        var r0 = calWriteState.result;
        if (r0 && !r0.ok && r0.reason === "permission") {
          writeBox.appendChild(el("p", "cal-writenote bad", "Do. is not allowed to use your calendars. Settings › Do. › Calendars › Full Access."));
        }
        return;
      }

      var r = calWriteState.result, note;
      if (calWriteState.busy || !r) note = el("p", "cal-writenote", "Adding your tasks to the Do. calendar…");
      else if (r.ok) note = el("p", "cal-writenote", "On · " + r.count + (r.count === 1 ? " task" : " tasks") + " in the Do. calendar" + (r.account ? " (" + r.account + ")" : ""));
      else if (r.reason === "permission") note = el("p", "cal-writenote bad", "Do. is not allowed to use your calendars. Settings › Do. › Calendars › Full Access.");
      else if (r.reason === "nowhere") note = el("p", "cal-writenote bad", "This iPhone has no iCloud or On My iPhone calendar to put them in. Turn on Calendars in Settings › your name › iCloud.");
      else note = el("p", "cal-writenote bad", "Could not update the Do. calendar (" + String(r.reason || "unknown").slice(0, 60) + "). Do. tries again the next time a task changes.");
      writeBox.appendChild(note);

      var alerts = el("div", "cal-alerts");
      alerts.appendChild(el("div", "cal-feedhint", "Alerts come from"));
      [["do", "Do., on this iPhone", "As now. The calendar entries stay silent."],
       ["calendar", "Apple Calendar, on all your devices", "Do. stops its own alert, so nothing rings twice."]].forEach(function (o) {
        var opt = el("label", "cal-alertrow");
        var radio = el("input", "cal-alertpick");
        radio.type = "radio";
        radio.name = "cal-alerts";
        radio.checked = cw.alerts === o[0];
        radio.addEventListener("change", function () {
          if (radio.checked) setCalWrite({ on: true, alerts: o[0] });
        });
        opt.appendChild(radio);
        var t = el("span", "cal-alertwords");
        t.appendChild(el("b", null, o[1]));
        t.appendChild(el("small", null, o[2]));
        opt.appendChild(t);
        alerts.appendChild(opt);
      });
      writeBox.appendChild(alerts);
      writeBox.appendChild(el("p", "cal-writenote quiet", "Turning this off removes the Do. calendar. Your tasks stay in Do."));
    }
    calWriteState.paint = function () { if (feedBox.style.display !== "none") paintCalWrite(); };

    // The switch for showing this phone's meetings on the other devices.
    // Only in the app: it is the phone that has the meetings to give.
    function paintMeetShare() {
      var cb = calBridge();
      if (!cb || !cb.events) { shareBox.style.display = "none"; return; }
      shareBox.style.display = "";
      shareBox.textContent = "";
      var row = el("label", "cal-writerow");
      var words = el("span", "cal-writewords");
      words.appendChild(el("b", null, "Show my meetings on my other devices"));
      words.appendChild(el("small", null, "For Do. on the web. Your meetings for the next 8 weeks travel inside your synced copy, sealed on this iPhone like your lists. Only your devices can read them."));
      row.appendChild(words);
      var sw = el("input", "cal-switch");
      sw.type = "checkbox";
      sw.setAttribute("role", "switch");
      sw.checked = meetShareOn();
      row.appendChild(sw);
      shareBox.appendChild(row);

      sw.addEventListener("change", function () {
        var turnOn = sw.checked;
        var ask = (!turnOn || localStorage.getItem(CAL_PERM_KEY) === "1")
          ? Promise.resolve({ granted: true }) : cb.access();
        ask.then(function (res) {
          if (turnOn && !(res && res.granted)) {
            sw.checked = false;
            flashStatus("Do. is not allowed to read your calendars. Settings › Do. › Calendars.");
            return;
          }
          if (turnOn) { try { localStorage.setItem(CAL_PERM_KEY, "1"); } catch (e) {} }
          try { localStorage.setItem(MEETSHARE_KEY, turnOn ? "1" : "0"); } catch (e) {}
          flashStatus(turnOn
            ? "Your meetings will appear on your other devices after the next sync."
            : "Your other devices will remove your meetings at their next sync.");
          if (meetShareState.changed) meetShareState.changed();
          paintMeetShare();
        }, function () { sw.checked = false; });
      });

      if (!meetShareOn()) return;
      var v = loadMeetingsDoc(), note;
      if (!vaultActive()) note = el("p", "cal-writenote bad", "Turn on Sync first, from the Sync button at the top. Your meetings travel only inside the synced copy.");
      else if (v && !v.off) note = el("p", "cal-writenote", "On \u00b7 " + v.events.length + (v.events.length === 1 ? " meeting" : " meetings") + " in the next 8 weeks, shared with your devices. Updated whenever Do. is open on this iPhone.");
      else note = el("p", "cal-writenote", "Getting your meetings ready\u2026");
      shareBox.appendChild(note);
    }
    meetShareState.paint = function () { if (feedBox.style.display !== "none") paintMeetShare(); };

    function paintCalendars() {
      var cb = calBridge();
      if (!cb || !cb.calendars) return;
      cb.calendars().then(function (res) {
        if (!res || !res.granted || !res.calendars || !res.calendars.length) return;
        calList.textContent = "";
        calList.appendChild(el("div", "cal-feedhint", "Calendars on this phone"));
        res.calendars.forEach(function (c) {
          var row = el("label", "cal-calrow");
          var box = el("input", "cal-calbox");
          box.type = "checkbox";
          box.checked = calendarAllowed(c.title, c.account);
          box.addEventListener("change", function () {
            var now = calendarsOff();
            var legacy = now.indexOf(c.title);
            if (legacy !== -1) {
              // An old name-only entry: every calendar of this name was
              // hidden. Keep them hidden, one by one, then change this one.
              now.splice(legacy, 1);
              res.calendars.forEach(function (o) {
                if (o.title !== c.title) return;
                var ok = calKey(o.title, o.account);
                if (now.indexOf(ok) === -1) now.push(ok);
              });
            }
            var k = calKey(c.title, c.account), at = now.indexOf(k);
            if (box.checked) { if (at !== -1) now.splice(at, 1); }
            else if (at === -1) now.push(k);
            setCalendarsOff(now);
            render();
          });
          var dot = el("span", "cal-caldot");
          dot.style.background = c.colour || "#735a99";
          row.appendChild(box);
          row.appendChild(dot);
          row.appendChild(el("span", "cal-calname", c.title));
          if (c.account) row.appendChild(el("span", "cal-calacct", c.account));
          calList.appendChild(row);
        });
        calList.style.display = "";
      }).catch(function () { /* no list is better than a broken one */ });
    }

    function paintFeeds() {
      feedList.textContent = "";
      icsFeeds().forEach(function (f) {
        var row = el("div", "cal-srccard");
        var words = el("span", "cal-srcwords");
        words.appendChild(el("b", null, "Calendar link \u00b7 " + (f.name || "Calendar")));
        words.appendChild(el("small", null, f.url.replace(/^https?:\/\//, "").slice(0, 60) + " \u00b7 read again every few minutes"));
        row.appendChild(words);
        row.appendChild(removeButton("Remove", function () {
          saveIcsFeeds(icsFeeds().filter(function (x) { return x.id !== f.id; }));
          forgetLinkEvents();   // drawn with the old set of links
          flashStatus("Calendar link removed.");
          paintFeeds();
          render();
        }));
        feedList.appendChild(row);
      });
    }

    function addFeed() {
      var url = feedInput.value.trim();
      if (!url) return;
      // webcal:// is the subscribe scheme; it is https underneath and a
      // fetch cannot speak it, so it is rewritten rather than refused.
      url = url.replace(/^webcal:\/\//i, "https://");
      if (!/^https?:\/\//i.test(url)) { flashStatus("That does not look like a calendar link."); return; }
      var feeds = icsFeeds();
      feeds.push({
        id: "f" + Date.now().toString(36),
        url: url,
        name: (url.split("/").filter(Boolean).pop() || "Calendar").slice(0, 40)
      });
      saveIcsFeeds(feeds);
      feedInput.value = "";
      // Everything cached was drawn without this calendar in it.
      forgetLinkEvents();   // drawn with the old set of links
      paintFeeds();
      flashStatus("Reading that calendar\u2026");
      render();
    }
    feedAdd.addEventListener("click", addFeed);
    feedInput.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); addFeed(); }
    });

    var allDay = el("div", "cal-allday");
    panel.appendChild(allDay);

    var scroller = el("div", "cal-scroll");
    var grid = el("div", "cal-grid");
    var hoursLayer = el("div", "cal-hours");
    var itemsLayer = el("div", "cal-items");
    var nowLine = el("div", "cal-now");
    nowLine.appendChild(el("span", "cal-nowdot"));
    var nowLabel = el("span", "cal-nowlab", "");
    nowLine.appendChild(nowLabel);
    grid.appendChild(hoursLayer);
    grid.appendChild(itemsLayer);
    grid.appendChild(nowLine);
    scroller.appendChild(grid);
    panel.appendChild(scroller);

    var week = el("div", "cal-week");
    panel.appendChild(week);

    // On a free day this is a line above the hours, not a replacement for
    // them: the hours are the only thing there is to tap to add something,
    // and hiding them made an empty day the one day nothing could be added.
    var empty = el("div", "empty-state cal-free", "Nothing on this day.");
    panel.insertBefore(empty, scroller);

    var footer = el("div", "panel-footer");
    var countLabel = el("span", null, "");
    footer.appendChild(countLabel);
    panel.appendChild(footer);

    var CAL_MODE_KEY = "dia_todo_calmode_v1";
    var mode = localStorage.getItem(CAL_MODE_KEY) === "week" ? "week" : "day";
    var day = startOfDay(Date.now());
    var PX_H = 46;               // one hour of the day, in pixels
    var MIN_SLOT = 25 * 60000;   // a task is a moment; give it room to be read

    function clock(ts) {
      var d = new Date(ts);
      var h = d.getHours();
      var m = d.getMinutes();
      var local = l10nClock(h, m, true);
      if (local) return local;
      var ampm = h < 12 ? "am" : "pm";
      var h12 = h % 12 === 0 ? 12 : h % 12;
      return h12 + (m ? ":" + (m < 10 ? "0" + m : m) : "") + ampm;
    }
    function hourLabel(h) {
      var local = l10nClock(h % 24, 0, true);
      if (local) return local;
      if (h === 0 || h === 24) return "12am";
      if (h === 12) return "noon";
      return (h % 12 === 0 ? 12 : h % 12) + (h < 12 ? "am" : "pm");
    }
    function dayTitle(ts) {
      var now = Date.now();
      if (isSameDay(ts, now)) return "Today";
      if (isSameDay(ts, startOfDay(now, 1))) return "Tomorrow";
      if (isSameDay(ts, startOfDay(now, -1))) return "Yesterday";
      return new Date(ts).toLocaleDateString(undefined,
        { weekday: "short", day: "numeric", month: "short" });
    }

    // Everything with a time on it, for one day. A task is a moment, or
    // (1.7) a block as long as it was given, kept to its own day; an all day
    // one is marked allDay and goes above the hours. A scheduled task is a
    // window, and is clipped to the day so a run that crosses midnight shows
    // on both of its days rather than neither.
    function itemsFor(dayStart) {
      var dayEnd = startOfDay(dayStart, 1);
      var out = [];
      taskLists().forEach(function (l) {
        loadTasks(l.storageKey).forEach(function (t) {
          if (t.done || t.deleted || !t.due) return;
          if (t.due < dayStart || t.due >= dayEnd) return;
          var sp = taskSpan(t);
          out.push({ kind: "task", text: t.text,
                     start: sp.allDay ? dayStart : t.due, end: sp.allDay ? dayEnd : Math.min(sp.end, dayEnd),
                     allDay: sp.allDay, due: t.due,
                     listId: l.id, listTitle: l.title, tint: l.tint || "amber",
                     zone: tzNote(t.due, t.tz) });
        });
      });
      // repeating ones (1.5): each time that day not yet ticked, like a task
      repDueBetween(dayStart, dayEnd).forEach(function (r) {
        out.push({ kind: "task", text: r.w.name, start: r.at, end: r.at,
                   listId: "runs", listTitle: builtinName("runs").title,
                   tint: tintFor("runs", "amber") || "amber" });
      });
      loadScheduled().forEach(function (w) {
        if (isRepeating(w) || w.deleted || !w.dueAt || wsFinished(w)) return;
        var from = (typeof w.startAt === "number") ? w.startAt : w.dueAt;
        if (w.dueAt < dayStart || from >= dayEnd) return;
        out.push({ kind: "sched", text: w.name,
                   start: Math.max(from, dayStart), end: Math.min(w.dueAt, dayEnd),
                   listId: "runs", listTitle: builtinName("runs").title,
                   tint: tintFor("runs", "amber") });
      });
      // Real meetings, read from the calendar you already connected. They
      // are not Do.'s to change, so they carry no listId and tapping one
      // tells you about it rather than taking you somewhere.
      var imported = importedShown();
      if (imported) {
        imported.events.forEach(function (ev) {
          if (ev.allDay) return;
          if (isOwnEcho(ev.summary, imported.name)) return;
          if (isCancelled(ev.summary)) return;
          icsExpand(ev, dayStart, dayEnd).forEach(function (ts) {
            var span = (ev.end || ev.start) - ev.start;
            out.push({ kind: "event", text: ev.summary || "(no title)",
                       start: Math.max(ts, dayStart),
                       end: Math.min(ts + (span || 1800000), dayEnd),
                       listId: null, listTitle: ev.where || imported.name,
                       tint: "violet",
                       ev: { subject: ev.summary, start: ts, end: ts + (span || 1800000),
                             where: ev.where, calendar: imported.name,
                             account: "Imported file", editable: false } });
          });
        });
      }
      msEventsFor(dayStart).forEach(function (ev) {
        if (ev.allDay) return;            // the strip above handles those
        if (ev.end <= dayStart || ev.start >= dayEnd) return;
        out.push({ kind: "event", text: ev.subject,
                   start: Math.max(ev.start, dayStart),
                   end: Math.min(ev.end, dayEnd),
                   listId: null, listTitle: ev.where || ev.calendar || "Calendar",
                   tint: "violet", ev: ev });
      });
      out.sort(function (a, b) { return (a.start - b.start) || (a.end - b.end); });
      // Last, and over everything: the sources are independent and can each
      // hold the same meeting.
      return dedupeEvents(out);
    }

    // ── An elastic day ──────────────────────────────────────────────────
    // Two requirements that look opposed. The whole day has to be there, or
    // there is no 9pm to read and no 9pm to click — a calendar that shows
    // only the hours it already knows about cannot be used to add anything
    // outside them. And the day should not be mostly emptiness: twenty-four
    // equal hours on a phone is four in the morning taking up as much of
    // your screen as the meeting you are late for.
    //
    // So the hours are not equal. An hour with something in it gets its
    // full height; an empty one shrinks to a line. Every hour still exists,
    // still has a label, and can still be tapped — it just stops charging
    // rent it has not earned. A quiet day collapses to something you can
    // see at once, and a packed day looks exactly as it did.
    //
    // Everything downstream goes through yFor and tsFor rather than
    // multiplying by a constant, because once the hours differ there is no
    // constant to multiply by. That is the whole of the complexity here.
    // An empty hour is a ruled line and a label, nothing more — it exists
    // to be found and tapped, not to be looked at. A busy hour is the
    // thing you came for. The ratio between these two numbers is the whole
    // argument: what you have on is worth four times what you have not.
    var QUIET_H = 11;        // an hour with nothing in it
    var BUSY_H = 52;         // an hour with something in it

    function layoutFor(list) {
      var busy = [];
      var h;
      for (h = 0; h < 24; h++) busy[h] = false;

      list.forEach(function (it) {
        var from = Math.floor((it.start - day) / 3600000);
        // The slot is what the item actually occupies on screen, so a
        // moment marks its own hour rather than nothing at all.
        var to = Math.floor((Math.max(it.end, it.start + it.slot) - day - 1) / 3600000);
        for (var x = Math.max(0, from); x <= Math.min(23, to); x++) busy[x] = true;
      });
      // A day with nothing in it would be twenty-four slivers, too small to
      // aim at. Its waking hours open up instead, so any of them can be
      // tapped to put something there.
      if (!list.length) for (h = 7; h < 22; h++) busy[h] = true;
      // The hour you are in is never shrunk: the now line needs somewhere
      // to sit, and the current hour is the one most likely to be read.
      if (isSameDay(Date.now(), day)) busy[new Date().getHours()] = true;

      var busyCount = 0;
      for (h = 0; h < 24; h++) if (busy[h]) busyCount++;

      // Spare room goes to the hours that have something in them.
      //
      // Compressing the empty hours left the grid shorter than the panel,
      // which traded one kind of empty space for another: a wall of
      // nothing below midnight instead of between four and nine in the
      // morning. A calendar should fill the space it is given, so whatever
      // is left over is shared out among the busy hours — which makes the
      // meetings bigger and easier to read, rather than making the night
      // longer.
      var room = scroller.clientHeight - 2;
      var plain = busyCount * BUSY_H + (24 - busyCount) * QUIET_H;
      var grow = 0;
      if (room > plain && busyCount > 0) {
        grow = (room - plain) / busyCount;
        // Past a point an hour that tall stops reading as an hour.
        grow = Math.min(grow, 150 - BUSY_H);
      }

      var tops = [0];
      for (h = 0; h < 24; h++) {
        tops[h + 1] = tops[h] + (busy[h] ? BUSY_H + grow : QUIET_H);
      }
      return { busy: busy, tops: tops, height: tops[24] };
    }

    // A moment in the day to a position on the grid.
    function yFor(ts, L) {
      var mins = (ts - day) / 60000;
      if (mins < 0) return 0;
      if (mins >= 1440) return L.height;
      var h = Math.floor(mins / 60);
      var frac = (mins - h * 60) / 60;
      return L.tops[h] + frac * (L.tops[h + 1] - L.tops[h]);
    }

    // And back again, for a tap. Walks the hours rather than dividing,
    // because the bands are different sizes.
    function tsFor(y, L) {
      var h = 0;
      while (h < 23 && y >= L.tops[h + 1]) h++;
      var band = L.tops[h + 1] - L.tops[h];
      var frac = band > 0 ? (y - L.tops[h]) / band : 0;
      frac = Math.max(0, Math.min(0.999, frac));
      // A shrunken hour is too small to aim within, so it snaps to itself.
      // A full one snaps to the quarter, which is how people say times.
      var mins = L.busy[h]
        ? h * 60 + Math.round((frac * 60) / 15) * 15
        : h * 60;
      return day + Math.max(0, Math.min(1440 - 15, mins)) * 60000;
    }

    // Two things at the same hour sit side by side rather than on top of
    // each other. Lanes are assigned greedily, which is all this needs:
    // a day with enough overlap to defeat it is not a day a phone can show.
    function lanes(list) {
      var ends = [];
      var most = 1;
      list.forEach(function (it) {
        it.slot = Math.max(it.end - it.start, MIN_SLOT);
        var lane = 0;
        while (ends[lane] !== undefined && ends[lane] > it.start) lane++;
        ends[lane] = it.start + it.slot;
        it.lane = lane;
        most = Math.max(most, lane + 1);
      });
      return most;
    }

    function placeNow(s) {
      if (mode !== "day" || !isSameDay(Date.now(), day)) {
        nowLine.style.display = "none";
        return;
      }
      nowLine.style.display = "block";
      nowLine.style.top = Math.round(yFor(Date.now(), s)) + "px";
      nowLabel.textContent = clock(Date.now());
    }

    var lastSpan = null;
    function render() {
      if (composer && +composer.getAttribute("data-day") !== +day) closeComposer();
      if (mode === "week") {
        week.style.display = "";
        scroller.style.display = "none";
        empty.style.display = "none";
        allDay.style.display = "none";
        ensureExternalEvents(startOfWeek(day), 7, render);
        renderWeek();
        return;
      }
      week.style.display = "none";
      // Before anything is measured. The layout asks how tall the scroller
      // is, and a display:none box is zero tall — which is how an entire
      // day came to be sized for a container with no height, every single
      // render, and the surplus it should have shared out never existed.
      // The empty case re-hides it further down.
      scroller.style.display = "";
      ensureExternalEvents(day, 1, render);
      var list = itemsFor(day);
      // all day tasks (1.7) sit with the all day meetings, above the hours
      var wholeTasks = list.filter(function (it) { return it.allDay; });
      list = list.filter(function (it) { return !it.allDay; });
      lanes(list);                     // sets .slot, which the layout needs
      // before the day is measured, because the line takes room from it
      empty.style.display = list.length ? "none" : "";
      empty.textContent = (isSameDay(day, Date.now())
        ? "Nothing with a time on it today."
        : "Nothing on " + dayTitle(day).replace(/^(Tomorrow|Yesterday)$/, function (w) { return w.toLowerCase(); }) + ".") + " Tap an hour to add something.";

      allDay.textContent = "";
      var whole = msEventsFor(day).filter(function (e) { return e.allDay; });
      whole.forEach(function (ev) {
        var chip = el("button", "cal-allchip", ev.subject);
        chip.title = "All day \u00b7 " + ev.subject;
        chip.addEventListener("click", function () { showEvent(ev); });
        allDay.appendChild(chip);
      });
      wholeTasks.forEach(function (it) {
        var chip = el("button", "cal-allchip cal-alltask", it.text);
        chip.style.setProperty("--item", tint(it.tint).solid);
        chip.title = "All day \u00b7 " + it.text + "  \u00b7  " + it.listTitle;
        chip.addEventListener("click", function () {
          setMobileTab(it.listId);
          flashStatus(it.text + " \u2014 " + it.listTitle);
        });
        allDay.appendChild(chip);
      });
      allDay.style.display = (whole.length || wholeTasks.length) ? "" : "none";
      var s = layoutFor(list);
      lastSpan = s;
      grid.style.height = s.height + "px";

      hoursLayer.textContent = "";
      for (var h = 0; h <= 24; h++) {
        var quiet = h < 24 && !s.busy[h];
        // Label every other sliver when they come in a run, so the
        // remaining ones have room to be read.
        var mute = quiet && h > 0 && !s.busy[h - 1] && (h % 2 === 1);
        var line = el("div", "cal-hour" + (quiet ? " quiet" : "") + (mute ? " mute" : ""));
        line.style.top = s.tops[h] + "px";
        line.appendChild(el("span", "cal-hourlab", hourLabel(h)));
        hoursLayer.appendChild(line);
      }

      itemsLayer.textContent = "";
      var n = lanes(list);
      list.forEach(function (it) {
        var top = yFor(it.start, s);
        var h = Math.max(yFor(Math.max(it.end, it.start + it.slot), s) - top - 3, 23);
        var box = el("button", "cal-item cal-" + it.kind);
        box.style.top = Math.round(top) + "px";
        box.style.height = Math.round(h) + "px";
        box.style.left = (it.lane * (100 / n)) + "%";
        box.style.width = "calc(" + (100 / n) + "% - 4px)";
        // Three meetings at once on a phone is three columns of about a
        // hundred pixels, and a title in a hundred pixels is four words
        // and an ellipsis. When a lane gets that narrow the time label
        // goes: the block's position on the grid already says when it is,
        // so the only thing it is adding is the reason you cannot read
        // what the meeting is.
        if (itemsLayer.clientWidth / n < 150) box.classList.add("tight");
        // Half an hour is too short to stack the time over the title: the
        // title was cut off below the block, leaving only "9:30am-10am".
        // One line, time then title, is what fits.
        else if (h < 46) box.classList.add("oneline");
        box.style.setProperty("--item", tint(it.tint).solid);
        if (it.end > it.start && it.end - it.start >= MIN_SLOT) box.classList.add("cal-block");
        var rightNow = Date.now();
        var today = isSameDay(day, rightNow);
        // Running right now: not past, not future, and the only thing on
        // the grid that should be asking for your eye.
        if (today && it.start <= rightNow && it.end > rightNow) box.classList.add("cal-live");
        else if (it.start < rightNow && today) box.classList.add("cal-past");
        var when = el("span", "cal-when", clock(it.start) +
          (it.end - it.start >= MIN_SLOT ? "\u2013" + clock(it.end) : ""));
        box.appendChild(when);
        box.appendChild(el("span", "cal-text", it.text));
        // typed with a zone: the time as it reads there, after the title,
        // and the first thing to give way when the row is short of room
        if (it.zone) box.appendChild(el("span", "cal-tz", "\u00b7 " + it.zone));
        box.title = it.text + "  \u00b7  " + it.listTitle + (it.zone ? "  \u00b7  " + it.zone : "");
        box.addEventListener("click", function () {
          if (it.ev) { showEvent(it.ev); return; }
          if (!it.listId) { flashStatus(clock(it.start) + " \u2014 " + it.text); return; }
          setMobileTab(it.listId);
          flashStatus(it.text + " \u2014 " + it.listTitle + (it.zone ? " \u00b7 " + it.zone : ""));
        });
        itemsLayer.appendChild(box);
      });

      placeNow(s);
      paintSource();
      paintStrip();
      dayBtn.textContent = dayTitle(day);
      dayBtn.classList.toggle("away", !isSameDay(day, Date.now()));
      todayBtn.hidden = isSameDay(day, Date.now());
      var things = list.length + wholeTasks.length;
      headCount.textContent = String(things);
      countLabel.textContent = things
        ? things + (things === 1 ? " thing" : " things")
        : "clear";
    }

    // ── Week: seven days stacked, each with its own short agenda ────────
    function startOfWeek(ts) {
      var d = new Date(ts);
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - ((d.getDay() - weekStartDay() + 7) % 7));   // Sunday or Monday, as chosen (1.8)
      return d.getTime();
    }

    function renderWeek() {
      var from = startOfWeek(day);
      week.textContent = "";
      var total = 0;
      for (var i = 0; i < 7; i++) {
        var d0 = startOfDay(from, i);
        var list = itemsFor(d0);
        total += list.length;
        var today = isSameDay(d0, Date.now());

        var dayBox = el("div", "cal-wday" + (today ? " is-today" : "") +
                                (list.length ? "" : " is-empty"));
        var head = el("button", "cal-whead");
        var dd = new Date(d0);
        head.appendChild(el("span", "cal-wname",
          dd.toLocaleDateString(undefined, { weekday: "short" })));
        head.appendChild(el("span", "cal-wnum", String(dd.getDate())));
        if (list.length) head.appendChild(el("span", "cal-wcount", String(list.length)));
        // Tapping a day is how you get from "what is this week" to "what is
        // this day", which is the only reason to look at a week.
        (function (target) {
          head.addEventListener("click", function () {
            day = target;
            setMode("day");
          });
        })(d0);
        dayBox.appendChild(head);

        var lines = el("div", "cal-wlines");
        if (!list.length) {
          lines.appendChild(el("span", "cal-wnone", "\u2014"));
        } else {
          list.forEach(function (it) {
            var line = el("button", "cal-wline" + (it.kind === "event" ? " cal-event-line" : ""));
            line.style.setProperty("--item", tint(it.tint).solid);
            if ((it.allDay ? it.end : it.start) < Date.now()) line.classList.add("cal-past");
            // a task with a length (1.7) says until when; an all day one says so
            line.appendChild(el("span", "cal-wtime", it.allDay ? T("All day")
              : clock(it.start) + (it.kind === "task" && it.end - it.start >= MIN_SLOT ? "\u2013" + clock(it.end) : "")));
            line.appendChild(el("span", "cal-wtext", it.text));
            if (it.zone) line.appendChild(el("span", "cal-tz", "\u00b7 " + it.zone));
            line.title = it.text + "  \u00b7  " + it.listTitle + (it.zone ? "  \u00b7  " + it.zone : "");
            line.addEventListener("click", function () {
              if (it.ev) { showEvent(it.ev); return; }
              if (!it.listId) { flashStatus(clock(it.start) + " \u2014 " + it.text); return; }
              setMobileTab(it.listId);
              flashStatus(it.text + " \u2014 " + it.listTitle + (it.zone ? " \u00b7 " + it.zone : ""));
            });
            lines.appendChild(line);
          });
        }
        dayBox.appendChild(lines);
        week.appendChild(dayBox);
      }
      var label = new Date(from).toLocaleDateString(undefined, { day: "numeric", month: "short" }) +
        " \u2013 " + new Date(startOfDay(from, 6)).toLocaleDateString(undefined, { day: "numeric", month: "short" });
      dayBtn.textContent = isSameDay(startOfWeek(Date.now()), from) ? "This week" : label;
      dayBtn.classList.toggle("away", !isSameDay(startOfWeek(Date.now()), from));
      todayBtn.hidden = isSameDay(startOfWeek(Date.now()), from);
      paintSource();
      paintStrip();
      headCount.textContent = String(total);
      countLabel.textContent = total
        ? total + (total === 1 ? " thing this week" : " things this week")
        : "clear week";
    }

    function setMode(next) {
      mode = next;
      try { localStorage.setItem(CAL_MODE_KEY, mode); } catch (e) {}
      dayTab.classList.toggle("on", mode === "day");
      weekTab.classList.toggle("on", mode === "week");
      render();
      if (mode === "day") setTimeout(landSomewhereUseful, 0);
    }
    dayTab.addEventListener("click", function () { setMode("day"); });
    weekTab.addEventListener("click", function () { setMode("week"); });

    // ── Tapping an empty slot makes something there ─────────────────────
    // The calendar stays a view of the lists rather than a second place
    // that owns dates: this writes a task into a real list, with a due
    // date, exactly as typing it into that list would. The only thing the
    // calendar contributes is the time you pointed at.
    var CAL_LIST_KEY = "dia_todo_callist_v1";
    var composer = null, composerMark = null, composerFit = null;

    function closeComposer() {
      if (composer) { composer.remove(); composer = null; }
      if (composerMark) { composerMark.remove(); composerMark = null; }
      if (composerFit && window.visualViewport) {
        window.visualViewport.removeEventListener("resize", composerFit);
        window.visualViewport.removeEventListener("scroll", composerFit);
      }
      composerFit = null;
    }

    function defaultList() {
      var lists = taskLists();
      var saved = localStorage.getItem(CAL_LIST_KEY);
      var found = lists.filter(function (l) { return l.id === saved; })[0];
      // on the free plan, the list it can add to
      if (found && typeof freeBlock === "function" && freeBlock(found.id)) found = null;
      return found || lists[0];
    }

    function openComposer(ts) {
      closeComposer();
      if (!lastSpan) return;
      var chosen = defaultList();
      if (!chosen) return;

      // On a touch screen the keyboard covers the lower half of the screen,
      // and a box drawn at the hour you tapped was usually under it: you
      // could not see what you were typing. There the box is a sheet held
      // just above the keyboard, and the grid keeps a line at the chosen
      // time. With a mouse and a real keyboard it stays in the grid.
      var docked = !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
      composer = el("div", "cal-new" + (docked ? " docked" : ""));
      composer.setAttribute("data-day", String(+day));
      composer.style.setProperty("--item", tint(chosen.tint || "amber").solid);
      if (docked) {
        composerMark = el("div", "cal-newmark");
        composerMark.style.setProperty("--item", tint(chosen.tint || "amber").solid);
        itemsLayer.appendChild(composerMark);
      }
      function placeAt() {
        var y = Math.round(yFor(ts, lastSpan));
        if (composerMark) {
          composerMark.style.top = y + "px";
          composerMark.textContent = "+ " + clock(ts);
        } else {
          composer.style.top = y + "px";
        }
      }
      function keepTyping() {
        try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
      }

      // With the keyboard up on a phone the sheet covers the grid, so it
      // says itself which day the task goes on.
      if (docked) composer.appendChild(el("div", "cal-newday", "New task \u00b7 " + dayTitle(day)));
      var head = el("div", "cal-newhead");
      // The tap chose the hour; these choose the quarter. A slot on a phone
      // is too small to aim at 4:15 rather than 4:00, so the time is nudged
      // here, fifteen minutes a tap, instead of by tapping again and hoping.
      var timeLab = el("span", "cal-newtime", clock(ts));
      function nudge(mins) {
        var next = ts + mins * 60000;
        if (next < day || next > day + (1440 - 15) * 60000) return;
        ts = next;
        timeLab.textContent = clock(ts);
        input.placeholder = "What happens at " + clock(ts) + "?";
        placeAt();
        if (lenPick) lenPick.sync();
        keepTyping();
      }
      function stepper(label, mins, title) {
        var b = el("button", "cal-nudge", label);
        b.type = "button";
        b.title = title;
        b.setAttribute("aria-label", title);
        // keeps the keyboard up: a button that took the focus would close the box
        b.addEventListener("mousedown", function (e) { e.preventDefault(); });
        b.addEventListener("click", function () { nudge(mins); });
        return b;
      }
      var timeBox = el("span", "cal-timebox");
      timeBox.appendChild(stepper("\u2212", -15, "15 minutes earlier"));
      timeBox.appendChild(timeLab);
      timeBox.appendChild(stepper("+", 15, "15 minutes later"));
      head.appendChild(timeBox);
      // Which list it lands in, chosen here rather than assumed, because a
      // task in the wrong list is worse than no task at all.
      var chips = el("div", "cal-chips");
      taskLists().forEach(function (l) {
        var chip = el("button", "cal-chip" + (l.id === chosen.id ? " on" : ""), l.title);
        chip.style.setProperty("--chip", tint(l.tint || "amber").solid);
        chip.addEventListener("mousedown", function (e) { e.preventDefault(); });
        chip.addEventListener("click", function () {
          chosen = l;
          localStorage.setItem(CAL_LIST_KEY, l.id);
          composer.style.setProperty("--item", tint(l.tint || "amber").solid);
          if (composerMark) composerMark.style.setProperty("--item", tint(l.tint || "amber").solid);
          [].forEach.call(chips.children, function (c) { c.classList.remove("on"); });
          chip.classList.add("on");
          keepTyping();
        });
        chips.appendChild(chip);
      });
      head.appendChild(chips);
      composer.appendChild(head);

      var input = el("input", "cal-newinput");
      input.type = "text";
      input.placeholder = "What happens at " + clock(ts) + "?";
      input.setAttribute("enterkeyhint", "done");
      composer.appendChild(input);

      // How long it lasts (1.7). Left alone it is the 15 minutes it always
      // was; the buttons keep the keyboard up, like the ones above.
      var len = null;
      var lenPick = lengthPicker(function () { return ts; }, null, function (v) { len = v; }, true);
      lenPick.node.classList.add("show", "cal-len");
      composer.appendChild(lenPick.node);

      // Saying how it is saved, and a button that does it: Return was the
      // only way, and nothing on the screen said so.
      var foot = el("div", "cal-newfoot");
      foot.appendChild(el("span", "cal-newhint", "Return saves"));
      function action(label, cls, fn) {
        var b = el("button", "cal-newbtn" + (cls ? " " + cls : ""), label);
        b.type = "button";
        b.addEventListener("mousedown", function (e) { e.preventDefault(); });
        b.addEventListener("click", fn);
        foot.appendChild(b);
        return b;
      }
      action("Cancel", "", function () { closeComposer(); });
      var okBtn = action("Save", "save", function () { save(); });
      okBtn.disabled = true;
      input.addEventListener("input", function () { okBtn.disabled = !input.value.trim(); });
      composer.appendChild(foot);

      function save() {
        var text = input.value.trim();
        if (!text) { keepTyping(); return; }   // nothing to save yet: stay open
        if (!mayAdd(chosen.id)) { keepTyping(); return; }   // the free plan: what was typed stays
        closeComposer();
        var key = chosen.storageKey;
        var arr = loadTasks(key);
        var made = {
          text: text,
          done: false,
          id: "n" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
          mt: Date.now(),
          due: ts
        };
        setTaskLength(made, len);
        arr.push(made);
        saveTasks(key, arr);          // this refreshes the calendar itself
        panelReloaders.forEach(function (r) { r(); });
        rateAdded();
        ensureNotifyPermission();
        flashStatus(text + " \u2014 " + clock(ts) + ", " + chosen.title);
      }

      input.addEventListener("keydown", function (e) {
        if (e.key === "Enter") { e.preventDefault(); save(); }
        else if (e.key === "Escape") { e.preventDefault(); closeComposer(); }
      });
      // A tap elsewhere on an empty box is a change of mind, and costs
      // nothing. Once something is typed it stays, even if the keyboard is
      // put away, until it is saved or cancelled: losing a half-written
      // line to a stray tap is worse than a box left open.
      input.addEventListener("blur", function () {
        setTimeout(function () {
          if (composer && !composer.contains(document.activeElement) && !input.value.trim()) closeComposer();
        }, 120);
      });

      if (docked) {
        document.body.appendChild(composer);
        // held above the keyboard: the visible part of the page shrinks
        // when it opens, and the sheet follows it
        composerFit = function () {
          if (!composer) return;
          var vv = window.visualViewport;
          var hidden = vv ? Math.max(0, window.innerHeight - (vv.offsetTop + vv.height)) : 0;
          composer.style.bottom = Math.round(hidden + 10) + "px";
        };
        composerFit();
        if (window.visualViewport) {
          window.visualViewport.addEventListener("resize", composerFit);
          window.visualViewport.addEventListener("scroll", composerFit);
        }
        // the line at the chosen time near the top of the grid, where it is
        // seen once the keyboard is put away
        scroller.scrollTop = Math.max(0, yFor(ts, lastSpan) - 6);
      } else {
        itemsLayer.appendChild(composer);
      }
      placeAt();
      keepTyping();
    }

    itemsLayer.addEventListener("click", function (e) {
      if (mode !== "day") return;
      if (e.target !== itemsLayer) return;     // a tap on an item is not a tap on the day
      if (!lastSpan) return;
      var box = itemsLayer.getBoundingClientRect();
      openComposer(tsFor(e.clientY - box.top, lastSpan));
    });

    function paintConnect() {
      if (!calBridge()) { connectBtn.style.display = "none"; return; }
      var linked = icsFeeds().length;
      var reading = localStorage.getItem(CAL_PERM_KEY) === "1";
      connectBtn.style.display = "";
      if (linked || reading) {
        connectBtn.textContent = "Calendars" + (linked ? " \u00b7 " + linked + " linked" : "");
        connectBtn.className = "cal-connect quiet";
      } else {
        connectBtn.textContent = "+ Connect a calendar";
        connectBtn.className = "cal-connect";
      }
    }
    function paintSource() {
      paintConnect();
      // Inside the app the calendars come from the phone, so the advice is
      // iOS Settings rather than an app registration. Giving someone the
      // wrong instruction is worse than giving them none.
      if (calBridge()) {
        // Before the first Allow there is nothing to show and no reason
        // given. A permission sheet that appears out of nowhere gets
        // declined, and a declined calendar is a blank app with no
        // explanation — so the offer is made in words first.
        if (!nativeAsked && localStorage.getItem(CAL_PERM_KEY) !== "1") {
          source.textContent = "Show your real day \u2014 tap to let Do. read this phone's calendars";
          source.className = "cal-source invite";
          source.style.display = "";
          return;
        }
        if (msEvState === "no calendar permission") {
          source.textContent = "Calendar access is off \u2014 Settings \u203a Do. \u203a Calendars";
          source.className = "cal-source bad";
          source.style.display = "";
          return;
        }
        if (msEvState && msEvState !== "off") {
          source.textContent = "Meetings could not load (" + msEvState + ")";
          source.className = "cal-source bad";
          source.style.display = "";
          return;
        }
        // Working — but not silent. Hiding this was tidy right up to the
        // moment somebody wanted to switch a calendar off, because it is
        // the only door to that list. Quiet and present beats tidy and
        // unreachable.
        // The button beside Day / Week is the door now. The line stays
        // only while it has something to say: that calendars are hidden.
        var off = calendarsOff().length;
        source.textContent = off
          ? "Calendars \u2014 " + off + " hidden, tap to choose"
          : "Calendars \u2014 tap to choose which ones show";
        source.className = "cal-source";
        source.style.display = off ? "" : "none";
        return;
      }
      if (!msConnected()) {
        var imp = importedEvents();
        source.textContent = sharedMeetings()
          ? "Meetings from your iPhone" + (icsFeeds().length ? " and " + icsFeeds().length + " linked" : "") +
            (imp ? " \u00b7 an old imported file is hidden \u2014 tap to remove it" : " \u2014 tap to manage")
          : imp
          ? (icsFeeds().length ? "Calendars: " + icsFeeds().length + " linked, and an imported file" : "Imported file") +
            " from " + new Date(imp.at || Date.now()).toLocaleDateString(undefined, { day: "numeric", month: "short" }) + ", does not update \u2014 tap to manage"
          : icsFeeds().length
          ? "Calendars: " + icsFeeds().length + " linked \u2014 tap to manage"
          : "Only your tasks \u2014 meetings come from your iPhone, tap to see how";
        source.className = "cal-source off";
        source.style.display = "";
        return;
      }
      if (msEvState && msEvState !== "off") {
        source.textContent = "Meetings could not load (" + msEvState + ") \u2014 tap to check";
        source.className = "cal-source bad";
        source.style.display = "";
        return;
      }
      source.style.display = "none";   // working: say nothing
    }
    msEvListeners.push(function () { paintSource(); });

    function go(days) {
      closeComposer();
      day = startOfDay(day, mode === "week" ? days * 7 : days);
      render();
      // Midnight is never the part of a day anybody wants to see first.
      // Today opens where you are; any other day opens at the morning.
      if (mode === "day") setTimeout(landSomewhereUseful, 0);
    }

    function landSomewhereUseful() {
      if (!lastSpan) return;
      if (isSameDay(Date.now(), day)) { scrollToNow(); return; }
      // The first thing on the day, or the morning if the day is empty.
      scroller.scrollTop = Math.max(0, (lastSpan.tops[7] || 0) - 20);
    }
    prev.addEventListener("click", function () { closeMonth(); go(-1); });
    next.addEventListener("click", function () { closeMonth(); go(1); });
    function backToToday() {
      closeMonth();
      day = startOfDay(Date.now());
      render();
      scrollToNow();
    }
    todayBtn.addEventListener("click", backToToday);

    // ── The month ───────────────────────────────────────────────────────
    var monthAt = 0;
    function firstOfMonth(ts, plus) {
      var d = new Date(ts);
      d.setHours(0, 0, 0, 0); d.setDate(1);
      if (plus) d.setMonth(d.getMonth() + plus);
      return d.getTime();
    }
    function paintMonth() {
      month.textContent = "";
      var now = Date.now(), m = new Date(monthAt).getMonth();
      var head = el("div", "cal-mhead");
      var mp = el("button", "cal-mstep", "\u2039"), mn = el("button", "cal-mstep", "\u203a");
      mp.type = mn.type = "button";
      mp.setAttribute("aria-label", "Previous month"); mn.setAttribute("aria-label", "Next month");
      mp.addEventListener("click", function () { monthAt = firstOfMonth(monthAt, -1); paintMonth(); });
      mn.addEventListener("click", function () { monthAt = firstOfMonth(monthAt, 1); paintMonth(); });
      head.appendChild(mp);
      head.appendChild(el("div", "cal-mtitle", new Date(monthAt).toLocaleDateString(undefined, { month: "long", year: "numeric" })));
      head.appendChild(mn);
      month.appendChild(head);
      var grid = el("div", "cal-mgrid"), s0 = startOfWeek(monthAt);
      for (var i = 0; i < 7; i++) {
        grid.appendChild(el("span", "cal-mdow", new Date(startOfDay(s0, i)).toLocaleDateString(undefined, { weekday: "narrow" })));
      }
      for (var w = 0; w < 6; w++) {
        var ws = startOfDay(s0, w * 7);
        if (w > 0 && new Date(ws).getMonth() !== m) break;      // the month has ended
        for (var j = 0; j < 7; j++) {
          var d0 = startOfDay(ws, j), dd = new Date(d0), n = itemsFor(d0).length;
          var b = el("button", "cal-mday");
          b.type = "button";
          if (dd.getMonth() !== m) b.classList.add("out");
          if (isSameDay(d0, now)) b.classList.add("today");
          if (isSameDay(d0, day)) b.classList.add("on");
          b.appendChild(el("span", "cal-mnum", String(dd.getDate())));
          var dots = el("span", "cal-sdots");
          for (var k = 0; k < Math.min(n, 3); k++) dots.appendChild(el("i", null));
          b.appendChild(dots);
          b.setAttribute("aria-label", dd.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) +
                         (n ? ", " + n + (n === 1 ? " thing" : " things") : ""));
          (function (target) {
            b.addEventListener("click", function () {
              closeMonth();
              day = target;
              if (mode !== "day") setMode("day");
              else { render(); landSomewhereUseful(); }
            });
          })(d0);
          grid.appendChild(b);
        }
      }
      month.appendChild(grid);
      // 1.8: which day the weeks start on, here and in the week view and the widget
      var ws0 = weekStartDay(), wsRow = el("div", "cal-wstart");
      wsRow.appendChild(el("span", "cal-wstart-lab", "Week starts on"));
      [0, 1].forEach(function (d) {
        var ref = new Date(2026, 11, 13 + d);          // a Sunday, then a Monday
        var b = el("button", "cal-wstart-btn" + (d === ws0 ? " on" : ""), ref.toLocaleDateString(LANG_LOCALE || undefined, { weekday: "long" }));
        b.type = "button";
        b.setAttribute("aria-pressed", d === ws0 ? "true" : "false");
        b.addEventListener("click", function () {
          try { localStorage.setItem(WEEKSTART_KEY, String(d)); } catch (e) {}
          paintMonth();
          render();
          if (typeof remindersApply === "function") remindersApply();     // the month widget too
        });
        wsRow.appendChild(b);
      });
      month.appendChild(wsRow);
      if (!isSameDay(day, now) || firstOfMonth(now) !== monthAt) {
        var back = el("button", "cal-mtoday", "Today");
        back.type = "button";
        back.addEventListener("click", backToToday);
        month.appendChild(back);
      }
    }
    function openMonth() {
      closeComposer();
      monthAt = firstOfMonth(day);
      paintMonth();
      month.hidden = false;
      dayBtn.setAttribute("aria-expanded", "true");
      panel.classList.add("month-open");
    }
    function closeMonth() {
      if (month.hidden) return;
      month.hidden = true;
      dayBtn.setAttribute("aria-expanded", "false");
      panel.classList.remove("month-open");
    }
    dayBtn.addEventListener("click", function () { if (month.hidden) openMonth(); else closeMonth(); });
    // a tap anywhere else closes it, as a picker does. Inside the calendar
    // that tap only closes it: landing on an hour under it would otherwise
    // start a new task there. Elsewhere (Search, Menu, another list) it
    // goes on to do what it was for.
    document.addEventListener("click", function (e) {
      if (month.hidden || month.contains(e.target) || dayBtn.contains(e.target)) return;
      closeMonth();
      if (panel.contains(e.target)) { e.stopPropagation(); e.preventDefault(); }
    }, true);

    // Opening on 8am when it is four in the afternoon is a calendar showing
    // you the part of the day you cannot change.
    function scrollToNow() {
      if (!lastSpan || !isSameDay(Date.now(), day)) return;
      scroller.scrollTop = Math.max(0, Math.round(yFor(Date.now(), lastSpan)) - 90);
    }

    // A fold, an unfold or a keyboard changes the height of the scroller,
    // and the browser does not keep your place through it — which on a
    // folding phone means unfolding lands you at midnight, every time.
    // How tall an hour should be depends on how much room there is, and
    // that is only known once the box exists. A resize listener is not
    // enough: the very first render happens before the panel has been laid
    // out, so the day was sized for a scroller that had no height yet and
    // the difference stayed blank below the grid — the exact empty space
    // all of this was meant to remove.
    //
    // So watch the box itself. It fires when the layout settles, when the
    // window changes, and when a phone is unfolded. No loop: the grid's
    // height changes, the scroller's does not — it is flex-sized by the
    // panel.
    var relandTimer = null;
    var lastRoom = 0;
    function onRoomChanged() {
      if (mode !== "day") return;
      var room = scroller.clientHeight;
      if (!room || Math.abs(room - lastRoom) < 4) return;
      lastRoom = room;
      clearTimeout(relandTimer);
      relandTimer = setTimeout(function () {
        render();
        landSomewhereUseful();
      }, 60);
    }
    if (window.ResizeObserver) {
      new ResizeObserver(onRoomChanged).observe(scroller);
    } else {
      window.addEventListener("resize", onRoomChanged);
    }

    // Keys, for the laptop. The calendar you already live in is driven
    // from the keyboard, and once a calendar fills the window reaching for
    // the mouse to step a day is a small insult. Only when the calendar is
    // actually on screen, and never while something is being typed into.
    document.addEventListener("keydown", function (e) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      var t = e.target;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (document.querySelector(".modal-overlay.show")) return;
      // the month closes wherever it is open, the calendar full-screen or not
      if (e.key === "Escape" && !month.hidden) { e.preventDefault(); closeMonth(); return; }
      if (!panel.classList.contains("expanded") ||
          getComputedStyle(panel).display === "none") return;

      var k = e.key.toLowerCase();
      if (k === "d" && mode !== "day") { e.preventDefault(); setMode("day"); }
      else if (k === "w" && mode !== "week") { e.preventDefault(); setMode("week"); }
      else if (k === "t") { e.preventDefault(); day = startOfDay(Date.now()); render(); landSomewhereUseful(); }
      else if (e.key === "ArrowLeft" || k === "[") { e.preventDefault(); go(-1); }
      else if (e.key === "ArrowRight" || k === "]") { e.preventDefault(); go(1); }
    });

    calReloaders.push(render);
    panelReloaders.push(render);
    dayTab.classList.toggle("on", mode === "day");
    weekTab.classList.toggle("on", mode === "week");
    render();
    // The first render happens while this panel is still detached — it is
    // built, then appended — so the scroller it measures has no height and
    // the day comes out sized for nothing. The observer above catches that
    // on a real device, but relying on a frame callback for correctness is
    // how a layout ends up right only when something happens to repaint.
    // So it is measured again once it is actually in the document.
    setTimeout(function () { render(); landSomewhereUseful(); }, 0);
    setTimeout(function () { render(); landSomewhereUseful(); }, 250);
    // The line is the only thing on this panel that moves on its own.
    setInterval(function () { if (lastSpan) placeNow(lastSpan); }, 30000);
    return panel;
  }

