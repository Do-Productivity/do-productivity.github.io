  // ── Add Google, Add Outlook (1.3) ────────────────────────
  // Do. shows whatever calendars this iPhone's own Calendar has. A Google
  // or Outlook calendar gets there by adding the account to the iPhone, in
  // Settings, which is where people got lost. This is the way through:
  // three steps with a picture each, a button that opens Settings, and Do.
  // noticing the new calendars when the person comes back.
  //
  // Do. does not sign in to Google or Microsoft and never sees a password:
  // the sign-in is Apple's page, and the calendars are read on this phone,
  // as every other calendar is. That is the whole point of doing it this way.
  var CG = 'xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 110" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
  var CALGUIDE_ART = {
    // the Settings list, with Calendar picked out
    settings: '<svg ' + CG + '><rect x="34" y="6" width="132" height="98" rx="12" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><path d="M48 30h104M48 54h104M48 78h104" stroke="#e7e0d0" stroke-width="1.6"/><rect x="48" y="12" width="13" height="13" rx="3.5" fill="#a89f93" stroke="none"/><path d="M68 19h46" stroke="#a89f93" stroke-width="2.6"/><rect x="42" y="33" width="116" height="19" rx="6" fill="#fbe9e3" stroke="#c8553d" stroke-width="1.8"/><rect x="48" y="36" width="13" height="13" rx="3.5" fill="#fffdf7" stroke="#c8553d" stroke-width="1.6"/><path d="M48 40h13" stroke="#c8553d" stroke-width="3"/><text x="68" y="46.5" font-family="-apple-system, Helvetica, Arial" font-size="10.5" font-weight="700" fill="#2b2620" stroke="none">Calendar</text><path d="M148 39l4 3.5-4 3.5" stroke="#c8553d" stroke-width="1.8"/><rect x="48" y="60" width="13" height="13" rx="3.5" fill="#a89f93" stroke="none"/><path d="M68 67h38" stroke="#a89f93" stroke-width="2.6"/><rect x="48" y="84" width="13" height="13" rx="3.5" fill="#a89f93" stroke="none"/><path d="M68 91h52" stroke="#a89f93" stroke-width="2.6"/></svg>',
    // Add Account: the iPhone asks for the email address and works out the rest
    account: '<svg ' + CG + '><rect x="34" y="6" width="132" height="98" rx="12" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><text x="100" y="26" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="11" font-weight="700" fill="#2b2620" stroke="none">Add Account</text><rect x="46" y="38" width="108" height="24" rx="8" fill="#fff" stroke="#c8553d" stroke-width="1.8"/><text x="54" y="54" font-family="-apple-system, Helvetica, Arial" font-size="9.5" fill="#6b6259" stroke="none">@@MAIL@@</text><rect x="110" y="72" width="44" height="20" rx="10" fill="#2b2620" stroke="none"/><text x="132" y="86" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9.5" font-weight="700" fill="#fffdf7" stroke="none">Next</text></svg>',
    // Calendars switched on, and back to Do.
    on: '<svg ' + CG + '><rect x="20" y="22" width="104" height="66" rx="12" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><text x="32" y="46" font-family="-apple-system, Helvetica, Arial" font-size="10.5" font-weight="700" fill="#2b2620" stroke="none">Calendars</text><rect x="86" y="35" width="28" height="16" rx="8" fill="#4a8a5c" stroke="none"/><circle cx="106" cy="43" r="6" fill="#fffdf7" stroke="none"/><path d="M32 64h44" stroke="#a89f93" stroke-width="2.4"/><rect x="86" y="57" width="28" height="16" rx="8" fill="#e7e0d0" stroke="none"/><circle cx="94" cy="65" r="6" fill="#fffdf7" stroke="none"/><path d="M130 55h16M140 49l6 6-6 6" stroke="#a89f93" stroke-width="2.4"/><rect x="152" y="33" width="34" height="44" rx="9" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><text x="169" y="61" text-anchor="middle" font-family="Iowan Old Style, Georgia, serif" font-weight="700" font-size="15" fill="#2b2620" stroke="none">Do<tspan fill="#c8553d">.</tspan></text></svg>'
    ,
    // Outlook (1.5): the Outlook app's own settings, with the gear
    olapp: '<svg ' + CG + '><rect x="56" y="4" width="88" height="102" rx="14" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><rect x="56" y="4" width="88" height="26" rx="14" fill="#2f6fb3" stroke="none"/><rect x="56" y="20" width="88" height="10" fill="#2f6fb3" stroke="none"/><circle cx="72" cy="17" r="7" fill="#fffdf7" stroke="#c8553d" stroke-width="2"/><text x="100" y="21" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9.5" font-weight="700" fill="#fffdf7" stroke="none">Outlook</text><circle cx="72" cy="48" r="8" fill="none" stroke="#c8553d" stroke-width="2"/><circle cx="72" cy="48" r="3" fill="#c8553d" stroke="none"/><path d="M86 48h44M66 70h64M66 86h50" stroke="#a89f93" stroke-width="2.4"/></svg>',
    // Outlook (1.5): the account's page, Sync Calendars switched on
    olsync: '<svg ' + CG + '><rect x="34" y="6" width="132" height="98" rx="12" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><text x="48" y="26" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#6b6259" stroke="none">name@work.com</text><path d="M48 36h104" stroke="#e7e0d0" stroke-width="1.6"/><rect x="42" y="44" width="116" height="24" rx="7" fill="#fbe9e3" stroke="#c8553d" stroke-width="1.8"/><text x="50" y="60" font-family="-apple-system, Helvetica, Arial" font-size="10" font-weight="700" fill="#2b2620" stroke="none">Sync Calendars</text><rect x="122" y="48" width="28" height="16" rx="8" fill="#4a8a5c" stroke="none"/><circle cx="142" cy="56" r="6" fill="#fffdf7" stroke="none"/><path d="M48 82h60" stroke="#a89f93" stroke-width="2.4"/><rect x="122" y="75" width="28" height="16" rx="8" fill="#e7e0d0" stroke="none"/><circle cx="130" cy="83" r="6" fill="#fffdf7" stroke="none"/></svg>',
    // a calendar link (1.5): Outlook on the web, Shared calendars, Publish
    olweb: '<svg ' + CG + '><rect x="14" y="10" width="172" height="90" rx="10" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><path d="M14 26h172" stroke="#d9d2c2" stroke-width="2"/><circle cx="25" cy="18" r="2.6" fill="#d9d2c2" stroke="none"/><circle cx="34" cy="18" r="2.6" fill="#d9d2c2" stroke="none"/><text x="26" y="42" font-family="-apple-system, Helvetica, Arial" font-size="8.5" fill="#6b6259" stroke="none">Calendar › Shared calendars</text><text x="26" y="58" font-family="-apple-system, Helvetica, Arial" font-size="10" font-weight="700" fill="#2b2620" stroke="none">Publish a calendar</text><rect x="122" y="48" width="50" height="15" rx="7.5" fill="#2b2620" stroke="none"/><text x="147" y="58.5" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="8" font-weight="700" fill="#fffdf7" stroke="none">Publish</text><rect x="24" y="70" width="148" height="20" rx="6" fill="#fbe9e3" stroke="#c8553d" stroke-width="1.6"/><text x="31" y="83.5" font-family="-apple-system, Helvetica, Arial" font-size="8" fill="#2b2620" stroke="none">ICS  https://outlook…/calendar.ics</text></svg>',
    // a calendar link (1.5): pasted into Do.
    paste: '<svg ' + CG + '><rect x="20" y="16" width="160" height="78" rx="12" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><text x="100" y="40" text-anchor="middle" font-family="Iowan Old Style, Georgia, serif" font-weight="700" font-size="13" fill="#2b2620" stroke="none">Do<tspan fill="#c8553d">.</tspan></text><rect x="32" y="54" width="100" height="24" rx="7" fill="#fff" stroke="#c8553d" stroke-width="1.8"/><text x="39" y="69.5" font-family="-apple-system, Helvetica, Arial" font-size="8" fill="#6b6259" stroke="none">…/calendar.ics</text><rect x="138" y="54" width="32" height="24" rx="7" fill="#2b2620" stroke="none"/><text x="154" y="69.5" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="8.5" font-weight="700" fill="#fffdf7" stroke="none">Add</text></svg>'
  };
  // The words follow the iPhone's own Settings as it is now: Add Account asks
  // for the email address and works out whose it is. Older iPhones show a
  // list of names instead, so the step says what to pick there too.
  var CALGUIDES = {
    google: {
      head: "Add your Google calendar",
      mail: "name@gmail.com",
      pick: "Tap <b>Add Account</b> and type your <b>Google</b> email address, then sign in on the page that opens. That page is Apple\u2019s and Google\u2019s, not Do.\u2019s. If your iPhone shows a list of names instead, choose <b>Google</b>."
    },
    outlook: {
      head: "Add your Outlook calendar",
      mail: "name@outlook.com",
      pick: "Tap <b>Add Account</b> and type your <b>Outlook</b> or work email address, then sign in on the page that opens. If your iPhone shows a list of names instead, choose <b>Microsoft Exchange</b> for a work or school address, or <b>Outlook.com</b> for a personal one."
    }
  };
  var calGuideWatch = null;      // { was: {key: true}, until } while the person is away adding the account

  function calGuideKeys(res) {
    var out = {};
    ((res && res.calendars) || []).forEach(function (c) { out[calKey(c.title, c.account)] = (c.account ? c.title + " (" + c.account + ")" : c.title); });
    return out;
  }
  function closeCalGuide() {
    var m = document.getElementById("calguide-modal");
    if (m) m.classList.remove("show");
  }
  // Outlook has three ways in (1.5). Many workplaces will not let the
  // account onto the iPhone itself, but do let the Outlook app copy the
  // calendar into it ("Sync Calendars"), and Do. reads it from there like
  // any other. Where both are blocked, Outlook on the web can publish a
  // private link that Do. reads. Do. still signs in to nothing.
  var CALGUIDE_WAYS = [["settings", "iPhone Settings"], ["app", "Outlook app"], ["link", "Calendar link"]];
  var calGuideNow = { kind: "google", way: "settings", onLink: null };

  function calGuideSteps(g) {
    var way = calGuideNow.kind === "outlook" ? calGuideNow.way : "settings";
    if (way === "app") return {
      why: "Many workplaces do not allow the account on the iPhone, but do let the Outlook app copy your calendar into it. Do. then shows it like any other calendar. Do. never signs in to Microsoft or sees your password.",
      button: "Open Outlook",
      steps: [["olapp", "Tap <b>Open Outlook</b> below. In Outlook, tap your picture at the top left, then the <b>Settings</b> gear."],
              ["olsync", "Tap your work or school account and turn on <b>Sync Calendars</b>. If the iPhone asks whether Outlook may use your calendar, tap <b>Allow</b>."],
              ["on", "Come back to Do.: your Outlook calendar is added by itself. If <b>Sync Calendars</b> is missing or cannot be switched on, your workplace has turned it off. Use <b>Calendar link</b> instead."]]
    };
    if (way === "link") return {
      why: "If the other two ways are blocked, Outlook on the web can give you a private link to your calendar, and Do. reads it on this phone. It shows your meetings only, and new ones can take a few hours to appear. Keep the link to yourself: anyone who has it can see your calendar.",
      button: "Paste the link",
      steps: [["olweb", "In a web browser (a computer is easiest), sign in to <b>Outlook on the web</b>. Open <b>Settings</b>, then <b>Calendar</b>, then <b>Shared calendars</b>."],
              ["olweb", "Under <b>Publish a calendar</b>, choose your calendar and <b>Can view all details</b>, then <b>Publish</b>. Copy the <b>ICS</b> link. No <b>Publish</b> there? Your workplace has turned it off."],
              ["paste", "Get the link onto this iPhone (a note or an email to yourself works). Tap <b>Paste the link</b> below, paste it, and tap <b>Add</b>."]]
    };
    return {
      why: "Do. shows the calendars this iPhone already has. Add the account to the iPhone once, in Settings, and its calendars appear here by themselves. " +
           "Do. never sees your password and reads the calendar on this phone only.",
      button: "Open Settings",
      steps: [["settings", "Tap <b>Open Settings</b> below, then find <b>Calendar</b> under <b>Apps</b>. If Settings opens on Do.’s own page, go back one step first."],
              ["account", g.pick],
              ["on", "Leave <b>Calendars</b> switched on and finish. Then come back to Do. (the small <b>Do.</b> at the top left of Settings brings you straight back): your calendar is added by itself."]]
    };
  }

  function drawCalGuide() {
    var g = CALGUIDES[calGuideNow.kind] || CALGUIDES.google, d = calGuideSteps(g);
    document.getElementById("calguide-head").textContent = g.head;
    var ways = document.getElementById("calguide-ways");
    if (ways) {
      ways.textContent = "";
      ways.style.display = calGuideNow.kind === "outlook" ? "" : "none";
      if (calGuideNow.kind === "outlook") {
        ways.appendChild(el("p", "calguide-wayshint", "Work account not allowed on the iPhone? Try the Outlook app, or a link."));
        var row = el("div", "calguide-wayrow");
        row.setAttribute("role", "radiogroup");
        row.setAttribute("aria-label", "How to add it");
        CALGUIDE_WAYS.forEach(function (w) {
          var b = el("button", "calguide-way", w[1]);
          b.type = "button";
          b.setAttribute("role", "radio");
          b.setAttribute("aria-checked", w[0] === calGuideNow.way ? "true" : "false");
          b.addEventListener("click", function () {
            if (calGuideNow.way === w[0]) return;
            calGuideNow.way = w[0];
            document.getElementById("calguide-msg").textContent = "";
            drawCalGuide();
          });
          row.appendChild(b);
        });
        ways.appendChild(row);
      }
    }
    document.getElementById("calguide-why").textContent = d.why;
    var steps = document.getElementById("calguide-steps");
    steps.textContent = "";
    d.steps.forEach(function (st) {
      var li = el("li", "calguide-step");
      var art = el("div", "calguide-art");
      art.innerHTML = CALGUIDE_ART[st[0]].replace("@@MAIL@@", g.mail);
      var words = el("p", "calguide-words");
      words.innerHTML = st[1];
      li.appendChild(art); li.appendChild(words);
      steps.appendChild(li);
    });
    document.getElementById("calguide-open-btn").textContent = d.button;
  }

  function openCalGuide(kind, onFound, onLink) {
    var cb = calBridge();
    var m = document.getElementById("calguide-modal");
    if (!m || !cb) return;
    calGuideNow = { kind: CALGUIDES[kind] ? kind : "google", way: "settings", onLink: onLink || null };
    drawCalGuide();
    document.getElementById("calguide-msg").textContent = "";
    m.classList.add("show");
    // What is on the phone now, so that what is new can be told apart later.
    calGuideWatch = { was: null, until: Date.now() + 30 * 60000, onFound: onFound || null };
    var mine = calGuideWatch;
    Promise.resolve(cb.calendars()).then(function (res) { if (calGuideWatch === mine) mine.was = calGuideKeys(res); },
                                         function () { if (calGuideWatch === mine) mine.was = {}; });
  }

  // Back from Settings: is there a calendar that was not there before?
  function calGuideCheck() {
    var w = calGuideWatch, cb = calBridge();
    if (!w || !w.was || !cb) return;
    if (Date.now() > w.until) { calGuideWatch = null; return; }
    Promise.resolve(cb.calendars()).then(function (res) {
      if (calGuideWatch !== w) return;
      var now = calGuideKeys(res), fresh = [];
      for (var k in now) if (Object.prototype.hasOwnProperty.call(now, k) && !Object.prototype.hasOwnProperty.call(w.was, k)) fresh.push(now[k]);
      if (!fresh.length) {
        var msg = document.getElementById("calguide-msg");
        if (msg && document.getElementById("calguide-modal").classList.contains("show")) {
          msg.textContent = "No new calendar yet. It can take a minute after you add the account; Do. looks again each time you come back.";
        }
        return;
      }
      calGuideWatch = null;
      closeCalGuide();
      // the day is read again, with the new calendars in it
      for (var key in msEventsAt) if (Object.prototype.hasOwnProperty.call(msEventsAt, key)) delete msEventsAt[key];
      if (typeof refreshCalendar === "function") refreshCalendar();
      if (w.onFound) { try { w.onFound(); } catch (e) {} }     // the open panel lists them at once
      flashStatus(fresh.length === 1 ? "Added: " + fresh[0] + ". It is in your calendar now."
                                     : "Added " + fresh.length + " calendars: " + fresh.slice(0, 2).join(", ") + (fresh.length > 2 ? " and more" : "") + ".");
    }, function () { /* looked, could not read: the next return looks again */ });
  }

  (function () {
    var m = document.getElementById("calguide-modal");
    if (!m) return;
    document.getElementById("calguide-x").addEventListener("click", closeCalGuide);
    document.getElementById("calguide-done-btn").addEventListener("click", closeCalGuide);
    var downOutside = false;
    m.addEventListener("pointerdown", function (e) { downOutside = e.target === m; });
    m.addEventListener("click", function (e) { if (e.target === m && downOutside) closeCalGuide(); downOutside = false; });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && m.classList.contains("show")) closeCalGuide(); });
    document.getElementById("calguide-open-btn").addEventListener("click", function () {
      var cb = calBridge(), msg = document.getElementById("calguide-msg");
      var way = calGuideNow.kind === "outlook" ? calGuideNow.way : "settings";
      if (way === "link") {
        // the paste box is the calendar panel's own, just under the Add buttons
        var then = calGuideNow.onLink;
        closeCalGuide();
        if (then) { try { then(); } catch (e) {} }
        return;
      }
      if (way === "app") {
        // Outlook's own address. If Outlook is not on this iPhone nothing
        // opens, and nothing can tell: the words say what that means.
        msg.textContent = "If Outlook did not open, it is not on this iPhone: get it from the App Store, or use Calendar link.";
        window.location.href = "ms-outlook://";
        return;
      }
      if (cb && typeof cb.openSettings === "function") {
        Promise.resolve(cb.openSettings()).then(function () { msg.textContent = ""; },
          function () { msg.textContent = "Settings did not open. Open the Settings app yourself, then Apps, then Calendar."; });
      } else {
        msg.textContent = "Open the Settings app, then Apps, then Calendar.";
      }
    });
    document.addEventListener("visibilitychange", function () { if (!document.hidden) setTimeout(calGuideCheck, 600); });
    var app = NATIVE && plug("App");
    if (app && app.addListener) app.addListener("appStateChange", function (s) { if (s && s.isActive) setTimeout(calGuideCheck, 600); });
  })();
