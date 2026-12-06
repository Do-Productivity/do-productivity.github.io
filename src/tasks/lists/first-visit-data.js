  // ── Seed data (loaded once, only if a list has never been saved) ──
  // This is what a stranger sees on their very first visit, so it has to be
  // a demonstration of the app and nothing else. It previously held real
  // tasks, which meant every visitor read them.

  var SEED_DONE_AT = Date.now() - 36e5;   // an hour ago, so the drawer isn't empty
  var SEED = {
    dia_todo_personal_v1: [
      { text: "Tap the circle to tick something off", done: false },
      { text: "Swipe the cards above to change list", done: false },
      { text: "Give something a date and it rings in your calendar", done: false },
      { text: "Finished tasks drop into Completed", done: true, completedAt: SEED_DONE_AT }
    ],
    dia_todo_business_v1: [
      { text: "Use All Lists to make a list of your own", done: false },
      { text: "Notes always hang off a task — pick one first", done: false },
      { text: "Everything works offline and syncs when you reconnect", done: true, completedAt: SEED_DONE_AT }
    ]
  };

  // No list ever saved on this device: a first visit. The guide reads this.
  // The starter tasks above are no longer written (1.1): somebody new
  // starts with empty lists and builds their own, and the first-run guide
  // does the teaching the starter tasks used to. SEED stays as the record
  // of what was shown before, and FIRST_VISIT still reads its keys.
  var FIRST_VISIT = Object.keys(SEED).every(function (key) { return localStorage.getItem(key) === null; });
  // Someone arriving by a shared copy came for that list. The tour waits for
  // their next visit rather than standing in front of it.
  var COPY_AT_LAUNCH = /^#copy=/.test(location.hash || "");

