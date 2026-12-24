  // ── Pictures in notes (1.8) ─────────────────────────────
  // A photo or a screenshot on a note: the receipt, the parking spot, the
  // page of the manual. Like a photo on a card, it stays on this iPhone:
  // made small, with nothing the camera wrote into it (where, when), kept in
  // its own drawer (IndexedDB) and never beside the notes, because the room
  // for those is small and a picture must never be why a note could not be
  // saved. It does not sync and is not in a copy sent to someone; the note's
  // words still go everywhere they always went.
  //
  // Kept by note: { noteId: [ { id, url, w, h } ] }. A note that is gone for
  // good takes its pictures with it the next time Do. opens.
  //
  // Adding comes with a plan. Looking, and taking a picture off, never do.
  // A picture with a plus: "add a picture" (1.8). Lines, like the bell.
  var NOTE_PIC_ICON = '<svg class="note-pic-icon" viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M14 4.5H5.5A2.5 2.5 0 0 0 3 7v10a2.5 2.5 0 0 0 2.5 2.5h13A2.5 2.5 0 0 0 21 17v-6"/>' +
    '<circle cx="8.5" cy="10" r="1.5"/><path d="M3.5 17l4.5-4.5 3.5 3.5 2-2 4.5 4.5"/><path d="M19 2.5v6M16 5.5h6"/></svg>';
  var notePics = (function () {
    var have = {}, loaded = false, LONG = 2000, MAX_ON_NOTE = 6;
    function bridge() {
      var lib = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.PhotoBridge;
      return NATIVE && lib ? lib : null;
    }
    function store(how, then) {
      try {
        var ask = indexedDB.open("do-note-pictures", 1);
        ask.onupgradeneeded = function () { ask.result.createObjectStore("pics"); };
        ask.onerror = function () { then(null); };
        ask.onsuccess = function () {
          var db = ask.result, t;
          try { t = db.transaction("pics", how); } catch (e) { then(null); return; }
          then(t.objectStore("pics"), t);
        };
      } catch (e) { then(null); }
    }
    function write(noteId, then) {
      var list = have[noteId];
      store("readwrite", function (s, t) {
        if (!s) { if (then) then(false); return; }
        if (list && list.length) s.put(list, noteId); else s.delete(noteId);
        t.oncomplete = function () { if (then) then(true); };
        t.onerror = t.onabort = function () { if (then) then(false); };
      });
    }
    // Any picture in, a JPEG no longer than LONG on its long side out.
    function shrink(src, then) {
      var im = new Image();
      im.onerror = function () { then(null); };
      im.onload = function () {
        try {
          var k = Math.min(1, LONG / Math.max(im.naturalWidth, im.naturalHeight));
          var c = document.createElement("canvas");
          c.width = Math.max(1, Math.round(im.naturalWidth * k));
          c.height = Math.max(1, Math.round(im.naturalHeight * k));
          var g = c.getContext("2d");
          g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
          g.drawImage(im, 0, 0, c.width, c.height);
          then({ id: "q" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
                 url: c.toDataURL("image/jpeg", 0.82), w: c.width, h: c.height });
        } catch (e) { then(null); }
      };
      im.src = src;
    }
    // then(pic) chosen, then(null) could not be read, nothing when the person changed their mind
    function pick(then) {
      var lib = bridge();
      if (!lib) return;
      lib.pick().then(function (r) {
        if (r && r.data) shrink("data:image/jpeg;base64," + r.data, then);
      }, function () { then(null); });
    }
    function fromFile(file, then) {
      var u = URL.createObjectURL(file);
      shrink(u, function (p) { URL.revokeObjectURL(u); then(p); });
    }
    store("readonly", function (s) {
      if (!s) { loaded = true; return; }
      s.openCursor().onsuccess = function (e) {
        var at = e.target.result;
        if (!at) {
          loaded = true;
          // a note gone for good (thirty days in Recently deleted) takes its pictures
          var ids = {};
          loadNotes().forEach(function (n) { ids[n.id] = true; });
          Object.keys(have).forEach(function (k) { if (!isTaskKey(k) && !ids[k]) { delete have[k]; write(k); } });
          // notes from before the count was kept
          Object.keys(have).forEach(function (k) { if (!isTaskKey(k)) setNotePicCount(k, have[k].length); });
          sweepTasks();
          if (typeof refreshNotesUI === "function") refreshNotesUI();
          return;
        }
        if (Array.isArray(at.value) && !have[at.key]) have[at.key] = at.value;
        at.continue();
      };
    });
    // Pictures on a task (1.8) sit in the same drawer under "t:" and the
    // task's id. A task is looked for in every list; one that cannot be
    // found keeps its pictures for thirty days first, because a list that
    // has not come back yet (a shared list still on its way) is not a list
    // that is gone. Only a task no list has had for a month takes them.
    function isTaskKey(k) { return k.slice(0, 2) === "t:"; }
    function sweepTasks() {
      var live = {}, MISS = "do-task-pics-missing", miss = {}, now = Date.now(), MONTH = 30 * 24 * 3600 * 1000;
      try {
        taskLists().forEach(function (l) {
          loadTasks(l.storageKey).forEach(function (t) { live[t.id] = true; });
        });
        // 1.8: and a task moved to Scheduled tasks, whose pictures went with it
        liveScheduled().forEach(function (w) { if (w.from) live[w.from] = true; });
      } catch (e) { return; }
      try { miss = JSON.parse(localStorage.getItem(MISS)) || {}; } catch (e) { miss = {}; }
      Object.keys(have).forEach(function (k) {
        if (!isTaskKey(k)) return;
        if (live[k.slice(2)]) { delete miss[k]; return; }
        if (!miss[k]) miss[k] = now;
        else if (now - miss[k] > MONTH) { delete have[k]; delete miss[k]; write(k); }
      });
      Object.keys(miss).forEach(function (k) { if (!have[k]) delete miss[k]; });
      try { localStorage.setItem(MISS, JSON.stringify(miss)); } catch (e) {}
    }
    return {
      // only the iPhone app: the pictures live on the phone
      available: function () { return !!bridge(); },
      of: function (noteId) { return have[noteId] || []; },
      room: function (noteId) { return MAX_ON_NOTE - (have[noteId] || []).length; },
      pick: pick,
      fromFile: fromFile,
      // one shared into Notes from another app (1.8), already small
      fromData: function (b64, then) { shrink("data:image/jpeg;base64," + b64, then); },
      add: function (noteId, pics, then) {
        var list = (have[noteId] || []).concat(pics).slice(0, MAX_ON_NOTE);
        var was = have[noteId];
        have[noteId] = list;
        write(noteId, function (ok) {
          if (!ok) { if (was) have[noteId] = was; else delete have[noteId]; }
          else if (!isTaskKey(noteId)) setNotePicCount(noteId, list.length);
          if (then) then(ok);
        });
      },
      remove: function (noteId, picId, then) {
        have[noteId] = (have[noteId] || []).filter(function (p) { return p.id !== picId; });
        if (!have[noteId].length) delete have[noteId];
        write(noteId, function (ok) {
          if (ok && !isTaskKey(noteId)) setNotePicCount(noteId, (have[noteId] || []).length);
          if (then) then(ok);
        });
      }
    };
  })();

  function mayAddPicture() {
    if (typeof membership === "object" && membership && !membership.entitled) {
      flashStatus("Pictures come with a plan.");
      if (typeof showPlans === "function") showPlans("personal", "pictures");
      return false;
    }
    return true;
  }

  // Full screen, to read a screenshot or zoom into a receipt. One picture at
  // a time; arrows or a swipe go to the note's next one.
  // onGone: told after a picture is taken off (a task keeps its own count)
  function openNotePicture(noteId, picId, onGone) {
    var pics = notePics.of(noteId);
    var i = Math.max(0, pics.map(function (p) { return p.id; }).indexOf(picId));
    if (!pics.length) return;
    var wrap = el("div", "npic-view");
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-label", T("Picture"));
    var img = el("img", "npic-full");
    img.alt = "";
    wrap.appendChild(img);
    var bar = el("div", "npic-bar");
    var remove = el("button", "npic-remove", "Remove picture");
    var count = el("span", "npic-count", "");
    var close = el("button", "npic-close", "Done");
    bar.appendChild(remove); bar.appendChild(count); bar.appendChild(close);
    wrap.appendChild(bar);
    function show() {
      pics = notePics.of(noteId);
      if (!pics.length) { shut(); return; }
      i = Math.min(i, pics.length - 1);
      img.src = pics[i].url;
      count.textContent = pics.length > 1 ? (i + 1) + " / " + pics.length : "";
    }
    function shut() { wrap.remove(); document.removeEventListener("keydown", key); }
    function key(e) {
      if (e.key === "Escape") shut();
      else if (e.key === "ArrowRight" && i < pics.length - 1) { i++; show(); }
      else if (e.key === "ArrowLeft" && i > 0) { i--; show(); }
    }
    var sx = null;
    wrap.addEventListener("touchstart", function (e) { if (e.touches.length === 1) sx = e.touches[0].clientX; }, { passive: true });
    wrap.addEventListener("touchend", function (e) {
      if (sx === null) return;
      var dx = e.changedTouches[0].clientX - sx; sx = null;
      if (Math.abs(dx) < 50) return;
      if (dx < 0 && i < pics.length - 1) i++; else if (dx > 0 && i > 0) i--; else return;
      show();
    });
    close.addEventListener("click", shut);
    remove.addEventListener("click", function () {
      var at = i;
      // 1.9: asked first; a picture that goes is gone
      askDelete({ single: true, title: T("Remove this picture?"), note: T("It is deleted from this device. This cannot be undone."),
        yes: T("Remove"), go: function () {
          notePics.remove(noteId, pics[at].id, function () { if (onGone) onGone(); refreshNotesUI(); show(); });
        } });
    });
    document.addEventListener("keydown", key);
    document.body.appendChild(wrap);
    show();
  }
