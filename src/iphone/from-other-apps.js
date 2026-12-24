  // ── Tasks from other apps (1.7) ──────────────────────────
  // Two ways in from WhatsApp, Safari, Mail or anything else.
  //
  // Share. Highlight the words, Share, Do.: a small card opens over the app
  // the person is in (TodoShare in the iPhone project). It reads the day and
  // the time with the same code as the add box here, at that moment, because
  // "tomorrow" means the day after the sharing and not the day after Do. is
  // next opened. It cannot write to a list, which lives in here, so it leaves
  // the finished task in the App Group and sets its reminder on the phone.
  // The task is put in its list when Do. opens, comes back, or is told while
  // it is on screen.
  //
  // A shared task is never lost. If its list is gone, or takes nothing new
  // without a plan, it goes to Personal, which is free, and that is said.
  // Only a task that is safely in a list is taken out of the App Group, and
  // it keeps its id, so one that is handed over twice is still one task.
  //
  // Copy. Not every app offers Share for highlighted words. When something
  // new was copied since Do. was last on screen, a bar offers to add it. iOS
  // says that there is text without saying what: the words are read only
  // when the person taps the iPhone's own Paste button in that bar.
  var COPY_OFF = "dia_todo_copyoffer_off_v1";
  (function () {
    if (!NATIVE) return;
    var Widget = plug("WidgetBridge"), Paste = plug("PasteBridge"), AppPlug = plug("App");

    // why a list takes nothing new, or "" when it does. Like mayAdd, but
    // asked quietly: nobody tapped anything here, so no plans screen opens.
    function closed(id) {
      var share = teamShareOfList(id);
      return share && !share.over ? teamAddBlock(id) : freeBlock(id);
    }
    function listFor(id) {
      var lists = taskLists().filter(function (l) { return panelMoves[l.id] && !closed(l.id); });
      function named(x) { return lists.filter(function (l) { return l.id === x; })[0]; }
      return named(id) || named("personal") || lists[0] || null;
    }
    function already(id) {
      return taskLists().some(function (l) {
        return loadTasks(l.storageKey).some(function (t) { return t.id === id; });
      });
    }

    // A picture shared into Notes (1.8): a note of its own, on no task
    // ("+ link to a task" is under it), with the words typed on the card or
    // "Picture". It keeps the card's id, so one handed over twice is one note.
    // Answers whether it may be taken out of the App Group.
    function takePicture(k) {
      if (!Array.isArray(k.pics) || typeof notePics !== "object") return Promise.resolve(true);
      if (loadNotes().some(function (n) { return n.id === k.id; })) return Promise.resolve(true);
      var got = [], chain = Promise.resolve();
      k.pics.slice(0, 6).forEach(function (name) {
        chain = chain.then(function () {
          return Promise.resolve(Widget.sharedPicture({ name: String(name) })).then(function (r) {
            return new Promise(function (done) {
              if (!r || !r.data) { done(); return; }
              notePics.fromData(r.data, function (pic) { if (pic) got.push(pic); done(); });
            });
          }, function () { /* gone: the rest still come */ });
        });
      });
      return chain.then(function () {
        var text = String(k.text || "").replace(/\s+/g, " ").trim().slice(0, 2000);
        if (!text && !got.length) return true;          // nothing left to keep
        var at = typeof k.at === "number" ? k.at : Date.now();
        var all = loadNotes();
        all.push({ text: text || T("Picture"), id: k.id, created: at, mt: at });
        persistNotes(all);
        if (!got.length) return true;
        return new Promise(function (done) {
          notePics.add(k.id, got, function (ok) {
            if (!ok) flashStatus(T("The picture could not be kept on this iPhone."));
            done(true);
          });
        });
      });
    }

    var busy = false, again = false;
    function takeShared() {
      if (!Widget || !Widget.shared || !Widget.clearShared) return Promise.resolve(0);
      if (busy) { again = true; return Promise.resolve(0); }
      busy = true;
      return Promise.resolve(Widget.shared()).then(function (r) {
        var items = [];
        try { items = JSON.parse((r && r.value) || "[]"); } catch (e) { items = []; }
        if (!Array.isArray(items) || !items.length) return 0;
        var safe = [], added = 0, into = null, moved = false;
        items.forEach(function (k) {
          if (!k || k.kind === "pic" || k.kind === "note" || typeof k.id !== "string" || typeof k.text !== "string" || !k.text.trim()) return;
          try {
            if (already(k.id)) { safe.push(k.id); return; }
            var l = listFor(k.l);
            if (!l) return;                       // no list to put it in yet: it waits
            var task = normalizeTasks([{ id: k.id, text: k.text.trim(), mt: k.at, due: k.due, tz: k.tz,
                                         mins: k.mins, allDay: k.allDay, rep: k.rep,
                                         // 1.9: a line ticked in the app it came from
                                         done: !!k.done, completedAt: k.done ? k.at : undefined }])[0];
            if (!task.mt) task.mt = Date.now();
            if (!panelMoves[l.id].add(task)) return;
            safe.push(k.id);
            added++;
            into = l;
            if (l.id !== k.l) moved = true;
          } catch (e) {
            errRecord("native", "a shared task was not added: " + e.message, "sharedIn");
          }
        });
        if (added) {
          flashStatus(moved ? T("The list you picked takes nothing new for now, so it is in Personal.")
            : added === 1 ? TF("Added to “{list}” from another app.", { list: into.title })
            : TF("{n} tasks added from other apps.", { n: added }));
        }
        var pics = items.filter(function (k) { return k && k.kind === "pic" && typeof k.id === "string"; });
        var notes = 0, chain = Promise.resolve();
        // 1.9: words shared into Notes: a note for each line (Points), or one
        // note as it was written (Page). They keep the card's ids, so one
        // handed over twice is still one note.
        var said = items.filter(function (k) { return k && k.kind === "note" && typeof k.id === "string" && typeof k.text === "string" && k.text.trim(); });
        if (said.length) {
          try {
            var have = loadNotes(), ids = {};
            have.forEach(function (n) { ids[n.id] = true; });
            said.forEach(function (k) {
              safe.push(k.id);
              if (ids[k.id]) return;
              var at = typeof k.at === "number" ? k.at : Date.now();
              var text = k.pg ? String(k.text).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 6000)
                              : String(k.text).replace(/\s+/g, " ").trim().slice(0, 2000);
              var note = { text: text, id: k.id, created: at, mt: at };
              if (k.pg) note.pg = true;
              if (k.done) { note.done = true; note.doneAt = at; }
              have.push(note);
              notes++;
            });
            persistNotes(have);
          } catch (e) {
            errRecord("native", "shared notes were not added: " + e.message, "sharedIn");
          }
        }
        pics.forEach(function (k) {
          chain = chain.then(function () {
            return takePicture(k).then(function (ok) {
              if (ok) { safe.push(k.id); notes++; }
            }, function (e) {
              errRecord("native", "a shared picture was not added: " + (e && e.message), "sharedIn");
            });
          });
        });
        return chain.then(function () {
          if (notes) {
            if (typeof refreshNotesUI === "function") refreshNotesUI();
            flashStatus(notes === 1 ? T("Added to Notes from another app.")
              : TF("{n} notes added from other apps.", { n: notes }));
          }
          return safe.length ? Promise.resolve(Widget.clearShared({ ids: safe })).then(function () { return added + notes; }) : added + notes;
        });
      }).catch(function (e) {
        errRecord("native", "shared tasks could not be read: " + (e && e.message), "sharedIn");
        return 0;
      }).then(function (n) {
        busy = false;
        if (again) { again = false; return takeShared().then(function (m) { return n + m; }); }
        return n;
      });
    }

    // ── the bar for what was copied ──
    function offerOn() { try { return localStorage.getItem(COPY_OFF) !== "1"; } catch (e) { return false; } }
    // Not over a sheet, the tour or somebody's typing.
    function inTheWay() {
      var a = document.activeElement;
      if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return true;
      return !!document.querySelector(".modal-overlay.show, .guide.show, .tut.show, .film.show, .coach.show, body.coaching");
    }
    function listHere() {
      var id = onPhone() && !todayOpen ? phoneTab() : "";
      return panelAdders[id] && !closed(id) ? id : (listFor("personal") || {}).id;
    }
    function offerCopied() {
      if (!offerOn() || inTheWay() || !listHere()) return;
      Promise.resolve(Paste.show({ label: T("Add what you copied?"), close: T("Close") })).catch(function () {});
    }
    function pasted(text) {
      // one task, so one line of it
      text = String(text || "").replace(/\s+/g, " ").trim().slice(0, 2000);
      var id = listHere();
      if (!text || !id) return;
      var title = "";
      taskLists().forEach(function (l) { if (l.id === id) title = l.title; });
      if (panelAdders[id](text)) flashStatus(TF("Added to “{list}”.", { list: title }));
    }

    if (Widget && Widget.addListener) Widget.addListener("sharedIn", function () { takeShared(); });
    if (AppPlug && AppPlug.addListener) {
      AppPlug.addListener("appStateChange", function (s) { if (s && s.isActive) takeShared(); });
    }
    if (Paste && Paste.addListener) {
      Paste.addListener("copied", function () { setTimeout(offerCopied, 600); });
      Paste.addListener("pasted", function (ev) { pasted(ev && ev.text); });
      var row = document.getElementById("copyoffer-row"), sw = document.getElementById("copyoffer-switch");
      if (row && sw) {
        row.style.display = "";
        sw.checked = offerOn();
        sw.addEventListener("change", function () {
          try { if (sw.checked) localStorage.removeItem(COPY_OFF); else localStorage.setItem(COPY_OFF, "1"); } catch (e) {}
          if (!sw.checked) Promise.resolve(Paste.hide()).catch(function () {});
        });
      }
    }
    // after the whole script has run and the lists are on the page
    setTimeout(takeShared, 0);
  })();
