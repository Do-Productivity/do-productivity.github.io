// Made by build-native.py from src/tasks/due-dates/: edit those, not this.
(function (root) {
  function l10nNames(a) { return a; }
  // ── How long a task lasts (1.7) ──────────────────────────
  // A task with a time used to be a moment: a dot in the calendar here, and a
  // fixed 15-minute entry in Apple Calendar. That is right for "call mum" and
  // wrong for "dentist 3pm", which takes the afternoon's middle hour whatever
  // Do. says. So a time can now have a length.
  //
  // It is kept on the task as one of two fields, never both:
  //   mins    whole minutes, 1 to 1440: "1 hour" is 60
  //   allDay  true: the whole of the due date's day
  // Neither means what it always meant, a moment that Apple Calendar shows as
  // 15 minutes, so the 15-minute choice is stored as nothing at all. The due
  // time stays the start, and the reminder still rings then, all day or not.
  //
  // Older versions of Do. keep only the fields they know (normalizeTasks), so
  // they drop these quietly and see the task as it was before 1.7.
  var LEN_DEFAULT = 15;
  var LEN_MAX = 1440;
  var LEN_CHOICES = [[15, "15 min"], [30, "30 min"], [60, "1 hour"], [120, "2 hours"]];

  // The fields as they are read back from storage or from another device:
  // anything that is not a sensible length is left off rather than guessed at.
  function readLength(t, task) {
    if (!task.due || !t) return;
    if (t.allDay === true) { task.allDay = true; return; }
    var m = t.mins;
    if (typeof m === "number" && isFinite(m)) {
      m = Math.round(m);
      if (m >= 1 && m <= LEN_MAX && m !== LEN_DEFAULT) task.mins = m;
    }
  }

  // What a task's length is, as the picker holds it: { mins }, { allDay }, or
  // null for the default.
  function lengthOf(t) {
    if (!t || !t.due) return null;
    if (t.allDay) return { allDay: true };
    if (t.mins) return { mins: t.mins };
    return null;
  }

  // Gives a task a length, or takes it back to the default.
  function setTaskLength(task, v) {
    delete task.mins;
    delete task.allDay;
    if (!v || !task.due) return;
    if (v.allDay) task.allDay = true;
    else if (v.mins && v.mins !== LEN_DEFAULT) task.mins = Math.max(1, Math.min(LEN_MAX, Math.round(v.mins)));
  }

  function lenDayStart(ts) {
    var d = new Date(ts);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }

  // Where a task sits in time, for drawing it: a task with no length is still
  // a moment (start and end the same), one with a length a block, and an all
  // day one its whole day.
  function taskSpan(t) {
    if (!t || !t.due) return null;
    if (t.allDay) {
      var d0 = lenDayStart(t.due), d1 = new Date(d0);
      d1.setDate(d1.getDate() + 1);
      return { start: d0, end: d1.getTime(), allDay: true };
    }
    return { start: t.due, end: t.due + (t.mins || 0) * 60000, allDay: false };
  }

  // The short note a task carries after its due time: "until 7pm", or "all
  // day". Nothing for a task without a length, which reads as it always did.
  function lengthNote(t) {
    if (!t || !t.due) return "";
    if (t.allDay) return T("all day");
    if (!t.mins) return "";
    return TF("until {1}", { 1: lenClock(t.due + t.mins * 60000) });
  }

  // "7pm", "7:30pm", or the app language's own way of writing it.
  function lenClock(ts) {
    var d = new Date(ts);
    var h = d.getHours(), m = d.getMinutes();
    var local = l10nClock(h, m, true);
    if (local) return local;
    var h12 = h % 12 === 0 ? 12 : h % 12;
    return h12 + (m ? ":" + (m < 10 ? "0" + m : m) : "") + (h < 12 ? "am" : "pm");
  }

  function lenHHMM(ts) {
    var d = new Date(ts);
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }

  // The choice itself: a line of small buttons under a due time, "Lasts 15
  // min · 30 min · 1 hour · 2 hours · All day · End time…". It never stops
  // anything: whoever does not care types on and gets the 15 minutes they
  // always had. End time opens a clock; choosing a length moves the clock,
  // and setting the clock chooses the length, so the two never disagree.
  //
  //   startOf()   the start the length is counted from (ms), or null
  //   value       the length to begin with ({ mins } / { allDay } / null)
  //   onPick(v)   told each time the person changes it
  //   keepFocus   the add row and the calendar's new task box: the buttons
  //               leave the keyboard where it is
  function lengthPicker(startOf, value, onPick, keepFocus) {
    var cur = value || null;
    var row = el("div", "len-row");
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", "How long it lasts");
    row.appendChild(el("span", "len-label", "Lasts"));
    var chips = el("div", "len-chips");
    row.appendChild(chips);
    var endBox = el("input", "len-end");
    endBox.type = "time";
    endBox.setAttribute("aria-label", "End time");
    var endOpen = false;

    function chip(label, key) {
      var b = el("button", "len-chip", label);
      b.type = "button";
      b.setAttribute("data-len", key);
      if (keepFocus && key !== "end") b.addEventListener("mousedown", function (e) { e.preventDefault(); });
      chips.appendChild(b);
      return b;
    }
    LEN_CHOICES.forEach(function (c) {
      chip(c[1], String(c[0])).addEventListener("click", function () {
        pick(c[0] === LEN_DEFAULT ? null : { mins: c[0] });
      });
    });
    chip("All day", "day").addEventListener("click", function () {
      endOpen = false;
      pick({ allDay: true });
    });
    chip("End time…", "end").addEventListener("click", function () {
      endOpen = true;
      if (cur && cur.allDay) cur = null;
      paint();
      try { endBox.focus(); if (endBox.showPicker) endBox.showPicker(); } catch (e) {}
    });
    chips.appendChild(endBox);

    function mins() { return cur && cur.mins ? cur.mins : LEN_DEFAULT; }

    function paint() {
      var key = cur && cur.allDay ? "day" : String(mins());
      var preset = LEN_CHOICES.some(function (c) { return String(c[0]) === key; }) || key === "day";
      // A length no button names (45 minutes, 3 hours) can only have come
      // from an end time, so that is how it is shown.
      if (!preset) endOpen = true;
      [].forEach.call(chips.querySelectorAll(".len-chip"), function (b) {
        var k = b.getAttribute("data-len");
        var on = k === "end" ? (endOpen && !preset) : k === key;
        b.classList.toggle("on", on);
        b.setAttribute("aria-pressed", on ? "true" : "false");
      });
      chips.querySelector('[data-len="end"]').classList.toggle("open", endOpen);
      endBox.hidden = !endOpen;
      var s = startOf();
      if (endOpen && s) endBox.value = lenHHMM(s + mins() * 60000);
    }

    function pick(v) {
      cur = v;
      paint();
      if (onPick) onPick(cur);
    }

    // The clock read back as a length: the first time it reads so after the
    // start, which is the next day when it is earlier ("10pm until 1am").
    endBox.addEventListener("change", function () {
      var s = startOf();
      var hm = /^(\d{1,2}):(\d{2})/.exec(endBox.value || "");
      if (!s || !hm) return;
      var end = new Date(s);
      end.setHours(+hm[1], +hm[2], 0, 0);
      if (end.getTime() <= s) end.setDate(end.getDate() + 1);
      var m = Math.round((end.getTime() - s) / 60000);
      m = Math.max(1, Math.min(LEN_MAX, m));
      endOpen = true;
      pick(m === LEN_DEFAULT ? null : { mins: m });
    });

    paint();
    return {
      node: row,
      get: function () { return cur; },
      // set from outside (a typed "for an hour"): not a pick, so not reported
      set: function (v) { cur = v || null; if (!cur || cur.allDay) endOpen = false; paint(); },
      // the start moved: the length stays, so the end moves with it
      sync: paint
    };
  }

  // ── Storage ──────────────────────────────────────────────

  // Shared normalizer for tasks from localStorage or the sync gist.
  // Backfills stable ids (deterministic, so every device derives the same id
  // for the same legacy task) and purges trash older than 30 days.
  // ── Repeating tasks ──────────────────────────────────────
  // A repeat is stored on the task as { n, unit, day } and nothing else:
  // no series object, no parent record. Ticking one off completes it in
  // place — so it lands in Completed with the date it was actually done,
  // which is the history worth keeping — and pushes a fresh copy carrying
  // the same rule forward to the next date.
  //
  // The new copy's id is derived from the old id and the new date, so two
  // devices that tick the same task while offline invent the SAME id and
  // the ordinary per-id merge folds them into one instead of leaving a
  // duplicate behind.

  // ── Time zones ───────────────────────────────────────────
  // A due date is an instant (milliseconds since 1970), so it is the same
  // moment on every device and each one draws it on its own clock. What
  // lives here is the rest: turning "2pm Cairo time" into that instant,
  // saying what the time was where it was typed, and stepping a repeat by
  // the wall clock of the zone it belongs to.
  //
  // A zone is an IANA name ("Africa/Cairo"), "UTC", or a fixed offset
  // written "UTC+05:30". Daylight saving comes from the device's own zone
  // database through Intl, so nothing here has to know anybody's rules.
  var tzFormatters = {};
  // Minutes east of UTC for a fixed zone, or null when the zone is a place.
  function tzFixedOffset(tz) {
    if (tz === "UTC") return 0;
    var m = /^UTC([+-])(\d{2}):(\d{2})$/.exec(tz || "");
    return m ? (m[1] === "-" ? -1 : 1) * (+m[2] * 60 + +m[3]) : null;
  }
  function tzFormatter(tz) {
    if (tzFormatters[tz] !== undefined) return tzFormatters[tz];
    var f = null;
    try {
      f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23",
        year: "numeric", month: "numeric", day: "numeric",
        hour: "numeric", minute: "numeric", second: "numeric" });
    } catch (e) { f = null; }
    tzFormatters[tz] = f;
    return f;
  }
  // A zone this device can work with. Anything else is treated as no zone.
  function tzKnown(tz) {
    if (typeof tz !== "string" || !tz || tz.length > 40) return false;
    return tzFixedOffset(tz) !== null || !!tzFormatter(tz);
  }
  function deviceZone() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) { return ""; }
  }
  // The wall clock a zone shows at an instant: y, mo (0-11), d, h, mi and
  // wd (0 is Sunday). An unknown zone reads as the device's own.
  function tzParts(ts, tz) {
    var fixed = tzFixedOffset(tz), u = null;
    if (fixed !== null) u = new Date(ts + fixed * 6e4);
    else {
      var f = tzFormatter(tz);
      if (f) {
        var p = {};
        f.formatToParts(new Date(ts)).forEach(function (x) { p[x.type] = x.value; });
        u = new Date(Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second));
      }
    }
    if (!u) {
      var l = new Date(ts);
      return { y: l.getFullYear(), mo: l.getMonth(), d: l.getDate(), h: l.getHours(), mi: l.getMinutes(), wd: l.getDay() };
    }
    return { y: u.getUTCFullYear(), mo: u.getUTCMonth(), d: u.getUTCDate(),
             h: u.getUTCHours(), mi: u.getUTCMinutes(), wd: u.getUTCDay() };
  }
  // Minutes east of UTC that a zone is at an instant.
  function tzOffset(ts, tz) {
    var fixed = tzFixedOffset(tz);
    if (fixed !== null) return fixed;
    var p = tzParts(ts, tz);
    return Math.round((Date.UTC(p.y, p.mo, p.d, p.h, p.mi) - Math.floor(ts / 6e4) * 6e4) / 6e4);
  }
  // The instant at which a zone's wall clock reads y-mo-d h:mi. Days and
  // months out of range roll over as they do in Date. A time the clocks
  // skip when they go forward lands an hour later, as a phone's alarm does.
  function tzInstant(y, mo, d, h, mi, tz) {
    var wall = Date.UTC(y, mo, d, h, mi);
    var a = wall - tzOffset(wall, tz) * 6e4;
    var offA = tzOffset(a, tz);
    if (wall - offA * 6e4 === a) return a;
    var b = wall - offA * 6e4;
    if (wall - tzOffset(b, tz) * 6e4 === b) return b;
    return Math.max(a, b);
  }

  // City or country to zone, as "Label|names". The label is what a task
  // prints after the time it was typed with ("2:00 PM Cairo"). A name
  // ending in * is also somebody's name or an ordinary word, so it is a
  // zone only when "time" follows it.
  var TZ_PLACES = {
    "Africa/Cairo": "Cairo|cairo,egypt,alexandria",
    "Africa/Johannesburg": "Johannesburg|johannesburg,south africa,cape town",
    "Africa/Lagos": "Lagos|lagos,nigeria",
    "Africa/Nairobi": "Nairobi|nairobi,kenya",
    "Africa/Casablanca": "Casablanca|casablanca,morocco,rabat",
    "Africa/Tunis": "Tunis|tunis,tunisia",
    "Africa/Algiers": "Algiers|algiers,algeria",
    "Africa/Tripoli": "Tripoli|tripoli,libya",
    "Africa/Accra": "Accra|accra,ghana",
    "Africa/Addis_Ababa": "Addis Ababa|addis ababa,ethiopia",
    "Asia/Riyadh": "Riyadh|riyadh,saudi arabia,saudi,ksa,jeddah,mecca,makkah,medina",
    "Asia/Dubai": "Dubai|dubai,uae,abu dhabi,emirates",
    "Asia/Qatar": "Doha|doha,qatar",
    "Asia/Kuwait": "Kuwait|kuwait",
    "Asia/Bahrain": "Bahrain|bahrain,manama",
    "Asia/Muscat": "Muscat|muscat,oman",
    "Asia/Amman": "Amman|amman",
    "Asia/Beirut": "Beirut|beirut,lebanon",
    "Asia/Baghdad": "Baghdad|baghdad,iraq",
    "Asia/Damascus": "Damascus|damascus,syria",
    "Asia/Jerusalem": "Jerusalem|jerusalem,tel aviv,israel*",
    "Asia/Hebron": "Ramallah|ramallah,palestine,gaza",
    "Asia/Tehran": "Tehran|tehran,iran",
    "Asia/Karachi": "Karachi|karachi,pakistan,lahore,islamabad",
    "Asia/Kolkata": "India|india,delhi,new delhi,mumbai,bangalore,bengaluru,kolkata,chennai,hyderabad",
    "Asia/Dhaka": "Dhaka|dhaka,bangladesh",
    "Asia/Colombo": "Colombo|colombo,sri lanka",
    "Asia/Kathmandu": "Kathmandu|kathmandu,nepal",
    "Asia/Bangkok": "Bangkok|bangkok,thailand",
    "Asia/Ho_Chi_Minh": "Ho Chi Minh City|ho chi minh city,ho chi minh,saigon,hanoi,vietnam",
    "Asia/Jakarta": "Jakarta|jakarta",
    "Asia/Singapore": "Singapore|singapore",
    "Asia/Kuala_Lumpur": "Kuala Lumpur|kuala lumpur,malaysia",
    "Asia/Manila": "Manila|manila,philippines",
    "Asia/Hong_Kong": "Hong Kong|hong kong,hongkong,hk",
    "Asia/Shanghai": "China|china,beijing,shanghai,shenzhen,guangzhou",
    "Asia/Taipei": "Taipei|taipei,taiwan",
    "Asia/Seoul": "Seoul|seoul,south korea,korea",
    "Asia/Tokyo": "Tokyo|tokyo,japan,osaka",
    "Australia/Sydney": "Sydney|sydney,melbourne,canberra",
    "Australia/Brisbane": "Brisbane|brisbane,queensland",
    "Australia/Adelaide": "Adelaide|adelaide*",
    "Australia/Perth": "Perth|perth",
    "Pacific/Auckland": "Auckland|auckland,new zealand,wellington",
    "Europe/London": "London|london,uk,united kingdom,britain,england,scotland,edinburgh,manchester",
    "Europe/Dublin": "Dublin|dublin,ireland",
    "Europe/Lisbon": "Lisbon|lisbon,portugal",
    "Europe/Paris": "Paris|paris,france",
    "Europe/Madrid": "Madrid|madrid,spain,barcelona",
    "Europe/Berlin": "Berlin|berlin,germany,munich,frankfurt,hamburg",
    "Europe/Rome": "Rome|rome,italy,milan",
    "Europe/Amsterdam": "Amsterdam|amsterdam,netherlands,holland",
    "Europe/Brussels": "Brussels|brussels,belgium",
    "Europe/Zurich": "Zurich|zurich,geneva,switzerland",
    "Europe/Vienna": "Vienna|vienna,austria",
    "Europe/Stockholm": "Stockholm|stockholm,sweden",
    "Europe/Oslo": "Oslo|oslo,norway",
    "Europe/Copenhagen": "Copenhagen|copenhagen,denmark",
    "Europe/Helsinki": "Helsinki|helsinki,finland",
    "Europe/Warsaw": "Warsaw|warsaw,poland",
    "Europe/Prague": "Prague|prague,czechia,czech republic",
    "Europe/Budapest": "Budapest|budapest,hungary",
    "Europe/Athens": "Athens|athens,greece",
    "Europe/Bucharest": "Bucharest|bucharest,romania",
    "Europe/Kiev": "Kyiv|kyiv,kiev,ukraine",
    "Europe/Istanbul": "Istanbul|istanbul,ankara,t\u00fcrkiye,turkiye",
    "Europe/Moscow": "Moscow|moscow",
    "America/New_York": "New York|new york,nyc,ny,eastern,east coast,boston,washington dc,miami,atlanta,philadelphia",
    "America/Toronto": "Toronto|toronto,ottawa,montreal",
    "America/Chicago": "Chicago|chicago,central,dallas*,houston*,austin*",
    "America/Denver": "Denver|denver*,mountain*",
    "America/Phoenix": "Phoenix|phoenix*,arizona",
    "America/Los_Angeles": "Los Angeles|los angeles,la*,pacific,west coast,san francisco,sf,seattle,california,silicon valley,las vegas",
    "America/Vancouver": "Vancouver|vancouver",
    "America/Anchorage": "Alaska|alaska,anchorage",
    "Pacific/Honolulu": "Hawaii|hawaii,honolulu",
    "America/Mexico_City": "Mexico City|mexico city,mexico",
    "America/Bogota": "Bogot\u00e1|bogota,bogot\u00e1,colombia",
    "America/Lima": "Lima|lima*,peru",
    "America/Santiago": "Santiago|santiago*,chile*",
    "America/Argentina/Buenos_Aires": "Buenos Aires|buenos aires,argentina",
    "America/Sao_Paulo": "S\u00e3o Paulo|sao paulo,s\u00e3o paulo,brazil,rio de janeiro,rio"
  };
  // The letters people write after a time. The summer and winter forms of
  // one region lead to the same place: "10am EST" said in July means ten
  // o'clock in New York, which is how it is nearly always meant.
  var TZ_ABBR = {
    utc: "UTC", gmt: "UTC",
    et: "America/New_York", est: "America/New_York", edt: "America/New_York",
    ct: "America/Chicago", cst: "America/Chicago", cdt: "America/Chicago",
    mt: "America/Denver", mst: "America/Denver", mdt: "America/Denver",
    pt: "America/Los_Angeles", pst: "America/Los_Angeles", pdt: "America/Los_Angeles",
    akst: "America/Anchorage", akdt: "America/Anchorage", hst: "Pacific/Honolulu",
    bst: "Europe/London", wet: "Europe/Lisbon",
    cet: "Europe/Berlin", cest: "Europe/Berlin", eet: "Europe/Athens", eest: "Europe/Athens",
    msk: "Europe/Moscow", trt: "Europe/Istanbul", sast: "Africa/Johannesburg",
    gst: "Asia/Dubai", pkt: "Asia/Karachi", ist: "Asia/Kolkata", ict: "Asia/Bangkok",
    wib: "Asia/Jakarta", sgt: "Asia/Singapore", pht: "Asia/Manila", hkt: "Asia/Hong_Kong",
    jst: "Asia/Tokyo", kst: "Asia/Seoul",
    aest: "Australia/Sydney", aedt: "Australia/Sydney", aet: "Australia/Sydney",
    acst: "Australia/Adelaide", acdt: "Australia/Adelaide", awst: "Australia/Perth",
    nzst: "Pacific/Auckland", nzdt: "Pacific/Auckland"
  };
  // Some letters are shared by places that change their clocks on
  // different days. Someone in Cairo writing "EET" means Cairo, so when the
  // device is itself in one of the places the letters cover, it is taken
  // to mean here.
  var TZ_ABBR_HERE = {
    eet: "Africa/Cairo,Africa/Tripoli,Asia/Beirut,Europe/Helsinki,Europe/Kiev,Europe/Kyiv,Europe/Bucharest,Europe/Sofia,Europe/Riga,Europe/Vilnius,Europe/Tallinn,Asia/Nicosia",
    cet: "Europe/Paris,Europe/Madrid,Europe/Rome,Europe/Amsterdam,Europe/Brussels,Europe/Zurich,Europe/Vienna,Europe/Stockholm,Europe/Oslo,Europe/Copenhagen,Europe/Warsaw,Europe/Prague,Europe/Budapest,Africa/Tunis,Africa/Algiers",
    est: "America/Toronto,America/Detroit", cst: "Asia/Shanghai,Asia/Taipei,America/Mexico_City,America/Winnipeg",
    mst: "America/Phoenix,America/Edmonton", pst: "America/Vancouver",
    ist: "Europe/Dublin,Asia/Jerusalem", gst: "Asia/Muscat", bst: ""
  };
  TZ_ABBR_HERE.eest = TZ_ABBR_HERE.eet; TZ_ABBR_HERE.cest = TZ_ABBR_HERE.cet;
  TZ_ABBR_HERE.edt = TZ_ABBR_HERE.et = TZ_ABBR_HERE.est;
  TZ_ABBR_HERE.pdt = TZ_ABBR_HERE.pt = TZ_ABBR_HERE.pst;

  var tzTableBuilt = null;
  function tzTable() {
    if (tzTableBuilt) return tzTableBuilt;
    var names = {}, labels = {}, all = [];
    Object.keys(TZ_PLACES).forEach(function (tz) {
      var bits = TZ_PLACES[tz].split("|");
      labels[tz] = bits[0];
      bits[1].split(",").forEach(function (n) {
        var star = /\*$/.test(n);
        if (star) n = n.slice(0, -1);
        names[n] = { tz: tz, needsTime: star };
        all.push(n);
      });
    });
    // longest first, so "new york" is not read as far as "ny"
    all.sort(function (a, b) { return b.length - a.length; });
    var esc = function (s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+"); };
    var place = "(" + all.map(esc).join("|") + ")(?![a-z0-9\u00c0-\u024f])";
    var abbr = "(" + Object.keys(TZ_ABBR).sort(function (a, b) { return b.length - a.length; }).join("|") + ")(?![a-z0-9])";
    var off = "(?:gmt|utc)\\s?([+\\-\u2212])\\s?(\\d{1,2})(?::?([0-5]\\d))?(?![\\d:])";
    tzTableBuilt = {
      names: names, labels: labels,
      placeAt: new RegExp("^" + place), abbrAt: new RegExp("^" + abbr), offAt: new RegExp("^" + off),
      named: new RegExp("(?:^|[^a-z0-9\u00c0-\u024f])(?:" + place + "|" + abbr + ")\\s+time(?![a-z])")
    };
    return tzTableBuilt;
  }
  // What to call a zone in a line of text: "Cairo", "UTC", "GMT+5:30".
  function tzLabel(tz) {
    var fixed = tzFixedOffset(tz);
    if (fixed !== null) {
      if (!fixed) return "UTC";
      var a = Math.abs(fixed), mm = a % 60;
      return "GMT" + (fixed < 0 ? "-" : "+") + Math.floor(a / 60) + (mm ? ":" + ("0" + mm).slice(-2) : "");
    }
    return tzTable().labels[tz] || String(tz).split("/").pop().replace(/_/g, " ");
  }
  var TZ_MONTHS = l10nNames(["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], "month");
  // "2:00 PM Cairo": the time as it reads where the task was typed for.
  // Empty when no zone was named, or when that clock and this device's
  // agree at that moment and there is nothing to add.
  function tzNote(ts, tz) {
    if (!tz || !tzKnown(tz)) return "";
    if (tzOffset(ts, tz) === -new Date(ts).getTimezoneOffset()) return "";
    var p = tzParts(ts, tz), here = new Date(ts);
    var out = (p.h % 12 || 12) + ":" + ("0" + p.mi).slice(-2) + " " + (p.h >= 12 ? "PM" : "AM");
    if (p.d !== here.getDate() || p.mo !== here.getMonth()) {
      out = TZ_MONTHS[p.mo] + " " + p.d + " at " + out;
    }
    if (LANG_LOCALE) {
      // the clock there, written the way the app's language writes it (1.5)
      var there = new Date(Date.UTC(2026, p.mo, p.d, p.h, p.mi));
      var o = { hour: "numeric", minute: "2-digit", timeZone: "UTC" };
      if (p.d !== here.getDate() || p.mo !== here.getMonth()) { o.month = "short"; o.day = "numeric"; }
      out = there.toLocaleString(LANG_LOCALE, o);
    }
    return out + " " + tzLabel(tz);
  }

  // Looks for a zone in the typed text, which arrives lower-cased with
  // everything already understood blanked out. It is a zone when it comes
  // straight after the time ("2pm Cairo", "9am HKT", "5pm GMT+2") and the
  // sentence ends there, or when the word "time" follows it anywhere
  // ("Cairo time"). So "lunch in Paris 2pm" is lunch, in Paris, at two.
  // Returns { tz, start, end } or null.
  function tzRead(masked, raw, timeEnd) {
    var T = tzTable();
    function offsetZone(sign, hh, mm) {
      var h = +hh, mi = mm ? +mm : 0;
      if (h > 14) return null;
      if (!h && !mi) return "UTC";
      return "UTC" + (sign === "+" ? "+" : "-") + ("0" + h).slice(-2) + ":" + ("0" + mi).slice(-2);
    }
    function abbrZone(a) {
      var here = deviceZone();
      if (here && TZ_ABBR_HERE[a] && TZ_ABBR_HERE[a].split(",").indexOf(here) !== -1) return here;
      return TZ_ABBR[a];
    }
    var found = null;
    if (typeof timeEnd === "number") {
      var lead = /^[\s,(]*/.exec(masked.slice(timeEnd))[0].length;
      var at = timeEnd + lead, rest = masked.slice(at), m, tz = null, len = 0, kind = "", needsTime = false;
      if ((m = T.offAt.exec(rest))) { tz = offsetZone(m[1], m[2], m[3]); len = m[0].length; kind = "off"; }
      else if ((m = T.abbrAt.exec(rest))) { tz = abbrZone(m[1]); len = m[0].length; kind = "abbr"; }
      else if ((m = T.placeAt.exec(rest))) {
        var hit = T.names[m[1].replace(/\s+/g, " ")];
        tz = hit.tz; needsTime = hit.needsTime; len = m[0].length; kind = "place";
      }
      if (tz) {
        var word = raw.slice(at, at + len);
        var after = masked.slice(at + len);
        var said = /^\s+time(?![a-z])/.exec(after);
        if (said) { len += said[0].length; after = masked.slice(at + len); }
        var ends = /^\s*(?:$|[,.;:!?)\u2013\u2014-])/.test(after);
        var ok = kind === "off" || !!said ||
          (kind === "abbr" && (ends || word === word.toUpperCase())) ||
          (kind === "place" && ends && !needsTime);
        if (ok) {
          var close = /^\s*\)/.exec(after);
          found = { tz: tz, start: timeEnd, end: at + len + (close && /\(/.test(masked.slice(timeEnd, at)) ? close[0].length : 0) };
        }
      }
    }
    if (!found) {
      var n = T.named.exec(masked);
      if (n) {
        var name = n[1] || n[2];
        var start = n.index + n[0].indexOf(name);
        found = { tz: n[1] ? T.names[n[1].replace(/\s+/g, " ")].tz : abbrZone(n[2]), start: start, end: n.index + n[0].length };
      }
    }
    return (found && tzKnown(found.tz)) ? found : null;
  }

  var REP_UNITS = { day: 1, week: 1, month: 1, year: 1, weekday: 1 };

  function normalizeRep(r) {
    if (!r || typeof r !== "object" || !REP_UNITS[r.unit]) return null;
    var out = { unit: r.unit };
    if (typeof r.n === "number" && r.n > 0 && r.n < 100) out.n = Math.round(r.n);
    if (typeof r.day === "number" && r.day >= 1 && r.day <= 31) out.day = Math.round(r.day);
    return out;
  }

  function repLabel(r) {
    if (!r) return "";
    var n = r.n || 1;
    if (r.unit === "weekday") return "every weekday";
    if (n === 1) return "every " + r.unit;
    if (n === 2 && r.unit === "week") return "every other week";
    return "every " + n + " " + r.unit + "s";
  }

  // Months are not all the same length, so a task set for the 31st keeps
  // the 31st as its anchor and merely lands on the 30th or the 28th when
  // the month is short — rather than walking backwards a day a month.
  function addMonths(date, n, anchorDay) {
    var y = date.getFullYear(), m = date.getMonth() + n;
    var lastDay = new Date(y, m + 1, 0).getDate();
    var d = new Date(y, m, Math.min(anchorDay || date.getDate(), lastDay));
    d.setHours(date.getHours(), date.getMinutes(), 0, 0);
    return d;
  }

  // A task typed with a zone ("9am New York time every monday") repeats on
  // that zone's wall clock, so it stays nine in New York when the clocks
  // there change. Without one it repeats on this device's clock, as ever.
  function stepOnceIn(ts, r, tz) {
    var p = tzParts(ts, tz), n = r.n || 1;
    var u = new Date(Date.UTC(p.y, p.mo, p.d, p.h, p.mi));
    if (r.unit === "weekday") {
      do { u.setUTCDate(u.getUTCDate() + 1); } while (u.getUTCDay() === 0 || u.getUTCDay() === 6);
    } else if (r.unit === "day") u.setUTCDate(u.getUTCDate() + n);
    else if (r.unit === "week") u.setUTCDate(u.getUTCDate() + 7 * n);
    else {
      var y = p.y, m = p.mo + (r.unit === "month" ? n : 12 * n);
      var lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      u = new Date(Date.UTC(y, m, Math.min(r.day || p.d, lastDay), p.h, p.mi));
    }
    return tzInstant(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate(), u.getUTCHours(), u.getUTCMinutes(), tz);
  }

  function stepOnce(ts, r, tz) {
    if (tz && tzKnown(tz)) return stepOnceIn(ts, r, tz);
    var d = new Date(ts), n = r.n || 1;
    if (r.unit === "weekday") {
      do { d.setDate(d.getDate() + 1); } while (d.getDay() === 0 || d.getDay() === 6);
      return d.getTime();
    }
    if (r.unit === "day")  { d.setDate(d.getDate() + n); return d.getTime(); }
    if (r.unit === "week") { d.setDate(d.getDate() + 7 * n); return d.getTime(); }
    if (r.unit === "month") return addMonths(d, n, r.day).getTime();
    return addMonths(d, 12 * n, r.day).getTime();
  }

  // Counted from the date it was due, not from now, so a weekly task ticked
  // late still lands on its own weekday. Then walked forward until it is
  // ahead of us, because a repeat that arrives already overdue is no use.
  function nextOccurrence(from, r, now, tz) {
    if (!r) return null;
    var ts = stepOnce(from, r, tz), guard = 0;
    while (ts <= now && guard++ < 500) ts = stepOnce(ts, r, tz);
    return ts;
  }

  // The day of the month a date falls on, read where the task belongs.
  function repAnchorDay(ts, tz) {
    return (tz && tzKnown(tz)) ? tzParts(ts, tz).d : new Date(ts).getDate();
  }

  // A repeat needs a date to count from. Nine in the morning, or the next
  // whole hour if nine has already gone — the same rule the typed-date
  // reader uses when someone names a day but no time.
  function defaultDue(now) {
    var d = new Date(now);
    d.setHours(9, 0, 0, 0);
    if (d.getTime() < now + 6e4) {
      d = new Date(now + 36e5);
      d.setMinutes(0, 0, 0);
      if (d.getTime() < now + 6e4) d = new Date(d.getTime() + 36e5);
    }
    return d.getTime();
  }

  var REP_CHOICES = [
    ["",        "Does not repeat",  null],
    ["day",     "Every day",        { unit: "day",   n: 1 }],
    ["weekday", "Every weekday",    { unit: "weekday" }],
    ["week",    "Every week",       { unit: "week",  n: 1 }],
    ["week2",   "Every other week", { unit: "week",  n: 2 }],
    ["month",   "Every month",      { unit: "month", n: 1 }],
    ["year",    "Every year",       { unit: "year",  n: 1 }]
  ];

  function repKey(r) {
    if (!r) return "";
    if (r.unit === "weekday") return "weekday";
    if (r.unit === "week" && (r.n || 1) === 2) return "week2";
    if ((r.n || 1) !== 1) return "other";     // e.g. "every 3 days", typed
    return r.unit;
  }

  // A monthly rule remembers which day of the month it belongs to, so that
  // the 31st can land on the 30th in November and still return to the 31st
  // in December. That anchor is for short months — it must not outrank the
  // person deliberately moving the date, so a hand-edited due date becomes
  // the new anchor. Only call this for an edit, never for a spawn, or the
  // short-month correction is lost.
  function reanchorRep(task) {
    if (!task.rep || !task.due) return;
    if (task.rep.unit !== "month" && task.rep.unit !== "year") return;
    task.rep.day = repAnchorDay(task.due, task.tz);
  }

  function nextTaskFor(task, now) {
    if (!task.rep || !task.due) return null;
    var due = nextOccurrence(task.due, task.rep, now, task.tz);
    if (!due) return null;
    var next = {
      text: task.text,
      done: false,
      // deterministic, so two devices ticking the same task agree
      id: "r" + textHash(task.id + "@" + due),
      due: due,
      rep: normalizeRep(task.rep),
      mt: now
    };
    if (task.tz) next.tz = task.tz;      // the next one belongs to the same zone
    setTaskLength(next, lengthOf(task));   // and lasts as long (1.7)
    return next;
  }


  // ── Natural-language due dates ───────────────────────────
  // "call mum tomorrow 6pm" should set its own date. parseNaturalDue finds the
  // date/time phrase, hands back the task text without it, and the add row
  // shows what it resolved to — so a wrong guess is visible before the task
  // exists, rather than discovered later by an alarm that never rang.
  //
  // Deliberately conservative about numbers: a bare one is never a time, so
  // "buy 2 apples" has no 2 o'clock in it. A time needs a colon, an am/pm, or
  // a leading "at". Each pattern carries its own optional "on/by/due/at/the"
  // prefix, so the preposition leaves with the phrase and the remaining text
  // still reads as English.

  var NL_WEEKDAYS = {
    monday: 1, mon: 1, tuesday: 2, tue: 2, tues: 2, wednesday: 3, wed: 3, weds: 3,
    thursday: 4, thu: 4, thur: 4, thurs: 4, friday: 5, fri: 5,
    saturday: 6, sunday: 0
  };
  // "sat" and "sun" are missing above on purpose: they are a verb and a noun
  // far more often than they are days ("i sat down", "walk in the sun"). They
  // are read as days only in the two guarded forms further down, where a
  // preposition or a clock time sits next to them.
  var NL_MONTHS = {
    jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3,
    may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7,
    sep: 8, sept: 8, september: 8, oct: 9, october: 9, nov: 10, november: 10,
    dec: 11, december: 11
  };
  // A time of day named in words. The four meals stay in the task text —
  // "lunch with ali" is what the task is called — while the purely temporal
  // ones are removed like any other date phrase.
  var NL_TIMEWORDS = {
    breakfast: [8, 0, true], morning: [9, 0], noon: [12, 0], midday: [12, 0],
    lunchtime: [13, 0, true], lunch: [13, 0, true], afternoon: [14, 0],
    eod: [18, 0], evening: [18, 0], dinner: [19, 0, true], midnight: [23, 59]
  };

  function parseNaturalDue(raw, now) {
    if (!raw) return null;
    if (now === undefined) now = Date.now();

    var original = raw.toLowerCase();
    var masked = original;    // matched phrases blanked out as we go
    var spans = [];

    function overlaps(a, b) {
      return spans.some(function (s) { return a < s[1] && b > s[0]; });
    }

    // Searches the text with everything matched so far blanked out, so a
    // date's own digits can never be read a second time as a clock. Pass
    // fromOriginal when a pattern needs to see words that are already gone
    // (only the sat/sun guards do).
    function take(re, use, fromOriginal) {
      var m = re.exec(fromOriginal ? original : masked);
      if (!m) return false;
      var start = m.index, end = m.index + m[0].length;
      if (fromOriginal && overlaps(start, end)) return false;
      // Any "every ..." the reader understands has been taken out above and
      // is blank in `masked` by now. An "every" still standing there means a
      // repeat it cannot express — "every 2nd tuesday of the month" — and
      // one Tuesday is not an acceptable answer, so it claims nothing.
      // Read from `masked`, never the original: "standup every day at 9" has
      // a perfectly good 9 o'clock in it once the repeat has been taken out.
      // The trailing \s* matters: a weekday match begins at the space before
      // the word, so the prefix ends "…every 2nd" with nothing after it.
      if (/\b(?:every|each)\s+(?:\S+\s*){0,2}$/.test(masked.slice(0, start))) return false;
      if (use(m) === false) return false;
      spans.push([start, end]);
      masked = masked.slice(0, start) +
        new Array(end - start + 1).join(" ") +
        masked.slice(end);
      return true;
    }

    var repeat = null;       // a repeat rule, if the text names one
    var dayStart = null;     // local midnight of the target day
    var time = null;         // [hours, minutes]
    var exact = null;        // a whole timestamp, for "in 20 minutes"

    function today() {
      var d = new Date(now);
      d.setHours(0, 0, 0, 0);
      return d;
    }
    function plusDays(n) {
      var d = today();
      d.setDate(d.getDate() + n);
      return d;
    }
    function setCalendar(day, month, year) {
      var y = year ? +year : new Date(now).getFullYear();
      var d = new Date(y, month, day);
      if (d.getMonth() !== month || d.getDate() !== day) return false;   // 31 Feb
      // A bare "6 nov" already gone by means next year, not eleven months ago.
      if (!year && d.getTime() < today().getTime()) d.setFullYear(y + 1);
      dayStart = d;
    }
    function nextWeekday(target) {
      var d = today(), delta = (target - d.getDay() + 7) % 7;
      // Same weekday as today: today only if the stated time is still ahead,
      // which is why the clock is read before the day.
      if (delta === 0) {
        if (time) {
          var at = new Date(now);
          at.setHours(time[0], time[1], 0, 0);
          if (at.getTime() > now + 6e4) return d;
        }
        delta = 7;
      }
      return plusDays(delta);
    }
    // The same weekday in the week that starts after this one.
    function weekdayOfNextWeek(target) {
      var toMonday = (8 - today().getDay()) % 7 || 7;
      var d = plusDays(toMonday);
      d.setDate(d.getDate() + (target + 6) % 7);   // Monday 0 … Sunday 6
      return d;
    }
    function setClock(hStr, min, ampm) {
      var h = +hStr;
      if (min > 59) return false;
      if (ampm) {
        if (h < 1 || h > 12) return false;
        h = h % 12 + (/^p/.test(ampm) ? 12 : 0);
      } else {
        if (h > 23) return false;
        // "04:30" is someone writing 24-hour time, so a leading zero is taken
        // at its word and never shifted into the afternoon.
        var literal = hStr.length === 2 && hStr.charAt(0) === "0";
        if (!literal && h >= 1 && h <= 11) {
          // Nobody means five in the morning by "at 5" — but "dinner at 8" is
          // not breakfast either, so the rest of the sentence gets a say.
          var pm = /\b(?:tonight|evening|dinner|supper|night|drinks)\b/.test(original);
          var am = /\b(?:breakfast|morning|sunrise)\b/.test(original);
          if (h <= 7) { if (!am || pm) h += 12; }
          else if (pm && !am) h += 12;
        }
      }
      time = [h, min];
    }

    // ── a repeat, before anything else ──
    // "every monday 9am" is two statements: how often, and when the first
    // one falls. Taking the "every" out first leaves an ordinary date
    // phrase for the rules below, which is why this runs before them
    // rather than being woven through them.
    var UNIT_WORDS = {
      day: "day", days: "day", weekday: "weekday", weekdays: "weekday",
      week: "week", weeks: "week", fortnight: "week",
      month: "month", months: "month", year: "year", years: "year"
    };
    var PLAIN_REPEATS = {
      daily: { unit: "day", n: 1 },
      weekly: { unit: "week", n: 1 },
      fortnightly: { unit: "week", n: 2 },
      biweekly: { unit: "week", n: 2 },
      monthly: { unit: "month", n: 1 },
      quarterly: { unit: "month", n: 3 },
      yearly: { unit: "year", n: 1 },
      annually: { unit: "year", n: 1 }
    };

    // "every monday" — take only the "every" and let the weekday rule below
    // set the first date. The lookahead is what leaves it there.
    take(new RegExp("\\b(?:every|each)\\s+(?:(other|\\d{1,2})\\s+)?(?=(?:" +
      Object.keys(NL_WEEKDAYS).join("|") + "|sat|sun)\\b)"), function (m) {
        var n = m[1] === "other" ? 2 : (m[1] ? parseInt(m[1], 10) : 1);
        if (!n || n > 99) return false;
        repeat = { unit: "week", n: n };
      });

    // "every day", "every other week", "every 3 months", "every weekday"
    if (!repeat) {
      take(new RegExp("\\b(?:every|each)\\s+(?:(other|\\d{1,2})\\s+)?(" +
        Object.keys(UNIT_WORDS).join("|") + ")\\b"), function (m) {
          var unit = UNIT_WORDS[m[2]];
          var n = m[1] === "other" ? 2 : (m[1] ? parseInt(m[1], 10) : 1);
          if (m[2] === "fortnight") n = 2;
          if (!n || n > 99) return false;
          repeat = (unit === "weekday") ? { unit: "weekday" } : { unit: unit, n: n };
        });
    }

    // "weekly", "monthly", "quarterly"
    if (!repeat) {
      take(new RegExp("\\b(" + Object.keys(PLAIN_REPEATS).join("|") + ")\\b"), function (m) {
        repeat = { unit: PLAIN_REPEATS[m[1]].unit, n: PLAIN_REPEATS[m[1]].n };
      });
    }

    // ── the clock, before the day ──
    // "friday 6pm" on a Friday morning means today; "friday 6am" means next
    // week. nextWeekday can only tell those apart if the time is known first.
    var timeRules = [
      // "6:30", "18.00", "6:30 pm" — the lookahead keeps a dotted date like
      // "6.11.2026" from being read as 6:11.
      function () {
        return take(/\b(?:at|@|by|around|from)?\s*(\d{1,2})[:.](\d{2})\s*(a\.?m\.?|p\.?m\.?)?(?![\d:.])/,
          function (m) {
            // "8pm UTC+5:30": that 5:30 is how far the zone is from UTC, not a clock
            if (/(?:gmt|utc)\s?[+\-\u2212]\s?$/.test(masked.slice(0, m.index + m[0].search(/\d/)))) return false;
            return setClock(m[1], +m[2], m[3]);
          });
      },
      // "6pm", "6 PM"
      function () {
        return take(/\b(?:at|@|by|around|from)?\s*(\d{1,2})\s*(a\.?m\.?|p\.?m\.?)\b/,
          function (m) { return setClock(m[1], 0, m[2]); });
      },
      // "at 6" — the preposition is the only thing making this a time
      function () {
        return take(/\b(?:at|@)\s*(\d{1,2})\b(?!\s*(?:am|pm|:|\.\d))/,
          function (m) { return setClock(m[1], 0, null); });
      }
    ];
    var timeEnd = null;      // where the clock ended in the text; a zone may follow it
    var mins = null;         // how long it lasts (1.7), when the text says
    var allDay = false;

    // ── a start and an end (1.7) ──
    // "6-7pm", "6pm to 7:30pm", "10:00-11:30", "from 9 till 11am". Only with
    // an am/pm, or minutes on both sides: "6-7" alone is the sixth of July,
    // and "pages 2 to 5" is not a meeting. Read before the single clock,
    // which would otherwise take the 7pm and leave a stray "6-" behind.
    take(/\b(?:from\s+|at\s+|@\s*)?(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?\s*(?:-|\u2013|\u2014|to|till|til|until)\s*(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?(?![\d:.])/,
      function (m) {
        var sAp = m[3], eAp = m[6];
        if (!sAp && !eAp && !(m[2] && m[5])) return false;
        var sm = m[2] ? +m[2] : 0, em = m[5] ? +m[5] : 0;
        if (sm > 59 || em > 59) return false;
        var eh = +m[4];
        if (eAp) { if (eh < 1 || eh > 12) return false; eh = eh % 12 + (/^p/.test(eAp) ? 12 : 0); }
        else if (eh > 23) return false;
        var sh = +m[1];
        if (sAp || eAp) {
          var ap = sAp || eAp;
          if (sh < 1 || sh > 12) return false;
          sh = sh % 12 + (/^p/.test(ap) ? 12 : 0);
          // "11-1pm" starts in the morning: the end's half of the day is
          // only borrowed when it leaves the start before the end
          if (!sAp && sh * 60 + sm >= eh * 60 + em && sh >= 12) sh -= 12;
          time = [sh, sm];
        } else {
          if (setClock(m[1], sm, null) === false) return false;
          sh = time[0];
          if (eh < 12 && sh >= 12 && eh + 12 > sh) eh += 12;
        }
        var len = (eh * 60 + em) - (sh * 60 + sm);
        if (len <= 0) len += 1440;
        mins = len;
      });
    if (time) timeEnd = spans[spans.length - 1][1];
    else {
      for (var t = 0; t < timeRules.length; t++) {
        if (timeRules[t]()) { if (time) timeEnd = spans[spans.length - 1][1]; break; }
      }
    }

    // A time named in words, if no clock was given.
    if (!time) {
      var words = Object.keys(NL_TIMEWORDS);
      var wre = new RegExp("\\b(?:in\\s+the\\s+|at\\s+|by\\s+|after\\s+)?(" + words.join("|") + ")\\b");
      var wm = wre.exec(masked);
      if (wm) {
        var spec = NL_TIMEWORDS[wm[1]];
        time = [spec[0], spec[1]];
        timeEnd = wm.index + wm[0].length;
        // The meals keep their place in the task text; only the purely
        // temporal words are taken out of it.
        if (!spec[2]) {
          spans.push([wm.index, wm.index + wm[0].length]);
          masked = masked.slice(0, wm.index) +
            new Array(wm[0].length + 1).join(" ") +
            masked.slice(wm.index + wm[0].length);
        }
      }
    }

    if (time) {
      take(/\b(?:in\s+the|at|during\s+the)\s+(?:morning|afternoon|evening|night)\b/, function () {});
    }

    // "for an hour", "for 30 min", "for 2.5 hours" (1.7). Only beside a time
    // of day: "wait for 2 hours" with no time in it is the task's own words.
    if (time && mins === null) {
      take(/\bfor\s+(an?|one|half\s+an|\d{1,2}(?:\.\d+)?|\d{1,2}\s+and\s+a\s+half)\s*(hours?|hrs?|h|minutes?|mins?)\b/, function (m) {
        var n = /^an?$|^one$/.test(m[1]) ? 1 : /^half/.test(m[1]) ? 0.5
          : /and a half/.test(m[1]) ? parseInt(m[1], 10) + 0.5 : parseFloat(m[1]);
        if (/^half/.test(m[1]) && !/^h/.test(m[2])) return false;
        var len = Math.round(/^h/.test(m[2]) ? n * 60 : n);
        if (!(len >= 1 && len <= 1440)) return false;
        mins = len;
      });
    }

    // ── the day ──
    var ON = "(?:\\b(?:on|by|due|before|around|starting|starts|start|from)\\s+)?(?:the\\s+)?";
    var MONTH = Object.keys(NL_MONTHS).join("|");

    var dateRules = [
      // "in 20 minutes", "in 3 days", "in a week"
      function () {
        return take(/\b(?:in|within)\s+(a|an|one|\d{1,3})\s*(minutes?|mins?|hours?|hrs?|days?|weeks?|wks?|months?)\b/, function (m) {
          var n = /^\d/.test(m[1]) ? parseInt(m[1], 10) : 1;
          var u = m[2];
          if (/^m(?:in|ins|inute|inutes)$/.test(u)) { exact = now + n * 6e4; return; }
          if (/^h/.test(u)) { exact = now + n * 36e5; return; }
          if (/^d/.test(u)) { dayStart = plusDays(n); return; }
          if (/^w/.test(u)) { dayStart = plusDays(n * 7); return; }
          var d = today();
          d.setMonth(d.getMonth() + n);
          dayStart = d;
        });
      },
      // 2026-11-06
      function () {
        return take(new RegExp(ON + "\\b(\\d{4})-(\\d{1,2})-(\\d{1,2})\\b"), function (m) {
          return setCalendar(+m[3], +m[2] - 1, m[1]);
        });
      },
      // "6 nov", "6th of November 2026"
      function () {
        return take(new RegExp(ON + "\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(" + MONTH +
          ")\\b\\.?(?:,?\\s+(\\d{4}))?"), function (m) {
            return setCalendar(+m[1], NL_MONTHS[m[2]], m[3]);
          });
      },
      // "nov 6", "November 6th, 2026"
      function () {
        return take(new RegExp(ON + "\\b(" + MONTH +
          ")\\b\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4}))?"), function (m) {
            return setCalendar(+m[2], NL_MONTHS[m[1]], m[3]);
          });
      },
      // "6/11", "6-11-2026" — day first, the way it is written outside the US
      function () {
        return take(new RegExp(ON + "\\b(\\d{1,2})[\\/-](\\d{1,2})(?:[\\/-](\\d{2,4}))?\\b"), function (m) {
          var year = m[3];
          if (year && year.length === 2) year = "20" + year;
          return setCalendar(+m[1], +m[2] - 1, year);
        });
      },
      // "6.11.2026" — all three parts required, so "version 1.5" is not a date
      function () {
        return take(new RegExp(ON + "\\b(\\d{1,2})\\.(\\d{1,2})\\.(\\d{2,4})\\b"), function (m) {
          var year = m[3];
          if (year.length === 2) year = "20" + year;
          return setCalendar(+m[1], +m[2] - 1, year);
        });
      },
      // "day after tomorrow" has to be tried before "tomorrow"
      function () {
        return take(/\b(?:the\s+)?day\s+after\s+tomorrow\b/, function () { dayStart = plusDays(2); });
      },
      function () {
        return take(/\btomorrow\b|\btomorow\b|\btommorow\b|\btmrw?\b|\btmw\b/, function () { dayStart = plusDays(1); });
      },
      function () {
        return take(/\btonight\b|\bthis\s+evening\b/, function () {
          dayStart = today();
          if (!time) time = [20, 0];
        });
      },
      function () {
        return take(/\btoday\b|\bthis\s+(?:morning|afternoon)\b/, function (m) {
          dayStart = today();
          if (!time && /morning/.test(m[0])) time = [9, 0];
          if (!time && /afternoon/.test(m[0])) time = [14, 0];
        });
      },
      // "end of the week" → Friday; "end of the month" → its last day
      function () {
        return take(/\b(?:eow|end\s+of\s+(?:the\s+)?week)\b/, function () {
          var day = today().getDay();
          dayStart = plusDays(day === 5 ? 0 : (5 - day + 7) % 7 || 7);
        });
      },
      function () {
        return take(/\b(?:eom|end\s+of\s+(?:the\s+)?month)\b/, function () {
          var d = today();
          dayStart = new Date(d.getFullYear(), d.getMonth() + 1, 0);
        });
      },
      function () {
        return take(/\b(?:this|next)\s+weekend\b/, function () {
          dayStart = plusDays((6 - today().getDay() + 7) % 7 || 7);
        });
      },
      function () {
        return take(/\bnext\s+week\b/, function () { dayStart = plusDays(7); });
      },
      function () {
        return take(/\bnext\s+month\b/, function () {
          var d = today();
          d.setMonth(d.getMonth() + 1);
          dayStart = d;
        });
      },
      // Weekday names. Plain "friday" is the next one to come round; "next
      // friday" is the Friday of the following week, which is what it means
      // to most people said on a Thursday. Either way the chip prints the
      // date it settled on.
      function () {
        return take(new RegExp("\\b(on|by|due|before|around|from|next|this|coming)?\\s*\\b(" +
          Object.keys(NL_WEEKDAYS).join("|") + ")\\b"), function (m) {
            var day = NL_WEEKDAYS[m[2]];
            dayStart = m[1] === "next" ? weekdayOfNextWeek(day) : nextWeekday(day);
          });
      },
      // sat/sun, only where the sentence leaves no doubt. Both read the
      // untouched text, since the clock beside them has already been blanked.
      function () {
        return take(/\b(?:on|next|this|coming)\s+(sat|sun)\b/, function (m) {
          dayStart = nextWeekday(m[1] === "sat" ? 6 : 0);
        }, true);
      },
      function () {
        return take(/\b(sat|sun)\b(?=\s+(?:at\s+)?\d)/, function (m) {
          dayStart = nextWeekday(m[1] === "sat" ? 6 : 0);
        }, true);
      }
    ];
    for (var i = 0; i < dateRules.length; i++) if (dateRules[i]()) break;

    // "all day" (1.7), only with a day to be all of: "sleep all day" on its
    // own is what the task is called.
    if (dayStart && exact === null && mins === null) {
      take(/\ball[\s-]day\b/, function () { allDay = true; });
    }

    // ── put it together ──
    if (exact !== null && dayStart) exact = null;   // a stated day beats "in 2 hours"

    // ── a zone, last ──
    // "2pm Cairo time", "9am HKT", "5pm GMT+2". Read after the day, because
    // by now the day's words are blanked out and "10am EST tomorrow" has
    // the zone standing straight after the time. Only a clock time can be
    // in a zone: "in 20 minutes" is the same twenty minutes everywhere.
    var zone = null;
    if (time && exact === null) {
      var z = tzRead(masked, raw, timeEnd);
      if (z) {
        zone = z.tz;
        spans.push([z.start, z.end]);
        masked = masked.slice(0, z.start) + new Array(z.end - z.start + 1).join(" ") + masked.slice(z.end);
      }
    }
    var due;
    if (exact !== null) {
      due = Math.round(exact / 6e4) * 6e4;
    } else {
      // A repeat on its own ("every week") still has to start somewhere.
      if (!dayStart && !time) {
        if (!repeat) return null;
        return finish(defaultDue(now));
      }
      var d = dayStart ? new Date(dayStart.getTime()) : new Date(now);
      if (time && zone) {
        // The day as this device counts it, at that time on the zone's
        // clock. With no day named it is the next time that clock reads
        // so, which can be this device's yesterday or tomorrow.
        var zy = d.getFullYear(), zm = d.getMonth(), zd = d.getDate();
        var zt = tzInstant(zy, zm, zd, time[0], time[1], zone);
        if (!dayStart) {
          var zg = 0;
          while (zt - 864e5 >= now + 6e4 && zg++ < 2) zt = tzInstant(zy, zm, --zd, time[0], time[1], zone);
          while (zt < now + 6e4 && zg++ < 6) zt = tzInstant(zy, zm, ++zd, time[0], time[1], zone);
        }
        d = new Date(zt);
      } else if (time) {
        d.setHours(time[0], time[1], 0, 0);
        // A time with no day means the next time it comes round.
        if (!dayStart && d.getTime() < now + 6e4) d.setDate(d.getDate() + 1);
      } else {
        d.setHours(9, 0, 0, 0);
        // Nine has already gone by, so use the next full hour rather than hand
        // out a due date that is born overdue.
        if (d.getTime() < now + 6e4) {
          d = new Date(now + 36e5);
          d.setMinutes(0, 0, 0);
          if (d.getTime() < now + 6e4) d = new Date(d.getTime() + 36e5);
        }
      }
      due = d.getTime();
    }

    return finish(due);

    // ── the text, without the phrase ──
    function finish(due) {
    spans.sort(function (a, b) { return a[0] - b[0]; });
    // Spans can overlap: "every monday" is taken as two matches, and the
    // weekday one starts on the space the repeat left behind. Overlapping
    // ranges have to be merged before anything is cut out of the text, or
    // the slices run backwards and weld the words either side together
    // ("standup every monday" came out as "standupmonday").
    var merged = [];
    spans.forEach(function (sp) {
      var last = merged[merged.length - 1];
      if (last && sp[0] <= last[1]) { last[1] = Math.max(last[1], sp[1]); return; }
      merged.push([sp[0], sp[1]]);
    });
    var phrase = merged.map(function (s) { return raw.slice(s[0], s[1]).trim(); })
      .filter(Boolean).join(" ").replace(/\s{2,}/g, " ").trim();
    var out = "", at = 0;
    merged.forEach(function (s) { out += raw.slice(at, s[0]); at = s[1]; });
    out += raw.slice(at);
    out = out.replace(/\s{2,}/g, " ").trim();
    // What a removed phrase leaves behind: punctuation, and the occasional
    // dangling preposition no pattern happened to swallow.
    for (var c = 0; c < 2; c++) {
      out = out.replace(/[\s,;:·–—-]+$/, "").trim();
      out = out.replace(/\b(?:due|by|at|@|before|around|from|the|is)$/i, "").trim();
    }
    out = out.replace(/[\s,;:·–—-]+$/, "").trim();
    out = out.replace(/^[\s,;:·–—-]+/, "").replace(/^(?:due|by|at|@|on)\s+/i, "").trim();
    if (!out) out = raw.trim();   // "tomorrow 6pm" on its own is still the task's name

    var result = { due: due, text: out, phrase: phrase };
    if (zone) result.tz = zone;
    if (allDay) result.allDay = true;
    else if (mins && mins !== LEN_DEFAULT) result.mins = mins;
    if (repeat) {
      result.rep = { unit: repeat.unit };
      if (repeat.n) result.rep.n = repeat.n;
      if (repeat.unit === "month" || repeat.unit === "year") {
        result.rep.day = repAnchorDay(due, zone);
      }
    }
    return result;
    }
  }


    var OURS = 1000000;
    function nid(key) {
      var h = 2166136261;
      for (var i = 0; i < key.length; i++) {
        h ^= key.charCodeAt(i);
        h = (h * 16777619) >>> 0;
      }
      return OURS + (h % 1000000000);
    }
  root.doReminderId = nid;
  root.doRead = function (text, now) {
    var r = parseNaturalDue(String(text), now);
    return r ? JSON.stringify(r) : "";
  };
})(this);
