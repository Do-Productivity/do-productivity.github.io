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

