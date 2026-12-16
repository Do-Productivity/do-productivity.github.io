  // ── Arranging the cards (1.8) ────────────────────────────
  // Hold a card in the deck (or tap "Arrange & pin" in Colours & more) and
  // the cards are laid out one under the other, in their own colours, to be
  // put in any order by dragging, and pinned to the top or the bottom with
  // the bookmark in their corner (Ahmed, 16 Dec 2026). Every change is kept
  // the moment it is made; Done only closes. Pinned cards stay at their end.
  var arrangeOpen = null;

  function openArrange(focusId) {
    if (arrangeOpen) return;
    function mk(tag, cls, text) {
      var n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text != null) n.textContent = text;
      return n;
    }
    var ids = PANEL_IDS.slice();
    var pins = loadPins();

    var ov = mk("div", "arrange");
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-label", "Arrange cards");
    var head = mk("div", "ar-head");
    var ttl = mk("span", "ar-title", "Arrange cards");
    ttl.appendChild(mk("span", "ar-dot", "."));
    var done = mk("button", "ar-done", "Done");
    head.appendChild(ttl);
    head.appendChild(done);
    ov.appendChild(head);
    ov.appendChild(mk("div", "ar-hint", "Drag a card up or down to move it. Tap its bookmark to pin it to the top or the bottom."));
    var list = mk("div", "ar-list");
    ov.appendChild(list);
    document.body.appendChild(ov);
    document.body.classList.add("arranging");
    arrangeOpen = ov;
    void ov.offsetWidth;                 // laid out first, so it fades in
    ov.classList.add("show");

    function pinned(id) { return pins.top.indexOf(id) >= 0 ? "top" : pins.bottom.indexOf(id) >= 0 ? "bottom" : ""; }

    // pinned cards to their ends, the pins kept in the order they are shown
    function settle() {
      var tops = ids.filter(function (id) { return pins.top.indexOf(id) >= 0; });
      var bots = ids.filter(function (id) { return pins.bottom.indexOf(id) >= 0; });
      ids = tops.concat(ids.filter(function (id) { return tops.indexOf(id) < 0 && bots.indexOf(id) < 0; }), bots);
      pins = { top: tops, bottom: bots };
    }
    function keep() {
      settle();
      saveArrangement(ids, pins);
      draw();
    }

    function closeMenus() { [].forEach.call(list.querySelectorAll(".ar-menu"), function (m) { m.remove(); }); }

    function draw() {
      list.textContent = "";
      ids.forEach(function (id) {
        var meta = PANEL_META[id];
        if (!meta) return;
        var t = tint(meta.tint);
        var card = mk("div", "ar-card" + (pinned(id) ? " pinned" : ""));
        card.style.setProperty("--ca", t.a);
        card.style.setProperty("--cb", t.b);
        card._id = id;
        var name = mk("span", "ar-name", meta.title);
        name.appendChild(mk("span", "ar-ndot", "."));
        card.appendChild(name);
        card.appendChild(mk("span", "ar-sub", meta.sub));
        var where = pinned(id);
        if (where) card.appendChild(mk("span", "ar-where", where === "top" ? "Pinned to the top" : "Pinned to the bottom"));
        var pb = mk("button", "ar-pin");
        pb.setAttribute("aria-label", where ? (where === "top" ? "Pinned to the top" : "Pinned to the bottom") : "Pin");
        pb.addEventListener("click", function (e) {
          e.stopPropagation();
          var had = card.querySelector(".ar-menu");
          closeMenus();
          if (had) return;
          var menu = mk("div", "ar-menu");
          [["top", "Pin to top"], ["bottom", "Pin to bottom"], ["", "Unpin"]].forEach(function (o) {
            if (o[0] === "" && !where) return;
            var b = mk("button", o[0] === where ? "on" : "", o[1]);
            b.addEventListener("click", function (ev) {
              ev.stopPropagation();
              haptic("LIGHT");
              pins.top = pins.top.filter(function (x) { return x !== id; });
              pins.bottom = pins.bottom.filter(function (x) { return x !== id; });
              ids = ids.filter(function (x) { return x !== id; });
              if (o[0] === "top") { pins.top.unshift(id); ids.unshift(id); }
              else if (o[0] === "bottom") { pins.bottom.push(id); ids.push(id); }
              else {
                // unpinned: it stays where it was, just past the pinned ones
                var lastTop = 0;
                ids.forEach(function (x, i) { if (pins.top.indexOf(x) >= 0) lastTop = i + 1; });
                ids.splice(lastTop, 0, id);
              }
              keep();
            });
            menu.appendChild(b);
          });
          menu.addEventListener("pointerdown", function (ev) { ev.stopPropagation(); });
          card.appendChild(menu);
        });
        pb.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
        card.appendChild(pb);
        if (id === focusId) card.classList.add("focus");
        list.appendChild(card);
      });
    }
    draw();
    focusId = null;   // only the first drawing marks the card that was held

    // ── dragging ──
    var drag = null;
    list.addEventListener("pointerdown", function (e) {
      if (drag || !e.isPrimary) return;
      var card = e.target.closest && e.target.closest(".ar-card");
      if (!card) { closeMenus(); return; }
      closeMenus();
      var cards = [].slice.call(list.querySelectorAll(".ar-card"));
      var from = cards.indexOf(card);
      var r0 = cards[0].getBoundingClientRect();
      var slot = cards.length > 1 ? cards[1].getBoundingClientRect().top - r0.top : r0.height;
      drag = { id: e.pointerId, card: card, cards: cards, from: from, to: from, y0: e.clientY,
               slot: slot, scroll0: list.scrollTop, moved: false };
      try { list.setPointerCapture(e.pointerId); } catch (err) {}
    });
    list.addEventListener("pointermove", function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var dy = e.clientY - drag.y0 + (list.scrollTop - drag.scroll0);
      if (!drag.moved) {
        if (Math.abs(dy) < 6) return;
        drag.moved = true;
        drag.card.classList.add("lifted");
        list.classList.add("dragging");
        haptic("LIGHT");
      }
      drag.card.style.transform = "translateY(" + dy + "px) scale(1.03)";
      var to = Math.max(0, Math.min(drag.cards.length - 1, drag.from + Math.round(dy / drag.slot)));
      if (to !== drag.to) { drag.to = to; haptic("LIGHT"); }
      drag.cards.forEach(function (c, i) {
        if (c === drag.card) return;
        var shift = 0;
        if (drag.from < to && i > drag.from && i <= to) shift = -drag.slot;
        if (drag.from > to && i < drag.from && i >= to) shift = drag.slot;
        c.style.transform = shift ? "translateY(" + shift + "px)" : "";
      });
      // near an edge of the list, it scrolls along under the finger
      var lr = list.getBoundingClientRect();
      if (e.clientY < lr.top + 40) list.scrollTop -= 8;
      else if (e.clientY > lr.bottom - 40) list.scrollTop += 8;
    });
    function drop(e) {
      if (!drag || e.pointerId !== drag.id) return;
      var d = drag;
      drag = null;
      try { list.releasePointerCapture(e.pointerId); } catch (err) {}
      list.classList.remove("dragging");
      if (!d.moved) return;
      var moving = d.card._id;
      ids = ids.filter(function (x) { return x !== moving; });
      ids.splice(d.to, 0, moving);
      keep();
    }
    list.addEventListener("pointerup", drop);
    list.addEventListener("pointercancel", drop);

    function close() {
      if (!arrangeOpen) return;
      arrangeOpen = null;
      document.body.classList.remove("arranging");
      ov.classList.remove("show");
      setTimeout(function () { ov.remove(); }, 220);
    }
    done.addEventListener("click", function () { haptic("LIGHT"); close(); });
    ov.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });
  }
