  // ── Calendars by link (.ics) ─────────────────────────────
  // The way in that asks nobody's permission. Outlook, Google and iCloud
  // can all publish a calendar as a secret URL, which needs no app
  // registration, no OAuth client, no tenant administrator and no sign-in
  // on our side — three things that between them stopped the Graph route
  // dead in a corporate tenant.
  //
  // The URL is a secret: anyone holding it can read that calendar. It is
  // kept on the device like everything else here, and never sent anywhere
  // except to the calendar that issued it.
  var ICS_KEY = "dia_todo_icsfeeds_v1";

  function icsFeeds() {
    if (!calBridge()) return [];   // added on the iPhone only; the web follows
    try {
      var v = JSON.parse(localStorage.getItem(ICS_KEY) || "[]");
      return v.slice ? v.filter(function (f) { return f && f.url && !f.deleted; }) : [];
    } catch (e) { return []; }
  }
  function saveIcsFeeds(list) {
    try { localStorage.setItem(ICS_KEY, JSON.stringify(list)); } catch (e) {}
  }

  // ── The parser ──
  // Unfolding first: iCalendar wraps long lines at 75 octets and continues
  // them with a leading space, so SUMMARY can arrive in three pieces. Every
  // parser that skips this truncates half the meetings in a work calendar.
  function icsUnfold(text) {
    return String(text || "").replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "");
  }

  // Outlook and Exchange name zones their own way ("Egypt Standard Time").
  // These are the ones a work calendar is likely to carry.
  var ICS_WINDOWS_ZONES = {
    "utc": "UTC", "gmt standard time": "Europe/London", "greenwich standard time": "Atlantic/Reykjavik",
    "w. europe standard time": "Europe/Berlin", "central europe standard time": "Europe/Budapest",
    "central european standard time": "Europe/Warsaw", "romance standard time": "Europe/Paris",
    "e. europe standard time": "Europe/Bucharest", "fle standard time": "Europe/Helsinki",
    "gtb standard time": "Europe/Athens", "turkey standard time": "Europe/Istanbul",
    "russian standard time": "Europe/Moscow", "egypt standard time": "Africa/Cairo",
    "south africa standard time": "Africa/Johannesburg", "w. central africa standard time": "Africa/Lagos",
    "e. africa standard time": "Africa/Nairobi", "morocco standard time": "Africa/Casablanca",
    "israel standard time": "Asia/Jerusalem", "jordan standard time": "Asia/Amman",
    "middle east standard time": "Asia/Beirut", "syria standard time": "Asia/Damascus",
    "arab standard time": "Asia/Riyadh", "arabic standard time": "Asia/Baghdad",
    "arabian standard time": "Asia/Dubai", "iran standard time": "Asia/Tehran",
    "pakistan standard time": "Asia/Karachi", "india standard time": "Asia/Kolkata",
    "bangladesh standard time": "Asia/Dhaka", "se asia standard time": "Asia/Bangkok",
    "singapore standard time": "Asia/Singapore", "china standard time": "Asia/Shanghai",
    "taipei standard time": "Asia/Taipei", "tokyo standard time": "Asia/Tokyo",
    "korea standard time": "Asia/Seoul", "w. australia standard time": "Australia/Perth",
    "cen. australia standard time": "Australia/Adelaide", "aus eastern standard time": "Australia/Sydney",
    "e. australia standard time": "Australia/Brisbane", "new zealand standard time": "Pacific/Auckland",
    "eastern standard time": "America/New_York", "central standard time": "America/Chicago",
    "mountain standard time": "America/Denver", "us mountain standard time": "America/Phoenix",
    "pacific standard time": "America/Los_Angeles", "alaskan standard time": "America/Anchorage",
    "hawaiian standard time": "Pacific/Honolulu", "atlantic standard time": "America/Halifax",
    "central standard time (mexico)": "America/Mexico_City", "sa pacific standard time": "America/Bogota",
    "argentina standard time": "America/Argentina/Buenos_Aires", "e. south america standard time": "America/Sao_Paulo"
  };
  // The zone a calendar names, as one this device can use, or "" if it
  // names none we know: an IANA name, a Windows name, or "(UTC+02:00) ...".
  function icsZone(name) {
    var n = String(name || "").trim().replace(/^"|"$/g, "");
    if (!n) return "";
    if (/^(?:utc|gmt|z|etc\/utc|etc\/gmt)$/i.test(n)) return "UTC";
    var w = ICS_WINDOWS_ZONES[n.toLowerCase()];
    if (w && tzKnown(w)) return w;
    if (/^[A-Za-z_]+\/[A-Za-z0-9_+\-\/]+$/.test(n) && tzKnown(n)) return n;
    var o = /^\(?(?:utc|gmt)\s?([+-])(\d{2}):?(\d{2})\)?/i.exec(n);
    if (o) return (+o[2] || +o[3]) ? "UTC" + o[1] + o[2] + ":" + o[3] : "UTC";
    return "";
  }

  // "20261110T140000Z", "20261110T140000", or "20261110" for a whole day.
  // params: the pieces before the colon ("DTSTART", "TZID=Africa/Cairo").
  // fallback: the zone the calendar gives for the whole file, if it does.
  function icsTime(value, params, fallback) {
    if (!value) return null;
    var m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(value.trim());
    if (!m) return null;
    var y = +m[1], mo = +m[2] - 1, d = +m[3];
    // A whole day is a date, not an instant: the 10th is the 10th on every
    // clock. It is kept as that date and drawn at this device's midnight.
    if (!m[4]) return { ts: new Date(y, mo, d).getTime(), allDay: true, day: [y, mo, d] };
    var hh = +m[4], mi = +m[5], ss = +m[6];
    // Z means UTC.
    if (m[7]) return { ts: Date.UTC(y, mo, d, hh, mi, ss), allDay: false, tz: "UTC" };
    // Otherwise the time is on the clock of the zone the event names. A
    // meeting set for 10:00 in New York is 5 pm in Cairo, and reading it as
    // 10:00 here (which this used to do) is right only for a calendar kept
    // in the reader's own zone.
    var tz = "";
    (params || []).forEach(function (p) {
      var kv = /^TZID=(.*)$/i.exec(p);
      if (kv) tz = icsZone(kv[1]);
    });
    if (!tz && fallback) tz = icsZone(fallback);
    if (tz) return { ts: tzInstant(y, mo, d, hh, mi, tz) + ss * 1000, allDay: false, tz: tz };
    // No zone named anywhere, or one nobody knows: this device's clock.
    return { ts: new Date(y, mo, d, hh, mi, ss).getTime(), allDay: false };
  }

  function icsParse(text) {
    var lines = icsUnfold(text).split("\n");
    var out = [];
    var cur = null;
    var calZone = "";       // X-WR-TIMEZONE: the zone of times that name none
    lines.forEach(function (raw) {
      var line = raw.replace(/\s+$/, "");
      if (!cur && /^X-WR-TIMEZONE:/i.test(line)) { calZone = line.slice(line.indexOf(":") + 1); return; }
      if (line === "BEGIN:VEVENT") { cur = {}; return; }
      if (line === "END:VEVENT") {
        if (cur && cur.start) out.push(cur);
        cur = null;
        return;
      }
      if (!cur) return;
      var at = line.indexOf(":");
      if (at === -1) return;
      var left = line.slice(0, at);
      var value = line.slice(at + 1);
      var parts = left.split(";");
      var name = parts[0].toUpperCase();
      if (name === "SUMMARY") cur.summary = icsText(value);
      else if (name === "LOCATION") cur.where = icsText(value);
      else if (name === "UID") cur.uid = value;
      else if (name === "RRULE") cur.rrule = value;
      else if (name === "STATUS") cur.status = value;
      else if (name === "DTSTART") {
        var a = icsTime(value, parts, calZone);
        if (a) {
          cur.start = a.ts; cur.allDay = a.allDay;
          if (a.tz) cur.tz = a.tz;         // repeats are counted on this clock
          if (a.day) cur.day = a.day;      // a whole day keeps its date
        }
      } else if (name === "DTEND") {
        var b = icsTime(value, parts, calZone);
        if (b) cur.end = b.ts;
      }
    });
    return out;
  }

  // Escaped commas, semicolons and newlines come back as themselves.
  function icsText(v) {
    return String(v || "")
      .replace(/\\n/gi, " ")
      .replace(/\\,/g, ",")
      .replace(/\\;/g, ";")
      .replace(/\\\\/g, "\\")
      .trim();
  }

  // ── Repeats ──
  // Most of a working week is a repeating meeting, so a reader that shows
  // only the first occurrence shows almost nothing. This covers DAILY,
  // WEEKLY (with BYDAY), MONTHLY and YEARLY with INTERVAL, COUNT and UNTIL,
  // which is what ordinary calendars actually emit. Anything stranger shows
  // on its first date and no more, which is wrong but visibly wrong rather
  // than silently absent.
  function icsExpand(ev, fromTs, toTs) {
    var span = (ev.end || ev.start) - ev.start;
    // A whole-day event kept from an earlier read (an imported file) was
    // stored as midnight where the phone then was. Its date is the truth,
    // so it starts at midnight where the phone is now.
    var first = (ev.allDay && ev.day) ? new Date(ev.day[0], ev.day[1], ev.day[2]).getTime() : ev.start;
    if (!ev.rrule) {
      if (first < toTs && first + span > fromTs) return [first];
      return [];
    }
    // A repeat is counted on the clock of the zone the event was made in:
    // "every Monday 10:00 New York" stays ten in New York when their clocks
    // change, and so moves by an hour here. With no zone, this device's.
    var tz = (!ev.allDay && ev.tz && tzKnown(ev.tz)) ? ev.tz : "";
    var rule = {};
    ev.rrule.split(";").forEach(function (bit) {
      var kv = bit.split("=");
      if (kv.length === 2) rule[kv[0].toUpperCase()] = kv[1];
    });
    var freq = (rule.FREQ || "").toUpperCase();
    var interval = Math.max(1, parseInt(rule.INTERVAL || "1", 10) || 1);
    var count = rule.COUNT ? parseInt(rule.COUNT, 10) : Infinity;
    var until = Infinity;
    if (rule.UNTIL) {
      var u = icsTime(rule.UNTIL);
      if (u) until = u.ts;
    }
    var days = null;
    if (rule.BYDAY) {
      var map = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
      days = rule.BYDAY.split(",").map(function (d) {
        return map[d.replace(/^[-+]?\d+/, "").toUpperCase()];
      }).filter(function (d) { return d !== undefined; });
    }

    var hits = [];
    var seen = 0;
    // With a zone, the cursor holds that zone's wall clock in its UTC
    // fields, so the same calendar arithmetic serves both cases.
    var cursor;
    if (tz) {
      var p0 = tzParts(first, tz);
      cursor = new Date(Date.UTC(p0.y, p0.mo, p0.d, p0.h, p0.mi));
    } else cursor = new Date(first);
    var secs = tz ? first % 60000 : 0;
    function instant() {
      return tz ? tzInstant(cursor.getUTCFullYear(), cursor.getUTCMonth(), cursor.getUTCDate(),
                            cursor.getUTCHours(), cursor.getUTCMinutes(), tz) + secs
                : cursor.getTime();
    }
    function addDays(n) { if (tz) cursor.setUTCDate(cursor.getUTCDate() + n); else cursor.setDate(cursor.getDate() + n); }
    // A hard ceiling on iterations: a malformed rule must not spin for ever
    // on the main thread, and nobody needs more than a few years of a daily
    // meeting to draw one week.
    for (var guard = 0; guard < 4000; guard++) {
      var ts = instant();
      if (ts > until || seen >= count) break;
      if (ts > toTs + span) break;
      var matches = true;
      if (freq === "WEEKLY" && days && days.length) {
        matches = days.indexOf(tz ? cursor.getUTCDay() : cursor.getDay()) !== -1;
      }
      if (matches) {
        seen++;
        if (ts + span > fromTs && ts < toTs) hits.push(ts);
      }
      if (freq === "DAILY") addDays(interval);
      else if (freq === "WEEKLY") addDays(days && days.length ? 1 : 7 * interval);
      else if (freq === "MONTHLY") { if (tz) cursor.setUTCMonth(cursor.getUTCMonth() + interval); else cursor.setMonth(cursor.getMonth() + interval); }
      else if (freq === "YEARLY") { if (tz) cursor.setUTCFullYear(cursor.getUTCFullYear() + interval); else cursor.setFullYear(cursor.getFullYear() + interval); }
      else break;
    }
    return hits;
  }

  // ── Fetching ──
  // In the app the request goes through CapacitorHttp, which is a native
  // request and therefore not subject to CORS. In a browser it is a plain
  // fetch, and a published calendar that does not send CORS headers will
  // refuse it — which is reported rather than hidden, because the remedy
  // (open it in the app, or import the file) depends on knowing.
  // ── Links that came from somewhere else ─────────────────────────────
  // An event's URL arrives from a calendar feed or from EventKit, which
  // means it was written by whoever created the meeting - not by us, and
  // not necessarily by a friend. "javascript:" and "data:" URLs both run in
  // this page's origin, which is where the sync token lives, so a hostile
  // invitation would be enough to read it. Only ordinary web addresses are
  // ever opened, and the new tab is cut loose from this one so the page it
  // lands on cannot navigate us somewhere else behind our back.
  function safeLink(raw) {
    if (typeof raw !== "string" || !raw) return null;
    var u;
    try { u = new URL(raw, location.href); } catch (e) { return null; }
    return (u.protocol === "https:" || u.protocol === "http:") ? u.href : null;
  }

  function openExternal(raw) {
    var href = safeLink(raw);
    if (!href) { flashStatus("That link is not a web address."); return; }
    var w = window.open(href, "_blank", "noopener,noreferrer");
    if (w) { try { w.opener = null; } catch (e) { /* already cut loose */ } }
  }

  // A calendar at the other end of a link is somebody else's file, and it
  // is as large as they care to make it. Four megabytes is a decade of a
  // busy calendar; past that it is either broken or deliberate, and either
  // way parsing it would hang the app on the phone.
  var ICS_MAX_BYTES = 4 * 1024 * 1024;

  function icsCapped(text) {
    if (typeof text !== "string") return "";
    if (text.length > ICS_MAX_BYTES) throw new Error("calendar too large");
    return text;
  }

  function icsFetch(url) {
    var http = (window.Capacitor && window.Capacitor.Plugins &&
                window.Capacitor.Plugins.CapacitorHttp) || null;
    if (http && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) {
      return http.get({ url: url, responseType: "text" }).then(function (r) {
        if (r && (r.status === undefined || (r.status >= 200 && r.status < 300))) {
          return icsCapped(typeof r.data === "string" ? r.data : String(r.data || ""));
        }
        throw new Error("HTTP " + (r && r.status));
      });
    }
    return fetch(url, { cache: "no-store", redirect: "follow" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.text();
    }).then(icsCapped);
  }

  // ── An imported .ics file ────────────────────────────────
  // The route for a calendar that lives on this machine rather than at a
  // URL: Apple Calendar on a Mac already holds the work calendar, and
  // File > Export writes it out. Nothing is uploaded, no permission is
  // asked of anybody, and the parser is the one the links already use.
  //
  // Kept apart from the fetched cache on purpose. That cache is cleared
  // and refilled every time a feed is re-read, which would throw an
  // imported file away for no reason.
  var ICS_IMPORT_KEY = "dia_todo_icsimport_v1";

  function importedEvents() {
    if (!calBridge()) return null; // imported on the iPhone only; the web follows
    try {
      var v = JSON.parse(localStorage.getItem(ICS_IMPORT_KEY) || "null");
      return (v && v.events && v.events.slice) ? v : null;
    } catch (e) { return null; }
  }

  // A file is a copy of the day it was imported; the phone's meetings are
  // the calendar as it is now. While those arrive, the file steps aside
  // rather than drawing yesterday's version of the same meetings beside
  // today's. It is kept, so switching the phone's sharing off brings it back.
  function importedShown() {
    return sharedMeetings() ? null : importedEvents();
  }

  function saveImported(name, events) {
    try {
      localStorage.setItem(ICS_IMPORT_KEY, JSON.stringify({
        name: name, at: Date.now(), events: events
      }));
      return true;
    } catch (e) {
      // A year of a busy calendar can be megabytes; localStorage is not.
      flashStatus("That file is too big to keep. Export a shorter range.");
      return false;
    }
  }

  // Only what a calendar view needs, and only a window around now: a full
  // export can carry a decade of history that will never be drawn.
  function trimForImport(events) {
    var from = startOfDay(Date.now(), -60);
    var to = startOfDay(Date.now(), 400);
    var out = [];
    events.forEach(function (ev) {
      if (!ev.start) return;
      if (!ev.rrule && (ev.start > to || (ev.end || ev.start) < from)) return;
      out.push({
        uid: ev.uid, summary: ev.summary, where: ev.where,
        start: ev.start, end: ev.end, allDay: ev.allDay, rrule: ev.rrule,
        tz: ev.tz, day: ev.day
      });
    });
    return out;
  }

  // Every link, read and expanded over one range. Resolves to the events
  // and to how many links failed, so the caller can say so.
  function icsRead(fromTs, toTs) {
    var feeds = icsFeeds();
    if (!feeds.length) return Promise.resolve({ events: [], bad: [], all: 0 });
    return Promise.all(feeds.map(function (f) {
      return icsFetch(f.url).then(function (text) {
        return { feed: f, events: icsParse(text) };
      }).catch(function (e) {
        return { feed: f, events: [], error: (e && e.message) || "failed" };
      });
    })).then(function (results) {
      var out = [];
      results.forEach(function (res) {
        res.events.forEach(function (ev) {
          if (ev.status === "CANCELLED") return;
          if (isOwnEcho(ev.summary, res.feed.name)) return;
          var span = (ev.end || ev.start) - ev.start;
          icsExpand(ev, fromTs, toTs).forEach(function (ts) {
            out.push({
              id: (ev.uid || ev.summary) + ":" + ts,
              subject: ev.summary || "(no title)",
              start: ts, end: ts + (span || 1800000),
              allDay: !!ev.allDay,
              where: ev.where || res.feed.name || "",
              link: res.feed.name || "Calendar link"
            });
          });
        });
      });
      return { events: out, bad: results.filter(function (r) { return r.error; }), all: results.length };
    });
  }

  function ensureIcsEvents(fromTs, days, done) {
    if (!icsFeeds().length) return;
    var toTs = startOfDay(fromTs, days);
    var range = "i" + fromTs + ":" + toTs;
    if (msFetching[range]) return;

    var i, stale = false;
    for (i = 0; i < days; i++) {
      var k = dayKey(startOfDay(fromTs, i));
      if (!linkEventsAt[k] || Date.now() - linkEventsAt[k] > MS_EV_FRESH) stale = true;
    }
    if (!stale) return;
    msFetching[range] = true;

    icsRead(fromTs, toTs).then(function (r) {
      msFetching[range] = false;
      // A link that fails is said once; it does not hide the phone's own calendars.
      if (r.bad.length && r.bad.length === r.all) {
        msEvNote(r.bad[0].error === "Failed to fetch" ? "blocked by the browser" : r.bad[0].error);
      }
      for (var j = 0; j < days; j++) {
        var kk = dayKey(startOfDay(fromTs, j));
        linkEvents[kk] = [];
        linkEventsAt[kk] = Date.now();
      }
      r.events.forEach(function (ev) {
        var key = dayKey(ev.allDay ? ev.start + 60000 : ev.start);
        if (linkEvents[key]) linkEvents[key].push(ev);
      });
      saveLinkCache();
      if (done) done();
    });
  }

  // ── The same calendar, read from the phone instead ───────
  // Inside the app there is a far better source than any one provider's
  // API: whatever accounts iOS already has. Outlook, Google and iCloud all
  // arrive together, behind one permission, with nothing to register and no
  // token to refresh. See CalendarBridge.swift.
  //
  // It fills the same cache the Graph reader fills, so everything
  // downstream — the day grid, the week agenda, the all-day strip — is
  // unaware of where the day came from.
  var CAL_PERM_KEY = "dia_todo_calperm_v1";
  function calBridge() {
    return (window.Capacitor && window.Capacitor.Plugins &&
            window.Capacitor.Plugins.CalendarBridge) || null;
  }

  // Which calendars are allowed on screen. Everyone has more calendars
  // than they want to look at — a work account added twice, birthdays,
  // a shared family one, holidays in three countries — and an app that
  // shows all of them shows noise. Every calendar app offers this list;
  // not having it was how three copies of one meeting reached the screen.
  //
  // Stored as the ones switched OFF, so a calendar added later is visible
  // by default rather than silently missing.
  var CAL_OFF_KEY = "dia_todo_caloff_v1";
  function calendarsOff() {
    try {
      var v = JSON.parse(localStorage.getItem(CAL_OFF_KEY) || "[]");
      return v.slice ? v : [];
    } catch (e) { return []; }
  }
  function setCalendarsOff(list) {
    try { localStorage.setItem(CAL_OFF_KEY, JSON.stringify(list)); } catch (e) {}
  }
  // One calendar is its name and its account together. "Calendar" is the
  // name of a calendar in iCloud, Exchange and Hotmail alike, and hiding
  // one must not hide the others. Entries saved before this carry the name
  // only and still hide every calendar of that name, until one of them is
  // ticked or unticked, when they are spelled out one by one.
  function calKey(name, account) { return String(name || "") + "\u0001" + String(account || ""); }
  function calendarAllowed(name, account) {
    if (!name) return true;
    var off = calendarsOff();
    return off.indexOf(name) === -1 && off.indexOf(calKey(name, account)) === -1;
  }

