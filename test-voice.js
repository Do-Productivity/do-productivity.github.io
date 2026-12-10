#!/usr/bin/env node
/* Checks what Do. makes of a task that was said aloud (1.3):
 *
 *     node test-voice.js
 *
 * The iPhone turns the sound into words; `voiceRead` works out the task and
 * which list it is for, and the date reader then finds the day and time, as
 * it does for typed words. Both are lifted straight out of index.html, so
 * the thing under test is the thing that ships. "now" is pinned to Thursday
 * 5 November 2026, 10:00 local.
 *
 * The cases that matter most are the ones where a list's name appears in
 * the task and is NOT the list ("email the business plan to Sam"): taking
 * words out of somebody's task is worse than asking them to pick the list.
 * All names are invented.
 */
var fs = require("fs"), path = require("path");
var src = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
function slice(a, b) { var i = src.indexOf(a), j = src.indexOf(b); if (i < 0 || j < 0 || j < i) { console.error("markers moved: " + a); process.exit(2); } return src.slice(i, j); }
// 1.5: the app's words can be in another language; these tests read the English, so the
// language helpers the copied code calls are stood in for by ones that leave English as it is.
var box = new Function(
  "var LANG_LOCALE = null; function l10nNames(a) { return a; } function l10nClock() { return null; }\n" +
  slice("// ── Repeating tasks", "function normalizeTasks(") +
  slice("// ── Natural-language due dates", "function ensureNotifyPermission()") +
  "\nreturn { voiceRead: voiceRead, parseNaturalDue: parseNaturalDue };")();
var NOW = new Date(2026, 10, 5, 10, 0, 0).getTime();      // Thursday 5 November 2026, 10:00
var LISTS = [{ id: "personal", title: "Personal" }, { id: "business", title: "Business" }, { id: "l1", title: "Groceries 🛒" }, { id: "l2", title: "Work projects" }, { id: "l3", title: "Work" }, { id: "l4", title: "Home & family" }];
var fails = 0, n = 0;
function fmt(ts) { var d = new Date(ts); return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate() + " " + d.getHours() + ":" + ("0" + d.getMinutes()).slice(-2); }
function t(said, text, list, due, from) {
  n++;
  var r = box.voiceRead(said, LISTS, from || "personal", NOW), d = box.parseNaturalDue(r.text, NOW);
  var gotText = d ? d.text : r.text, gotDue = d ? fmt(d.due) : "";
  var ok = gotText === text && r.listId === list && gotDue === (due || "");
  if (!ok) { fails++; console.log("FAIL  " + JSON.stringify(said) + "\n      got  " + JSON.stringify([gotText, r.listId, gotDue]) + "\n      want " + JSON.stringify([text, list, due || ""])); }
}
// the example the feature was asked for with
t("add meeting tomorrow with Sam at 5 pm in personal", "Meeting with Sam", "personal", "2026-11-6 17:00", "business");
t("Add meeting tomorrow with Sam at 5 PM in Business", "Meeting with Sam", "business", "2026-11-6 17:00");
t("Add meeting with Sam tomorrow at 5:00 PM in business.", "Meeting with Sam", "business", "2026-11-6 17:00");
// the list, said in the ways people say it
t("add milk to groceries", "Milk", "l1");
t("Add milk to the groceries list", "Milk", "l1");
t("add milk to my groceries list", "Milk", "l1");
t("buy milk in groceries", "Buy milk", "l1");
t("call the bank tomorrow in my business list", "Call the bank", "business", "2026-11-6 9:00");
t("call the bank on my business list", "Call the bank", "business");
t("Call the bank business list", "Call the bank", "business");
t("add review the plan in work projects", "Review the plan", "l2");
t("add review the plan in work", "Review the plan", "l3");
t("add a task to book flights in home and family", "Book flights", "l4");
t("add meeting in personal tomorrow at 5 pm", "Meeting", "personal", "2026-11-6 17:00", "business");
t("add dentist under personal friday 3 pm", "Dentist", "personal", "2026-11-6 15:00", "business");
// no list named: the one whose microphone was tapped
t("call mum", "Call mum", "personal");
t("Call mum tomorrow at 6 pm", "Call mum", "business", "2026-11-6 18:00", "business");
t("remind me to call mum tomorrow at 6 pm", "Call mum", "personal", "2026-11-6 18:00");
t("add a task call mum", "Call mum", "personal");
t("new task: call mum", "Call mum", "personal");
t("please add a reminder to water the plants", "Water the plants", "personal");
t("add to do pay rent", "Pay rent", "personal");
// a list's name inside the task is the task, not the list
t("email the business plan to Sam", "Email the business plan to Sam", "personal");
t("send the report to business partners", "Send the report to business partners", "personal");
t("work on the personal statement", "Work on the personal statement", "business", "", "business");
t("buy flowers for work", "Buy flowers for work", "personal");
t("drive to work", "Drive to work", "personal");
t("take the kids to the work party", "Take the kids to the work party", "personal");
t("personal trainer at 6 pm", "Personal trainer", "business", "2026-11-5 18:00", "business");
t("check in personal belongings at the desk", "Check in personal belongings at the desk", "business", "", "business");
// words that look like the asking but are the task
t("make dinner reservation", "Make dinner reservation", "personal", "2026-11-5 19:00");   // the reader takes "dinner" as a time, as it does when typed
t("put the bins out", "Put the bins out", "personal");
t("new shoes for Sam", "New shoes for Sam", "personal");
t("create invoice for Lina", "Create invoice for Lina", "personal");
// nothing left to do: keep what was said
t("add", "Add", "personal");
t("in personal", "In personal", "business", "", "business");
t("personal list", "Personal list", "business", "", "business");
t("", "", "personal");
console.log(fails ? "test-voice: " + fails + " of " + n + " FAILED" : "test-voice: all " + n + " passed");
process.exit(fails ? 1 : 0);
