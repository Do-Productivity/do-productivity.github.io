  // ── Share a copy ─────────────────────────────────────────
  // A list or a note, handed to someone as words, as a page, or as a link
  // they open in Do. to keep a copy of their own. It is a copy: nothing
  // they do to it comes back. And it is made here: the words go to the
  // share sheet and the link carries the list inside itself, after the #,
  // which is the part of an address a browser never sends to a server. So
  // there is nothing on a server to leak, expire or take down.
  //
  // What a copy holds is the name, and for each task its words, whether it
  // is done, when it is due and on whose clock, how it repeats, and the
  // notes attached to it. Nothing about the person or the device.
  var STORE_URL = "https://apps.apple.com/app/apple-store/id6834582863?pt=117134584&ct=shared-copy&mt=8";
  var COPY_SCHEME = "doproductivity://copy#";
  var COPY_LINK_MAX = 6000;                       // longer than this and messengers cut it short
  var COPY_TASKS_MAX = 300, COPY_TEXT_MAX = 2000, COPY_NOTES_MAX = 20, COPY_NOTE_MAX = 4000;
  var COPY_NAME_MAX = 60, COPY_BYTES_MAX = 200000;
  var COPY_SIGN = "Shared from Do., the to-do list for iPhone: " + STORE_URL;

  function copyOfList(listId, withDone) {
    var l = taskLists().filter(function (x) { return x.id === listId; })[0];
    if (!l) return null;
    var notes = loadNotes().filter(function (n) { return !n.deleted && n.taskId && (withDone || !n.done); });
    var tasks = loadTasks(l.storageKey).filter(function (t) { return !t.deleted && (withDone || !t.done); });
    tasks = tasks.filter(function (t) { return !t.done; }).concat(tasks.filter(function (t) { return t.done; }));
    return {
      k: "list", name: l.title,
      tasks: tasks.map(function (t) {
        var o = { text: t.text };
        if (t.done) o.done = true;
        if (t.due) {
          o.due = t.due;
          if (t.tz && tzKnown(t.tz)) o.tz = t.tz;
          var r = normalizeRep(t.rep);
          if (r) o.rep = r;
          setTaskLength(o, lengthOf(t));     // how long it lasts (1.7)
        }
        var mine = notes.filter(function (n) { return n.taskId === t.id; }).map(function (n) { return n.text; });
        if (mine.length) o.notes = mine;
        return o;
      })
    };
  }
  function copyOfNote(noteId) {
    var n = loadNotes().filter(function (x) { return x.id === noteId && !x.deleted; })[0];
    return n ? { k: "note", text: n.text } : null;
  }
  // How many open and done, for the line under the heading.
  function copyCount(c) {
    if (c.k === "note") return "A note";
    var done = c.tasks.filter(function (t) { return t.done; }).length, n = c.tasks.length;
    return n + (n === 1 ? " task" : " tasks") + (done ? ", " + done + " done" : "");
  }

  // A time, for a reader who may be anywhere: on the clock the task was
  // typed for if it named one, else on this device's, and saying which.
  function copyWhen(ts, tz) {
    var zone = (tz && tzKnown(tz)) ? tz : deviceZone();
    var d = new Date(ts);
    var p = zone ? tzParts(ts, zone) : { y: d.getFullYear(), mo: d.getMonth(), d: d.getDate(), h: d.getHours(), mi: d.getMinutes() };
    var out = LANG_LOCALE ? l10nClockDay(p) : TZ_MONTHS[p.mo] + " " + p.d + (p.y !== new Date().getFullYear() ? ", " + p.y : "") +
      " at " + (p.h % 12 || 12) + ":" + ("0" + p.mi).slice(-2) + " " + (p.h >= 12 ? "PM" : "AM");
    if (!zone) return out;
    var label = tzLabel(zone);
    return out + " (" + label + (/^(UTC|GMT)/.test(label) || LANG_LOCALE ? "" : " time") + ")";
  }
  function copyDueLine(t) {
    return t.due ? "due " + copyWhen(t.due, t.tz) + (t.rep ? ", " + repLabel(t.rep) : "") : "";
  }

  // ── as words ──
  function copyText(c) {
    if (c.k === "note") return c.text + "\n\n" + COPY_SIGN;
    var lines = [c.name, ""];
    c.tasks.forEach(function (t) {
      var due = copyDueLine(t);
      lines.push((t.done ? "☑ " : "☐ ") + t.text.replace(/\s*\n\s*/g, " ") + (due ? " — " + due : ""));
      (t.notes || []).forEach(function (n) { lines.push("    – " + n.replace(/\s*\n\s*/g, " ")); });
    });
    if (!c.tasks.length) lines.push("(nothing on this list yet)");
    lines.push("", COPY_SIGN);
    return lines.join("\n");
  }

  // ── as a page ──
  // Built as elements and filled with textContent, so whatever a task says
  // is words on the page and never markup. The browser's own type does the
  // Arabic and the emoji; each line finds its own direction.
  var COPY_CSS =
    "#print-copy{font-family:-apple-system,'Helvetica Neue',Helvetica,Arial,sans-serif;color:#2b2620;font-size:12pt;line-height:1.45;background:#fff}" +
    "#print-copy .pc{max-width:520pt;margin:0 auto}" +
    "#print-copy .pc-mark{font-family:Georgia,'Times New Roman',serif;font-size:20pt;font-weight:700;letter-spacing:-.5px}" +
    "#print-copy .pc-dot{color:#c8553d}" +
    "#print-copy .pc-name{font-family:Georgia,'Times New Roman',serif;font-size:22pt;font-weight:700;margin:14pt 0 2pt;line-height:1.2;unicode-bidi:plaintext;overflow-wrap:anywhere}" +
    "#print-copy .pc-sub{font-size:9.5pt;color:#6b6259;margin-bottom:8pt;padding-bottom:10pt;border-bottom:1px solid #d9d2c2}" +
    "#print-copy .pc-task{display:flex;gap:9pt;padding:6pt 0;border-bottom:1px solid #ece6d8;break-inside:avoid;page-break-inside:avoid}" +
    "#print-copy .pc-box{flex:none;width:10pt;height:10pt;border:1.2pt solid #6b6259;border-radius:50%;margin-top:3.5pt}" +
    "#print-copy .pc-task.done .pc-box{background:#6b6259}" +
    "#print-copy .pc-task.done .pc-text{color:#6b6259;text-decoration:line-through}" +
    "#print-copy .pc-body{flex:1;min-width:0}" +
    "#print-copy .pc-text{unicode-bidi:plaintext;overflow-wrap:anywhere;white-space:pre-wrap}" +
    "#print-copy .pc-due{font-size:9.5pt;color:#6b6259;margin-top:1pt}" +
    "#print-copy .pc-notes{margin:3pt 0 0;padding:0 0 0 13pt;font-size:10pt;color:#4a433b}" +
    "#print-copy .pc-notes li{unicode-bidi:plaintext;overflow-wrap:anywhere;margin:1pt 0}" +
    "#print-copy .pc-note{font-size:13pt;white-space:pre-wrap;unicode-bidi:plaintext;overflow-wrap:anywhere;margin-top:14pt}" +
    "#print-copy .pc-foot{margin-top:18pt;font-size:8.5pt;color:#8a8177}";
  function copyPage(c) {
    var root = el("div", "pc");
    var mark = el("div", "pc-mark", "Do");
    mark.appendChild(el("span", "pc-dot", "."));
    root.appendChild(mark);
    var today = new Date();
    var dated = TZ_MONTHS[today.getMonth()] + " " + today.getDate() + ", " + today.getFullYear();
    if (c.k === "note") {
      root.appendChild(el("div", "pc-sub", "A note · " + dated));
      var body = el("div", "pc-note", c.text);
      body.setAttribute("dir", "auto");
      root.appendChild(body);
    } else {
      var name = el("h1", "pc-name", c.name);
      name.setAttribute("dir", "auto");
      root.appendChild(name);
      root.appendChild(el("div", "pc-sub", copyCount(c) + " · " + dated));
      c.tasks.forEach(function (t) {
        var row = el("div", "pc-task" + (t.done ? " done" : ""));
        row.appendChild(el("span", "pc-box"));
        var b = el("div", "pc-body");
        var text = el("div", "pc-text", t.text);
        text.setAttribute("dir", "auto");
        b.appendChild(text);
        var due = copyDueLine(t);
        if (due) b.appendChild(el("div", "pc-due", due.charAt(0).toUpperCase() + due.slice(1)));
        if (t.notes && t.notes.length) {
          var ul = el("ul", "pc-notes");
          t.notes.forEach(function (n) { var li = el("li", null, n); li.setAttribute("dir", "auto"); ul.appendChild(li); });
          b.appendChild(ul);
        }
        row.appendChild(b);
        root.appendChild(row);
      });
      if (!c.tasks.length) root.appendChild(el("div", "pc-due", "Nothing on this list yet."));
    }
    root.appendChild(el("div", "pc-foot", "Shared from Do., the to-do list for iPhone · apps.apple.com/app/id6834582863"));
    return root;
  }
  // The whole page as one string, for the phone to turn into a PDF.
  function copyDoc(c) {
    return "<!doctype html><html><head><meta charset=\"utf-8\">" +
      "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">" +
      "<style>html,body{margin:0;padding:0;background:#fff}" + COPY_CSS + "</style></head><body>" +
      "<div id=\"print-copy\">" + copyPage(c).outerHTML + "</div></body></html>";
  }
  function copyPdfWay() {
    if (NATIVE) {
      var sb = plug("ShareBridge");
      return (sb && typeof sb.sharePdf === "function") ? "native" : "";
    }
    return typeof window.print === "function" ? "print" : "";
  }
  function copyPrint(c) {
    var holder = document.getElementById("print-copy");
    if (!document.getElementById("print-copy-css")) {
      var st = document.createElement("style");
      st.id = "print-copy-css";
      st.textContent = COPY_CSS;
      document.head.appendChild(st);
    }
    holder.textContent = "";
    holder.appendChild(copyPage(c));
    document.documentElement.classList.add("print-copy");
    var tidy = function () {
      document.documentElement.classList.remove("print-copy");
      holder.textContent = "";
      window.removeEventListener("afterprint", tidy);
    };
    window.addEventListener("afterprint", tidy);
    try { window.print(); } catch (e) { tidy(); throw e; }
  }

  // ── as a link ──
  function copyB64(bytes) {
    var s = "";
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function copyUnB64(str) {
    var raw = atob(str.replace(/-/g, "+").replace(/_/g, "/"));
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  // Reads a stream to the end, giving up the moment it is larger than a
  // list could honestly be: a few bytes can be made to unpack into a great
  // many, and nobody is owed the memory to find out how many.
  function copyDrain(stream, max) {
    var reader = stream.getReader(), parts = [], size = 0;
    function step() {
      return reader.read().then(function (r) {
        if (r.done) {
          var out = new Uint8Array(size), at = 0;
          parts.forEach(function (p) { out.set(p, at); at += p.length; });
          return out;
        }
        size += r.value.length;
        if (size > max) { try { reader.cancel(); } catch (e) {} throw new Error("too big"); }
        parts.push(r.value);
        return step();
      });
    }
    return step();
  }
  function copyWire(c) {
    if (c.k === "note") return { v: 1, k: "n", x: c.text };
    return { v: 1, k: "l", n: c.name, t: c.tasks.map(function (t) {
      var o = { x: t.text };
      if (t.done) o.c = 1;
      if (t.due) o.d = t.due;
      if (t.tz) o.z = t.tz;
      if (t.rep) o.r = t.rep;
      // how long it lasts (1.7); a phone older than that leaves both off
      if (t.mins) o.m = t.mins;
      if (t.allDay) o.a = 1;
      if (t.notes && t.notes.length) o.n = t.notes;
      return o;
    }) };
  }
  // "z…" is squeezed, "j…" is not: an older phone can still write a link,
  // only a longer one.
  function copyPack(c) {
    var raw = new TextEncoder().encode(JSON.stringify(copyWire(c)));
    var plain = function () { return "j" + copyB64(raw); };
    if (typeof CompressionStream !== "function") return Promise.resolve(plain());
    try {
      var squeezed = new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate-raw"));
      return copyDrain(squeezed, COPY_BYTES_MAX).then(function (bytes) { return "z" + copyB64(bytes); }, plain);
    } catch (e) { return Promise.resolve(plain()); }
  }
  function copyUnpack(packed) {
    return Promise.resolve().then(function () {
      if (typeof packed !== "string" || !/^[zj][A-Za-z0-9_-]+$/.test(packed) || packed.length > 12000) throw new Error("shape");
      var bytes = copyUnB64(packed.slice(1));
      if (packed.charAt(0) === "j") {
        if (bytes.length > COPY_BYTES_MAX) throw new Error("too big");
        return bytes;
      }
      if (typeof DecompressionStream !== "function") { var e = new Error("old"); e.old = true; throw e; }
      return copyDrain(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")), COPY_BYTES_MAX);
    }).then(function (bytes) {
      return copyClean(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    });
  }
  // What arrives is somebody else's file. Only the fields a copy is made
  // of are read, each must be the kind of thing it claims to be, and
  // anything that is not is refused whole rather than repaired.
  function copyClean(w) {
    var bad = function () { throw new Error("shape"); };
    var obj = function (v) { return !!v && typeof v === "object" && !Array.isArray(v); };
    var words = function (v, max, oneLine) {
      if (typeof v !== "string") bad();
      v = v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u2028\u2029]/g, "").replace(/\r\n?/g, "\n");
      if (oneLine) v = v.replace(/\s*\n\s*/g, " ");
      v = v.trim();
      if (!v || v.length > max) bad();
      return v;
    };
    if (!obj(w) || w.v !== 1) bad();
    if (w.k === "n") return { k: "note", text: words(w.x, COPY_NOTE_MAX, false) };
    if (w.k !== "l" || !Array.isArray(w.t) || w.t.length > COPY_TASKS_MAX) bad();
    return {
      k: "list", name: words(w.n, COPY_NAME_MAX, true),
      tasks: w.t.map(function (t) {
        if (!obj(t)) bad();
        var o = { text: words(t.x, COPY_TEXT_MAX, true) };
        if (t.c !== undefined) { if (t.c !== 1) bad(); o.done = true; }
        if (t.d !== undefined) {
          if (typeof t.d !== "number" || !isFinite(t.d) || t.d < 946684800000 || t.d > 4102444800000) bad();   // 2000 to 2100
          o.due = Math.round(t.d);
        }
        if (t.z !== undefined) {
          if (typeof t.z !== "string" || t.z.length > 40 || !/^[A-Za-z0-9_+\-\/:]+$/.test(t.z)) bad();
          if (o.due && tzKnown(t.z)) o.tz = t.z;         // a zone this device has never heard of is left off
        }
        if (t.r !== undefined) {
          var r = normalizeRep(t.r);
          if (!r) bad();
          if (o.due) o.rep = r;
        }
        if (t.m !== undefined) {
          if (typeof t.m !== "number" || !isFinite(t.m) || t.m < 1 || t.m > LEN_MAX) bad();
          if (o.due) setTaskLength(o, { mins: t.m });
        }
        if (t.a !== undefined) {
          if (t.a !== 1) bad();
          if (o.due) setTaskLength(o, { allDay: true });
        }
        if (t.n !== undefined) {
          if (!Array.isArray(t.n) || t.n.length > COPY_NOTES_MAX) bad();
          if (t.n.length) o.notes = t.n.map(function (n) { return words(n, COPY_NOTE_MAX, false); });
        }
        return o;
      })
    };
  }

  // ── handing it over ──
  function copyHand(payload, said) {
    var clip = function () {
      var all = payload.text + (payload.url ? "\n" + payload.url : "");
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(all).then(function () { said("Copied. Paste it into a message."); },
          function () { said("This device would not share or copy it."); });
      }
      said("This device cannot share from here.");
      return Promise.resolve();
    };
    if (!navigator.share) return clip();
    return navigator.share(payload).then(function () { said(""); }, function (e) {
      if (e && e.name === "AbortError") { said(""); return null; }     // they closed the share sheet
      return clip();
    });
  }

  var shareNow = null;       // { kind, id, copy, link, linking }
  function shareSay(text) { var m = document.getElementById("share-msg"); if (m) m.textContent = text || ""; }
  function shareRefresh() {
    if (!shareNow) return;
    var withDone = document.getElementById("share-done").checked;
    var c = shareNow.kind === "note" ? copyOfNote(shareNow.id) : copyOfList(shareNow.id, withDone);
    shareNow.copy = c;
    shareNow.link = null;
    var what = document.getElementById("share-what");
    if (!c) { what.textContent = "This is no longer here."; return; }
    what.textContent = c.k === "note" ? "“" + (c.text.length > 80 ? c.text.slice(0, 80) + "…" : c.text) + "”"
                                       : "“" + c.name + "” · " + copyCount(c);
    shareSay("");
    // The link is made ahead of the tap: sharing has to start inside the
    // tap itself, and squeezing the list takes a moment.
    var job = copyPack(c).then(function (packed) {
      if (shareNow && shareNow.linking === job) shareNow.link = WEB_URL + "#copy=" + packed;
      return WEB_URL + "#copy=" + packed;
    });
    shareNow.linking = job;
  }
  function openShareSheet(what) {
    shareNow = { kind: what.kind, id: what.id, copy: null, link: null, linking: null };
    document.getElementById("share-done").checked = false;
    document.getElementById("share-done-row").style.display = what.kind === "note" ? "none" : "";
    document.getElementById("share-pdf-btn").style.display = copyPdfWay() ? "" : "none";
    teamPaintShareSheet(what);
    shareRefresh();
    document.getElementById("share-modal").classList.add("show");
  }
  function closeShareSheet() {
    document.getElementById("share-modal").classList.remove("show");
    shareNow = null;
  }
  function copyTitle(c) { return c.k === "note" ? "A note from Do." : c.name; }
  (function () {
    var sheet = document.getElementById("share-modal");
    if (!sheet) return;
    document.getElementById("share-x").addEventListener("click", closeShareSheet);
    document.getElementById("share-close").addEventListener("click", closeShareSheet);
    var downOutside = false;
    sheet.addEventListener("pointerdown", function (e) { downOutside = e.target === sheet; });
    sheet.addEventListener("click", function (e) { if (e.target === sheet && downOutside) closeShareSheet(); downOutside = false; });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && sheet.classList.contains("show")) closeShareSheet(); });
    document.getElementById("share-done").addEventListener("change", shareRefresh);

    document.getElementById("share-text-btn").addEventListener("click", function () {
      var c = shareNow && shareNow.copy;
      if (!c) return;
      copyHand({ title: copyTitle(c), text: copyText(c) }, shareSay);
    });
    document.getElementById("share-pdf-btn").addEventListener("click", function () {
      var c = shareNow && shareNow.copy, way = copyPdfWay();
      if (!c || !way) return;
      if (way === "print") {
        try { copyPrint(c); } catch (e) { shareSay("This browser could not open its print page."); }
        return;
      }
      shareSay("Making the page…");
      Promise.resolve(plug("ShareBridge").sharePdf({ html: copyDoc(c), name: copyTitle(c) })).then(function () { shareSay(""); },
        function () { shareSay("The PDF could not be made. Send it as text or a link."); });
    });
    document.getElementById("share-link-btn").addEventListener("click", function () {
      var c = shareNow && shareNow.copy;
      if (!c) return;
      var send = function (link) {
        if (link.length > COPY_LINK_MAX) {
          shareSay("This " + (c.k === "note" ? "note" : "list") + " is too long for a link. Send it as text or a PDF.");
          return null;
        }
        // The address goes inside the words, not beside them: "Copy" on the
        // share sheet keeps only the words, and a link left behind is no link.
        return copyHand({
          title: copyTitle(c),
          text: (c.k === "note" ? "A note, shared from Do. Open it to keep your own copy:"
                                : "“" + c.name + "”, shared from Do. Open it to keep your own copy:") + "\n" + link
        }, shareSay);
      };
      if (shareNow.link) { send(shareNow.link); return; }
      shareSay("Making the link…");
      Promise.resolve(shareNow.linking).then(send, function () { shareSay("The link could not be made. Send it as text or a PDF."); });
    });
  })();

  // ── a copy arriving ──
  // Never added without being shown first. Adding makes a new list (or a
  // new note) of this person's own: nothing they have is merged into,
  // renamed or replaced, and nothing about sync is touched.
  var copyHere = null;
  function copyFreeName(name) {
    var taken = {};
    taskLists().forEach(function (l) { taken[String(l.title || "").toLowerCase()] = true; });
    var fits = function (base, tail) { return base.slice(0, 24 - tail.length).trim() + tail; };
    // 1.9: the same rule as making a list by hand, Notes, Calendar and the rest included
    var free = function (n) { return typeof nameTakenBy === "function" ? !nameTakenBy(n, null) : !taken[n.toLowerCase()]; };
    var out = fits(name, "");
    if (free(out)) return out;
    for (var i = 1; i < 50; i++) {
      out = fits(name, i === 1 ? " (shared)" : " (shared " + i + ")");
      if (free(out)) return out;
    }
    return out;
  }
  function copyAdd(c) {
    if (!mayAdd(c.k === "note" ? "notes" : "+list")) return false;
    var now = Date.now(), salt = function () { return Math.random().toString(36).slice(2, 6); };
    if (c.k === "note") {
      var notes = loadNotes();
      notes.push({ text: c.text, id: "n" + now.toString(36) + salt(), created: now, mt: now });
      persistNotes(notes);
      refreshNotesUI();
      setMobileTab("notes");
      flashStatus("Added to your notes.");
      return true;
    }
    var name = copyFreeName(c.name);
    var id = createList(name, "Shared with you", "amber");
    if (!id) return false;
    var extra = [];
    var tasks = c.tasks.map(function (t, i) {
      var stamp = now + i;
      var task = { text: t.text, done: !!t.done, id: "n" + stamp.toString(36) + salt(), mt: stamp };
      if (t.done) task.completedAt = now;
      if (t.due) { task.due = t.due; if (t.tz) task.tz = t.tz; if (t.rep) task.rep = t.rep; setTaskLength(task, lengthOf(t)); }
      (t.notes || []).forEach(function (text, j) {
        var at = stamp + j;
        extra.push({ text: text, id: "n" + at.toString(36) + salt(), created: at, mt: at, taskId: task.id });
      });
      return task;
    });
    saveTasks(listKey(id), normalizeTasks(tasks));
    if (extra.length) persistNotes(loadNotes().concat(extra));
    panelReloaders.forEach(function (r) { r(); });
    refreshNotesUI();
    renderToday();
    scheduleSyncPush();
    flashStatus("“" + name + "” added to your lists.");
    return true;
  }
  function closeCopySheet() {
    document.getElementById("copy-modal").classList.remove("show");
    copyHere = null;
  }
  function showCopy(c, packed) {
    copyHere = { copy: c, packed: packed };
    var isNote = c.k === "note";
    document.getElementById("copy-head").textContent = isNote ? "A note was shared with you" : "A list was shared with you";
    var name = document.getElementById("copy-name");
    name.textContent = isNote ? "" : c.name + " ";
    if (!isNote) name.appendChild(el("small", null, "· " + copyCount(c)));
    name.style.display = isNote ? "none" : "";
    var rows = document.getElementById("copy-rows");
    rows.textContent = "";
    rows.style.display = "";
    var SHOW = 6;
    (isNote ? [{ text: c.text, note: true }] : c.tasks.slice(0, SHOW)).forEach(function (t) {
      var row = el("div", "copy-row" + (t.done ? " done" : ""));
      if (!t.note) row.appendChild(el("span", "copy-box"));
      var b = el("div", "copy-body");
      b.appendChild(el("div", "copy-text", t.text));
      if (t.due) {
        var zn = tzNote(t.due, t.tz);
        b.appendChild(el("div", "copy-due", "Due " + formatDateTime(t.due) + (zn ? " · " + zn : "") + (t.rep ? " ↻ " + repLabel(t.rep) : "")));
      }
      row.appendChild(b);
      rows.appendChild(row);
    });
    var more = document.getElementById("copy-more");
    var rest = isNote ? 0 : c.tasks.length - SHOW;
    more.textContent = isNote ? "" : (!c.tasks.length ? "This list is empty." : (rest > 0 ? "and " + rest + " more" : ""));
    var add = document.getElementById("copy-add-btn");
    add.style.display = "";
    add.textContent = isNote ? "Add to my notes" : "Add to my lists";
    // In a browser the list can live in the app instead: on an iPhone, hand
    // it across; and say where the app is, for someone who has not got it.
    var iPhone = /iPhone|iPad|iPod/.test(navigator.userAgent || "");
    document.getElementById("copy-app-btn").style.display = (!NATIVE && iPhone) ? "" : "none";
    document.getElementById("copy-store-btn").style.display = NATIVE ? "none" : "";
    document.getElementById("copy-hint").textContent = isNote
      ? "It is added as a new note of your own. Nothing you already have is changed."
      : "It is added as a new list of your own. Nothing you already have is changed.";
    document.getElementById("copy-not-btn").textContent = "Not now";
    document.getElementById("copy-modal").classList.add("show");
  }
  function showCopyProblem(old) {
    copyHere = null;
    document.getElementById("copy-head").textContent = "This copy could not be opened";
    var name = document.getElementById("copy-name");
    name.textContent = ""; name.style.display = "none";
    document.getElementById("copy-rows").textContent = "";
    document.getElementById("copy-rows").style.display = "none";
    document.getElementById("copy-more").textContent = old
      ? "This device is too old to open a shared link. Ask for it as text or a PDF."
      : "The link is incomplete or has been changed on the way. Ask for it again, or as text or a PDF.";
    ["copy-add-btn", "copy-app-btn", "copy-store-btn"].forEach(function (id) { document.getElementById(id).style.display = "none"; });
    document.getElementById("copy-hint").textContent = "Nothing was added.";
    document.getElementById("copy-not-btn").textContent = "Close";
    document.getElementById("copy-modal").classList.add("show");
  }
  function copyArrived(packed) {
    copyUnpack(packed).then(function (c) { showCopy(c, packed); },
      function (e) { showCopyProblem(!!(e && e.old)); });
  }
  function copyFromLocation() {
    var hash = location.hash || "";
    if (!/^#copy=/.test(hash)) return;
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
    copyArrived(hash.slice(6));
  }
  // The app is opened with doproductivity://copy#… (from the web page's
  // "Open in the Do. app"), or with the web address itself.
  function copyFromUrl(url) {
    url = String(url || "");
    var at = url.indexOf(COPY_SCHEME) === 0 ? COPY_SCHEME.length
           : (url.indexOf("#copy=") >= 0 ? url.indexOf("#copy=") + 6 : -1);
    if (at >= 0) copyArrived(url.slice(at));
  }
  (function () {
    var sheet = document.getElementById("copy-modal");
    if (!sheet) return;
    document.getElementById("copy-x").addEventListener("click", closeCopySheet);
    document.getElementById("copy-not-btn").addEventListener("click", closeCopySheet);
    var downOutside = false;
    sheet.addEventListener("pointerdown", function (e) { downOutside = e.target === sheet; });
    sheet.addEventListener("click", function (e) { if (e.target === sheet && downOutside) closeCopySheet(); downOutside = false; });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && sheet.classList.contains("show")) closeCopySheet(); });
    document.getElementById("copy-add-btn").addEventListener("click", function () {
      var c = copyHere && copyHere.copy;
      if (!c) return;
      closeCopySheet();
      copyAdd(c);
    });
    document.getElementById("copy-app-btn").addEventListener("click", function () {
      if (copyHere && copyHere.packed) location.href = COPY_SCHEME + copyHere.packed;
    });
    document.getElementById("copy-store-btn").addEventListener("click", function (e) { e.preventDefault(); openExternal(STORE_URL); });
    window.addEventListener("hashchange", copyFromLocation);
    setTimeout(copyFromLocation, 0);
    onAppLink(copyFromUrl);
  })();

