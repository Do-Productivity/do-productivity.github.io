
  // ── Notifications inside the app (1.4) ───────────────────
  // What happened in shared lists while you were not looking: you joined a
  // list or were taken out of one, a task was given to you, new tasks
  // arrived. Kept on this device only, newest first, sixty at most, and
  // sent nowhere. Requests to join one of your lists are not stored here:
  // they are read live from the lists' own records (teamShares), so your
  // other devices show them too and an answered one goes away everywhere.
  var INBOX_KEY = "dia_todo_inbox_v1", INBOX_MAX = 60;
  var inboxListeners = [];
  var openInbox = function () {};      // set by the sheet (26h)
  function inboxRead() {
    try {
      var a = JSON.parse(localStorage.getItem(INBOX_KEY) || "[]");
      return Array.isArray(a) ? a.filter(function (e) { return e && typeof e.id === "string" && typeof e.text === "string"; }) : [];
    } catch (e) { return []; }
  }
  function inboxWrite(a) {
    try { localStorage.setItem(INBOX_KEY, JSON.stringify(a.slice(0, INBOX_MAX))); } catch (e) {}
    inboxListeners.forEach(function (f) { try { f(); } catch (e) {} });
  }
  // ev: { kind, text, list } and, to fold repeats into one line, { key, n, make(n) }
  function inboxAdd(ev) {
    var all = inboxRead(), now = Date.now(), id = ev.key || ("e" + now.toString(36) + Math.random().toString(36).slice(2, 6));
    var had = ev.key ? all.filter(function (x) { return x.id === id && !x.seen; })[0] : null;
    var n = (had && had.n ? had.n : 0) + (ev.n || 0);
    var e = { id: id, kind: ev.kind, text: String(ev.make ? ev.make(n) : ev.text).slice(0, 200), list: ev.list || "", at: Math.min(now, +ev.at || now), seen: false };
    if (ev.n) e.n = n;
    all = all.filter(function (x) { return x.id !== id; });
    all.unshift(e);
    inboxWrite(all);
  }
  function inboxUnseen() { return inboxRead().filter(function (e) { return !e.seen; }).length; }
  function inboxSeenAll() {
    var all = inboxRead();
    if (!all.some(function (e) { return !e.seen; })) return;
    all.forEach(function (e) { e.seen = true; });
    inboxWrite(all);
  }
  function inboxClear() { inboxWrite([]); }
  function inboxRemove(id) { inboxWrite(inboxRead().filter(function (e) { return e.id !== id; })); }
  function inboxOnChange(f) { inboxListeners.push(f); }
  // people waiting for this person to let them into one of their lists
  function inboxAsks() {
    var out = [];
    teamShares().forEach(function (s) {
      if (s.role !== "owner" || s.over || !Array.isArray(s.asks)) return;
      s.asks.forEach(function (a) { out.push({ share: s, ask: a }); });
    });
    return out.sort(function (a, b) { return (b.ask.at || 0) - (a.ask.at || 0); });
  }
  // the number on the badge: what is new, and who is waiting
  function inboxBadge() { return inboxUnseen() + inboxAsks().length; }
