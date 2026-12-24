  // ── Recolouring ──────────────────────────────────────────
  // Panels are built once and own timers, so a colour change repaints in
  // place rather than reloading the way a new list has to.

  function applyPanelTint(panel, value, themed) {
    if (!panel) return;
    panel.classList.toggle("themed", !!themed);
    if (themed) {
      var c = tint(value);
      panel.style.setProperty("--tint", c.solid);
      panel.style.setProperty("--tint-soft", softTint(c.solid));
    } else {
      panel.style.removeProperty("--tint");
      panel.style.removeProperty("--tint-soft");
    }
  }

  function repaintTints() {
    rebuildPanelIndex();
    taskLists().forEach(function (l) {
      applyPanelTint(panelEl(l.id), l.tint, l.custom || l.themed);
    });
    var nt = tintFor("notes", null);
    applyPanelTint(document.querySelector(".panel.notes"), nt || "green", !!nt);
    applyPanelTint(document.querySelector(".panel.private"), tintFor("private", "violet"), true);
    applyPanelTint(document.querySelector(".panel.runs"), tintFor("runs", "amber"), true);
    applyPanelTint(document.querySelector(".panel.cal"), tintFor("cal", "teal"), true);
    if (!fanRoot) return;
    // only the two colours: the light and the grain over them are the
    // stylesheet's, and stay
    [].forEach.call(fanRoot.querySelectorAll(".fan-card"), function (card) {
      var meta = PANEL_META[card._id];
      if (!meta) return;
      var c = tint(meta.tint);
      card.style.setProperty("--ca", c.a);
      card.style.setProperty("--cb", c.b);
    });
  }

  // ── Renaming ─────────────────────────────────────────────
  function currentName(id) {
    var b = builtinName(id);
    if (b) return { title: b.title, sub: b.sub, builtin: true, original: BUILTIN_NAMES[id][0], shown: b.title };
    var l = loadCustomLists().filter(function (x) { return x.id === id && !x.deleted; })[0];
    return l ? { title: l.title, sub: l.sub || "", builtin: false, shown: l.title } : null;
  }

  // 1.9 (Ahmed, 23 Dec 2026): "dont allow that people can have 2 lists with
  // same name". Every list counts, the built-in ones under the name they
  // show; capitals, spaces and a closing full stop make no difference.
  function sameName(a) { return String(a || "").toLowerCase().replace(/\s+/g, " ").replace(/[.\s]+$/, "").trim(); }
  function nameTakenBy(title, exceptId) {
    var want = sameName(title);
    if (!want) return null;
    var hit = null;
    Object.keys(BUILTIN_NAMES).forEach(function (id) {
      if (hit || id === exceptId) return;
      var b = builtinName(id);
      if (b && sameName(b.title) === want) hit = b.title;
    });
    loadCustomLists().forEach(function (l) {
      if (hit || l.deleted || l.id === exceptId) return;
      if (sameName(l.title) === want) hit = l.title;
    });
    return hit;
  }
  function nameTakenWords(hit) { return TF("You already have a list called \u201c{1}\u201d. Choose another name.", { 1: hit }); }

  function renameList(id, title, sub) {
    title = String(title || "").trim().slice(0, 24);
    sub = String(sub || "").trim().slice(0, 28);
    if (BUILTIN_NAMES[id]) {
      // the original name, typed back in, is the original: nothing to keep
      if (title === BUILTIN_NAMES[id][0] && (!sub || sub === BUILTIN_NAMES[id][1])) title = "";
      var names = loadNames();
      // later than the edit it replaces, even within one millisecond
      var was = names[id] && typeof names[id].mt === "number" ? names[id].mt : 0;
      names[id] = { t: title, s: title ? sub : "", mt: Math.max(Date.now(), was + 1) };
      saveNames(names);
    } else {
      if (!title) return false;
      saveCustomLists(loadCustomLists().map(function (l) {
        if (l.id !== id) return l;
        l.title = title; l.sub = sub; l.mt = Math.max(Date.now(), (l.mt || 0) + 1);
        return l;
      }));
    }
    // Straight away rather than after the usual pause for typing: on a
    // phone the app is often left the moment Save is tapped, and iOS
    // freezes it before a delayed upload would have gone.
    scheduleSyncPush();
    if (syncActive()) { clearTimeout(syncState.pushTimer); syncPushNow(); }
    repaintNames();
    return true;
  }

  function openRenameSheet(id) {
    if (FIXED_NAMES[id]) return;
    var cur = currentName(id);
    if (!cur) return;
    var modal = document.getElementById("rename-modal");
    var name = document.getElementById("rn-name"), sub = document.getElementById("rn-sub");
    document.getElementById("rn-head").textContent = "Rename \u201c" + cur.shown + "\u201d";
    name.value = cur.title;
    sub.value = cur.sub;
    name.placeholder = cur.builtin ? cur.original : "List name";
    sub.placeholder = cur.builtin ? BUILTIN_NAMES[id][1] : "Subtitle (optional)";
    document.getElementById("rn-note").textContent = cur.builtin
      ? "Clear the name to go back to \u201c" + cur.original + "\u201d. Your tasks stay where they are."
      : "Your tasks stay where they are.";
    modal.classList.add("show");
    setTimeout(function () { name.focus(); name.select(); }, 60);
    var note = document.getElementById("rn-note");
    note.classList.remove("taken");
    function save() {
      var t = name.value.trim();
      if (!t && !cur.builtin) { name.focus(); return; }
      var taken = nameTakenBy(t || cur.original, id);
      if (taken) {
        note.textContent = nameTakenWords(taken);
        note.classList.add("taken");
        name.focus(); name.select();
        return;
      }
      modal.classList.remove("show");
      if (renameList(id, t, sub.value)) {
        flashStatus(t ? "Renamed to \u201c" + t + "\u201d." : "Back to \u201c" + cur.original + "\u201d.");
      }
    }
    document.getElementById("rn-save").onclick = save;
    name.onkeydown = sub.onkeydown = function (e) {
      if (e.key === "Enter") { e.preventDefault(); save(); }
      else if (e.key === "Escape") modal.classList.remove("show");
    };
  }
  document.getElementById("rn-cancel").addEventListener("click", function () {
    document.getElementById("rename-modal").classList.remove("show");
  });
  document.getElementById("rename-modal").addEventListener("click", function (e) {
    if (e.target === this) this.classList.remove("show");
  });

  // Names drawn without rebuilding anything: every place a list's name is
  // painted is updated where it stands, like a colour change. What is on
  // screen is remembered, because storage is shared between tabs: a second
  // tab of the web app found the new name already saved by the first and
  // concluded there was nothing to redraw.
  var paintedNames = null;
  function repaintNames() {
    rebuildPanelIndex();
    paintedNames = namesSignature();
    function setText(node, text) {
      if (!node) return;
      var first = node.firstChild;
      if (first && first.nodeType === 3) first.nodeValue = text;
      else node.insertBefore(document.createTextNode(text), first);
    }
    PANEL_IDS.forEach(function (id) {
      var meta = PANEL_META[id], pn = panelEl(id);
      if (!meta) return;
      if (pn) {
        setText(pn.querySelector(".panel-title"), meta.title);
        var st = pn.querySelector(".panel-subtitle");
        if (st) st.textContent = meta.sub;
      }
      if (fanRoot) {
        var card = fanRoot.querySelector(".fan-card." + id);
        if (card) {
          setText(card.querySelector(".fc-title"), meta.title);
          var fs = card.querySelector(".fc-sub");
          if (fs) fs.textContent = meta.sub;
        }
      }
      var tab = document.getElementById("tab-" + id);
      if (tab && id !== "runs") setText(tab, meta.title);
    });
    if (typeof renderToday === "function") renderToday();
    if (typeof refreshCalendar === "function") refreshCalendar();
    if (typeof applyListVisibility === "function") applyListVisibility();
  }

  // On a screen with columns, clicking a list's title renames it. Phones
  // keep their tap on the header (it opens the card), and rename from the
  // list grid instead.
  function attachRename(id) {
    var pn = panelEl(id), t = pn && pn.querySelector(".panel-title");
    if (!t || t.classList.contains("renamable") || FIXED_NAMES[id]) return;
    t.classList.add("renamable");
    t.title = "Rename this list";
    t.addEventListener("click", function (e) {
      if (window.matchMedia("(max-width: 600px)").matches) return;
      e.stopPropagation();
      openRenameSheet(id);
    });
  }
  PANEL_IDS.forEach(attachRename);
  paintedNames = namesSignature();
  // Another tab of the web app renamed a list: this one follows at once.
  window.addEventListener("storage", function (e) {
    if (e.key !== NAMES_KEY && e.key !== CUSTOM_KEY) return;
    // only a rename: a list added or removed there is not drawn here yet
    var ids = taskLists().map(function (l) { return l.id; }).join(",");
    var drawn = PANEL_IDS.filter(function (id) { return id !== "notes" && id !== "private" && id !== "runs" && id !== "cal"; }).join(",");
    if (ids !== drawn) return;
    if (namesSignature() !== paintedNames && document.querySelector(".panel")) repaintNames();
  });

  function closeTintSheet() {
    document.getElementById("tint-modal").classList.remove("show");
  }

  function applyTint(id, value, redraw) {
    setTintFor(id, value);
    repaintTints();
    if (redraw) openTintSheet(id);
  }

  function openTintSheet(id) {
    var meta = PANEL_META[id];
    if (!meta) return;
    var current = tintFor(id, meta.tint);
    document.getElementById("tint-head").textContent = TF("{_1} \u2014 colour", { _1: meta.title });

    var box = document.getElementById("tint-swatches");
    box.textContent = "";
    tintChoices().forEach(function (c) {
      var name = c[0];
      var b = el("button", "nl-swatch" + (String(current).toLowerCase() === name ? " on" : ""));
      b.style.background = c[1];
      b.setAttribute("aria-label", name.charAt(0) === "#" ? "Colour " + name : name);
      b.addEventListener("click", function () { applyTint(id, name, true); });
      box.appendChild(b);
    });

    var input = document.getElementById("tint-custom-input");
    input.value = tint(current).solid;
    // `change` rather than `input`: the native picker fires continuously while
    // a finger drags, and re-rendering the sheet underneath it would fight the
    // person for control of the control they are holding.
    input.onchange = function () { applyTint(id, input.value, false); };

    document.getElementById("tint-reset").onclick = function () { applyTint(id, null, true); };
    drawCardPhoto(id);
    document.getElementById("tint-modal").classList.add("show");
    // the picture in use, or the first ones
    var set = document.getElementById("photo-set"), at = set.querySelector('[aria-pressed="true"]');
    if (at) at.scrollIntoView({ block: "nearest", inline: "center" }); else set.scrollLeft = 0;
    var hue = document.querySelector("#tint-swatches .on");
    if (hue) hue.scrollIntoView({ block: "nearest", inline: "center" });
  }

  // the photo, at the top of the same sheet: as the card will show it, and
  // dragged about to choose the part that shows
  function drawCardPhoto(id) {
    var p = cardPhotos.of(id), see = document.getElementById("photo-see");
    var pick = document.getElementById("photo-pick"), off = document.getElementById("photo-off");
    var note = document.getElementById("photo-note");
    see.hidden = off.hidden = !p;
    pick.textContent = p ? "Change photo" : "Use a photo";
    note.textContent = p ? "Drag the photo to choose the part that shows." : "The photo stays on this device.";
    if (p) {
      cardPhotos.lay(document.getElementById("photo-face"), p);
      document.getElementById("photo-name").textContent = PANEL_META[id].title;
      var from = null, im = new Image();
      im.src = p.url;
      see.onpointerdown = function (e) { from = { x: e.clientX, y: e.clientY, px: p.x, py: p.y }; try { see.setPointerCapture(e.pointerId); } catch (x) {} };
      see.onpointermove = function (e) {
        if (!from || !im.naturalWidth) return;
        var w = see.clientWidth, h = see.clientHeight, k = Math.max(w / im.naturalWidth, h / im.naturalHeight);
        var sx = im.naturalWidth * k - w, sy = im.naturalHeight * k - h;
        var at = function (v) { return Math.round(Math.max(0, Math.min(100, v)) * 10) / 10; };
        cardPhotos.move(id, sx > 1 ? at(from.px - (e.clientX - from.x) / sx * 100) : 50, sy > 1 ? at(from.py - (e.clientY - from.y) / sy * 100) : 50);
        cardPhotos.lay(document.getElementById("photo-face"), p);
      };
      see.onpointerup = see.onpointercancel = function () { if (from) { from = null; cardPhotos.keep(id); } };
    }
    pick.onclick = function () {
      cardPhotos.choose(id, function (ok) {
        drawCardPhoto(id);
        if (ok) haptic("MEDIUM"); else note.textContent = "That photo could not be used. Please try another.";
      });
    };
    off.onclick = function () { cardPhotos.remove(id); drawCardPhoto(id); };
    // Do.'s own pictures, in a row that slides sideways
    var set = document.getElementById("photo-set");
    if (!set.firstChild) CARD_PICS.forEach(function (c, n) {
      var b = el("button", "photo-own");
      b.type = "button";
      b.setAttribute("aria-label", c[0]);
      b.style.backgroundImage = 'url("' + cardPic(n, true) + '")';
      set.appendChild(b);
    });
    [].forEach.call(set.children, function (b, n) {
      var on = !!p && p.url === cardPic(n);
      b.setAttribute("aria-pressed", on ? "true" : "false");
      b.onclick = function () { if (!on) { cardPhotos.take(id, n); haptic("MEDIUM"); drawCardPhoto(id); } };
    });
  }

  document.getElementById("tint-cancel").addEventListener("click", function () {
    closeTintSheet();
    openCardPicker();     // back to the grid, to recolour another list
  });
  document.getElementById("tint-modal").addEventListener("click", function (e) {
    if (e.target === this) closeTintSheet();
  });

  // Tapping the open card shows every list at once to pick from, the way
  // iOS 27's Apple Pay sheet opens a grid of your cards.
  function openCardPicker() {
    var grid = document.getElementById("picker-grid");
    var current = localStorage.getItem(MTAB_KEY) || "personal";
    grid.textContent = "";
    PANEL_IDS.forEach(function (id) {
      var meta = PANEL_META[id];
      var panel = panelEl(id);
      var count = panel ? panel.querySelector(".panel-count").textContent : "0";
      var tile = el("button", "picker-tile " + id +
                               ((meta.custom || meta.themed) ? " themed" : "") +
                               (id === current ? " current" : ""));
      tile.style.setProperty("--tint", tint(meta.tint).solid);
      var title = el("span", "pt-title", meta.title);
      title.appendChild(el("span", "pt-dot", "."));
      tile.appendChild(title);
      tile.appendChild(el("span", "pt-sub", meta.sub));
      tile.appendChild(el("span", "pt-count", count + " " + meta.unit));
      tile.addEventListener("click", function () {
        closeCardPicker();
        setMobileTab(id);
        panelsRoot.scrollIntoView({ behavior: "smooth", block: "start" });
      });
      var sw = el("button", "pt-tint");
      sw.style.background = tint(meta.tint).solid;
      sw.title = "Change this list's colour";
      sw.setAttribute("aria-label", "Change the colour of " + meta.title);
      sw.addEventListener("click", function (e) {
        e.stopPropagation();
        closeCardPicker();
        openTintSheet(id);
      });
      tile.appendChild(sw);
      if (pinOf(id)) tile.classList.add("pinned");   // 1.8: wears the bookmark
      if (!FIXED_NAMES[id]) {
        var rn = el("button", "pt-rename", "Rename");
        rn.setAttribute("aria-label", "Rename " + meta.title);
        rn.addEventListener("click", function (e) {
          e.stopPropagation();
          closeCardPicker();
          openRenameSheet(id);
        });
        tile.appendChild(rn);
      }

      // only the user's own lists can be removed; the originals stay
      if (meta.custom) {
        var rm = el("button", "pt-remove", "\u00d7");
        rm.title = "Delete this list";
        rm.addEventListener("click", function (e) {
          e.stopPropagation();
          deleteList(id, meta.title);
        });
        tile.appendChild(rm);
      }
      grid.appendChild(tile);
    });

    var add = el("button", "picker-tile add-tile", "\uFF0B  New list");
    add.addEventListener("click", function () {
      if (!mayAdd("+list")) {
        // the free plan: asked before anything is typed. 1.7: the tile
        // becomes the reason and the way to the plans, for when they close
        if (!add.parentNode) return;
        var card = planLimitCard("Your free list is in use",
          "The free plan has one list. A plan adds as many as you need: work, shopping, family, a trip\u2026", "personal");
        card.classList.add("picker-limit");
        grid.replaceChild(card, add);
        return;
      }
      closeCardPicker();
      openNewListSheet();
    });
    grid.appendChild(add);
    // 1.8: order and pins, the same screen holding a card opens
    var arr = el("button", "picker-tile add-tile arrange-tile", "Arrange & pin");
    arr.addEventListener("click", function () { closeCardPicker(); openArrange(null); });
    grid.appendChild(arr);

    markCardStyle();
    document.getElementById("card-picker").classList.add("show");
  }

  // ── Adding and removing lists ────────────────────────────

  function newListId() {
    return "l" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function createList(title, sub, tintName) {
    if (!mayAdd("+list")) return;
    var taken = nameTakenBy(title, null);
    if (taken) { flashStatus(nameTakenWords(taken)); return; }
    var def = { id: newListId(), title: title, sub: sub, tint: tintName, mt: Date.now() };
    var lists = loadCustomLists();
    lists.push(def);
    saveCustomLists(lists);

    var config = { id: def.id, title: def.title, subtitle: def.sub,
                   storageKey: listKey(def.id), tint: def.tint, custom: true };
    // Append rather than rebuild: every panel owns a due-date interval, and
    // tearing them all down to redraw would leak one per list.
    panelsRoot.insertBefore(createPanel(config), panelsRoot.querySelector(".panel.notes"));
    rebuildPanelIndex();
    attachRename(def.id);
    setMobileTab(def.id);
    scheduleSyncPush();
    flashStatus("\u201c" + title + "\u201d added.");
    return def.id;
  }

  function deleteList(id, title) {
    // a shared list is not deleted from under the others: it is left, or its sharing is stopped
    // 1.9: a shared list is left, or its sharing stopped, and then deleted,
    // in one step from the same sheet (it used to stop here with a note)
    if (teamIsShared(id)) { openDeleteSharedSheet(id, title); return; }
    // 1.9 (Ahmed, 21 Dec 2026): a sheet, not a bare question. If the list
    // still has to-dos, they can go to another list first, or go with it.
    openDeleteListSheet(id, title);
  }

  function openDeleteSharedSheet(id, title) {
    var old = document.getElementById("del-list-modal");
    if (old) old.remove();
    var shares = teamLiveSharesOfList(id);
    var owner = shares.some(function (x) { return x.role === "owner"; });
    var people = shares.reduce(function (n, x) { return Math.max(n, teamCount(x)); }, 0);
    var ov = el("div", "modal-overlay card-picker show del-list");
    ov.id = "del-list-modal";
    var sh = el("div", "picker-sheet");
    ov.appendChild(sh);
    sh.appendChild(el("div", "picker-head", TF("Delete \u201c{1}\u201d?", { 1: title })));
    sh.appendChild(el("p", "rn-note", (owner
      ? (people > 1 ? TF("It is shared with {n} people. They keep their own copy.", { n: people - 1 }) : T("It is shared, though nobody else has joined."))
      : T("Someone else shares it with you. They keep it.")) + " " + T("This removes it from every synced device.")));
    function shut() { ov.remove(); }
    var go = el("button", "modal-btn danger dl-delete dl-shared", owner ? T("Stop sharing and delete") : T("Leave and delete"));
    go.addEventListener("click", function () {
      go.disabled = true;
      go.textContent = T("One moment\u2026");
      // every live record of it, then the list; one that cannot reach the
      // copy any more is closed here, so it can never bring the list back
      shares.reduce(function (chain, x) {
        return chain.then(function () {
          var step = x.role === "owner" ? teamStop(x.u) : teamLeave(x.u);
          return step.catch(function () {
            delete teamSync[x.u];
            teamUpdateShare(x.u, { over: x.role === "owner" ? "ended" : "left" });
          });
        });
      }, Promise.resolve()).then(function () {
        shut();
        reallyDeleteList(id);
      });
    });
    sh.appendChild(go);
    var cancel = el("button", "picker-close dl-cancel", T("Cancel"));
    cancel.addEventListener("click", shut);
    sh.appendChild(cancel);
    ov.addEventListener("click", function (e) { if (e.target === ov) shut(); });
    document.body.appendChild(ov);
  }

  function openDeleteListSheet(id, title) {
    var old = document.getElementById("del-list-modal");
    if (old) old.remove();
    // only the open to-dos move (Ahmed, 21 Dec): the done and the deleted go with the list
    var all = loadTasks(keyForListId(id)).filter(function (t) { return !t.deleted; });
    var tasks = all.filter(function (t) { return !t.done; });
    var doneOnes = all.filter(function (t) { return t.done; });
    var n = tasks.length, withDone = false;
    var targets = taskLists().filter(function (l) { return l.id !== id && panelMoves[l.id]; });
    var ov = el("div", "modal-overlay card-picker show del-list");
    ov.id = "del-list-modal";
    var sh = el("div", "picker-sheet");
    ov.appendChild(sh);
    sh.appendChild(el("div", "picker-head", TF("Delete \u201c{1}\u201d?", { 1: title })));
    var note = n ? (n === 1 ? T("It still has 1 to-do.") : TF("It still has {n} to-dos.", { n: n })) + " " : "";
    sh.appendChild(el("p", "rn-note", note + T("This removes it from every synced device.")));
    function shut() { ov.remove(); }
    function finish(moveTo) {
      if (moveTo) {
        var to = panelMoves[moveTo], moved = 0, stop = false;
        // and the done ones too, when they ticked it (Ahmed, 21 Dec)
        var going = withDone ? tasks.concat(doneOnes) : tasks;
        n = going.length;
        going.forEach(function (t) {
          if (stop) return;
          if (typeof mayAdd === "function" && !mayAdd(moveTo)) { stop = true; return; }
          var copy = JSON.parse(JSON.stringify(t));
          delete copy.to; delete copy.to2; delete copy.spawned;
          copy.mt = Math.max(Date.now(), (t.mt || 0) + 1) + 1;
          if (to.take(copy)) moved++; else stop = true;
        });
        if (moved < n) {
          // nothing is lost: what did not fit stays, and the list with it
          flashStatus(TF("{1} of {2} moved. The list stays until the rest have a place.", { 1: moved, 2: n }));
          if (moved) {
            var keep = loadTasks(keyForListId(id));
            var gone = {};
            going.slice(0, moved).forEach(function (t) { gone[t.id] = true; });
            keep.forEach(function (t) { if (gone[t.id]) { t.deleted = true; t.deletedAt = Date.now(); t.mt = Date.now(); } });
            saveTasks(keyForListId(id), keep);
            scheduleSyncPush();
          }
          shut();
          return;
        }
      }
      shut();
      reallyDeleteList(id);
    }
    if (n && targets.length) {
      var pick = targets[0].id;
      sh.appendChild(el("div", "dl-label", T("Move them to")));
      var chips = el("div", "dl-chips");
      targets.forEach(function (l) {
        var c = el("button", "dl-chip" + (l.id === pick ? " on" : ""));
        c.type = "button";
        c.setAttribute("aria-pressed", l.id === pick ? "true" : "false");
        var dot = el("span", "dl-dot");
        try { dot.style.background = tint((PANEL_META[l.id] || {}).tint || "amber").solid; } catch (e) {}
        c.appendChild(dot);
        c.appendChild(el("span", null, l.title));
        c.addEventListener("click", function () {
          pick = l.id;
          [].forEach.call(chips.children, function (x) { x.classList.toggle("on", x === c); x.setAttribute("aria-pressed", x === c ? "true" : "false"); });
        });
        chips.appendChild(c);
      });
      sh.appendChild(chips);
      if (doneOnes.length) {
        var lab = el("label", "dl-done");
        var box = el("input");
        box.type = "checkbox";
        box.checked = false;
        box.addEventListener("change", function () { withDone = box.checked; });
        lab.appendChild(box);
        lab.appendChild(el("span", null, doneOnes.length === 1 ? T("Also move the 1 done one") : TF("Also move the {n} done ones", { n: doneOnes.length })));
        sh.appendChild(lab);
      }
      var mv = el("button", "modal-btn primary dl-move", T("Move them and delete the list"));
      mv.addEventListener("click", function () { finish(pick); });
      sh.appendChild(mv);
    }
    var del = el("button", "modal-btn danger dl-delete", n ? T("Delete the list and its to-dos") : T("Delete the list"));
    del.addEventListener("click", function () { finish(null); });
    sh.appendChild(del);
    var cancel = el("button", "picker-close dl-cancel", T("Cancel"));
    cancel.addEventListener("click", shut);
    sh.appendChild(cancel);
    ov.addEventListener("click", function (e) { if (e.target === ov) shut(); });
    document.body.appendChild(ov);
  }

  function reallyDeleteList(id) {
    // soft delete, so the removal travels to the other devices instead of
    // their copy simply reappearing on the next merge
    var lists = loadCustomLists().map(function (l) {
      if (l.id !== id) return l;
      l.deleted = true;
      l.deletedAt = Date.now();
      // 1.9 (23 Dec 2026): later than its last change, as a rename already
      // is. A list once stamped ahead of this phone's clock (another
      // device's clock running fast) beat every plain "now", so the copy in
      // the cloud won each merge and the deleted list came back under its
      // old name, while a rename stuck. Ahmed's "Family", deleted three times.
      l.mt = Math.max(Date.now(), (l.mt || 0) + 1);
      return l;
    });
    saveCustomLists(lists);
    localStorage.removeItem(listKey(id));
    cardPhotos.remove(id);
    if (localStorage.getItem(MTAB_KEY) === id) localStorage.setItem(MTAB_KEY, "personal");
    scheduleSyncPush();
    setTimeout(function () { location.reload(); }, 250);
  }

  function openNewListSheet() {
    var chosen = "amber";
    var swatches = document.getElementById("nl-swatches");
    swatches.textContent = "";
    tintChoices().forEach(function (c) {
      var name = c[0];
      var b = el("button", "nl-swatch" + (name === chosen ? " on" : ""));
      b.style.background = c[1];
      b.setAttribute("aria-label", name.charAt(0) === "#" ? "Colour " + name : name);
      b.addEventListener("click", function () {
        chosen = name;
        [].forEach.call(swatches.children, function (c) { c.classList.remove("on"); });
        b.classList.add("on");
      });
      swatches.appendChild(b);
    });
    document.getElementById("nl-name").value = "";
    document.getElementById("nl-sub").value = "";
    document.getElementById("new-list-modal").classList.add("show");
    var nlNote = document.getElementById("nl-taken");
    if (!nlNote) {
      nlNote = el("p", "rn-note taken");
      nlNote.id = "nl-taken";
      var nameBox = document.getElementById("nl-name");
      nameBox.parentNode.insertBefore(nlNote, nameBox.nextSibling);
    }
    nlNote.hidden = true;
    document.getElementById("nl-create").onclick = function () {
      var name = document.getElementById("nl-name").value.trim();
      if (!name) { document.getElementById("nl-name").focus(); return; }
      var taken = nameTakenBy(name, null);
      if (taken) {
        nlNote.textContent = nameTakenWords(taken);
        nlNote.hidden = false;
        document.getElementById("nl-name").focus();
        return;
      }
      document.getElementById("new-list-modal").classList.remove("show");
      // a colour from the longer range is kept beside the list, as a recolour is
      if (chosen.charAt(0) === "#") {
        var made = createList(name, document.getElementById("nl-sub").value.trim(), "amber");
        if (made) { setTintFor(made, chosen); repaintTints(); usageCount("list_created"); }
      } else if (createList(name, document.getElementById("nl-sub").value.trim(), chosen)) usageCount("list_created");
    };
  }

  document.getElementById("nl-cancel").addEventListener("click", function () {
    document.getElementById("new-list-modal").classList.remove("show");
  });
  document.getElementById("new-list-modal").addEventListener("click", function (e) {
    if (e.target === this) this.classList.remove("show");
  });

  function closeCardPicker() {
    document.getElementById("card-picker").classList.remove("show");
  }

  document.getElementById("picker-close").addEventListener("click", closeCardPicker);

  // ── Cards style ───────────────────────────────────────────
  // Legacy is the stack; iOS 27 is the carousel and the grid. It is a
  // choice about this device's screen, so it stays on this device and is
  // not part of what is synced.
  // Each is drawn in the colours of the person's own first lists.
  var CARD_STYLES = [["ios27", "Spin"], ["legacy", "Stack"], ["fan", "Fan"], ["row", "Row"]];
  function drawCardStyles(root, done) {
    root.textContent = "";
    var now = deck.theme();
    CARD_STYLES.forEach(function (st) {
      var on = st[0] === now;
      var b = el("button", "style-tile");
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", on ? "true" : "false");
      b.setAttribute("data-style", st[0]);
      var pic = el("span", "style-pic " + st[0]);
      pic.setAttribute("aria-hidden", "true");
      for (var i = 0; i < 5; i++) {
        var t = tint(PANEL_META[PANEL_IDS[i % PANEL_IDS.length]].tint), c = el("i");
        c.style.setProperty("--ca", t.a); c.style.setProperty("--cb", t.b);
        pic.appendChild(c);
      }
      b.appendChild(pic);
      b.appendChild(el("span", "style-name", st[1]));
      b.addEventListener("click", function () {
        [].forEach.call(root.children, function (x) { x.setAttribute("aria-checked", x === b ? "true" : "false"); });
        haptic("MEDIUM");
        deck.setTheme(st[0]);
        // out of the way, so the cards can be seen rearranging themselves
        setTimeout(done, 260);
      });
      root.appendChild(b);
    });
  }
  function markCardStyle() { drawCardStyles(document.getElementById("style-seg"), closeCardPicker); }
  function closeCardStyles() { document.getElementById("style-modal").classList.remove("show"); }
  var styleFor = null;   // 1.9: the card whose menu opened it, for its colour or photo
  function openCardStyles(forId) {
    styleFor = forId || null;
    drawCardStyles(document.getElementById("style-grid"), function () { closeCardStyles(); deck.close(); });
    document.getElementById("style-modal").classList.add("show");
  }
  // the same photo, from the place people look for how a card looks
  document.getElementById("style-photo").addEventListener("click", function () {
    closeCardStyles();
    openTintSheet(styleFor || localStorage.getItem(MTAB_KEY) || PANEL_IDS[0]);
  });
  document.getElementById("style-cancel").addEventListener("click", closeCardStyles);
  document.getElementById("style-modal").addEventListener("click", function (e) { if (e.target === this) closeCardStyles(); });
  document.getElementById("card-picker").addEventListener("click", function (e) {
    if (e.target === this) closeCardPicker();   // tap the dimmed area to dismiss
  });

  // ── Swiping the list ─────────────────────────────────────
  // The deck reads its own fingers (see the deck, above). This is the other
  // place a sideways flick can start: on the list itself.
  (function () {
    var isPhone = function () { return window.matchMedia("(max-width: 600px)").matches; };

    // a decisive flick changes list, without the deck's finger-tracking —
    // you are usually scrolling here, not swiping
    var lx = null, ly = null;
    panelsRoot.addEventListener("touchstart", function (e) {
      if (!isPhone() || e.touches.length !== 1) return;
      if (e.target.closest("input, textarea, select")) return;
      // 1.9: sideways on the calendar's hours changes the day, not the list;
      // and a task being dragged is not a flick
      if (e.target.closest(".cal-scroll, .cal-week, .cal-dayshead") || window.__doDragging) { lx = null; return; }
      lx = e.touches[0].clientX;
      ly = e.touches[0].clientY;
    }, { passive: true });

    panelsRoot.addEventListener("touchend", function (e) {
      if (lx === null) return;
      var mx = e.changedTouches[0].clientX - lx;
      var my = e.changedTouches[0].clientY - ly;
      lx = ly = null;
      if (window.__doDragging || document.body.classList.contains("do-dragging")) return;
      if (Math.abs(mx) < 48 || Math.abs(mx) < Math.abs(my) * 1.5) return;
      var n = PANEL_IDS.length;
      var at = PANEL_IDS.indexOf(localStorage.getItem(MTAB_KEY) || PANEL_IDS[0]);
      if (at < 0) at = 0;
      setMobileTab(PANEL_IDS[((at + (mx < 0 ? 1 : -1)) % n + n) % n]);
    }, { passive: true });
  })();

