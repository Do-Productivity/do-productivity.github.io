  // ── Helpers ──────────────────────────────────────────────

  function formatDateTime(ts) {
    var d = new Date(ts);
    // in another language the device writes it the way that language does (1.5)
    if (LANG_LOCALE) return d.toLocaleString(LANG_LOCALE, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    var hours = d.getHours();
    var ampm = hours >= 12 ? "PM" : "AM";
    hours = hours % 12;
    if (hours === 0) hours = 12;
    var minutes = String(d.getMinutes()).padStart(2, "0");
    return MONTHS[d.getMonth()] + " " + d.getDate() + " at " + hours + ":" + minutes + " " + ampm;
  }

  // Narrow column, so the window reads as "8 Nov 09:00" rather than the
  // longer form the task rows use.
  function shortWhen(ts) {
    var d = new Date(ts);
    return d.getDate() + " " + MONTHS[d.getMonth()] + " " +
      String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }

  function formatCompletedAt(ts) {
    return "Completed " + formatDateTime(ts);
  }

  // Local "YYYY-MM-DDTHH:MM" for <input type="datetime-local">
  function toLocalInputValue(ts) {
    var d = new Date(ts);
    return d.getFullYear() + "-" +
      String(d.getMonth() + 1).padStart(2, "0") + "-" +
      String(d.getDate()).padStart(2, "0") + "T" +
      String(d.getHours()).padStart(2, "0") + ":" +
      String(d.getMinutes()).padStart(2, "0");
  }

  function isSameDay(a, b) {
    var da = new Date(a), db = new Date(b);
    return da.getFullYear() === db.getFullYear() &&
      da.getMonth() === db.getMonth() &&
      da.getDate() === db.getDate();
  }

  // The typed-date hint is shown once per device, until a date is actually
  // read from someone's text — at which point they plainly know about it.
  var NL_TIP_KEY = "dia_todo_nldue_tip";
  function nlTipDone() {
    try { return localStorage.getItem(NL_TIP_KEY) === "1"; } catch (e) { return true; }
  }
  function markNlTipDone() {
    if (nlTipDone()) return;
    try { localStorage.setItem(NL_TIP_KEY, "1"); } catch (e) {}
    // Every list has its own copy of the hint, and only one of them was
    // clicked, so the rest are retired with a class rather than a redraw.
    document.body.classList.add("nl-tip-done");
  }

