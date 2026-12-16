  // The two originals keep their own storage keys — migrating them to the
  // generic scheme would rewrite data that already syncs, for no gain.
  // ── Names you gave the lists ─────────────────────────────
  // Every list can be renamed, the built-in ones too: Personal can become
  // Home. Your own lists keep their name in their own definition; the
  // built-in ones keep theirs here, per list, newest wins, and it syncs.
  // An empty name puts the original back.
  var NAMES_KEY = "dia_todo_names_v1";
  var BUILTIN_NAMES = {
    personal: ["Personal", "Life & Home"],
    business: ["Business", "Work & Projects"],
    notes: ["Notes", "Context & detail"],
    private: ["Private", "Hidden notes & codes"],   // 1.8: says what it is for (Ahmed, 16 Dec)
    runs: ["Scheduled tasks", "Repeating tasks"],
    cal: ["Calendar", "When it all lands"]
  };
  function loadNames() {
    try {
      var v = JSON.parse(localStorage.getItem(NAMES_KEY) || "{}");
      return (v && typeof v === "object" && !v.slice) ? v : {};
    } catch (e) { return {}; }
  }
  function saveNames(v) { try { localStorage.setItem(NAMES_KEY, JSON.stringify(v)); } catch (e) {} }
  // The Calendar keeps its name (1.4): it is the app's own view of the day,
  // not a list somebody made. A name given to it before 1.4 is set aside.
  var FIXED_NAMES = { cal: true };
  function builtinName(id) {
    var d = BUILTIN_NAMES[id], e = FIXED_NAMES[id] ? null : loadNames()[id];
    if (!d) return null;
    return (e && typeof e.t === "string" && e.t.trim())
      ? { title: e.t.trim().slice(0, 24), sub: (typeof e.s === "string" && e.s.trim()) ? e.s.trim().slice(0, 28) : d[1], renamed: true }
      : { title: T(d[0]), sub: T(d[1]), renamed: false };   // in the app's language until someone renames it (1.5)
  }
  // Per list, the newer edit wins: the same rule as a list's colour.
  function mergeNames(mine, theirs) {
    var out = {};
    Object.keys(BUILTIN_NAMES).forEach(function (id) {
      var a = mine[id], b = theirs && theirs[id];
      var okB = b && typeof b === "object" && typeof b.mt === "number";
      var okA = a && typeof a === "object" && typeof a.mt === "number";
      var win = okA && okB ? (b.mt > a.mt ? b : a) : (okA ? a : okB ? b : null);
      if (win) out[id] = { t: String(win.t || "").slice(0, 24), s: String(win.s || "").slice(0, 28), mt: win.mt };
    });
    return out;
  }

  var PANELS = [
    { id: "personal", title: "Personal", subtitle: "Life & Home", storageKey: "dia_todo_personal_v1", tint: "red" },
    { id: "business", title: "Business", subtitle: "Work & Projects", storageKey: "dia_todo_business_v1", tint: "blue" }
  ];

