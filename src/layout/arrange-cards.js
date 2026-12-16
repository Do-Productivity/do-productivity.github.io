  // ── Arranging the cards (1.8) ────────────────────────────
  // Hold a card in the deck (or tap "Arrange & pin" in Colours & more) and
  // the cards are laid out one under the other, in their own colours, to be
  // put in any order and pinned to the top or the bottom with the bookmark
  // in their corner (Ahmed, 16 Dec 2026). Pinned cards stay at their end.
  //
  // Lessons from his Duo: Done is a wide button at the foot, clear of the
  // screen's edges (unfolded, the status column runs down the right side,
  // over where a top-right Done was). The cards shrink to fit the screen so
  // all of them can be seen; when even that is not enough the list scrolls
  // with an ordinary swipe, and a card is only taken up once it has been
  // held for a moment. Changes are kept at once, but the deck and the
  // columns are dealt again only on Done, so a drag never waits on them.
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
    var dirty = false;

    var ov = mk("div", "arrange");
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-label", "Arrange cards");
    var head = mk("div", "ar-head");
    var ttl = mk("span", "ar-title", "Arrange cards");
    ttl.appendChild(mk("span", "ar-dot", "."));
    head.appendChild(ttl);
    head.appendChild(mk("div", "ar-hint", "Hold a card, then drag it up or down. Tap its bookmark to pin it to the top or the bottom."));
    ov.appendChild(head);
    var list = mk("div", "ar-list");
    ov.appendChild(list);
    var foot = mk("div", "ar-foot");
    var done = mk("button", "ar-done", "Done");
    foot.appendChild(done);
    ov.appendChild(foot);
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
      storeArrangement(ids, pins);
      dirty = true;
    }

    function closeMenus() {
      [].forEach.call(list.querySelectorAll(".ar-menu"), function (m) { m.parentNode.classList.remove("menu-open"); m.remove(); });
    }

    // as tall as fits, so every card can be seen without scrolling
    function fit() {
      var n = ids.length || 1, gap = 9;
      var room = list.clientHeight - 8;
      var h = Math.floor((room - gap * (n - 1)) / n);
      list.style.setProperty("--arh", Math.max(52, Math.min(78, h)) + "px");
      list.classList.toggle("tight", h < 66);
    }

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
        var where = pinned(id);
        card.appendChild(mk("span", "ar-sub", where ? (where === "top" ? "Pinned to the top" : "Pinned to the bottom") : meta.sub));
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
                // unpinned: it stays near where it was, just past the pinned ones
                var lastTop = 0;
                ids.forEach(function (x, i) { if (pins.top.indexOf(x) >= 0) lastTop = i + 1; });
                ids.splice(lastTop, 0, id);
              }
              keep();
              draw();
            });
            menu.appendChild(b);
          });
          card.appendChild(menu);
          card.classList.add("menu-open");     // above the card under it
          // the menu opens upwards when there is no room under the card
          var lr = list.getBoundingClientRect(), mr = menu.getBoundingClientRect();
          if (mr.bottom > lr.bottom) menu.classList.add("up");
        });
        card.appendChild(pb);
        if (id === focusId) card.classList.add("focus");
        list.appendChild(card);
      });
      fit();
    }
    draw();
    focusId = null;   // only the first drawing marks the card that was held
    window.addEventListener("resize", fit);

    // ── dragging ──
    // A touch becomes a drag only after it has been held still for a
    // moment; before that it is the list's to scroll. A mouse drags at once.
    var drag = null, pending = null, raf = 0;
    function onControl(t) { return t.closest && t.closest(".ar-pin, .ar-menu"); }

    function begin(card, y) {
      closeMenus();
      var cards = [].slice.call(list.querySelectorAll(".ar-card"));
      var from = cards.indexOf(card);
      if (from < 0) return;
      var slot = cards.length > 1 ? cards[1].offsetTop - cards[0].offsetTop : card.offsetHeight;
      drag = { card: card, cards: cards, from: from, to: from, y0: y, y: y, slot: slot, scroll0: list.scrollTop };
      card.classList.add("lifted");
      list.classList.add("dragging");
      haptic("MEDIUM");
      loop();
    }
    function loop() {
      if (!drag) return;
      // near an edge of the list, it scrolls along under the finger
      var lr = list.getBoundingClientRect();
      if (drag.y < lr.top + 44) list.scrollTop -= Math.ceil((lr.top + 44 - drag.y) / 6);
      else if (drag.y > lr.bottom - 44) list.scrollTop += Math.ceil((drag.y - lr.bottom + 44) / 6);
      var dy = drag.y - drag.y0 + (list.scrollTop - drag.scroll0);
      var lo = -drag.from * drag.slot, hi = (drag.cards.length - 1 - drag.from) * drag.slot;
      dy = Math.max(lo - 12, Math.min(hi + 12, dy));
      drag.card.style.transform = "translate3d(0," + dy + "px,0) scale(1.02)";
      var to = Math.max(0, Math.min(drag.cards.length - 1, drag.from + Math.round(dy / drag.slot)));
      if (to !== drag.to) {
        drag.to = to;
        haptic("LIGHT");
        drag.cards.forEach(function (c, i) {
          if (c === drag.card) return;
          var shift = 0;
          if (drag.from < to && i > drag.from && i <= to) shift = -drag.slot;
          if (drag.from > to && i < drag.from && i >= to) shift = drag.slot;
          c.style.transform = shift ? "translate3d(0," + shift + "px,0)" : "";
        });
      }
      raf = requestAnimationFrame(loop);
    }
    function finish() {
      if (!drag) return;
      var d = drag;
      drag = null;
      cancelAnimationFrame(raf);
      // it glides into its place, and only then is the list put in order
      d.card.classList.remove("lifted");
      d.card.classList.add("landing");
      d.card.style.transform = "translate3d(0," + (d.to - d.from) * d.slot + "px,0)";
      setTimeout(function () {
        list.classList.add("still");
        d.cards.forEach(function (c) { c.style.transform = ""; });
        d.card.classList.remove("landing");
        list.classList.remove("dragging");
        if (d.to !== d.from) {
          var moving = d.card._id;
          ids = ids.filter(function (x) { return x !== moving; });
          ids.splice(d.to, 0, moving);
          var before = ids.join(",");
          keep();
          if (ids.join(",") !== before) draw();          // it tried to pass a pinned card
          else list.insertBefore(d.card, list.children[d.to + (d.to > d.from ? 1 : 0)] || null);
        }
        void list.offsetWidth;
        list.classList.remove("still");
      }, 190);
    }

    list.addEventListener("touchstart", function (e) {
      if (drag || e.touches.length > 1 || onControl(e.target)) return;
      var card = e.target.closest && e.target.closest(".ar-card");
      if (!card) { closeMenus(); return; }
      var t = e.touches[0];
      pending = { card: card, x: t.clientX, y: t.clientY, timer: setTimeout(function () {
        if (pending) { var p = pending; pending = null; begin(p.card, p.y); }
      }, 170) };
    }, { passive: true });
    list.addEventListener("touchmove", function (e) {
      var t = e.touches[0];
      if (drag) { e.preventDefault(); drag.y = t.clientY; return; }
      if (pending && (Math.abs(t.clientY - pending.y) > 8 || Math.abs(t.clientX - pending.x) > 8)) {
        clearTimeout(pending.timer); pending = null;   // a swipe: the list scrolls
      }
    }, { passive: false });
    function touchEnd() {
      if (pending) { clearTimeout(pending.timer); pending = null; }
      finish();
    }
    list.addEventListener("touchend", touchEnd);
    list.addEventListener("touchcancel", touchEnd);
    // a mouse (the web, an iPad with a trackpad)
    list.addEventListener("mousedown", function (e) {
      if (e.button !== 0 || drag || onControl(e.target)) return;
      var card = e.target.closest && e.target.closest(".ar-card");
      if (!card) { closeMenus(); return; }
      e.preventDefault();
      var y0 = e.clientY, started = false;
      function mm(ev) {
        if (!started && Math.abs(ev.clientY - y0) > 4) { started = true; begin(card, y0); }
        if (drag) drag.y = ev.clientY;
      }
      function mu() {
        window.removeEventListener("mousemove", mm);
        window.removeEventListener("mouseup", mu);
        finish();
      }
      window.addEventListener("mousemove", mm);
      window.addEventListener("mouseup", mu);
    });

    function close() {
      if (!arrangeOpen) return;
      arrangeOpen = null;
      if (drag) finish();
      window.removeEventListener("resize", fit);
      document.body.classList.remove("arranging");
      ov.classList.remove("show");
      if (dirty) applyArrangement();
      setTimeout(function () { ov.remove(); }, 220);
    }
    done.addEventListener("click", function () { haptic("LIGHT"); close(); });
    document.addEventListener("keydown", function esc(e) {
      if (!arrangeOpen) { document.removeEventListener("keydown", esc); return; }
      if (e.key === "Escape") close();
    });
  }
