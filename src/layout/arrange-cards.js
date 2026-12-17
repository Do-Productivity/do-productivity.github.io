  // ── Arranging the cards (1.8) ────────────────────────────
  // Hold a card in the deck (or tap "Arrange & pin" in Colours & more) and
  // the cards are laid out one under the other, in their own colours, to be
  // put in any order by hand. The bookmark in a card's corner pins it, or
  // lets it go: a pinned card stays in the place it was dragged to, and the
  // others go round it (Ahmed, 17 Dec 2026: "choose pin or not ... the pin
  // option pin it to the location the user moves it to").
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
    var pinned = ids.filter(function (id) { return pinOf(id); });
    var dirty = false;

    var ov = mk("div", "arrange");
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-label", "Arrange cards");
    var head = mk("div", "ar-head");
    var ttl = mk("span", "ar-title", "Arrange cards");
    ttl.appendChild(mk("span", "ar-dot", "."));
    head.appendChild(ttl);
    head.appendChild(mk("div", "ar-hint", "Hold a card, then drag it up or down. Tap its bookmark to pin it where it is."));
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

    function isPinned(id) { return pinned.indexOf(id) >= 0; }
    function keep() {
      storeArrangement(ids, pinned);
      dirty = true;
    }
    // The order after card `id` is dropped on place `to`. The other pinned
    // cards keep their places and the rest go round them. A pinned card
    // dropped on another pinned card's place changes places with it; a card
    // that is not pinned lands on the free place nearest to where it was let go.
    function moved(id, to) {
      var n = ids.length, from = ids.indexOf(id), slots = new Array(n);
      ids.forEach(function (x, i) { if (x !== id && isPinned(x)) slots[i] = x; });
      if (slots[to]) {
        if (isPinned(id)) { slots[from] = slots[to]; slots[to] = null; }
        else {
          var best = -1;
          for (var i = 0; i < n; i++) {
            if (slots[i]) continue;
            if (best < 0 || Math.abs(i - to) < Math.abs(best - to) ||
              (Math.abs(i - to) === Math.abs(best - to) && Math.abs(i - from) < Math.abs(best - from))) best = i;
          }
          to = best;
        }
      }
      slots[to] = id;
      var rest = ids.filter(function (x) { return slots.indexOf(x) < 0; }), k = 0;
      for (var j = 0; j < n; j++) if (!slots[j]) slots[j] = rest[k++];
      return slots;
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
        var on = isPinned(id);
        var card = mk("div", "ar-card" + (on ? " pinned" : ""));
        card.style.setProperty("--ca", t.a);
        card.style.setProperty("--cb", t.b);
        card._id = id;
        var name = mk("span", "ar-name", meta.title);
        name.appendChild(mk("span", "ar-ndot", "."));
        card.appendChild(name);
        var sub = mk("span", "ar-sub", on ? "Pinned here" : meta.sub);
        card.appendChild(sub);
        var pb = mk("button", "ar-pin");
        pb.setAttribute("aria-label", on ? "Unpin" : "Pin");
        pb.setAttribute("aria-pressed", on ? "true" : "false");
        // one tap pins the card where it is, another lets it go
        pb.addEventListener("click", function (e) {
          e.stopPropagation();
          var now = !isPinned(id);
          pinned = pinned.filter(function (x) { return x !== id; });
          if (now) pinned.push(id);
          haptic(now ? "MEDIUM" : "LIGHT");
          card.classList.toggle("pinned", now);
          sub.textContent = now ? "Pinned here" : meta.sub;
          pb.setAttribute("aria-label", now ? "Unpin" : "Pin");
          pb.setAttribute("aria-pressed", now ? "true" : "false");
          keep();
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
    function onControl(t) { return t.closest && t.closest(".ar-pin"); }

    function begin(card, y) {
      var cards = [].slice.call(list.querySelectorAll(".ar-card"));
      var from = cards.indexOf(card);
      if (from < 0) return;
      var slot = cards.length > 1 ? cards[1].offsetTop - cards[0].offsetTop : card.offsetHeight;
      drag = { card: card, cards: cards, from: from, to: from, land: from, after: null, y0: y, y: y, slot: slot, scroll0: list.scrollTop };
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
        // every other card slides to where it would be if this one were let go now
        var after = moved(drag.card._id, to);
        drag.after = after;
        drag.land = after.indexOf(drag.card._id);
        drag.cards.forEach(function (c, i) {
          if (c === drag.card) return;
          var shift = (after.indexOf(c._id) - i) * drag.slot;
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
      d.card.style.transform = "translate3d(0," + (d.land - d.from) * d.slot + "px,0)";
      setTimeout(function () {
        list.classList.add("still");
        d.cards.forEach(function (c) { c.style.transform = ""; });
        d.card.classList.remove("landing");
        list.classList.remove("dragging");
        if (d.after && d.after.join(",") !== ids.join(",")) {
          ids = d.after;
          keep();
          // the cards themselves are put in the new order, none drawn again
          ids.forEach(function (id) {
            for (var i = 0; i < d.cards.length; i++) if (d.cards[i]._id === id) { list.appendChild(d.cards[i]); break; }
          });
        }
        void list.offsetWidth;
        list.classList.remove("still");
      }, 190);
    }

    list.addEventListener("touchstart", function (e) {
      if (drag || e.touches.length > 1 || onControl(e.target)) return;
      var card = e.target.closest && e.target.closest(".ar-card");
      if (!card) return;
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
      if (!card) return;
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
