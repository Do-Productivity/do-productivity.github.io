// The words of a web push reminder (scripts/reminder-text.mjs).
// Run: node test-reminder-text.mjs   (the machine's own zone must not matter)
import { reminderBody, validZone } from "./scripts/reminder-text.mjs";

let pass = 0, fail = 0;
const eq = (name, got, want) => {
  if (got === want) { pass++; return; }
  fail++; console.log("FAIL  " + name + "\n  got:  " + JSON.stringify(got) + "\n  want: " + JSON.stringify(want));
};
const clean = (s) => s.replace(/ | /g, " ");   // newer ICU puts a narrow space before AM/PM

const DUE = Date.UTC(2026, 11, 1, 12, 0);   // 1 December 2026, 12:00 UTC
const plain = { text: "Call Sara", due: DUE };
const zoned = { text: "Call Sara", due: DUE, tz: "Africa/Cairo" };

// 1. the device said where it is: its own clock, no zone named
eq("Hong Kong device", clean(reminderBody(plain, "Asia/Hong_Kong")), "Call Sara\nDue Dec 1, 8:00 PM");
eq("New York device", clean(reminderBody(plain, "America/New_York")), "Call Sara\nDue Dec 1, 7:00 AM");
eq("Cairo device", clean(reminderBody(plain, "Africa/Cairo")), "Call Sara\nDue Dec 1, 2:00 PM");
eq("London device", clean(reminderBody(plain, "Europe/London")), "Call Sara\nDue Dec 1, 12:00 PM");
eq("the device's zone wins over the task's", clean(reminderBody(zoned, "Asia/Hong_Kong")), "Call Sara\nDue Dec 1, 8:00 PM");
eq("a day later on the far side of the date line", clean(reminderBody({ text: "x", due: Date.UTC(2026, 11, 1, 20, 0) }, "Asia/Hong_Kong")), "x\nDue Dec 2, 4:00 AM");
// summer time is the zone's business, not ours
eq("New York in July", clean(reminderBody({ text: "x", due: Date.UTC(2026, 6, 1, 12, 0) }, "America/New_York")), "x\nDue Jul 1, 8:00 AM");

// 2. an older subscription with no zone, a task typed with one: that zone, named
const named = clean(reminderBody(zoned, undefined));
eq("task zone is used and named", /^Call Sara\nDue Dec 1, 2:00 PM (GMT\+2|EET)$/.test(named), true);
eq("an unknown device zone falls through to the task's", clean(reminderBody(zoned, "Mars/Olympus")), named);

// 3. nothing known: no clock time at all, rather than one on the wrong clock
eq("no zone anywhere: the text only", reminderBody(plain, undefined), "Call Sara");
eq("empty zone string", reminderBody(plain, ""), "Call Sara");
eq("unknown zones on both sides", reminderBody({ text: "Call Sara", due: DUE, tz: "Mars/Olympus" }, "Nowhere/None"), "Call Sara");
eq("a zone that is not a string", reminderBody(plain, 120), "Call Sara");
eq("no due time", reminderBody({ text: "Call Sara" }, "Asia/Hong_Kong"), "Call Sara");
eq("no task", reminderBody(null, "Asia/Hong_Kong"), "");

eq("validZone knows a real one", validZone("Asia/Hong_Kong"), true);
eq("validZone refuses an invented one", validZone("Mars/Olympus"), false);
eq("validZone refuses nothing", validZone(""), false);

console.log(fail ? `test-reminder-text: ${fail} FAILED, ${pass} passed` : `test-reminder-text: all ${pass} passed`);
process.exit(fail ? 1 : 0);
