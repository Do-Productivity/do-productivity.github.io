  // ── The deck ─────────────────────────────────────────────
  // The lists as a wallet of cards. The open one is face up; the rest wait
  // in a pile under it with their top edges showing. Push the front card
  // aside and the next rises out of the pile. Tap the deck and it spreads
  // down the screen so every card can be seen and one picked.
  //
  // The counts live on the panels themselves, so read them from there rather
  // than keeping a second tally that could drift.
  var fanRoot = document.getElementById("card-fan");

  function panelCount(id) {
    var panel = panelEl(id);
    var badge = panel && panel.querySelector(".panel-count");
    return badge ? badge.textContent.trim() : "0";
  }

  var fanBuilt = "";
  // Set once the condense is wired, further down. The deck calls them; it
  // does not own how much of itself is put away, because the list's own
  // scrolling drives that too.
  var untuckFan = function () {};
  var toggleFanCondense = function () {};
  var condenseTo = function () {};
  var condenseAt = function () { return 0; };

  // A tap you can feel. Only the phone has a motor to do it with, and the
  // web build is simply not told: there is no fallback worth having.
  function haptic(style) {
    var H = plug("Haptics");
    if (!H || !H.impact) return;
    try {
      var p = H.impact({ style: style || "LIGHT" });
      if (p && p.catch) p.catch(function () {});
    } catch (e) { /* a missing buzz is not an error */ }
  }

  var deck = (function () {
    // Every card keeps where it is, how fast it is going and where it has
    // been told to go, on each of four axes. A frame moves it towards the
    // target as a damped spring. That is the whole engine: a card that is
    // let go mid-flight carries on from the speed it had, a card that is
    // re-aimed mid-flight just turns, and nothing ever has to be told that
    // an animation was interrupted, because there are no animations — only
    // positions and targets.
    var cards = [];
    var stage = null, head = null, foot = null;
    var active = 0;
    var mode = "dock";            // "dock" | "open" | "closing"
    var fixed = false;            // the stage is the screen, not the box
    var placed = false;           // has it ever been on screen to be measured
    var fresh = false;            // just built: the first placing is a deal

    var W = 0, CW = 0, CH = 0, X0 = 0, tuck = 0, strip = 56;
    var ox = 0, oy = 0;           // where the box sits on the screen
    var TOP = 0, SPREAD = 0, scroll = 0, scrollMax = 0, VW = 0;
    // Spread out on a folded Duo, the cards wrap round the status pill. A
    // card whose top is still beside the pill keeps to its left (scale OS);
    // one that starts below it takes the whole width (scale OSW). OL is the
    // left margin, OLIM the height below which a card may be wide.
    var OL = 0, OS = 1, OSW = 1, OLIM = 0;

    function openAll(spread, sc) {
      var over = sc < 0 ? -sc : 0, out = [];
      var y = TOP + over * 0.5 - (sc > 0 ? sc : 0);
      for (var i = 0; i < cards.length; i++) {
        var k = (OSW > OS && y >= OLIM) ? OSW : OS;
        out.push({ x: OL - CW * (1 - k) / 2, y: y, s: k });
        y += (spread + over * 0.16) * k;
      }
      return out;
    }
    // where the last card ends, for a given spacing, with nothing scrolled
    function openBottom(spread) {
      var all = openAll(spread, 0), last = all[all.length - 1];
      return last ? last.y + CH * last.s : TOP;
    }
    var closedAt = 0;

    // ── Many lists: the wave ──────────────────────────────
    // When the cards no longer fit down the screen at a readable spacing
    // they are not scrolled, they are all shown as slim strips, and the one
    // under the finger opens up. `lens` is which card that is, in cards,
    // and it is allowed to be between two. `hot` is the one a let-go picks.
    var many = false, lens = 0, hot = -1, WAVE = 0, waveShift = 0, fingerY = null;
    var WIDE = 70, SLIM = 29;
    function bump(d) { return Math.exp(-d * d / 0.9); }
    function waveAt(F) {
      var n = cards.length, sum = 0, i, gaps = [], at = [], y = 0;
      for (i = 0; i < n; i++) { gaps.push(bump(i - F)); sum += gaps[i]; }
      var lo = clamp((WAVE - WIDE * sum) / n, SLIM, 64);
      for (i = 0; i < n; i++) { gaps[i] = lo + WIDE * gaps[i]; at.push(y); y += gaps[i]; }
      var h = clamp(F + 0.5, 0, n - 0.001), m = Math.floor(h);
      return { at: at, total: y, mid: at[m] + (h - m) * gaps[m] };
    }
    function waveTarget(i) {
      var w = waveNow || (waveNow = waveAt(lens));
      return { x: OL + CW * (OS - 1) / 2, y: TOP + w.at[i] - waveShift, s: OS * (0.93 + 0.07 * bump(i - lens)) };
    }
    var waveNow = null;
    function setLens(F) {
      lens = F; waveNow = waveAt(F);
      var over = waveNow.total - WAVE;
      waveShift = over > 1 ? clamp(waveNow.mid - (fingerY === null ? WAVE / 2 : fingerY - TOP), 0, over) : 0;
    }
    // which card a finger at this height means
    function lensFor(y) {
      var n = cards.length, want = clamp(y - TOP, 0, WAVE), F;
      if (waveAt(n / 2).total - WAVE > 1) F = want / WAVE * n - 0.5;
      else {
        var a = -0.5, b = n - 0.5;
        for (var k = 0; k < 16; k++) { var m = (a + b) / 2; if (waveAt(m).mid < want) a = m; else b = m; }
        F = (a + b) / 2;
      }
      F = clamp(F, 0, n - 1);
      // it lingers on a card and hurries between two, so one is always open
      var near = Math.round(F), d = F - near;
      return near + (d < 0 ? -1 : 1) * 0.5 * Math.pow(2 * Math.abs(d), 1.45);
    }
    function setHot(i) {
      if (i === hot) return;
      hot = i;
      if (cards[i]) cards[i].el.querySelector(".fc-next").textContent = firstIn(cards[i].id);
      cards.forEach(function (c, k) { c.el.classList.toggle("hot", k === hot); });
    }
    // The finger is at x, y: open up the card it is on.
    function glide(x, y) {
      var was = hot;
      fingerY = y;
      if (y < TOP - 18) { setHot(-1); retarget(); kick(); return; }   // up on the heading: none of them
      if (car) {
        var rows = Math.ceil((cards.length + GSKIP) / COLS);
        if (scrollMax > 0) scroll = scrollMax * clamp((y - TOP) / (WAVE || 1), 0, 1);
        var col = clamp(Math.floor((x - GM + GGAP / 2) / (CELL + GGAP)), 0, COLS - 1);
        var row = clamp(Math.floor((y - TOP + scroll + GGAP / 2) / SPREAD), 0, rows - 1);
        var best = cards.length - 1;
        for (var i = 0; i < cards.length; i++) if (gridSlot(i) === row * COLS + col) best = i;
        setHot(best);
      } else {
        setLens(lensFor(y));
        setHot(Math.round(lens));
      }
      if (hot !== was) haptic("LIGHT");
      retarget(); kick();
    }

    var cond = 0;                 // 0 = all of it showing, 1 = put away
    var hgt = { v: 0, vel: 0, t: 0 };
    var swipe = null;             // { dx } while the front card is pushed aside
    var press = null;             // the id of the card a finger is resting on
    var raf = 0, last = 0;

    // Two ways of laying the same cards out, and the reader picks.
    // "legacy" is the stack: the front card over a pile, spread down the
    // screen when tapped. "ios27" is the carousel: the front card in the
    // middle, its neighbours looking out from behind it on either side, and
    // a grid of every card when tapped. Same cards, same springs — only
    // where a card is told to go differs.
    var THEME_KEY = "dia_todo_decktheme_v2";
    // Two more since: "fan" holds the cards like a hand of playing cards, and
    // "row" lays them small, side by side, to give the list the room. Both are
    // the carousel's engine with a different answer to where a card goes, so
    // they carry its class as well as their own.
    var THEMES = ["legacy", "ios27", "fan", "row"];
    var theme = "ios27";
    try { var kept = localStorage.getItem(THEME_KEY) || localStorage.getItem("dia_todo_decktheme_v1"); if (THEMES.indexOf(kept) >= 0) theme = kept; } catch (e) {}
    var car = theme !== "legacy", RS = 1;
    function dress() {
      fanRoot.classList.toggle("theme-ios27", car);
      fanRoot.classList.toggle("theme-fan", theme === "fan");
      fanRoot.classList.toggle("theme-row", theme === "row");
    }
    dress();
    // The carousel is one number: which card is at the front, in cards,
    // and it is allowed to be between two. Everything else follows from it.
    var pos = 0, pv = 0, pt = 0, drawn = NaN;
    var OFF = 0, BULGE = 0, STEP = 1;
    var PK = 165, PD = 2 * 0.84 * Math.sqrt(165);
    var ticking = false, tickAt = 0;
    var squeezeNote = 0;
    var COLS = 2, CELL = 0, GSCALE = 1, GM = 18, GGAP = 12;
    // On a folded Duo the status pill sits over the right-hand cell of the
    // top row (or rows). GSKIP is how many rows lose that cell; the cards
    // flow past it.
    var GSKIP = 0;
    function gridSlot(i) {
      var slot = i;
      for (var r = 0; r < GSKIP; r++) if (slot >= r * COLS + (COLS - 1)) slot++;
      return slot;
    }

    // ── The finish ────────────────────────────────────────
    // A card is one colour with a fine shimmer in it, the way a coated metal
    // card is: flecks too small to see one by one, and a soft light that
    // wakes the ones it falls on. Both are drawn here once, as two small
    // pictures. After that nothing on a card is ever painted again while it
    // moves: the card and its light are only slid and turned, which is the
    // part of the work a phone can do without dropping a frame.
    (function () {
      try {
        var seed = 7, rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
        var pic = function (w, h, put) {
          var c = document.createElement("canvas"); c.width = w; c.height = h;
          var x = c.getContext("2d"), im = x.createImageData(w, h), p = im.data;
          for (var i = 0; i < w * h; i++) put(p, i * 4, i % w, Math.floor(i / w));
          x.putImageData(im, 0, 0);
          return c.toDataURL("image/png");
        };
        var flecks = pic(300, 300, function (p, o) {
          var n = rnd(), hi = n > 0.5;
          p[o] = p[o + 1] = p[o + 2] = hi ? 255 : 0;
          // most are barely there; one in forty is a spark
          p[o + 3] = n > 0.975 ? 72 : Math.round(Math.abs(n - 0.5) * 3) * 12;
        });
        var glow = pic(700, 280, function (p, o, x, y) {
          var dx = (x - 350) / 350, dy = (y - 140) / 140, q = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy));
          p[o] = p[o + 1] = p[o + 2] = 255;
          p[o + 3] = Math.round(q * q * (3 - 2 * q) * (52 + 62 * rnd() * rnd()) / 6) * 6;
        });
        var sheet = document.styleSheets[0];
        sheet.insertRule(".fan-card::after, .style-pic i::after { background-image: url(" + flecks + "); }", sheet.cssRules.length);
        sheet.insertRule(".fc-light { background-image: url(" + glow + "); }", sheet.cssRules.length);
      } catch (e) { /* plain colour, then */ }
    })();

    var GAP = 10;                 // between the front card and the pile
    var K = 250, ZETA = 0.8;      // stiffness, and how quickly it stops ringing
    var calm = window.matchMedia ? matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };

    function lerp(a, b, t) { return a + (b - a) * t; }
    function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
    // Resistance past the end of travel: the further you pull, the less of
    // it you get, so the edge is felt rather than hit.
    function rubber(d) { return 190 * (1 - 1 / (d * 0.55 / 190 + 1)); }

    // ── Geometry ──────────────────────────────────────────
    // However many lists there are, the pile is never more than four edges
    // deep: past that they stop being cards and become stripes.
    function edges() { return Math.min(4, cards.length - 1); }
    function peek() { return cards.length > 1 ? 9 : 0; }
    function fullHeight() {
      if (theme === "row") return CH * RS + 20 + tuck;
      if (theme === "fan") return CH + 22 + tuck;
      if (car) return CH + 14 + tuck;          // no pile underneath to make room for
      return CH + GAP + edges() * peek() + tuck;
    }
    function awayHeight() { return strip + tuck; }

    // Read off the page rather than assumed: the card's size is a clamp()
    // of the viewport, so it differs on every phone and changes when one is
    // unfolded. False means the deck is not on screen and there is nothing
    // to place — above 720px it is display:none and the tab row takes over.
    function measure() {
      if (!cards.length) return false;
      var w = fanRoot.clientWidth;
      if (!w) { W = 0; return false; }
      W = w;
      CW = theme === "fan" ? Math.min(Math.round(W * 0.74), 330) : car ? Math.min(Math.round(W * 0.84), 372) : Math.min(W, 430);
      X0 = (W - CW) / 2;
      fanRoot.style.setProperty("--deck-w", CW + "px");
      CH = cards[0].el.offsetHeight;
      if (car) {
        // a neighbour's outer edge lines up with the edge of the page
        OFF = Math.min(W / 2 - 0.42 * CW, CW * 0.3);
        // and on the way past each other two cards move apart by this much,
        // so one is never seen jumping through the other
        BULGE = Math.max(0, 0.46 * CW - 4 - 0.707 * OFF);
        // the front card leaves at very nearly the speed of the finger
        STEP = (OFF * Math.PI / 2 + BULGE * Math.PI) / 1.08;
        RS = 1;
        if (theme === "ios27") {
          // the next card waits at the edge of the page with this much showing
          OFF = W / 2 + CW / 2 - clamp(W * 0.09, 30, 44);
          STEP = OFF;
        } else if (theme === "fan") {
          OFF = CW * 0.2;
          BULGE = Math.max(0, 0.46 * CW - 0.707 * OFF);
          STEP = CW * 0.62;
        } else if (theme === "row") {
          // the open one is more than half the width, with a good piece of the next on both sides
          RS = clamp(W * 0.66, 222, 300) / CW;   // 0.58 / 196-262 until 17 Dec
          STEP = CW * RS + 9;
          fanRoot.style.setProperty("--gs", RS.toFixed(4));
        }
      }
      strip = theme === "row" ? 44 : clamp(Math.round(CH * 0.38), 48, 62);
      // how much of the box the page below lies over
      if (!fixed) {
        var b = fanRoot.getBoundingClientRect();
        var p = panelsRoot.getBoundingClientRect();
        tuck = p.height ? clamp(Math.round(b.bottom - p.top), 0, 28) : 0;
      }
      return true;
    }

    // ── The carousel ──────────────────────────────────────
    // With three cards or more it is a ring: past the last is the first,
    // and there is always a card looking out on both sides. With two there
    // is nothing to go round, so it has ends and they give.
    function mod(a, n) { return ((a % n) + n) % n; }
    function ring() { return cards.length >= 3; }
    // how far card i is from the front, in cards, signed
    function dist(i) {
      var n = cards.length, d = i - pos;
      return ring() ? mod(d + n / 2, n) - n / 2 : d;
    }
    // A card one place away sits behind the front one and to the side. A
    // card two away is directly behind it and cannot be seen — which is
    // also where the ring joins, so a card going round the back is never
    // seen to jump. Between the front and the side the two cards swing
    // apart as they pass.
    function carTarget(i) {
      var d = dist(i), a = Math.abs(d), out, s;
      if (theme === "row") {
        // cards side by side; the one that is open a touch larger
        s = RS * (1 - 0.08 * Math.min(1, a));
        return { x: X0 + d * STEP, y: 6 + CH * (RS - s) / 2, s: s };
      }
      if (theme === "fan") {
        // A hand of cards, turned about a point below them. Two can be seen
        // on either side; past those a card folds back in behind the front
        // one, which is where the ring joins.
        var end = ring() ? Math.min(3.5, cards.length / 2) : 3, top = end > 2.2 ? 2 : 1, deg;
        if (a <= 1) deg = 9 * Math.sin(a * Math.PI / 2);
        else if (a <= top) deg = 9 + 7 * (a - 1);
        else deg = (top === 2 ? 16 : 9) * (1 - clamp((a - top) / Math.max(0.01, end - top), 0, 1));
        var rad = deg * Math.PI / 180, R = CH + W * 0.78;
        out = Math.sin(rad) * R * 0.62 + (a < 1 ? Math.sin(a * Math.PI) * BULGE : 0);
        return { x: X0 + (d < 0 ? -out : out), y: 8 + (1 - Math.cos(rad)) * R * 0.7 + Math.sin(rad) * CW * 0.42 + 5 * Math.min(2, a), s: 1 - 0.03 * Math.min(2, a), r: d < 0 ? -deg : deg };
      }
      // The spin. A card crosses the page turning once about its own upright
      // middle: face on in the centre, edge on half way, and showing its back
      // by the time it waits at the side. No two ever overlap.
      return { x: X0 + d * OFF, y: 0, s: 1, w: -180 * clamp(d, -1, 1) };
    }
    // Front to back is nearest to furthest, and how dim a card is says how
    // far back it is. Spread into the grid nothing is behind anything.
    function restack() {
      var n = cards.length, order = [];
      for (var i = 0; i < n; i++) {
        var a = Math.abs(dist(i));
        cards[i].tsh = mode === "open" ? 0 : theme === "fan" ? 0.14 * Math.min(2, a) : theme === "row" ? 0.16 * Math.min(1, a)
          : 0.34 * Math.sin(Math.min(1, a) * Math.PI) + 0.12 * Math.min(1, a);
        order.push({ i: i, a: a });
      }
      order.sort(function (p, q) { return p.a - q.a || p.i - q.i; });
      for (var r = 0; r < n; r++) {
        var c = cards[order[r].i], z = mode === "open" && order[r].i === hot ? 78 : 70 - r;      // under the heading, always
        if (z !== c.z) { c.z = z; c.el.style.zIndex = String(z); }
      }
      drawn = pos;
    }
    // Turn to this card the short way round.
    function aim(at, snap) {
      var n = cards.length;
      if (!ring()) pt = at;
      else if (pt !== Math.round(pt) || mod(pt, n) !== at) pt = at + n * Math.round((pos - at) / n);
      if (snap) { pos = pt; pv = 0; tickAt = Math.round(pt); ticking = false; }
    }
    // One tick for each card that comes to the front, like a dial.
    function tick() {
      var near = Math.round(pos);
      if (near === tickAt) return;
      tickAt = near;
      if (ticking) haptic("LIGHT");
    }
    // Every card at once, two across — three where the screen is wide.
    function gridTarget(i) {
      var over = scroll < 0 ? -scroll : 0;
      var slot = gridSlot(i), col = slot % COLS, row = Math.floor(slot / COLS);
      var gx = GM + col * (CELL + GGAP) - CW * (1 - GSCALE) / 2;
      var gy = TOP + row * (CH * GSCALE + GGAP + over * 0.12) + over * 0.5 - (scroll > 0 ? scroll : 0);
      if (many && hot >= 0) {
        var hs = gridSlot(hot), hc = hs % COLS, hr = Math.floor(hs / COLS), big = 1.32;
        var cw = CELL * (big - 1) / 2, ch2 = CH * GSCALE * (big - 1) / 2;
        // a card at the edge grows inwards, not off the screen
        var lean = hc === 0 ? cw - 6 : hc === COLS - 1 ? 6 - cw : 0;
        if (i === hot) return { x: gx + lean, y: gy - ch2, s: GSCALE * big };
        var dc = col - hc, dr = row - hr, f = Math.exp(-(dc * dc + dr * dr) / 2.2);
        return { x: gx + (dc < 0 ? -1 : dc > 0 ? 1 : 0) * 12 * f, y: gy + (dr < 0 ? -1 : dr > 0 ? 1 : 0) * ch2 * 1.5 * f, s: GSCALE * (1 - 0.1 * f) };
      }
      return { x: gx, y: gy, s: GSCALE };
    }

    // Where card i rests when the deck is put away. The pile keeps the
    // deck's own order, lowest and nearest last, each a touch wider than the
    // one behind it so the edges step outwards like a real stack seen from
    // slightly above.
    function dockTarget(i) {
      if (car) return carTarget(i);
      if (i === active) return { x: X0, y: 0, s: 1 };
      var n = cards.length, j = i < active ? i : i - 1;
      var e = edges(), slot = Math.floor(j * e / Math.max(1, n - 1));
      return {
        x: X0,
        y: CH + GAP + slot * peek(),
        s: 0.9 + 0.06 * (slot + 1) / e
      };
    }

    // Where it sits when the deck is spread down the screen. Pulling down
    // past the top stretches the gaps as well as moving the cards, which is
    // what makes it feel like a stack being drawn out and not a page being
    // dragged.
    function openTarget(i) {
      var over = scroll < 0 ? -scroll : 0;
      return openAll(SPREAD, scroll)[i] || { x: OL, y: TOP, s: OS };
    }

    function neighbour(step) {
      var n = cards.length;
      return ((active + step) % n + n) % n;
    }

    function retarget() {
      if (!W) return;
      var bx = fixed ? ox : 0, by = fixed ? oy : 0;
      var n = cards.length;
      for (var i = 0; i < n; i++) {
        var c = cards[i], t;
        if (mode === "open") t = car ? gridTarget(i) : many ? waveTarget(i) : openTarget(i);
        else { t = dockTarget(i); t.x += bx; t.y += by; }
        c.tx = t.x; c.ty = t.y; c.ts = t.s; c.tr = t.r || 0; c.tw = t.w || 0;
        // the further a card is from the chosen one, the softer its spring,
        // so a deck in motion ripples instead of moving as one sheet
        c.k = K * (1 - 0.055 * Math.min(4, Math.abs(i - active)));
        // the wave has to keep up with a finger, and still lag a little
        if (many && mode === "open" && g && g.glide) c.k = 620;
        c.d = 2 * (many && mode === "open" ? 1 : ZETA) * Math.sqrt(c.k);
        if (c.id === press && !car) c.ts *= 0.972;
      }
      if (car) restack();
      if (!car && swipe && mode !== "open" && n > 1) {
        // The front card goes with the thumb. The card it is making way for
        // comes up out of the pile by the same share of the distance, so by
        // the time one has left the other has arrived.
        var a = cards[active];
        var p = clamp(Math.abs(swipe.dx) / (W * 0.5), 0, 1);
        var e = p * p * (3 - 2 * p);
        a.tx = bx + X0 + swipe.dx;
        a.tr = swipe.dx / W * 5;
        var inc = cards[neighbour(swipe.dx < 0 ? 1 : -1)];
        if (inc !== a) {
          inc.ty = lerp(inc.ty, by, e);
          inc.ts = lerp(inc.ts, 1, e);
        }
      }
      hgt.t = lerp(fullHeight(), awayHeight(), cond);
    }

    // ── Motion ────────────────────────────────────────────
    function paint(c) {
      // a card well off the page is left alone until it comes back near it
      if (car && mode !== "open") {
        var far = Math.abs(c.x - (fixed ? ox : 0) - X0) > W * 1.4;
        if (far && c.far) return;
        c.far = far;
      } else c.far = false;
      var turn = Math.abs(c.w) > 0.05, half = turn ? (CH / 2).toFixed(1) : 0;
      var tf = "translate3d(" + c.x.toFixed(2) + "px," + c.y.toFixed(2) + "px,0)" +
        (turn ? " translateY(" + half + "px) perspective(820px) rotateY(" + c.w.toFixed(2) + "deg) translateY(-" + half + "px)" : "") +
        (Math.abs(c.r) > 0.01 ? " rotate(" + c.r.toFixed(3) + "deg)" : "") +
        " scale(" + (car ? c.s * c.pf : c.s).toFixed(4) + ")";
      if (tf !== c.tf) { c.tf = tf; c.el.style.transform = tf; }
      // past edge on, it is the back that faces you
      var back = Math.abs(c.w) > 90;
      if (back !== c.back) { c.back = back; c.el.classList.toggle("back", back); }
      // The light stays where it is while the card moves under it. Only the
      // few cards that can be seen moving carry one.
      var off = c.x - (fixed ? ox : 0) - X0, i = cards.indexOf(c);
      var lit = mode === "open" ? (hot >= 0 ? i === hot : i === active)
              : car ? Math.abs(dist(i)) < 1.6 : Math.abs(off) > 1 || i === active;
      if (lit !== c.lit) { c.lit = lit; c.el.classList.toggle("lit", lit); }
      if (lit) {
        var lx = Math.round(-clamp(off / (W || 1), -1, 1) * 46 + clamp(c.w / 90, -2, 2) * 40);
        if (lx !== c.lx) { c.lx = lx; c.light.style.transform = "translate3d(" + lx + "%,0,0)"; }
      }
      var q = car ? Math.round(c.sh * 50) / 50 : 0;
      if (q !== c.shq) { c.shq = q; c.shade.style.opacity = String(q); }
    }

    function axis(c, p, v, t, h, k, d) {
      c[v] += (-k * (c[p] - c[t]) - d * c[v]) * h;
      c[p] += c[v] * h;
    }

    function frame(now) {
      raf = 0;
      var dt = last ? Math.min(0.034, (now - last) / 1000) : 1 / 60;
      if (dt <= 0) dt = 1 / 120;
      last = now;
      // small fixed-ish steps: a stiff spring integrated at a dropped
      // frame's 34ms overshoots into a visible twitch
      var sub = Math.max(1, Math.ceil(dt / 0.006)), h = dt / sub;
      var busy = false;

      if (car) {
        // The ring turns as one sprung number. Under a finger it is not
        // sprung at all — it is wherever the finger has put it.
        var held = g && g.grab;
        if (!held && (pos !== pt || pv !== 0)) {
          for (var a = 0; a < sub; a++) {
            pv += (-PK * (pos - pt) - PD * pv) * h;
            pos += pv * h;
          }
          if (Math.abs(pos - pt) < 0.0015 && Math.abs(pv) < 0.02) { pos = pt; pv = 0; }
          else busy = true;
        }
        tick();
        if (!held && pos === pt) {
          ticking = false;
          // any number of times round is the same place: keep it small
          if (ring() && pt === Math.round(pt)) {
            var lap = Math.floor(pos / cards.length) * cards.length;
            if (lap) { pos -= lap; pt -= lap; tickAt -= lap; }
          }
        }
        if (pos !== drawn) retarget();
      }

      for (var i = 0; i < cards.length; i++) {
        var c = cards[i];
        if (car) {
          // The give under a finger and the dimming of a card that is
          // behind another are eased, not sprung: neither has anywhere to
          // overshoot to.
          var give = c.id === press ? 0.972 : 1;
          if (c.pf !== give) {
            c.pf += (give - c.pf) * Math.min(1, dt * 24);
            if (Math.abs(c.pf - give) < 0.0008) c.pf = give; else busy = true;
          }
          if (c.sh !== c.tsh) {
            if (mode === "dock" && !c.loose) c.sh = c.tsh;
            else {
              c.sh += (c.tsh - c.sh) * Math.min(1, dt * 12);
              if (Math.abs(c.sh - c.tsh) < 0.004) c.sh = c.tsh; else busy = true;
            }
          }
        }
        // A carousel card that has arrived is part of the ring: it is where
        // the ring says, exactly, so the front card stays under the finger
        // instead of chasing it. One still in flight — back from the grid,
        // or between the two styles — is sprung until it lands.
        if (c.pin || (car && mode === "dock" && !c.loose)) {
          // held by a finger: it is exactly where it was put, and the speed
          // it is remembered at is the speed the finger gave it
          c.vx = (c.tx - c.x) / dt; c.vy = (c.ty - c.y) / dt;
          c.vs = 0; c.vr = (c.tr - c.r) / dt; c.vw = 0;
          c.x = c.tx; c.y = c.ty; c.s = c.ts; c.r = c.tr; c.w = c.tw;
        } else {
          for (var j = 0; j < sub; j++) {
            axis(c, "x", "vx", "tx", h, c.k, c.d);
            axis(c, "y", "vy", "ty", h, c.k, c.d);
            axis(c, "s", "vs", "ts", h, c.k, c.d);
            axis(c, "r", "vr", "tr", h, c.k, c.d);
            axis(c, "w", "vw", "tw", h, c.k, 2 * Math.sqrt(c.k));
          }
          var still =
            Math.abs(c.x - c.tx) < 0.25 && Math.abs(c.vx) < 6 &&
            Math.abs(c.y - c.ty) < 0.25 && Math.abs(c.vy) < 6 &&
            Math.abs(c.s - c.ts) < 0.0015 && Math.abs(c.vs) < 0.02 &&
            Math.abs(c.r - c.tr) < 0.05 && Math.abs(c.vr) < 0.6 &&
            Math.abs(c.w - c.tw) < 0.2 && Math.abs(c.vw) < 3;
          if (still) {
            c.x = c.tx; c.y = c.ty; c.s = c.ts; c.r = c.tr; c.w = c.tw;
            c.vx = c.vy = c.vs = c.vr = c.vw = 0;
            c.loose = false;
          } else busy = true;
        }
        paint(c);
      }

      // the box the deck sits in is sprung too, so putting the cards away
      // moves the page with the same hand that moves the cards
      var hk = 300, hd = 2 * 0.95 * Math.sqrt(hk);
      for (var q = 0; q < sub; q++) {
        hgt.vel += (-hk * (hgt.v - hgt.t) - hd * hgt.vel) * h;
        hgt.v += hgt.vel * h;
      }
      if (Math.abs(hgt.v - hgt.t) < 0.4 && Math.abs(hgt.vel) < 8) { hgt.v = hgt.t; hgt.vel = 0; }
      else busy = true;
      fanRoot.style.height = hgt.v.toFixed(1) + "px";

      // The stage stays the whole screen until the page has finished fading
      // back over the cards; handing it back any sooner would cut the pile
      // off in full view.
      if (mode === "closing" && now - closedAt < 430) busy = true;

      if (busy) raf = requestAnimationFrame(frame);
      else { last = 0; settled(); }
    }

    function settled() {
      if (mode !== "closing") return;
      unfix();
      mode = "dock";
      document.body.classList.remove("deck-closing");
    }

    // Straight to where everything was heading, with nothing in between.
    function jump() {
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      last = 0;
      if (car) { pos = pt; pv = 0; tickAt = Math.round(pos); ticking = false; retarget(); }
      cards.forEach(function (c) {
        c.x = c.tx; c.y = c.ty; c.s = c.ts; c.r = c.tr; c.w = c.tw;
        c.vx = c.vy = c.vs = c.vr = c.vw = 0;
        c.loose = false; c.sh = c.tsh; c.pf = car && c.id === press ? 0.972 : 1;
        paint(c);
      });
      hgt.v = hgt.t; hgt.vel = 0;
      fanRoot.style.height = hgt.v.toFixed(1) + "px";
      settled();
    }

    function kick() {
      if (!W) return;
      // Somebody who has asked for less motion gets the result without the
      // journey. A card under a finger still follows it — that is not an
      // animation, it is the finger.
      if (calm.matches) { jump(); return; }
      if (!raf) raf = requestAnimationFrame(frame);
    }

    // ── The stage: a box on the page, or the whole screen ──
    // The cards are positioned inside the stage. Spread out, the stage is
    // the screen, so every card's position is shifted by where the box was —
    // the same pixel before and after, and no jump at the handover.
    function fix() {
      if (fixed) return;
      var b = fanRoot.getBoundingClientRect();
      ox = b.left; oy = b.top;
      fixed = true;
      fanRoot.classList.add("fixed");
      cards.forEach(function (c) { c.x += ox; c.y += oy; c.tx += ox; c.ty += oy; paint(c); });
    }
    function unfix() {
      if (!fixed) return;
      fixed = false;
      fanRoot.classList.remove("fixed");
      cards.forEach(function (c) { c.x -= ox; c.y -= oy; c.tx -= ox; c.ty -= oy; paint(c); });
    }

    var referBtn = null;
    // 1.9 (Ahmed, 21 Dec 2026): for founding members only, a small gold tag
    // beside the "Lists." heading: "Founding member No. 12" (a card among
    // the lists and a button by the others were both too big). A tap opens
    // their founding page.
    var goldBtn = null, goldOn = null;
    function showFounder() {
      goldOn = null;
      try { goldOn = typeof founderMark === "function" ? founderMark() : null; } catch (e) {}
      if (goldBtn) {
        goldBtn.hidden = !goldOn;
        if (goldOn) goldBtn.lastChild.textContent = founderWords(goldOn);
      }
    }
    function showReferBtn() {
      showFounder();
      if (!referBtn) return;
      // the deck is built before the referral code (further down) has
      // started, so this is asked again each time the deck opens
      var on = false;
      try { on = typeof refOn === "function" && refOn(); } catch (e) {}
      referBtn.hidden = !on;
      if (foot) foot.classList.toggle("four", on);
    }
    function open() {
      if (mode === "open" || !W || cards.length < 2) return;
      showReferBtn();
      cancelFanHint();
      if (cond > 0) condenseTo(0);
      fix();
      mode = "open";
      cards.forEach(function (c) { c.loose = true; });
      fanRoot.classList.add("open");
      document.body.classList.add("deck-open");
      document.body.classList.remove("deck-closing");
      // A keyboard on its way out is still moving the screen under us, and
      // a spread measured against a moving screen lands under its own
      // heading. Let go of the field, measure, and measure again once the
      // screen has stopped.
      var f = document.activeElement;
      if (f && f !== document.body && f.blur) f.blur();
      measureSpread(true);
      retarget();
      kick();
      haptic("LIGHT");
      [120, 320, 600].forEach(function (ms) { setTimeout(remeasure, ms); });
    }

    // The heading and the buttons are laid out by the stylesheet, around
    // the notch and the home bar; the cards take what is left between.
    function measureSpread(fresh) {
      VW = window.innerWidth;
      TOP = head.getBoundingClientRect().bottom + 16;
      var floor = foot.getBoundingClientRect().top - 20;
      var n = cards.length;
      if (car) {
        // two across while they fit on the screen, three when they do not
        var two = Math.min(1, (VW - 2 * GM - GGAP) / 2 / CW) * CH + GGAP;
        var gridRoot = getComputedStyle(document.documentElement);
        var pillDepth = (parseFloat(gridRoot.getPropertyValue("--occl-w")) || 0) > 0
          ? (parseFloat(gridRoot.getPropertyValue("--occl-b")) || 0) + 6 : 0;
        // beside the clock on a closed Duo the last place in a row stays empty
        var beside = 0;
        while (beside < 3 && TOP + beside * two < pillDepth) beside++;
        many = VW < 600 && TOP + Math.ceil((n + beside) / 2) * two - GGAP > floor;
        fanRoot.classList.toggle("tight", many);
        WAVE = floor - TOP;
        COLS = VW >= 600 || many ? 3 : 2;
        CELL = (VW - 2 * GM - (COLS - 1) * GGAP) / COLS;
        GSCALE = Math.min(1, CELL / CW);
        fanRoot.style.setProperty("--gs", GSCALE.toFixed(4));
        var ch = CH * GSCALE;
        GSKIP = 0;
        if (VW < 600) while (GSKIP < 3 && TOP + GSKIP * (ch + GGAP) < pillDepth) GSKIP++;
        var rows = Math.ceil((n + GSKIP) / COLS);
        SPREAD = ch + GGAP;
        scrollMax = Math.max(0, TOP + rows * ch + (rows - 1) * GGAP - floor);
        // a long grid opens with the row you are on in view
        scroll = fresh ? clamp(Math.floor(gridSlot(active) / COLS) * SPREAD - (floor - TOP - ch) / 2, 0, scrollMax)
                       : clamp(scroll, 0, scrollMax);
        return;
      }
      // Beside a status pill the cards cannot be centred: they start at the
      // left edge. They scale about their top centre.
      var rootStyle = getComputedStyle(document.documentElement);
      var pill = parseFloat(rootStyle.getPropertyValue("--occl-w")) || 0;
      if (pill > 0) {
        // the deck's buttons stand beside the cards here, not below them
        floor = window.innerHeight - 12 - (parseFloat(rootStyle.getPropertyValue("--sab")) || 0);
        OL = 10;
        OS = clamp((VW - pill - 8 - OL) / CW, 0.85, 1.6);
        OSW = OS;      // every card keeps to the left of the pill
        OLIM = (parseFloat(rootStyle.getPropertyValue("--occl-b")) || 0) + 6;
      } else {
        OL = (VW - CW) / 2;
        OS = OSW = 1;
        OLIM = 0;
      }
      // The widest spacing that still ends above the buttons. Card sizes
      // depend on where each one lands, so it is searched for, not solved.
      many = n > 5 && openBottom(58) > floor;
      fanRoot.classList.toggle("wave", many);
      if (many) {
        WAVE = floor + 8 - TOP;
        scroll = scrollMax = 0; SPREAD = 58;
        if (fresh) { fingerY = null; hot = -1; setHot(active); }
        if (!(g && g.glide)) setLens(hot < 0 ? active : hot);
        return;
      }
      var lo = 58, hi = Math.round(CH * (pill > 0 ? 1.04 : 0.74));
      if (openBottom(hi) <= floor) SPREAD = hi;
      else if (openBottom(lo) >= floor) SPREAD = lo;
      else {
        for (var step = 0; step < 18; step++) {
          var mid = (lo + hi) / 2;
          if (openBottom(mid) <= floor) lo = mid; else hi = mid;
        }
        SPREAD = lo;
      }
      scrollMax = Math.max(0, openBottom(SPREAD) - floor);
      // a long deck opens with the card you are on in view
      scroll = fresh ? clamp(active * SPREAD - (floor - TOP - CH * OSW) / 2, 0, scrollMax)
                     : clamp(scroll, 0, scrollMax);
    }
    function remeasure() {
      if (mode !== "open" || g) return;
      var was = TOP, gap = SPREAD, deep = WAVE;
      measureSpread(false);
      if (Math.abs(TOP - was) > 0.5 || Math.abs(SPREAD - gap) > 0.5 || Math.abs(WAVE - deep) > 0.5) { retarget(); kick(); }
    }
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", remeasure);
      window.visualViewport.addEventListener("scroll", remeasure);
    }

    function close() {
      if (mode !== "open") return;
      mode = "closing";
      if (theme === "row") fanRoot.style.setProperty("--gs", RS.toFixed(4));
      closedAt = performance.now();
      setHot(-1); fingerY = null;
      fanRoot.classList.remove("open");
      fanRoot.classList.remove("wave"); fanRoot.classList.remove("tight");
      document.body.classList.remove("deck-open");
      document.body.classList.add("deck-closing");
      cards.forEach(function (c) { c.pin = false; c.loose = true; });
      var b = fanRoot.getBoundingClientRect();
      ox = b.left; oy = b.top;
      retarget();
      kick();
    }

    // Back to a deck on the page with nothing in flight — for when the
    // ground has moved under it: rebuilt, resized, or hidden mid-gesture.
    function reset() {
      g = null; swipe = null; press = null;
      cards.forEach(function (c) { c.pin = false; });
      setHot(-1); fingerY = null;
      fanRoot.classList.remove("wave"); fanRoot.classList.remove("tight");
      fanRoot.classList.remove("open");
      document.body.classList.remove("deck-open");
      document.body.classList.remove("deck-closing");
      if (fixed) { fixed = false; fanRoot.classList.remove("fixed"); }
      mode = "dock";
    }

    function choose(id) {
      haptic("MEDIUM");
      if (id === PANEL_IDS[active]) close();
      else setMobileTab(id);            // comes back here through show()
    }

    // ── Building ──────────────────────────────────────────
    function build() {
      reset();
      if (raf) { cancelAnimationFrame(raf); raf = 0; last = 0; }
      fanRoot.textContent = "";
      stage = el("div", "deck-stage");
      cards = PANEL_IDS.map(function (id, i) {
        var meta = PANEL_META[id];
        var card = el("button", "fan-card " + id);
        var t = tint(meta.tint);
        card.style.setProperty("--ca", t.a);
        card.style.setProperty("--cb", t.b);
        if (pinOf(id)) card.classList.add("pinned");   // 1.8: wears the bookmark
        // The order is the stacking, and it never changes: a later card is
        // always in front of an earlier one. Cards slide; they never jump
        // over each other.
        card.style.zIndex = String(i + 1);

        var hd = el("span", "fc-head");
        var title = el("span", "fc-title", meta.title);
        title.appendChild(el("span", "fc-dot", "."));
        hd.appendChild(title);
        hd.appendChild(el("span", "fc-sub", meta.sub));
        card.appendChild(hd);
        card.appendChild(el("span", "fc-count", ""));
        card.appendChild(el("span", "fc-peek", ""));
        card.appendChild(el("span", "fc-next", ""));
        card.appendChild(el("span", "fan-grip"));
        // 1.9: the three dots, for the card's own menu (card-menu.js), the
        // only way to open it. Read as a tap further down.
        var more = el("span", "fc-more");
        more.setAttribute("aria-hidden", "true");
        for (var d = 0; d < 3; d++) more.appendChild(el("i"));
        card.appendChild(more);
        // the back: the name up both edges, so the one waiting at the side
        // of the page says which list it is
        var bk = el("span", "fc-back");
        bk.setAttribute("aria-hidden", "true");
        bk.appendChild(el("b", "", meta.title)); bk.appendChild(el("b", "", meta.title));
        card.appendChild(bk);
        var light = el("span", "fc-light"), dim = el("span", "fc-shade");
        light.setAttribute("aria-hidden", "true"); dim.setAttribute("aria-hidden", "true");
        card.appendChild(light); card.appendChild(dim);

        card._id = id;
        cardPhotos.put(card, cardPhotos.of(id));
        // Fingers are read as gestures, further down, because a tap, a push
        // and a pull all start the same way. This is for everything that is
        // not a finger: a keyboard, a switch, a screen reader.
        card.addEventListener("click", function (e) {
          if (e.detail !== 0) return;
          if (mode === "open") choose(id);
          else if (i === active) open();
          else setMobileTab(id);
        });
        stage.appendChild(card);
        return { el: card, id: id, light: light, shade: dim, tf: "", back: false, lit: null, lx: null, w: 0, vw: 0, tw: 0, pin: false, k: K, d: 2 * ZETA * Math.sqrt(K),
                 z: i + 1, loose: false, sh: 0, tsh: 0, shq: null, pf: 1,
                 x: 0, y: 0, s: 1, r: 0, vx: 0, vy: 0, vs: 0, vr: 0,
                 tx: 0, ty: 0, ts: 1, tr: 0 };
      });

      head = el("div", "deck-head");
      var ttl = el("span", "deck-title", "Lists");
      ttl.appendChild(el("span", "deck-title-dot", "."));
      var done = el("button", "deck-done", "Done");
      done.addEventListener("click", close);
      head.appendChild(ttl);
      goldBtn = el("button", "deck-founder-tag", "");
      goldBtn.type = "button";
      var gs = el("span", "dft-star", "\u2726");
      gs.setAttribute("aria-hidden", "true");
      goldBtn.appendChild(gs);
      goldBtn.appendChild(el("span", "dft-words", ""));
      goldBtn.hidden = true;
      goldBtn.addEventListener("click", function () { close(); if (typeof openMemberBox === "function") openMemberBox(); });
      head.appendChild(goldBtn);
      head.appendChild(done);

      foot = el("div", "deck-foot");
      var add = el("button", "deck-act", "＋ New list");
      add.addEventListener("click", function () { openNewListSheet(); });
      var edit = el("button", "deck-act quiet", "Colours & more");
      edit.addEventListener("click", function () { openCardPicker(); });
      foot.appendChild(add);
      foot.appendChild(edit);
      var look = el("button", "deck-act deck-style", "Cards style");
      var mark = el("span", "deck-style-icon");
      mark.setAttribute("aria-hidden", "true");
      for (var q = 0; q < 3; q++) mark.appendChild(el("i"));
      look.insertBefore(mark, look.firstChild);
      look.addEventListener("click", function () { openCardStyles(); });
      foot.appendChild(look);
      foot.classList.add("three");
      // 1.7: the third way out of the spread deck, beside the list buttons
      // (Ahmed, 13 Dec 2026). Only in the iPhone app, where referrals work.
      referBtn = el("button", "deck-act deck-gift", "Refer a friend");
      referBtn.insertBefore(el("span", "deck-gift-icon", "\uD83C\uDF81"), referBtn.firstChild);
      referBtn.firstChild.setAttribute("aria-hidden", "true");
      referBtn.addEventListener("click", function () { close(); if (typeof openGive === "function") openGive(); });
      foot.appendChild(referBtn);
      showReferBtn();

      stage.appendChild(head);
      stage.appendChild(foot);
      fanRoot.appendChild(stage);
      placed = false;
      fresh = true;
    }

    // Put the deck the way it should be for this list. Called on every
    // change of list, from wherever it came — a tap, a swipe, the grid, a
    // reminder opening its task.
    function show(activeId) {
      var at = PANEL_IDS.indexOf(activeId);
      if (at < 0) at = 0;
      active = at;
      cards.forEach(function (c, i) {
        c.el.classList.toggle("pos-active", i === active);
        c.pin = false;
      });
      swipe = null;
      // chosen from the grid, the cards fly home to a ring that has already
      // turned; otherwise the ring turns and takes them with it
      if (car) aim(at, mode === "open" || !placed);
      if (!measure()) return;
      if (mode === "open") { close(); return; }
      retarget();
      if (!placed) {
        placed = true;
        if (fresh && !calm.matches) {
          // dealt, once: each card starts a little low and small, and the
          // springs bring them up one after the other
          cards.forEach(function (c, i) {
            c.x = c.tx; c.y = c.ty + 26 + i * 9; c.s = c.ts * 0.94; c.r = 0; c.w = c.tw;
            c.vx = c.vy = c.vs = c.vr = 0;
            c.loose = true; c.sh = c.tsh;
            paint(c);
          });
          hgt.v = hgt.t; hgt.vel = 0;
          fanRoot.style.height = hgt.v.toFixed(1) + "px";
          fresh = false;
          kick();
        } else { fresh = false; jump(); }
        return;
      }
      kick();
    }

    // The deck came on screen, left it, or changed width: a fold, a
    // rotation, the Today view opening over it. Nothing is animated — the
    // ground moved, the cards did not.
    function relayout() {
      var was = W;
      if (!cards.length) return;
      if (!fanRoot.clientWidth) { if (was) { reset(); W = 0; } return; }
      if (mode !== "dock") reset();
      if (!measure()) return;
      retarget();
      placed = true; fresh = false;
      jump();
    }
    if (window.ResizeObserver) {
      new ResizeObserver(function () {
        if (fanRoot.clientWidth !== W) relayout();
      }).observe(fanRoot);
    }
    window.addEventListener("resize", function () {
      if (g) return;                       // not out from under a finger
      relayout();
    });

    function condense(k) {
      cond = clamp(k, 0, 1);
      var wasSqueezed = fanRoot.classList.contains("squeezed");
      fanRoot.classList.toggle("squeezed", cond > 0.01);
      // the list has moved up or down: whoever lays out round it should look again
      if (wasSqueezed !== (cond > 0.01) || cond < 0.02 || cond > 0.98) {
        clearTimeout(squeezeNote);
        squeezeNote = setTimeout(function () { window.dispatchEvent(new Event("deck-moved")); }, 60);
      }
      if (!W) return;                      // never condense what could not be measured
      hgt.t = lerp(fullHeight(), awayHeight(), cond);
      kick();
    }

    // The hint, and nothing else: lean the front card over by a share of a
    // swipe and let it go.
    function nudge(offset) {
      if (mode !== "dock" || g) return;
      if (car) {
        var n = cards.length;
        var base = ring() ? active + n * Math.round((pos - active) / n) : active;
        var lean = -offset * 0.36;                // enough to show which way it turns
        if (!ring() && active === n - 1) lean = -lean;   // nothing past the end to lean towards
        pt = base + lean; ticking = false;
        kick();
        return;
      }
      swipe = offset ? { dx: offset * W * 0.5 } : null;
      retarget();
      kick();
    }

    // ── Fingers ───────────────────────────────────────────
    // One gesture surface, and what a touch means is settled by what it
    // does next: stays put (a tap), goes sideways (change list), goes down
    // (spread the deck) or up (put it away). Pointer events rather than
    // click, because a click only arrives after the finger has left and by
    // then the card should already have moved.
    var g = null;
    var SLOP = 7;

    fanRoot.addEventListener("pointerdown", function (e) {
      if (!e.isPrimary || !W || g) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (e.target.closest && e.target.closest(".deck-done, .deck-act")) return;
      var hit = e.target.closest && e.target.closest(".fan-card");
      g = {
        id: e.pointerId, target: e.target, open: mode === "open",
        x0: e.clientX, y0: e.clientY, t0: e.timeStamp,
        x: e.clientX, y: e.clientY, t: e.timeStamp, vx: 0, vy: 0,
        axis: "", sx: 0, sy: 0, scroll0: scroll, cond0: cond, spent: false
      };
      try { fanRoot.setPointerCapture(e.pointerId); } catch (err) {}
      // The card gives a little under the finger, before anything is known
      // about what the finger intends. It is the difference between touching
      // a thing and touching a picture of one.
      press = hit ? hit._id : null;
      if (press !== null) { retarget(); kick(); }
      // 1.8: held still on a card, it opened the Arrange screen. 1.9: no
      // hold at all; the three dots on the front card open its menu (Ahmed,
      // 20 Dec 2026: "please remove the long press and just keep the 3 dots
      // for the cards menu"; on his Duo the hold froze the cards)
      cancelFanHint();                      // they are already doing it
    });

    fanRoot.addEventListener("pointermove", function (e) {
      if (!g || e.pointerId !== g.id) return;
      var dt = e.timeStamp - g.t;
      if (dt > 0) {
        g.vx = lerp(g.vx, (e.clientX - g.x) / dt * 1000, 0.5);
        g.vy = lerp(g.vy, (e.clientY - g.y) / dt * 1000, 0.5);
        g.x = e.clientX; g.y = e.clientY; g.t = e.timeStamp;
      }
      var dx = e.clientX - g.x0, dy = e.clientY - g.y0;
      if (!g.axis) {
        if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
        g.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
        press = null;                       // it is a drag now, not a press
        // the few pixels spent deciding are not part of the drag, or the
        // card would lurch by that much the moment the decision is made
        g.sx = dx; g.sy = dy;
      }
      if (g.spent) return;

      if (g.open && many) {
        // pulled open and still held: nothing is chosen until it moves on
        if (g.pulled && !g.glide && Math.abs(e.clientY - g.yOpen) < 26) return;
        if (!g.glide) { g.glide = true; cards.forEach(function (c) { c.pin = false; }); }
        glide(e.clientX, e.clientY);
        return;
      }
      if (g.open) {
        if (g.axis !== "y") return;
        var raw = g.scroll0 - (dy - g.sy);
        scroll = raw < 0 ? -rubber(-raw)
               : raw > scrollMax ? scrollMax + rubber(raw - scrollMax)
               : raw;
        cards.forEach(function (c) { c.pin = true; });
        retarget();
        kick();
        return;
      }

      if (g.axis === "x") {
        if (cards.length < 2) return;
        if (car) {
          // taken hold of wherever it had got to, moving or not
          // pt0 is where the deck was heading when the finger landed. A
          // second swipe that arrives before the first has settled is
          // measured from there, not from wherever the spring had got to.
          if (!g.grab) { g.grab = true; g.pos0 = pos; g.pt0 = pt; ticking = true; tickAt = Math.round(pos); }
          var to = g.pos0 - (dx - g.sx) / STEP;
          if (!ring()) {
            var end = cards.length - 1;
            to = to < 0 ? -rubber(-to * STEP) / STEP
               : to > end ? end + rubber((to - end) * STEP) / STEP
               : to;
          }
          pos = pt = to; pv = 0;
          tick();
          retarget();
          kick();
          return;
        }
        var was = swipe ? Math.abs(swipe.dx) : 0;
        swipe = { dx: dx - g.sx };
        var line = W * 0.26;
        // a tick as the card crosses the point of no return, either way
        if ((was < line) !== (Math.abs(swipe.dx) < line)) haptic("LIGHT");
        cards.forEach(function (c) { c.pin = false; });
        cards[active].pin = true;
        cards[neighbour(swipe.dx < 0 ? 1 : -1)].pin = true;
        retarget();
        kick();
        return;
      }

      // Up puts the cards away, and down brings them back. Down from a deck
      // that is already all there is the other thing down can mean: spread it.
      var travel = dy - g.sy;
      if (g.cond0 > 0.01 || travel < 0) {
        condenseTo(clamp(g.cond0 - travel / 130, 0, 1));
      } else if (travel > 22) {
        open();
        // one movement for any list: pull the cards down, carry on to the
        // one you want, let go
        if (many && mode === "open") { g.open = true; g.pulled = true; g.yOpen = e.clientY; }
        else g.spent = true;
      }
    });

    function release(e, cancelled) {
      if (!g || e.pointerId !== g.id) return;
      var was = g;
      g = null;
      try { fanRoot.releasePointerCapture(e.pointerId); } catch (err) {}
      if (press !== null) { press = null; retarget(); kick(); }
      var tap = !cancelled && !was.axis && e.timeStamp - was.t0 < 650;
      // a finger that stopped before it lifted is not throwing anything
      if (e.timeStamp - was.t > 90) { was.vx = 0; was.vy = 0; }

      if (was.open) {
        if (mode !== "open") return;        // closed under the finger
        cards.forEach(function (c) { c.pin = false; });
        if (many && was.axis) {
          if (!was.glide || cancelled) { retarget(); kick(); }
          else if (hot < 0) close();
          else choose(PANEL_IDS[hot]);
          return;
        }
        if (was.axis === "y") {
          if (scroll < -62) { haptic("LIGHT"); close(); return; }
          scroll = clamp(scroll - was.vy * 0.2, 0, scrollMax);
          retarget(); kick();
        } else if (tap) {
          var card = was.target.closest && was.target.closest(".fan-card");
          if (card) choose(card._id); else close();
        }
        return;
      }

      if (was.axis === "x" && car) {
        if (!was.grab) return;
        var n = cards.length;
        // Everything is counted from the card the deck was already going
        // to. Counting from where the spring happened to be meant a swipe
        // made while the last one was still settling could be swallowed:
        // the card moved under the finger and then went back.
        var from = Math.round(was.pt0);
        var moved = pos - was.pos0;                                // cards, by the finger alone
        var v = cancelled ? 0 : clamp(-was.vx / STEP, -14, 14);    // cards a second
        // let go, it carries on by what it was doing and stops on a card;
        // thrown hard enough, that is more than one card along
        var row = theme === "row", far = row ? 5 : 3;
        var to = cancelled ? from : Math.round(from + moved + v * (row ? 0.26 : 0.17));
        if (!cancelled && to === from && Math.abs(was.vx) > 380 &&
            Math.abs(moved) * STEP > 12 && (v > 0) === (moved > 0)) {
          to = from + (v > 0 ? 1 : -1);       // a quick flick counts even when it is short
        }
        // and so does a slow, deliberate drag of a third of the way: the
        // finger has said which card it wants, however gently
        if (!cancelled && to === from && Math.abs(moved) >= 0.33) {
          to = from + (moved > 0 ? 1 : -1);
        }
        to = clamp(to, from - far, from + far);
        if (!ring()) to = clamp(to, 0, n - 1);
        pt = to; pv = v;
        var landing = PANEL_IDS[mod(to, n)];
        if (landing !== PANEL_IDS[active]) setMobileTab(landing);
        else { retarget(); kick(); }
        return;
      }
      if (was.axis === "x") {
        var dx = swipe ? swipe.dx : 0;
        cards.forEach(function (c) { c.pin = false; });
        swipe = null;
        // far enough, or thrown: a quick flick counts even when it is short
        var go = Math.abs(dx) > W * 0.26 ||
                 (Math.abs(was.vx) > 380 && Math.abs(dx) > 12 && (was.vx < 0) === (dx < 0));
        if (go && cards.length > 1 && !cancelled) {
          haptic("LIGHT");
          setMobileTab(PANEL_IDS[neighbour(dx < 0 ? 1 : -1)]);
        } else { retarget(); kick(); }
        return;
      }
      if (was.axis === "y") {
        if (was.spent) return;
        // Settles to one state or the other, never halfway. Having started
        // to move them at all, you meant to — so the bar is low, from
        // whichever end you started.
        var k = condenseAt();
        condenseTo(was.cond0 > 0.5 ? (k < 0.72 ? 0 : 1) : (k > 0.28 ? 1 : 0));
        return;
      }
      if (!tap) return;
      var dots = was.target.closest && was.target.closest(".fc-more");
      if (dots && cond <= 0.5) {
        haptic("LIGHT");
        openCardMenu(dots.parentNode._id, dots.parentNode, "dots");
        return;
      }
      if (cond > 0.5) { haptic("LIGHT"); condenseTo(0); }
      else if (was.target.closest && was.target.closest(".fan-grip")) { haptic("LIGHT"); condenseTo(1); }
      else if (car && was.target.closest && was.target.closest(".fan-card") &&
               was.target.closest(".fan-card")._id !== PANEL_IDS[active]) {
        // a card looking out from behind: touching it brings it forward
        haptic("LIGHT");
        setMobileTab(was.target.closest(".fan-card")._id);
      }
      // People double-tap. The second tap of one lands on a deck that is
      // still closing, and opening it again would undo what the first did.
      else if (performance.now() - closedAt > 380) open();
    }
    fanRoot.addEventListener("pointerup", function (e) { release(e, false); });
    fanRoot.addEventListener("pointercancel", function (e) { release(e, true); });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && mode === "open") close();
    });

    // Change the layout under the cards without rebuilding them. They are
    // where they are; they are told somewhere new to go, and they go.
    function setTheme(name) {
      if (THEMES.indexOf(name) < 0) name = "legacy";
      if (name === theme) return;
      theme = name;
      car = name !== "legacy";
      try { localStorage.setItem(THEME_KEY, name); } catch (e) {}
      dress();
      if (!cards.length) return;
      g = null; swipe = null; press = null;
      pos = pt = active; pv = 0; tickAt = active; ticking = false;
      cards.forEach(function (c, i) {
        c.pin = false; c.loose = true; c.pf = 1;
        if (!car) {
          // back to the order the stack is built in
          c.z = i + 1; c.el.style.zIndex = String(i + 1);
          c.sh = c.tsh = 0; c.shq = null;
        }
      });
      if (!measure()) return;
      if (mode === "open") measureSpread(true);
      retarget();
      kick();
    }

    return { build: build, show: show, condense: condense, nudge: nudge, open: open, close: close,
             isOpen: function () { return mode === "open"; },
             theme: function () { return theme; }, themes: THEMES, setTheme: setTheme };
  })();

