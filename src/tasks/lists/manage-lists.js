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
    function save() {
      var t = name.value.trim();
      if (!t && !cur.builtin) { name.focus(); return; }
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
      // 1.8: pin to the top or the bottom; a pinned card wears the bookmark
      var pinned = pinOf(id);
      if (pinned) tile.classList.add("pinned");
      if (meta.custom) tile.classList.add("can-remove");
      var pb = el("button", "pt-pin");
      pb.setAttribute("aria-label", pinned ? (pinned === "top" ? "Pinned to the top" : "Pinned to the bottom") : "Pin");
      pb.title = pinned ? (pinned === "top" ? "Pinned to the top" : "Pinned to the bottom") : "Pin";
      pb.addEventListener("click", function (e) {
        e.stopPropagation();
        var open = tile.querySelector(".pt-pinmenu");
        [].forEach.call(grid.querySelectorAll(".pt-pinmenu"), function (m) { m.remove(); });
        if (open) return;
        var menu = el("div", "pt-pinmenu");
        [["top", "Pin to top"], ["bottom", "Pin to bottom"], ["", "Unpin"]].forEach(function (o) {
          if (o[0] === "" && !pinned) return;
          var b = el("button", o[0] === pinned ? "on" : "", o[1]);
          b.addEventListener("click", function (ev) {
            ev.stopPropagation();
            setPin(id, o[0]);
            flashStatus(o[0] === "top" ? T("Pinned to the top.") : o[0] === "bottom" ? T("Pinned to the bottom.") : T("Unpinned."));
            openCardPicker();          // drawn again, in the new order
          });
          menu.appendChild(b);
        });
        menu.addEventListener("click", function (ev) { ev.stopPropagation(); });
        tile.appendChild(menu);
      });
      tile.appendChild(pb);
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

    markCardStyle();
    document.getElementById("card-picker").classList.add("show");
  }

  // ── Adding and removing lists ────────────────────────────

  function newListId() {
    return "l" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function createList(title, sub, tintName) {
    if (!mayAdd("+list")) return;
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
    if (teamIsShared(id)) { flashStatus("This list is shared. Tap Shared at its foot, then leave it or stop sharing, before deleting it."); return; }
    var n = loadTasks(keyForListId(id)).filter(function (t) { return !t.deleted; }).length;
    if (!confirm("Delete the list \u201c" + title + "\u201d?" +
                 (n ? "\n\n" + n + " task(s) in it go too." : "") +
                 "\n\nThis removes it from every synced device.")) return;
    // soft delete, so the removal travels to the other devices instead of
    // their copy simply reappearing on the next merge
    var lists = loadCustomLists().map(function (l) {
      if (l.id !== id) return l;
      l.deleted = true;
      l.deletedAt = Date.now();
      l.mt = Date.now();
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
    document.getElementById("nl-create").onclick = function () {
      var name = document.getElementById("nl-name").value.trim();
      if (!name) { document.getElementById("nl-name").focus(); return; }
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
  function openCardStyles() {
    drawCardStyles(document.getElementById("style-grid"), function () { closeCardStyles(); deck.close(); });
    document.getElementById("style-modal").classList.add("show");
  }
  // the same photo, from the place people look for how a card looks
  document.getElementById("style-photo").addEventListener("click", function () {
    closeCardStyles();
    openTintSheet(localStorage.getItem(MTAB_KEY) || PANEL_IDS[0]);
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
      lx = e.touches[0].clientX;
      ly = e.touches[0].clientY;
    }, { passive: true });

    panelsRoot.addEventListener("touchend", function (e) {
      if (lx === null) return;
      var mx = e.changedTouches[0].clientX - lx;
      var my = e.changedTouches[0].clientY - ly;
      lx = ly = null;
      if (Math.abs(mx) < 48 || Math.abs(mx) < Math.abs(my) * 1.5) return;
      var n = PANEL_IDS.length;
      var at = PANEL_IDS.indexOf(localStorage.getItem(MTAB_KEY) || PANEL_IDS[0]);
      if (at < 0) at = 0;
      setMobileTab(PANEL_IDS[((at + (mx < 0 ? 1 : -1)) % n + n) % n]);
    }, { passive: true });
  })();

