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

  // ── List registry ────────────────────────────────────────
  // Lists the user adds live here; their tasks go in dia_todo_list_<id>_v1.
  // Definitions carry id/mt/deleted so the ordinary merge handles them, which
  // is what lets a list created on the phone appear on the Mac.
  var CUSTOM_KEY = "dia_todo_customlists_v1";

  var TINTS = {
    red:    { a: "#d4694f", b: "#ab3a26", solid: "#c8553d" },
    blue:   { a: "#4d82a8", b: "#2b5472", solid: "#3d6b8c" },
    green:  { a: "#5fa675", b: "#376d46", solid: "#4a8a5c" },
    amber:  { a: "#d59a3f", b: "#935f10", solid: "#b3701f" },
    violet: { a: "#8f74b5", b: "#584080", solid: "#735a99" },
    teal:   { a: "#4fa3a0", b: "#246b69", solid: "#358a87" }
  };
  // More colours (1.4). They are kept as the colour itself, not a name, so
  // a phone still on 1.3 shows them too (it already understands a mixed
  // colour) instead of falling back to amber.
  var MORE_TINTS = ["#b8577a", "#8e4a7e", "#4b5ea8", "#3f8fc4", "#2e4a6b", "#2f6b45",
                    "#7d8a3a", "#b08d57", "#a0522d", "#e0773a", "#5d6b7a", "#3f3b38"];
  // every colour on offer, as [value, how to paint it]
  function tintChoices() {
    return Object.keys(TINTS).map(function (n) { return [n, TINTS[n].solid]; })
      .concat(MORE_TINTS.map(function (h) { return [h, h]; }));
  }

  // A list's colour is either one of the presets above or a hex the person
  // mixed themselves. Both end up as the same {a, b, solid} shape, so every
  // place that paints a card or a panel stays unaware of which it got.
  function tint(v) {
    if (typeof v === "string" && v.charAt(0) === "#" && (v.length === 7 || v.length === 4)) {
      var hex = v.length === 4
        ? "#" + v[1] + v[1] + v[2] + v[2] + v[3] + v[3]
        : v;
      return { a: shade(hex, 0.16), b: shade(hex, -0.28), solid: hex };
    }
    return TINTS[v] || TINTS.amber;
  }

  // amt > 0 lifts the colour towards white, < 0 sinks it towards black —
  // enough to make the same gradient the presets have.
  function shade(hex, amt) {
    var n = parseInt(hex.slice(1), 16);
    var c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(function (v) {
      var out = amt > 0 ? v + (255 - v) * amt : v * (1 + amt);
      return Math.max(0, Math.min(255, Math.round(out)));
    });
    return "#" + c.map(function (v) {
      return (v + 0x100).toString(16).slice(1);
    }).join("");
  }

  // ── Colour overrides ─────────────────────────────────────
  // Recolouring any list — including the two originals and Notes, which have
  // no entry in the registry — lands here. Each id keeps its own mt so two
  // devices recolouring two different lists both win, the same way tasks do.
  var TINT_KEY = "dia_todo_tints_v1";

  function loadTintMap() {
    try {
      var m = JSON.parse(localStorage.getItem(TINT_KEY));
      return (m && typeof m === "object" && !Array.isArray(m)) ? m : {};
    } catch (e) { return {}; }
  }

  function saveTintMap(m) {
    localStorage.setItem(TINT_KEY, JSON.stringify(m));
    scheduleSyncPush();
  }

  function tintFor(id, fallback) {
    var e = loadTintMap()[id];
    return (e && e.v) ? e.v : fallback;
  }

  function setTintFor(id, value) {
    var m = loadTintMap();
    if (value === null) m[id] = { mt: Date.now() };     // tombstone: back to default
    else m[id] = { v: value, mt: Date.now() };
    saveTintMap(m);
  }

  // per-key last write wins
  function mergeTintMaps(local, remote) {
    var out = {}, keys = {};
    Object.keys(local || {}).forEach(function (k) { keys[k] = true; });
    Object.keys(remote || {}).forEach(function (k) { keys[k] = true; });
    Object.keys(keys).forEach(function (k) {
      var a = (local || {})[k], b = (remote || {})[k];
      if (!a) { out[k] = b; return; }
      if (!b) { out[k] = a; return; }
      out[k] = ((b.mt || 0) > (a.mt || 0)) ? b : a;
    });
    return out;
  }

  // a pale version of the tint for hover fills and count badges
  function softTint(hex) {
    var n = parseInt(hex.slice(1), 16);
    var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return "rgb(" + Math.round(r + (255 - r) * 0.68) + "," +
                    Math.round(g + (255 - g) * 0.68) + "," +
                    Math.round(b + (255 - b) * 0.68) + ")";
  }

  function listKey(id) { return "dia_todo_list_" + id + "_v1"; }

  function keyForListId(id) {
    if (id === "personal") return "dia_todo_personal_v1";
    if (id === "business") return "dia_todo_business_v1";
    return listKey(id);
  }

  function normalizeLists(parsed) {
    if (!Array.isArray(parsed)) return [];
    var purgeBefore = Date.now() - 30 * 24 * 3600 * 1000;
    return parsed.filter(function (l) {
      return l && typeof l.id === "string" && typeof l.title === "string";
    }).map(function (l) {
      var out = { id: l.id, title: l.title, sub: typeof l.sub === "string" ? l.sub : "", tint: TINTS[l.tint] ? l.tint : "amber" };
      if (typeof l.mt === "number") out.mt = l.mt;
      if (l.deleted) {
        out.deleted = true;
        if (typeof l.deletedAt === "number") out.deletedAt = l.deletedAt;
      }
      return out;
    }).filter(function (l) {
      return !(l.deleted && l.deletedAt && l.deletedAt < purgeBefore);
    });
  }

  function loadCustomLists() {
    try { return normalizeLists(JSON.parse(localStorage.getItem(CUSTOM_KEY) || "[]")); }
    catch (e) { return []; }
  }

  function saveCustomLists(arr) {
    localStorage.setItem(CUSTOM_KEY, JSON.stringify(arr));
  }

  // every live task list, built-ins first then the user's own
  function taskLists() {
    var out = PANELS.slice().map(function (p) {
      var o = {};
      Object.keys(p).forEach(function (k) { o[k] = p[k]; });
      var nm = builtinName(o.id);
      if (nm) { o.title = nm.title; o.subtitle = nm.sub; }
      return o;
    });
    loadCustomLists().forEach(function (l) {
      if (l.deleted) return;
      out.push({ id: l.id, title: l.title, subtitle: l.sub,
                 storageKey: listKey(l.id), tint: l.tint, custom: true });
    });
    // `themed` says the person chose this colour, which is what tells a
    // panel to take its accents from --tint instead of its built-in class.
    // The map is read once here rather than per list: taskLists() is called
    // on every snapshot and merge, and this sits in that path.
    var chosen = loadTintMap();
    out.forEach(function (l) {
      var e = chosen[l.id];
      if (e && e.v) { l.tint = e.v; l.themed = true; }
    });
    return out;
  }

  var MONTHS = l10nNames(["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], "month");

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

