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

