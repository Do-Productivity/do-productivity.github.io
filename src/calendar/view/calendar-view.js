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
    // 1.9 (Ahmed, 21 Dec 2026, "a mix of B and D", for every day): the day
    // at a glance under the dates. A ribbon of the whole day, and a card:
    // today what you are in and what is next, any other day what it holds.
    var dayTop = el("div", "cal-daytop");
    var ribbon = el("div", "cal-ribbon");
    ribbon.setAttribute("role", "img");
    var dayCard = el("div", "cal-daycard");
    var dayNext = el("button", "cal-daynext");
    dayNext.type = "button";
    dayTop.appendChild(ribbon);
    dayTop.appendChild(dayCard);
    dayTop.appendChild(dayNext);
    dayTop.style.display = "none";
    panel.appendChild(dayTop);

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
        if (mode === "days" && d0 >= spanStart() && d0 < startOfDay(spanStart(), spanDays())) cell.classList.add("in");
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
            if (mode === "days") { render(); landSomewhereUseful(); }
            else if (mode !== "day") setMode("day");
            else { render(); landSomewhereUseful(); }
          });
        })(d0);
        strip.appendChild(cell);
      }
    }

    var modes = el("div", "cal-modes");
    var dayTab = el("button", "cal-mode", "Day");
    var weekTab = el("button", "cal-mode", "Week");
    // 1.9: days side by side: three on a phone, five or seven where the
    // calendar is wider (the open Duo, an iPad, a laptop)
    var daysTab = el("button", "cal-mode cal-modedays", "3 days");
    modes.appendChild(dayTab);
    modes.appendChild(daysTab);
    modes.appendChild(weekTab);
    var keyHint = el("span", "cal-keys", "D  X  W  T  \u2190 \u2192");
    keyHint.title = "D day \u00b7 X days side by side \u00b7 W week \u00b7 T today \u00b7 arrows to step";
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
    // 1.9: the names of the days side by side, over their columns
    var daysHead = el("div", "cal-dayshead");
    daysHead.style.display = "none";
    panel.insertBefore(daysHead, scroller);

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
    var mode = (function (m) { return m === "week" || m === "days" ? m : "day"; })(localStorage.getItem(CAL_MODE_KEY));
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
          out.push({ kind: "task", text: t.text, id: t.id,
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
    var FREE_H = 34;         // 1.9: an empty hour in free time, tall enough to say so and be tapped
    var BUSY_H = 64;         // an hour with something in it (1.9: 52 left an hour's meeting one line of title)
    // 1.9, later the same day (Ahmed, 21 Dec 2026): "I dont like the
    // inconsistencies in the calendar … when no events the hour is very thin
    // while with event its wide". Every hour is now the same height, empty or
    // not, as on a paper diary and in the phone's own calendar. The elastic
    // day below is kept, switched off by this.
    var EVEN_HOURS = true;
    var EVEN_H = 60;

    // base: the day it is measured from (several days side by side are
    // laid on one ruler, each item put on base's clock). nowIn: whether the
    // hour you are in should be kept open. free: 1.9's free time, whose empty
    // hours open a little so they can be read and tapped.
    function layoutFor(list, base, nowIn, free) {
      var b0 = base || day;
      var busy = [], open = [];
      var h;
      for (h = 0; h < 24; h++) { busy[h] = false; open[h] = false; }

      list.forEach(function (it) {
        var from = Math.floor((it.start - b0) / 3600000);
        // The slot is what the item actually occupies on screen, so a
        // moment marks its own hour rather than nothing at all.
        var to = Math.floor((Math.max(it.end, it.start + it.slot) - b0 - 1) / 3600000);
        for (var x = Math.max(0, from); x <= Math.min(23, to); x++) busy[x] = true;
      });
      (free || []).forEach(function (g) {
        var from = Math.floor((g.start - b0) / 3600000);
        var to = Math.floor((g.end - b0 - 1) / 3600000);
        for (var x = Math.max(0, from); x <= Math.min(23, to); x++) open[x] = true;
      });
      // A day with nothing in it would be twenty-four slivers, too small to
      // aim at. Its waking hours open up instead, so any of them can be
      // tapped to put something there.
      if (!list.length) for (h = 7; h < 22; h++) busy[h] = true;
      // The hour you are in is never shrunk: the now line needs somewhere
      // to sit, and the current hour is the one most likely to be read.
      if (nowIn === undefined ? isSameDay(Date.now(), b0) : nowIn) busy[new Date().getHours()] = true;

      if (EVEN_HOURS) {
        var even = [0];
        for (h = 0; h < 24; h++) { busy[h] = true; even[h + 1] = even[h] + EVEN_H; }
        return { busy: busy, tops: even, height: even[24] };
      }

      var busyCount = 0, openCount = 0;
      for (h = 0; h < 24; h++) { if (busy[h]) busyCount++; else if (open[h]) openCount++; }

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
      var plain = busyCount * BUSY_H + openCount * FREE_H + (24 - busyCount - openCount) * QUIET_H;
      var grow = 0;
      if (room > plain && busyCount > 0) {
        grow = (room - plain) / busyCount;
        // Past a point an hour that tall stops reading as an hour.
        grow = Math.min(grow, 150 - BUSY_H);
      }

      var tops = [0];
      for (h = 0; h < 24; h++) {
        tops[h + 1] = tops[h] + (busy[h] ? BUSY_H + grow : open[h] ? FREE_H : QUIET_H);
      }
      return { busy: busy, tops: tops, height: tops[24] };
    }

    // A moment in the day to a position on the grid.
    function yFor(ts, L, base) {
      var mins = (ts - (base || day)) / 60000;
      if (mins < 0) return 0;
      if (mins >= 1440) return L.height;
      var h = Math.floor(mins / 60);
      var frac = (mins - h * 60) / 60;
      return L.tops[h] + frac * (L.tops[h + 1] - L.tops[h]);
    }

    // And back again, for a tap. Walks the hours rather than dividing,
    // because the bands are different sizes.
    function tsFor(y, L, base) {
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
      return (base || day) + Math.max(0, Math.min(1440 - 15, mins)) * 60000;
    }

    // Two things at the same hour sit side by side rather than on top of
    // each other. Lanes are assigned greedily, which is all this needs:
    // a day with enough overlap to defeat it is not a day a phone can show.
    //
    // 1.9: the columns are counted per group of things that overlap, not
    // per day. Before, one clash at 10:30 put every meeting of the day in
    // half the width, and their titles ran out of room for nothing.
    function lanes(list) {
      var ends = [];
      var most = 1;
      var group = [], groupEnd = -Infinity, groupLanes = 1;
      function close() {
        group.forEach(function (g) { g.cols = groupLanes; });
        group = []; ends = []; groupLanes = 1;
      }
      list.forEach(function (it) {
        it.slot = Math.max(it.end - it.start, MIN_SLOT);
        if (group.length && it.start >= groupEnd) close();
        var lane = 0;
        while (ends[lane] !== undefined && ends[lane] > it.start) lane++;
        ends[lane] = it.start + it.slot;
        it.lane = lane;
        group.push(it);
        groupEnd = Math.max(group.length > 1 ? groupEnd : -Infinity, it.start + it.slot);
        groupLanes = Math.max(groupLanes, lane + 1);
        most = Math.max(most, lane + 1);
      });
      close();
      return most;
    }

    // 1.9 (Ahmed, 21 Dec 2026, on the folded Duo, in the middle of a long
    // meeting: "i cant see it as i am in the middle of it"): a block that
    // starts above the view keeps its time and title at the top of what can
    // be seen, as the phone's own calendar does, until its end comes up
    // under them. Only the words move; the block stays where its hours are.
    // 1.9 (21 Dec, his recording): moving the words from a scroll event
    // ran a frame behind the iPhone's own scrolling, so the title shook and
    // was cut at the top. Now the words sit in one sticky wrapper (see
    // buildBox): the phone pins them itself, in step with the finger.

    var colNow = null;               // the now line in today's column, side by side
    function placeNow(s) {
      if (mode === "days") {
        nowLine.style.display = "none";
        if (colNow && colNow.isConnected) colNow.style.top = Math.round(yFor(Date.now(), s, startOfDay(Date.now()))) + "px";
        return;
      }
      if (mode !== "day" || !isSameDay(Date.now(), day)) {
        nowLine.style.display = "none";
        return;
      }
      nowLine.style.display = "block";
      nowLine.style.top = Math.round(yFor(Date.now(), s)) + "px";
      nowLabel.textContent = clock(Date.now());
    }

    function paintHours(s) {
      hoursLayer.textContent = "";
      var lastLab = -Infinity;
      for (var h = 0; h <= 24; h++) {
        var quiet = h < 24 && !s.busy[h];
        // Label every other sliver when they come in a run, so the
        // remaining ones have room to be read; and (1.9) never two labels
        // closer than they can be read, as 4pm sat on 5pm after a meeting.
        var mute = quiet && h > 0 && !s.busy[h - 1] && (h % 2 === 1);
        if (s.tops[h] - lastLab < 15) {
          if (quiet || h === 24) mute = true;
          else if (hoursLayer.lastChild) hoursLayer.lastChild.classList.add("mute");
        }
        if (!mute) lastLab = s.tops[h];
        var line = el("div", "cal-hour" + (quiet ? " quiet" : "") + (mute ? " mute" : ""));
        line.style.top = s.tops[h] + "px";
        line.appendChild(el("span", "cal-hourlab", hourLabel(h)));
        hoursLayer.appendChild(line);
    }
    }

    // One thing on the grid. base: its day; n: the most side by side that
    // day; width: the room the day has.
    function buildBox(it, s, base, n, width) {
      var top = yFor(it.start, s, base);
      var h = Math.max(yFor(Math.max(it.end, it.start + it.slot), s, base) - top - 3, 23);
      var box = el("button", "cal-item cal-" + it.kind);
      box.style.top = Math.round(top) + "px";
      box.style.height = Math.round(h) + "px";
      var cols = it.cols || n;
      box.style.left = (it.lane * (100 / cols)) + "%";
      box.style.width = "calc(" + (100 / cols) + "% - 4px)";
      // Three meetings at once on a phone is three columns of about a
      // hundred pixels, and a title in a hundred pixels is four words
      // and an ellipsis. When a lane gets that narrow the time label
      // goes: the block's position on the grid already says when it is,
      // so the only thing it is adding is the reason you cannot read
      // what the meeting is.
      // side by side (1.9) a day is narrow: the time goes from all but the
      // widest, and the title takes the lines instead
      if (width / cols < (mode === "days" ? 210 : 150)) box.classList.add("tight");
      // Half an hour is too short to stack the time over the title: the
      // title was cut off below the block, leaving only "9:30am-10am".
      // One line, time then title, is what fits.
      else if (h < 46) {
        box.classList.add("oneline");
        // 1.9: side by side, a one-line row gives its title the room the
        // time took; where it sits on the grid already says when
        if (cols > 1) box.classList.add("tight");
      }
      box.style.setProperty("--item", tint(it.tint).solid);
      if (it.end > it.start && it.end - it.start >= MIN_SLOT) box.classList.add("cal-block");
      var rightNow = Date.now();
      var today = isSameDay(base, rightNow);
      // Running right now: not past, not future, and the only thing on
      // the grid that should be asking for your eye.
      if (today && it.start <= rightNow && it.end > rightNow) box.classList.add("cal-live");
      else if (it.start < rightNow && today) box.classList.add("cal-past");
      var when = el("span", "cal-when", clock(it.start) +
        (it.end - it.start >= MIN_SLOT ? "\u2013" + clock(it.end) : ""));
      box.appendChild(when);
      var title = el("span", "cal-text", it.text);
      box.appendChild(title);
      // 1.9: a stacked block's title takes every line the block has room
      // for and ends on "…" if it must, rather than being cut through the
      // middle of a line at the block's edge. The place goes under it
      // when there is a line to spare.
      if (!box.classList.contains("oneline")) {
        var room = Math.floor((h - 12 - (box.classList.contains("tight") ? 0 : 13)) / 17);
        var where = it.ev && it.ev.where;
        if (where && room >= 3) {
          title.style.webkitLineClamp = String(room - 1);
          box.appendChild(el("span", "cal-where", where));
        } else {
          title.style.webkitLineClamp = String(Math.max(1, room));
        }
        title.classList.add("clamp");
      }
      // 1.9: on now, or starting within a quarter of an hour, a meeting
      // with a call gets a Join right on it
      var call = it.ev && meetingLink(it.ev);
      if (call && it.end > rightNow && it.start - rightNow < 15 * 60000 && h >= 40 && width / cols >= 110) {
        // a tall block has Join under its title, where the eye already is
        // (and where it travels with the title, see stickTitles); a short
        // one keeps it in the corner
        var join = el("span", "cal-joinchip" + (h >= 90 ? " inflow" : ""), T("Join"));
        join.setAttribute("role", "button");
        join.title = TF("Join {app}", { app: call.app });
        join.addEventListener("click", function (e) { e.stopPropagation(); openExternal(call.url); });
        box.appendChild(join);
      }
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
      // the words in one wrapper that pins to the top of the view while
      // the block runs on above it (CSS position: sticky); a one-line
      // block keeps its row, and a corner Join stays in its corner
      if (!box.classList.contains("oneline")) {
        var words = el("span", "cal-words");
        [].slice.call(box.children).forEach(function (c) {
          if (c.classList.contains("cal-joinchip") && !c.classList.contains("inflow")) return;
          words.appendChild(c);
        });
        box.insertBefore(words, box.firstChild);
      }
      dragToMove(box, it, base);
      return box;
    }


    // ── Free time (1.9) ─────────────────────────────────────────────────
    // The hours between things that are an hour or more, between eight and
    // eight, from now on: "Free · 2–3pm", a tap to put something there.
    // Only on a day that has something in it; an empty day already says
    // "tap an hour to add something".
    var FREE_FROM = 8, FREE_TO = 20, FREE_MIN = 60 * 60000;
    function freeGaps(list, base) {
      var now = Date.now();
      if (!list.length || startOfDay(base, 1) <= now) return [];
      var from = base + FREE_FROM * 3600000, to = base + FREE_TO * 3600000;
      if (isSameDay(base, now)) from = Math.max(from, Math.ceil(now / 900000) * 900000);
      var spans = list.map(function (it) { return [it.start, Math.max(it.end, it.start + (it.slot || MIN_SLOT))]; })
        .sort(function (a, b) { return a[0] - b[0]; });
      var out = [], at = from;
      spans.forEach(function (sp, i) {
        // 1.9 (Ahmed, 21 Dec 2026): "i dont like the day that starts with
        // free but rather with the 1st thing on the calendar": no free band
        // before the first thing, only between things and after the last
        if (i > 0 && sp[0] > at && Math.min(sp[0], to) - at >= FREE_MIN) out.push({ start: at, end: Math.min(sp[0], to) });
        // on the quarter after it, as people say times
        at = Math.max(at, Math.ceil(sp[1] / 900000) * 900000);
      });
      if (to - at >= FREE_MIN) out.push({ start: at, end: to });
      return out.slice(0, 4);
    }
    // "45 min", "2h", "1h 30m": how long, the way the card and the free
    // lines say it
    function spanText(ms) {
      var m = Math.max(1, Math.round(ms / 60000));
      if (m < 60) return TF("{m} min", { m: m });
      var h = Math.floor(m / 60), r = Math.round((m % 60) / 5) * 5;
      if (r === 60) { h++; r = 0; }
      return r ? TF("{h}h {m}m", { h: h, m: r }) : TF("{h}h", { h: h });
    }
    // 1.9: free time is a thin line with how long it is, not a block that
    // looks like one more thing in the day. The whole gap still takes a tap,
    // at the hour tapped.
    function paintFree(free, s) {
      free.forEach(function (g) {
        var top = yFor(g.start, s), h = Math.max(yFor(g.end, s) - top - 3, 22);
        var b = el("button", "cal-freeblock thin");
        b.type = "button";
        b.style.top = Math.round(top + 1) + "px";
        b.style.height = Math.round(h) + "px";
        b.setAttribute("aria-label", TF("Free \u00b7 {from}\u2013{to}", { from: clock(g.start), to: clock(g.end) }));
        b.appendChild(el("span", "cal-freelab", TF("{1} free", { 1: spanText(g.end - g.start) })));
        var plus = el("span", "cal-freeplus", "+");
        plus.setAttribute("aria-hidden", "true");
        b.appendChild(plus);
        b.title = T("Add something in this free time");
        // at the hour tapped, never before the free time starts: a tap on
        // seven in a band from four is seven
        b.addEventListener("click", function (e) {
          e.stopPropagation();
          var box = itemsLayer.getBoundingClientRect();
          var at = e.clientY ? tsFor(e.clientY - box.top, s) : g.start;
          openComposer(Math.max(g.start, Math.min(at, g.end - 15 * 60000)));
        });
        itemsLayer.appendChild(b);
      });
    }

    // ── The day at a glance (1.9) ───────────────────────────────────────
    function scrollToTime(ts) {
      if (!lastSpan) return;
      var y = Math.max(0, Math.round(yFor(ts, lastSpan)) - 24);
      try { scroller.scrollTo({ top: y, behavior: "smooth" }); } catch (e) { scroller.scrollTop = y; }
    }
    function blockEnd(it) { return Math.max(it.end, it.start + 30 * 60000); }
    var lastTopList = null;
    function paintDayTop(list, free, base) {
      lastTopList = list;
      ribbon.textContent = ""; dayCard.textContent = ""; dayNext.textContent = "";
      dayCard.className = "cal-daycard";
      // one calm purple for now and next, beige for a day summed up, as
      // in the drawing Ahmed chose (21 Dec), whatever the list colour
      dayCard.style.removeProperty("--item");
      dayNext.style.display = "none";
      if (!list.length) { dayTop.style.display = "none"; return; }
      dayTop.style.display = "";
      var now = Date.now(), isToday = isSameDay(base, now);
      // the ribbon: eight to ten, wider when the day is
      var first = list[0], h0 = 8, h1 = 22;
      list.forEach(function (it) {
        h0 = Math.min(h0, Math.floor((it.start - base) / 3600000));
        h1 = Math.max(h1, Math.ceil((blockEnd(it) - base) / 3600000));
      });
      h0 = Math.max(0, h0); h1 = Math.min(24, Math.max(h1, h0 + 4));
      var from = base + h0 * 3600000, len = (h1 - h0) * 3600000;
      function pc(ts) { return Math.max(0, Math.min(100, (ts - from) / len * 100)); }
      var track = el("div", "cal-rtrack");
      free.forEach(function (g) {
        var f = el("i", "cal-rfree");
        f.style.left = pc(g.start) + "%"; f.style.width = (pc(g.end) - pc(g.start)) + "%";
        track.appendChild(f);
      });
      list.forEach(function (it) {
        var seg = el("i", "cal-rseg" + (isToday && blockEnd(it) <= now ? " past" : ""));
        seg.style.left = pc(it.start) + "%";
        seg.style.width = "max(4px, " + (pc(it.end > it.start ? it.end : it.start + 20 * 60000) - pc(it.start)) + "%)";
        seg.style.background = tint(it.tint).solid;
        track.appendChild(seg);
      });
      ribbon.appendChild(track);
      if (isToday && now > from && now < from + len) {
        var needle = el("i", "cal-rnow");
        needle.style.left = pc(now) + "%";
        ribbon.appendChild(needle);
      }
      var step = (h1 - h0) / 3;
      [0, 1, 2, 3].forEach(function (k) {
        var h = Math.round(h0 + step * k);
        var lab = el("span", "cal-rlab" + (k === 0 ? " first" : k === 3 ? " last" : ""), hourLabel(h));
        lab.style.left = pc(base + h * 3600000) + "%";
        ribbon.appendChild(lab);
      });
      ribbon.setAttribute("aria-label", T("Your day at a glance"));
      ribbon.onclick = function (e) {
        var r = track.getBoundingClientRect();
        if (!r.width) return;
        scrollToTime(from + Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * len);
      };

      function line(cls, text) { var d = el("div", cls, text); dayCard.appendChild(d); return d; }
      function joinFor(it, cls) {
        var call = it.ev && meetingLink(it.ev);
        if (!call || it.end <= now || it.start - now > 15 * 60000) return null;
        var j = el("button", cls || "cal-dcjoin", TF("Join {app}", { app: call.app }));
        j.type = "button";
        j.addEventListener("click", function (e) { e.stopPropagation(); openExternal(call.url); });
        return j;
      }
      var things = list.length === 1 ? T("1 thing") : TF("{n} things", { n: list.length });
      var live = null, nextUp = null;
      if (isToday) {
        list.forEach(function (it) {
          if (it.end > it.start && it.start <= now && it.end > now) {
            // a meeting before a task, then whichever lasts longer
            if (!live || (it.kind === "event") > (live.kind === "event") ||
                ((it.kind === "event") === (live.kind === "event") && it.end > live.end)) live = it;
          }
        });
        list.forEach(function (it) { if (!nextUp && it.start > now && it !== live) nextUp = it; });
      }
      var target;
      if (live) {
        target = live;
        dayCard.classList.add("now");
        line("cal-dck", TF("Now \u00b7 until {t}", { t: clock(live.end) }));
        line("cal-dcn", live.text);
        var bar = line("cal-dcbar", "");
        var fill = el("i", null);
        fill.style.width = Math.round((now - live.start) / (live.end - live.start) * 100) + "%";
        bar.appendChild(fill);
        var row = line("cal-dcrow", "");
        row.appendChild(el("span", null, TF("{d} left", { d: spanText(live.end - now) })));
        var j = joinFor(live);
        if (j) row.appendChild(j);
        if (nextUp) {
          dayNext.style.display = "";
          if (nextUp.kind !== "event") dayNext.appendChild(el("span", "cal-dnring"));
          dayNext.appendChild(el("span", "cal-dnk", T("Up next") + " \u00b7 "));
          dayNext.appendChild(el("b", null, clock(nextUp.start) + " " + nextUp.text));
          dayNext.onclick = (function (it) { return function () { scrollToTime(it.start); }; })(nextUp);
        }
      } else if (nextUp) {
        target = nextUp;
        dayCard.classList.add("next");
        line("cal-dck", T("Up next") + " \u00b7 " + clock(nextUp.start));
        line("cal-dcn", nextUp.text);
        var mins = Math.round((nextUp.start - now) / 60000);
        var row2 = line("cal-dcrow", "");
        row2.appendChild(el("span", null, mins < 60 ? TF("Starts in {n} min", { n: Math.max(1, mins) })
          : Math.round(mins / 60) === 1 ? T("Starts in an hour") : TF("Starts in {n} hours", { n: Math.round(mins / 60) })));
        var j2 = joinFor(nextUp);
        if (j2) row2.appendChild(j2);
        else if (free.length) row2.appendChild(el("span", "cal-dcfree", TF("{1} free", { 1: spanText(free.reduce(function (a, g) { return a + g.end - g.start; }, 0)) })));
      } else {
        // any other day, or the rest of today once it is done: what it holds
        target = first;
        dayCard.classList.add("sum");
        var name = isToday ? T("Today") : new Date(base).toLocaleDateString(undefined, { weekday: "long" });
        line("cal-dck", name + " \u00b7 " + things);
        line("cal-dcn", isToday ? T("Nothing more today") : TF("First: {1}", { 1: clock(first.start) + " " + first.text }));
        if (!isToday) {
          // busy: the hours covered, counted once where things overlap
          var busy = 0, upTo = 0;
          list.map(function (it) { return [it.start, blockEnd(it)]; })
            .sort(function (a, b) { return a[0] - b[0]; })
            .forEach(function (sp) {
              var a = Math.max(sp[0], upTo);
              if (sp[1] > a) busy += sp[1] - a;
              upTo = Math.max(upTo, sp[1]);
            });
          var row3 = line("cal-dcrow", "");
          row3.appendChild(el("span", null, TF("Busy {1}", { 1: spanText(busy) })));
          var freeMs = free.reduce(function (a, g) { return a + g.end - g.start; }, 0);
          if (freeMs) row3.appendChild(el("span", "cal-dcfree", TF("{1} free", { 1: spanText(freeMs) })));
        }
      }
      dayCard.setAttribute("role", "button");
      dayCard.tabIndex = 0;
      dayCard.onclick = function () { if (target) scrollToTime(target.start); };
      // a short screen (the folded Duo, a small iPhone, the cards open
      // above) keeps the hours: a thin ribbon and the card on one line.
      // The top and the hours share one height, so their sum decides,
      // and the same sum gives the same answer however it is drawn.
      var room = scroller.clientHeight + dayTop.offsetHeight;
      if (room > 0) dayTop.classList.toggle("short", room < 430);
    }

    // ── Days side by side (1.9) ─────────────────────────────────────────
    // Three on a phone, five or seven where there is room. All on one ruler
    // of hours, so 2pm is level across them; each day is a column with its
    // own name on top, a tap on the name opens that day.
    function spanDays() {
      var w = panel.clientWidth || 0;
      if (!w) return lastSpanDays;
      lastSpanDays = w >= 760 ? 7 : w >= 540 ? 5 : 3;
      return lastSpanDays;
    }
    var lastSpanDays = 3;
    function spanStart() { return spanDays() === 7 ? startOfWeek(day) : day; }
    function paintDaysTab() {
      var n = spanDays();
      var label = n === 7 ? T("7 days") : n === 5 ? T("5 days") : T("3 days");
      if (daysTab.textContent !== label) daysTab.textContent = label;
    }
    function rangeTitle(from, n) {
      var last = startOfDay(from, n - 1), o = { day: "numeric", month: "short" };
      if (n === 7 && isSameDay(startOfWeek(Date.now()), from)) return T("This week");
      return new Date(from).toLocaleDateString(undefined, o) + " \u2013 " + new Date(last).toLocaleDateString(undefined, o);
    }

    function renderDays() {
      week.style.display = "none";
      scroller.style.display = "";
      empty.style.display = "none";
      allDay.style.display = "none";
      var n = spanDays(), from = spanStart(), now = Date.now();
      ensureExternalEvents(from, n, render);
      var cols = [], ruler = [], total = 0, nowIn = false;
      for (var i = 0; i < n; i++) {
        var d0 = startOfDay(from, i);
        var list = itemsFor(d0);
        var whole = msEventsFor(d0).filter(function (e) { return e.allDay; }).map(function (e) { return { text: e.subject, ev: e }; })
          .concat(list.filter(function (it) { return it.allDay; }));
        list = list.filter(function (it) { return !it.allDay; });
        var most = lanes(list);
        total += list.length + whole.length;
        // on the first day's clock, so one layout serves them all
        list.forEach(function (it) {
          ruler.push({ start: it.start - d0 + from, end: it.end - d0 + from, slot: it.slot });
        });
        if (isSameDay(d0, now)) nowIn = true;
        cols.push({ d0: d0, list: list, whole: whole, most: most });
      }
      var s = layoutFor(ruler, from, nowIn);
      lastSpan = s;
      grid.style.height = s.height + "px";
      grid.classList.add("multi");
      grid.style.setProperty("--days", String(n));
      paintHours(s);

      daysHead.textContent = "";
      daysHead.style.display = "";
      itemsLayer.textContent = "";
      var colW = (itemsLayer.clientWidth || 300) / n;
      cols.forEach(function (c, i) {
        var today = isSameDay(c.d0, now);
        var dd = new Date(c.d0);
        var head = el("button", "cal-dayshd" + (today ? " today" : ""));
        head.type = "button";
        head.appendChild(el("span", "cal-dayswd", dd.toLocaleDateString(undefined, { weekday: "short" })));
        head.appendChild(el("span", "cal-daysnum", String(dd.getDate())));
        if (c.whole.length) {
          var chip = el("span", "cal-daysall", c.whole.length === 1 ? c.whole[0].text : TF("{n} all day", { n: c.whole.length }));
          head.appendChild(chip);
        }
        head.title = dayTitle(c.d0);
        (function (target) {
          head.addEventListener("click", function () { day = target; setMode("day"); });
        })(c.d0);
        daysHead.appendChild(head);

        var col = el("div", "cal-col" + (today ? " is-today" : ""));   // not ".today": the Today screen hides that class
        col.style.left = (i * 100 / n) + "%";
        col.style.width = (100 / n) + "%";
        col.setAttribute("data-day", String(c.d0));
        c.list.forEach(function (it) { col.appendChild(buildBox(it, s, c.d0, c.most, colW)); });
        if (today) {
          colNow = el("div", "cal-colnow");
          col.appendChild(colNow);
        }
        itemsLayer.appendChild(col);
      });
      placeNow(s);
      paintSource();
      paintStrip();
      // seven side by side have their names on top already
      strip.style.display = n === 7 ? "none" : "";
      paintDaysTab();
      dayBtn.textContent = rangeTitle(from, n);
      var inRange = now >= from && now < startOfDay(from, n);
      dayBtn.classList.toggle("away", !inRange);
      todayBtn.hidden = inRange;
      headCount.textContent = String(total);
      countLabel.textContent = total
        ? TF(total === 1 ? "{n} thing" : "{n} things", { n: total })
        : T("clear");
    }

    // ── Swiping between days (1.9) ──────────────────────────────────────
    // Sideways across the hours (or the week, or the days side by side):
    // the next day, week or set of days, the way every calendar on a phone
    // does it. The screen edges stay with the phone, and a list is changed
    // from the cards. A finger that moves mostly up and down is scrolling.
    var calm = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };
    function swipeDays(node) {
      var sx = 0, sy = 0, st = 0, live = false, decided = false, side = false;
      function settle(x, then) {
        if (calm.matches) { node.style.transform = ""; node.style.opacity = ""; if (then) then(); return; }
        node.style.transition = "transform .16s ease, opacity .16s ease";
        node.style.transform = x ? "translateX(" + x + "px)" : "";
        node.style.opacity = x ? "0" : "";
        setTimeout(function () {
          node.style.transition = "";
          if (then) then();
        }, 160);
      }
      node.addEventListener("touchstart", function (e) {
        live = false;
        if (e.touches.length !== 1 || window.__doDragging) return;
        var t = e.touches[0];
        if (t.clientX < 24 || t.clientX > window.innerWidth - 24) return;
        sx = t.clientX; sy = t.clientY; st = Date.now();
        live = true; decided = false; side = false;
      }, { passive: true });
      node.addEventListener("touchmove", function (e) {
        if (!live) return;
        if (window.__doDragging) { live = false; node.style.transform = ""; return; }
        var t = e.touches[0], dx = t.clientX - sx, dy = t.clientY - sy;
        if (!decided && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
          decided = true;
          side = Math.abs(dx) > Math.abs(dy) * 1.4;
          if (!side) { live = false; return; }
        }
        if (!side) return;
        e.preventDefault();
        node.style.transform = "translateX(" + Math.round(dx * 0.85) + "px)";
        node.style.opacity = String(1 - Math.min(0.4, Math.abs(dx) / 700));
      }, { passive: false });
      function end(e) {
        if (!live) return;
        live = false;
        if (!side) return;
        var dx = (e.changedTouches && e.changedTouches[0] ? e.changedTouches[0].clientX : sx) - sx;
        var flick = Math.abs(dx) > 36 && Date.now() - st < 260;
        if (e.type === "touchcancel" || (Math.abs(dx) < 70 && !flick)) { settle(0); return; }
        var rtl = document.documentElement.dir === "rtl";
        var step = (dx < 0) !== rtl ? 1 : -1;      // left is the next day; in Arabic, right is
        var w = node.clientWidth || 300;
        haptic("LIGHT");
        settle(dx < 0 ? -w * 0.35 : w * 0.35, function () {
          closeMonth();
          go(step);
          if (calm.matches) return;
          node.style.transform = "translateX(" + (dx < 0 ? w * 0.25 : -w * 0.25) + "px)";
          node.style.opacity = "0";
          void node.offsetWidth;
          settle(0);
        });
      }
      node.addEventListener("touchend", end, { passive: true });
      node.addEventListener("touchcancel", end, { passive: true });
    }
    function haptic(style) {
      var H = plug("Haptics");
      if (!H || !H.impact) return;
      try { var p = H.impact({ style: style }); if (p && p.catch) p.catch(function () {}); } catch (e) {}
    }
    swipeDays(scroller);
    swipeDays(week);

    // ── Dragging a task to another time (1.9) ───────────────────────────
    // Hold a task on the grid, then move it: its time follows the finger,
    // fifteen minutes at a step, and lets go where it is put. Side by side,
    // it can be moved to another of the days shown. Only a task of one of
    // your lists moves; a meeting is not Do.'s to change, and a repeating
    // or scheduled one is changed where it is set up.
    var HOLD_MS = 380;
    function dragToMove(box, it, base) {
      if (it.kind !== "task" || !it.id || !it.listId || it.allDay || !panelMoves[it.listId] || !panelMoves[it.listId].retime) return;
      box.classList.add("cal-movable");
      var timer = 0, sx = 0, sy = 0, armed = false, moving = false, ghost = null, badge = null, pid = null;
      var startTop = 0, at = it.start, atBase = base, kind = "";
      var length = Math.max(0, it.end - it.start);
      function cleanup() {
        clearTimeout(timer); timer = 0; armed = false;
        if (ghost) { ghost.remove(); ghost = null; }
        box.classList.remove("cal-lifted");
        document.body.classList.remove("do-dragging");
        window.__doDragging = false;
        document.removeEventListener("touchmove", block, { passive: false });
      }
      function block(e) { if (moving) e.preventDefault(); }
      function lift() {
        armed = true; moving = true;
        window.__doDragging = true;
        document.body.classList.add("do-dragging");
        haptic("MEDIUM");
        box.classList.add("cal-lifted");
        ghost = box.cloneNode(true);
        ghost.classList.add("cal-ghost");
        ghost.classList.remove("cal-lifted");
        badge = el("span", "cal-dragtime", clock(at));
        ghost.appendChild(badge);
        startTop = parseFloat(box.style.top) || 0;
        (box.parentNode || itemsLayer).appendChild(ghost);
      }
      function place(x, y) {
        if (!lastSpan) return;
        var host = box.parentNode;
        var dy = y - sy;
        var nb = atBase;
        if (mode === "days" && host && host.classList.contains("cal-col")) {
          var cols = [].slice.call(itemsLayer.querySelectorAll(".cal-col"));
          var over = cols.filter(function (c) { var r = c.getBoundingClientRect(); return x >= r.left && x < r.right; })[0];
          if (over) {
            nb = +over.getAttribute("data-day");
            ghost.style.left = "calc(" + (over.offsetLeft - host.offsetLeft) + "px + 0px)";
            ghost.style.width = "calc(" + over.offsetWidth + "px - 4px)";
          }
        }
        var y0 = Math.max(0, Math.min(lastSpan.height - 4, startTop + dy));
        var ts = tsFor(y0, lastSpan, nb);
        at = ts; atBase = nb;
        ghost.style.top = Math.round(yFor(ts, lastSpan, nb)) + "px";
        badge.textContent = clock(ts) + (isSameDay(nb, base) ? "" : " \u00b7 " + dayTitle(nb));
        // near the top or the bottom of the visible hours, the hours scroll
        var r = scroller.getBoundingClientRect();
        if (y < r.top + 36) scroller.scrollTop -= 8;
        else if (y > r.bottom - 36) scroller.scrollTop += 8;
      }
      function finish() {
        var moved = moving && (at !== it.start);
        var to = at;
        cleanup();
        moving = false;
        if (!moved) return;
        box._dragged = Date.now();
        var ok = panelMoves[it.listId].retime(it.id, to);
        if (ok) {
          haptic("LIGHT");
          flashStatus(TF("{task}: moved to {time}", { task: it.text, time: (isSameDay(to, it.start) ? "" : dayTitle(to) + " ") + clock(to) }));
        }
        render();
      }
      box.addEventListener("click", function (e) {
        if (box._dragged && Date.now() - box._dragged < 500) { e.stopImmediatePropagation(); e.preventDefault(); }
      }, true);
      // a finger: hold still, then move
      box.addEventListener("touchstart", function (e) {
        if (e.touches.length !== 1) return;
        kind = "touch";
        sx = e.touches[0].clientX; sy = e.touches[0].clientY;
        document.addEventListener("touchmove", block, { passive: false });
        timer = setTimeout(lift, HOLD_MS);
      }, { passive: true });
      box.addEventListener("touchmove", function (e) {
        var t = e.touches[0];
        if (!armed) {
          if (Math.abs(t.clientX - sx) > 8 || Math.abs(t.clientY - sy) > 8) cleanup();
          return;
        }
        e.preventDefault();
        place(t.clientX, t.clientY);
      }, { passive: false });
      box.addEventListener("touchend", function () { if (armed) finish(); else cleanup(); });
      box.addEventListener("touchcancel", function () { moving = false; cleanup(); });
      // a mouse or a trackpad: press and drag, no wait
      box.addEventListener("mousedown", function (e) {
        if (e.button !== 0 || kind === "touch") return;
        sx = e.clientX; sy = e.clientY; pid = true;
        function mm(ev) {
          if (!armed) {
            if (Math.abs(ev.clientY - sy) < 6 && Math.abs(ev.clientX - sx) < 6) return;
            lift();
          }
          ev.preventDefault();
          place(ev.clientX, ev.clientY);
        }
        function mu() {
          document.removeEventListener("mousemove", mm);
          document.removeEventListener("mouseup", mu);
          if (armed) finish(); else cleanup();
          pid = null;
        }
        document.addEventListener("mousemove", mm);
        document.addEventListener("mouseup", mu);
      });
      box.addEventListener("contextmenu", function (e) { if (armed || timer) e.preventDefault(); });
    }

    var lastSpan = null;
    function render() {
      if (composer && +composer.getAttribute("data-day") !== +day) closeComposer();
      daysHead.style.display = "none";
      dayTop.style.display = "none";
      strip.style.display = "";
      grid.classList.remove("multi");
      colNow = null;
      if (mode === "days") { renderDays(); return; }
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
      var free = freeGaps(list, day);
      var s = layoutFor(list, day, undefined, free);
      lastSpan = s;
      grid.style.height = s.height + "px";

      paintHours(s);

      itemsLayer.textContent = "";
      var n = lanes(list);
      paintFree(free, s);
      list.forEach(function (it) {
        itemsLayer.appendChild(buildBox(it, s, day, n, itemsLayer.clientWidth));
      });

      placeNow(s);
      paintDayTop(list, free, day);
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
      paintTabs();
      render();
      if (mode !== "week") setTimeout(landSomewhereUseful, 0);
    }
    function paintTabs() {
      dayTab.classList.toggle("on", mode === "day");
      daysTab.classList.toggle("on", mode === "days");
      weekTab.classList.toggle("on", mode === "week");
    }
    dayTab.addEventListener("click", function () { setMode("day"); });
    daysTab.addEventListener("click", function () { setMode("days"); });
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
      var base = startOfDay(ts);
      // side by side a column is too narrow to type in, so it is the sheet there too
      var docked = mode === "days" || !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
      composer = el("div", "cal-new" + (docked ? " docked" : ""));
      composer.setAttribute("data-day", String(+day));
      composer.style.setProperty("--item", tint(chosen.tint || "amber").solid);
      if (docked) {
        composerMark = el("div", "cal-newmark");
        composerMark.style.setProperty("--item", tint(chosen.tint || "amber").solid);
        var col = mode === "days" && itemsLayer.querySelector('.cal-col[data-day="' + base + '"]');
        (col || itemsLayer).appendChild(composerMark);
      }
      function placeAt() {
        var y = Math.round(yFor(ts, lastSpan, base));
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
      if (docked) composer.appendChild(el("div", "cal-newday", "New task \u00b7 " + dayTitle(base)));
      var head = el("div", "cal-newhead");
      // The tap chose the hour; these choose the quarter. A slot on a phone
      // is too small to aim at 4:15 rather than 4:00, so the time is nudged
      // here, fifteen minutes a tap, instead of by tapping again and hoping.
      var timeLab = el("span", "cal-newtime", clock(ts));
      function nudge(mins) {
        var next = ts + mins * 60000;
        if (next < base || next > base + (1440 - 15) * 60000) return;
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
        scroller.scrollTop = Math.max(0, yFor(ts, lastSpan, base) - 6);
      } else {
        itemsLayer.appendChild(composer);
      }
      placeAt();
      keepTyping();
    }

    itemsLayer.addEventListener("click", function (e) {
      if (!lastSpan) return;
      var box = itemsLayer.getBoundingClientRect();
      if (mode === "days") {
        if (!e.target.classList || !e.target.classList.contains("cal-col")) return;
        openComposer(tsFor(e.clientY - box.top, lastSpan, +e.target.getAttribute("data-day")));
        return;
      }
      if (mode !== "day") return;
      if (e.target !== itemsLayer) return;     // a tap on an item is not a tap on the day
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
      day = startOfDay(day, (mode === "week" ? 7 : mode === "days" ? spanDays() : 1) * days);
      render();
      // Midnight is never the part of a day anybody wants to see first.
      // Today opens where you are; any other day opens at the morning.
      if (mode !== "week") setTimeout(landSomewhereUseful, 0);
    }

    function landSomewhereUseful() {
      if (!lastSpan) return;
      if (mode === "days") {
        var f = spanStart();
        if (Date.now() >= f && Date.now() < startOfDay(f, spanDays())) { scrollToNow(); return; }
        scroller.scrollTop = Math.max(0, (lastSpan.tops[8] || 0) - 20);
        return;
      }
      // 1.9 (Ahmed, 21 Dec 2026): "let the day starts with the 1st event".
      // Any day opens at its first thing, not at the morning or an empty
      // hour. Today: what is on now; else the next thing; else now.
      var list = (lastTopList || []).filter(function (it) { return !it.allDay; })
        .sort(function (a, b) { return a.start - b.start; });
      var now = Date.now();
      if (isSameDay(now, day)) {
        var live = list.some(function (it) { return it.start <= now && blockEnd(it) > now; });
        var ahead = list.filter(function (it) { return it.start > now; })[0];
        if (live || !ahead) { scrollToNow(); return; }
        scroller.scrollTop = Math.max(0, Math.round(yFor(ahead.start, lastSpan)) - 20);
        return;
      }
      if (list.length) { scroller.scrollTop = Math.max(0, Math.round(yFor(list[0].start, lastSpan)) - 20); return; }
      scroller.scrollTop = Math.max(0, (lastSpan.tops[8] || 0) - 20);
    }
    prev.addEventListener("click", function () { closeMonth(); go(-1); });
    next.addEventListener("click", function () { closeMonth(); go(1); });
    function backToToday() {
      closeMonth();
      day = startOfDay(Date.now());
      render();
      landSomewhereUseful();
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
      if (!lastSpan) return;
      if (mode === "days") {
        scroller.scrollTop = Math.max(0, Math.round(yFor(Date.now(), lastSpan, startOfDay(Date.now()))) - 90);
        return;
      }
      if (!isSameDay(Date.now(), day)) return;
      // a short view gives the hour before now less of itself (1.9)
      scroller.scrollTop = Math.max(0, Math.round(yFor(Date.now(), lastSpan)) - Math.min(90, Math.round(scroller.clientHeight * 0.22)));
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
    var lastSpanSeen = 0;
    function onRoomChanged() {
      if (mode === "week") return;
      var room = scroller.clientHeight;
      // a fold or a turn changes how many days fit side by side
      if (mode === "days" && panel.clientWidth && spanDays() !== lastSpanSeen) {
        lastSpanSeen = spanDays();
        clearTimeout(relandTimer);
        relandTimer = setTimeout(function () { render(); landSomewhereUseful(); }, 60);
        return;
      }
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
      else if (k === "x" && mode !== "days") { e.preventDefault(); setMode("days"); }
      else if (k === "w" && mode !== "week") { e.preventDefault(); setMode("week"); }
      else if (k === "t") { e.preventDefault(); day = startOfDay(Date.now()); render(); landSomewhereUseful(); }
      else if (e.key === "ArrowLeft" || k === "[") { e.preventDefault(); go(-1); }
      else if (e.key === "ArrowRight" || k === "]") { e.preventDefault(); go(1); }
    });

    calReloaders.push(render);
    panelReloaders.push(render);
    paintTabs();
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
    setInterval(function () {
      if (lastSpan) placeNow(lastSpan);
      // the card counts down and moves on to what is next
      if (mode === "day" && lastTopList && dayTop.style.display !== "none" && isSameDay(day, Date.now()))
        paintDayTop(lastTopList, freeGaps(lastTopList, day), day);
    }, 30000);
    // 1.9: "Add to the calendar" from the card's menu: the box, at an hour
    window.calAddAt = function (ts) {
      day = startOfDay(ts);
      if (mode === "week") setMode("day"); else render();
      setTimeout(function () { openComposer(ts); }, 30);
    };
    // 1.9: a day tapped on the week widget opens here, on that day
    window.calShowDay = function (ts) {
      day = startOfDay(ts);
      if (mode !== "day") setMode("day");
      else { render(); landSomewhereUseful(); }
    };
    return panel;
  }

