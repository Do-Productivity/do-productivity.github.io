#!/usr/bin/env node
/* Checks the days a repeating scheduled task falls on (1.6: every 2 weeks,
 * every 3 or 6 months, and an end), lifted straight out of index.html:
 *
 *     node test-repeat-rules.js
 *
 * "now" is Thursday 10 December 2026, 10:30 local.
 */
var fs = require("fs");
var path = require("path");
var src = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
function slice(a, b, what) {
  var i = src.indexOf(a), j = src.indexOf(b, i);
  if (i < 0 || j < 0) { console.error("Could not find " + what + " in index.html — markers moved?"); process.exit(2); }
  return src.slice(i, j);
}
var NOW = new Date(2026, 11, 10, 10, 30).getTime();
var RealDate = Date;
Date.now = function () { return NOW; };
var T = function (y, m, d, h, mi) { return new RealDate(y, m, d, h || 0, mi || 0).getTime(); };
var store = [];
var box = new Function("store",
  "var LANG_LOCALE = null; function l10nNames(a) { return a; } function l10nClock() { return null; }\n" +
  "var MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];\n" +
  "function liveScheduled() { return store; }\n" +
  slice("// ── Repeating scheduled tasks (1.5)", "var WEEKDAY_SHORT", "the repeating rules") +
  "\nreturn { cleanEvery: cleanEvery, repOccurrences: repOccurrences, repUntilForCount: repUntilForCount," +
  " repDaysLeft: repDaysLeft, repEnded: repEnded, repDueBetween: repDueBetween, newRepeating: newRepeating, normalizeRepeating: normalizeRepeating, isOnce: isOnce, repRows: repRows, repTick: typeof repTick === 'function' ? repTick : null };"
)(store);

var fails = 0, n = 0;
function eq(name, got, want) {
  n++;
  var g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) console.log("PASS  " + name);
  else { fails++; console.log("FAIL  " + name + "\n      got  " + g + "\n      want " + w); }
}
function days(w, k) { return box.repOccurrences(w, NOW, NOW + 900 * 864e5, k).map(function (o) { return o.key; }); }
function rep(every, extra) {
  var w = { kind: "rep", every: box.cleanEvery(every), times: ["09:00"], miss: "keep", since: T(2026, 11, 10), log: {} };
  for (var k in (extra || {})) w[k] = extra[k];
  return w;
}

eq("every 2 weeks on Monday, from the week of 14 Dec",
  days(rep({ unit: "week", n: 2, days: [1], wk0: "2026-12-14" }), 4),
  ["2026-12-14 09:00", "2026-12-28 09:00", "2027-01-11 09:00", "2027-01-25 09:00"]);
eq("every 2 weeks: a wk0 that is not a Monday is moved to its Monday",
  box.cleanEvery({ unit: "week", n: 2, days: [4], wk0: "2026-12-17" }).wk0, "2026-12-14");
eq("every 2 weeks on Thursday from this week: tonight, then 24 Dec",
  days(rep({ unit: "week", n: 2, days: [4], wk0: "2026-12-07" }, { times: ["21:00"] }), 3),
  ["2026-12-10 21:00", "2026-12-24 21:00", "2027-01-07 21:00"]);
eq("every 2 weeks across a summer-time change keeps its rhythm",
  days(rep({ unit: "week", n: 2, days: [0], wk0: "2027-03-22" }, { since: T(2027, 2, 1) }), 3).map(function (k) { return k.slice(0, 10); }),
  ["2027-03-14", "2027-03-28", "2027-04-11"]);
eq("every 3 months on the 1st from January",
  days(rep({ unit: "month", n: 3, day: 1, month: 0 }), 5).map(function (k) { return k.slice(0, 10); }),
  ["2027-01-01", "2027-04-01", "2027-07-01", "2027-10-01", "2028-01-01"]);
eq("every 3 months on the last day from November: 31 Jan? no, Nov, Feb, May, Aug",
  days(rep({ unit: "month", n: 3, day: -1, month: 10 }), 4).map(function (k) { return k.slice(0, 10); }),
  ["2027-02-28", "2027-05-31", "2027-08-31", "2027-11-30"]);
eq("every 6 months on the 31st from August: 31 Aug, 28 Feb",
  days(rep({ unit: "month", n: 6, day: 31, month: 7 }), 3).map(function (k) { return k.slice(0, 10); }),
  ["2027-02-28", "2027-08-31", "2028-02-29"]);
// 1.9: Custom repeat allows any step from 2 to 24 months; 4 is a part of twelve, so no start year
eq("1.9: every 4 months is kept (Custom)",
  box.cleanEvery({ unit: "month", n: 4, day: 5, month: 1 }), { unit: "month", day: 5, n: 4, month: 1 });
eq("a step over 24 months is dropped: plain every month",
  box.cleanEvery({ unit: "month", n: 30, day: 5, month: 1 }), { unit: "month", day: 5 });
eq("every month stays as it was in 1.5 (no month, no n)",
  box.cleanEvery({ unit: "month", day: 5 }), { unit: "month", day: 5 });

// ends
var abx = rep({ unit: "day" }, { until: "2026-12-16", miss: "skip", times: ["21:00"] });
eq("ends on a date: the last one is that day", days(abx, 20).slice(-1), ["2026-12-16 21:00"]);
eq("ends on a date: 7 left counting today", box.repDaysLeft(abx, NOW), 7);
eq("after 12 times, monthly on the 5th from 1 Dec: last 5 Nov 2027",
  box.repUntilForCount(box.cleanEvery({ unit: "month", day: 5 }), T(2026, 11, 1), 12), "2027-11-05");
eq("after 4 times, every 3 months from February: last 1 Nov 2027",
  box.repUntilForCount(box.cleanEvery({ unit: "month", n: 3, day: 1, month: 1 }), T(2026, 11, 10), 4), "2027-11-01");
eq("after 3 times, every 2 weeks on Monday from 14 Dec: last 11 Jan",
  box.repUntilForCount(box.cleanEvery({ unit: "week", n: 2, days: [1], wk0: "2026-12-14" }), T(2026, 11, 10), 3), "2027-01-11");
var nw = box.newRepeating("Loan", { unit: "month", day: 5 }, ["10:00"], "keep", { count: 12 });
eq("a new one after 12 times keeps the count and its last day", [nw.count, nw.until], [12, "2027-12-05"]);
var never = box.newRepeating("Rent", { unit: "month", day: 1 }, ["10:00"], "keep", null);
eq("a new one that never ends has no end", [never.until, never.count], [undefined, undefined]);

// over or not
var physio = rep({ unit: "day" }, { since: T(2026, 10, 2), until: "2026-12-01", miss: "skip", times: ["08:00"] });
eq("ended, let go when missed: over", box.repEnded(physio, NOW), true);
var owed = rep({ unit: "month", day: 1 }, { since: T(2026, 9, 1), until: "2026-12-01", miss: "keep", times: ["10:00"] });
eq("ended but a payment is still owed: not over yet", box.repEnded(owed, NOW), false);
owed.paid = T(2026, 11, 1, 10);
eq("the last one paid: over", box.repEnded(owed, NOW), true);
eq("still running: not over", box.repEnded(abx, NOW), false);

// a sync from a phone still on 1.5 may carry no end: none is invented
var o = {}; box.normalizeRepeating({ every: { unit: "day" }, times: ["09:00"], miss: "skip", since: 1, log: {} }, o);
eq("no end in, no end out", [o.until, o.count], [undefined, undefined]);
var o2 = {}; box.normalizeRepeating({ every: { unit: "day" }, times: ["09:00"], miss: "skip", since: 1, log: {}, until: "16 Dec", count: 3 }, o2);
eq("a broken end is dropped, and the count with it", [o2.until, o2.count], [undefined, undefined]);

// the reminders are told nothing after the end
store.push(abx); abx.id = "a"; abx.name = "abx";
eq("reminders for the antibiotics in the next month: 7", box.repDueBetween(NOW, NOW + 30 * 864e5).length, 7);

// 1.8: once, on one day, even two years ahead, and never again
var once = box.newRepeating("Renew my passport", { unit: "year", month: 2, day: 3 }, ["09:00"], "keep", { once: "2028-03-03" });
eq("once: is one time", box.isOnce(once), true);
eq("once: falls only on 3 Mar 2028, not on 3 Mar 2027", box.repOccurrences(once, NOW, NOW + 1200 * 864e5).map(function (o) { return o.key; }), ["2028-03-03 09:00"]);
eq("once: stored as every year, from that day, after 1 time", [once.every.unit, once.until, once.count, new RealDate(once.since).getDate()], ["year", "2028-03-03", 1, 3]);
var soon = box.newRepeating("Collect the parcel", { unit: "year", month: 11, day: 12 }, ["18:00"], "keep", { once: "2026-12-12" });
eq("once: coming up before its day", box.repRows(soon, NOW).map(function (r) { return r.state + " " + r.key; }), ["soon 2026-12-12 18:00"]);
soon.log["2026-12-12 18:00"] = { at: NOW, mt: NOW }; soon.paid = T(2026, 11, 12, 18);
eq("once: ticked early, it stays in sight, ticked", box.repRows(soon, NOW).map(function (r) { return !!r.done + " " + r.key; }), ["true 2026-12-12 18:00"]);
eq("once: not finished before its day", box.repEnded(soon, NOW), false);
eq("once: finished the day after", box.repEnded(soon, T(2026, 11, 13, 9)), true);

console.log("\n" + (n - fails) + " of " + n + " pass");
process.exit(fails ? 1 : 0);
