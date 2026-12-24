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
    }).reduce(function (acc, l) {
      // 1.9 (Ahmed's Family list, 23 Dec 2026): one record per list. Two
      // records with the same id once got into a synced copy; a rename or a
      // delete changed both here, but the merge matched only one of them to
      // the copy in the cloud and took the other back, alive and under its
      // old name, so a deleted list kept coming back. The newest record
      // wins; on a tie, the deleted one.
      var at = acc.idx[l.id];
      if (at === undefined) { acc.idx[l.id] = acc.out.length; acc.out.push(l); return acc; }
      var had = acc.out[at], a = had.mt || 0, b = l.mt || 0;
      if (b > a || (b === a && l.deleted && !had.deleted)) acc.out[at] = l;
      return acc;
    }, { idx: {}, out: [] }).out;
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

