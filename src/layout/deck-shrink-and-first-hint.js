  // Reading a long list on a phone should not happen through a letterbox.
  //
  // The cards do not vanish. That was tried, and vanishing does not read as
  // "more room" — it reads as the app having lost them, because the fan is
  // what the app looks like and it is how you change list. They CONDENSE
  // instead: push the list up and the fan shrinks toward a strip that still
  // carries the colour, the name and the tap target, and about half its
  // height goes to the list. Come back to the top and it grows again.
  // Nothing ever leaves the screen.
  //
  // It is driven by the GESTURE — wheel deltas and finger travel — and not
  // by scrollTop. Changing the fan's height changes the list's height, so
  // the element reports a scroll of its own accord; reacting to that put
  // the cards in a loop, flapping in and out (at 375x667 the fan measured
  // 1px mid-swing). A finger only ever moves because somebody moved it.
  (function () {
    var k = 0;            // 0 = the whole deck showing, 1 = put away
    var RANGE = 130;      // finger travel, in px, from one to the other

    // pointer:coarse as well as width: a narrow laptop window shows the
    // tab row instead of the deck, and has nothing to condense.
    function isPhone() {
      return window.matchMedia("(max-width: 600px) and (pointer: coarse)").matches;
    }

    function listFrom(node) {
      while (node && node !== panelsRoot) {
        if (node.className && typeof node.className === "string" &&
            /\b(task-list|note-list|run-list)\b/.test(node.className)) return node;
        node = node.parentElement;
      }
      return null;
    }

    // The number is kept here and the deck is told it. What the deck does
    // with it — how tall the strip is, how the height gets there — is the
    // deck's business, and it never condenses what it could not measure.
    function setK(next, el) {
      next = Math.max(0, Math.min(1, next));
      // Nothing to buy if the list already fits: condensing the cards to
      // reveal empty space would be movement for its own sake.
      if (next > k && el && el.scrollHeight <= el.clientHeight + 4) return;
      if (next === k) return;
      // small steps are not worth a layout — but the two ends always are,
      // or a slow drag could stop a hair short of either
      if (Math.abs(next - k) < 0.015 && next !== 0 && next !== 1) return;
      k = next;
      deck.condense(k);
    }

    // Lifting a thumb halfway used to leave the cards halfway, which reads
    // as the app not having finished rather than as a position you chose.
    // So a release settles to one state or the other, and the threshold is
    // low: having started to condense them at all, you meant to.
    function snap() {
      setK(k >= 0.3 ? 1 : 0);
    }

    // The handle on the open card. All or nothing, never a half state,
    // because a tap carries no distance to be proportional to.
    //
    // No list is passed, so the "does this list even overflow" guard does
    // not apply: that guard is there to stop a drag moving the cards as a
    // side effect of scrolling a list that fits. A tap is not a side
    // effect, and a control that silently does nothing is worse than one
    // that shows you empty space.
    toggleFanCondense = function () {
      setK(k > 0.5 ? 0 : 1);
    };
    // The deck's own gestures: a drag up or down on the cards themselves.
    condenseTo = function (v) { setK(v); };
    condenseAt = function () { return k; };

    panelsRoot.addEventListener("wheel", function (e) {
      if (!isPhone()) return;
      var el = listFrom(e.target);
      if (!el) return;
      setK(k + e.deltaY / RANGE, el);
      wheelSnap();
    }, { passive: true });

    var fromY = null, fromK = 0;
    panelsRoot.addEventListener("touchstart", function (e) {
      fromY = e.touches.length === 1 ? e.touches[0].clientY : null;
      fromK = k;
    }, { passive: true });

    panelsRoot.addEventListener("touchmove", function (e) {
      if (!isPhone() || fromY === null || window.__doDragging) return;
      var el = listFrom(e.target);
      if (!el) return;
      // Proportional to the travel, so the deck follows the thumb instead
      // of snapping at a threshold. Its spring damps it into a glide.
      setK(fromK + (fromY - e.touches[0].clientY) / RANGE, el);
    }, { passive: true });

    panelsRoot.addEventListener("touchend", function () {
      if (fromY !== null) snap();
      fromY = null;
    }, { passive: true });

    // A wheel has no release to listen for, so the settle waits for the
    // scrolling to stop.
    var wheelIdle = null;
    function wheelSnap() {
      clearTimeout(wheelIdle);
      wheelIdle = setTimeout(snap, 180);
    }

    // Changing list starts you at the top of a different one, so the cards
    // come back out.
    untuckFan = function () { if (k !== 0) { k = 0; deck.condense(0); } };

  })();

  // ── First run: show that the cards turn ─────────────────
  // A fan of cards doesn't announce that it is a carousel — the shoulders
  // read as decoration until something moves. Once, on the first phone
  // visit, the next card is drawn part of the way forward and let go,
  // twice. Motion is the only honest way to teach a gesture; a label would
  // sit there forever describing one.
  // A new key: the deck does more than the fan did, so somebody who was
  // shown the old hint has not been shown this.
  var FAN_HINT_KEY = "dia_todo_deck_hint_v1";
  var fanHintTimers = [];

  function fanHintSeen() {
    try { return localStorage.getItem(FAN_HINT_KEY) === "1"; } catch (e) { return true; }
  }

  function cancelFanHint() {
    if (!fanHintTimers.length) return;
    fanHintTimers.forEach(clearTimeout);
    fanHintTimers = [];
    deck.nudge(0);
    var c = fanRoot.querySelector(".fan-hint");
    if (c) c.parentNode.removeChild(c);
  }

  function playFanHint(activeId) {
    if (fanHintSeen() || PANEL_IDS.length < 2) return;
    // the guide comes first; the cards are shown turning once it is shut
    if (document.body.classList.contains("guide-open")) return;
    // Built on every layout, visible only on a phone — and the hint has no
    // meaning where the cards are not on screen.
    if (fanRoot.offsetParent === null) return;
    try { localStorage.setItem(FAN_HINT_KEY, "1"); } catch (e) {}
    // Somebody who has asked for less motion is not shown more of it, and
    // is not given a still caption as a consolation prize either.
    if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    var caption = el("div", "fan-hint", "swipe · or tap for every list");
    fanRoot.appendChild(caption);

    // A negative offset is the direction a thumb travels to bring the next
    // card forward — the same sign the drag uses. The front card leans out
    // of the way, the next one starts up out of the pile, and both are let
    // go: the springs do the rest.
    var frames = [
      [0,    function () { caption.classList.add("on"); deck.nudge(-0.44); }],
      [640,  function () { deck.nudge(0); }],
      [1250, function () { deck.nudge(-0.44); }],
      [1890, function () { deck.nudge(0); }],
      [2500, function () { caption.classList.remove("on"); }],
      [2950, function () { cancelFanHint(); }]
    ];
    frames.forEach(function (f) {
      fanHintTimers.push(setTimeout(f[1], f[0]));
    });
  }


