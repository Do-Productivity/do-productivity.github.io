  // ── A photo on a card ────────────────────────────────────
  // Any list's card can wear a photo from the person's library. It is a
  // choice about this device's screen, like the card style: the photo is
  // made small, loses everything the camera wrote into it (where, when),
  // and stays here. It is not synced and people a list is shared with do
  // not see it. It lives in its own drawer (IndexedDB), never beside the
  // lists: the room for those is small, and a photo must never be the
  // reason a task could not be saved.
  // Or one of Do.'s own: 16 photographs of nature that come with the app, in
  // cards/ next to index.html (where from: cards/CREDITS.md). Each with the
  // shade the white writing needs on it. Only the name of the file is kept.
  function cardPic(n, small) { return "cards/" + (small ? "t" : "") + (n < 9 ? "0" : "") + (n + 1) + ".jpg"; }
  var CARD_PICS = [["Pink shore", 1], ["Wave on sand", 1], ["Deep sea", 0.67], ["Morning beach", 1], ["Sunset waves", 0.9], ["Palms", 0.62], ["Golden dunes", 0.97], ["Desert dusk", 0.84], ["Green lake", 0.99], ["Autumn lake", 0.98], ["Northern lights", 0.78], ["Forest mist", 0.56], ["Blue snow", 0.72], ["Pink peaks", 0.97], ["Lavender", 1], ["Milky Way", 0.75]];
  var cardPhotos = (function () {
    var have = {}, WIDE = 1000;
    function store(how, then) {
      try {
        var ask = indexedDB.open("do-card-photos", 1);
        ask.onupgradeneeded = function () { ask.result.createObjectStore("photos"); };
        ask.onerror = function () { then(null); };
        ask.onsuccess = function () {
          var db = ask.result, t;
          try { t = db.transaction("photos", how); } catch (e) { then(null); return; }
          then(t.objectStore("photos"), t);
        };
      } catch (e) { then(null); }
    }
    function put(card, p) {
      var face = card.querySelector(".fc-photo");
      card.classList.toggle("has-photo", !!p);
      if (!p) { if (face) face.remove(); return; }
      if (!face) {
        face = el("span", "fc-photo");
        face.setAttribute("aria-hidden", "true");
        card.insertBefore(face, card.firstChild);
      }
      lay(face, p);
    }
    function lay(face, p) {
      var u = 'url("' + p.url + '")';
      if (face._u !== p.url) { face._u = p.url; face.style.backgroundImage = u; }
      face.style.backgroundPosition = p.x + "% " + p.y + "%";
      face.style.setProperty("--dim", String(p.dim));
    }
    function dress(only) {
      if (!fanRoot) return;
      [].forEach.call(fanRoot.querySelectorAll(".fan-card"), function (c) {
        if (!only || c._id === only) put(c, have[c._id]);
      });
    }
    function keep(id, then) {
      var p = have[id];
      store("readwrite", function (s, t) {
        if (!s) { if (then) then(false); return; }
        if (p) s.put({ url: p.url, x: p.x, y: p.y, dim: p.dim }, id); else s.delete(id);
        t.oncomplete = function () { if (then) then(true); };
        t.onerror = t.onabort = function () { if (then) then(false); };
      });
    }
    // Any picture in, a small JPEG out, and how much shade the white writing
    // needs on it: a photo of snow needs more than one of a night street.
    function small(src, then) {
      var im = new Image();
      im.onerror = function () { then(null); };
      im.onload = function () {
        try {
          var k = Math.min(1, WIDE / Math.min(im.naturalWidth, im.naturalHeight * 1.75));
          var c = document.createElement("canvas");
          c.width = Math.max(1, Math.round(im.naturalWidth * k));
          c.height = Math.max(1, Math.round(im.naturalHeight * k));
          var g = c.getContext("2d");
          g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
          g.drawImage(im, 0, 0, c.width, c.height);
          var url = c.toDataURL("image/jpeg", 0.82);
          var s = document.createElement("canvas"); s.width = s.height = 24;
          var q = s.getContext("2d"); q.drawImage(c, 0, 0, 24, 24);
          var d = q.getImageData(0, 0, 24, 24).data, l = [];
          for (var i = 0; i < d.length; i += 4) l.push(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
          l.sort(function (a, b) { return a - b; });
          then({ url: url, x: 50, y: 50, dim: Math.round(Math.max(0.55, Math.min(1, l[Math.floor(l.length * 0.9)] / 200)) * 100) / 100 });
        } catch (e) { then(null); }
      };
      im.src = src;
    }
    function pick(then) {
      var lib = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.PhotoBridge;
      if (NATIVE && lib) {
        // one that has to come down from iCloud first can take a while
        if (!lib._told) { lib._told = true; lib.addListener("reading", function () { document.getElementById("photo-note").textContent = "Getting the photo\u2026"; }); }
        lib.pick().then(function (r) {
          if (r && r.data) small("data:image/jpeg;base64," + r.data, then); else then(undefined);
        }, function () { then(null); });
        return;
      }
      var f = document.createElement("input");
      f.type = "file"; f.accept = "image/*"; f.id = "card-photo-file"; f.hidden = true;
      f.addEventListener("change", function () {
        var file = f.files && f.files[0]; f.remove();
        if (!file) return;
        var u = URL.createObjectURL(file);
        small(u, function (p) { URL.revokeObjectURL(u); then(p); });
      });
      var old = document.getElementById("card-photo-file"); if (old) old.remove();
      document.body.appendChild(f);
      f.click();
    }
    store("readonly", function (s) {
      if (!s) return;
      s.openCursor().onsuccess = function (e) {
        var at = e.target.result;
        if (!at) { dress(); return; }
        if (!have[at.key]) have[at.key] = at.value;
        at.continue();
      };
    });
    return {
      of: function (id) { return have[id] || null; },
      put: put, lay: lay,
      // then(true) chosen, then(false) could not be read or kept, nothing at all when the person changed their mind
      choose: function (id, then) {
        pick(function (p) {
          if (p === undefined) return;
          if (!p) { then(false); return; }
          var was = have[id];
          have[id] = p;
          keep(id, function (kept) {
            if (!kept) { if (was) have[id] = was; else delete have[id]; }
            dress(id); then(kept);
          });
        });
      },
      // one of the pictures that come with the app
      take: function (id, n) {
        have[id] = { url: cardPic(n), x: 50, y: 50, dim: CARD_PICS[n][1] };
        dress(id); keep(id);
      },
      move: function (id, x, y) { var p = have[id]; if (p) { p.x = x; p.y = y; dress(id); } },
      keep: keep,
      remove: function (id) { if (!have[id]) return; delete have[id]; dress(id); keep(id); }
    };
  })();

