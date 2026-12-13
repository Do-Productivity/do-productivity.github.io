  // ── The 2-minute film (1.7) ──────────────────────────────
  // The walkthrough film, upright, played inside the app: from the top of
  // How to use Do. (Menu) and from a quiet link on the first page of the
  // tour. It is not part of the app. It streams from the website, the same
  // site version.json comes from, so the app stays small and the film can be
  // recorded again without a new build.
  //
  // The film is in English, with its captions drawn into the picture.
  // Subtitles in each of the app's languages sit beside it on the website as
  // WebVTT files, and the one in the app's language is switched on. English
  // gets none by default: the words are already on screen.
  //
  // The chapters (one per step) come from chapters.vtt, written from the
  // film's own timeline when it was recorded, so the times are never guessed
  // here. Their names are the steps' names, translated like any other words.
  //
  // Offline, or when the site does not answer, the player says so calmly and
  // offers the steps with pictures instead, which are part of the app.
  //
  // Counted (counts.js): the film playing, with where it was opened from
  // (1 the tour, 2 How to use Do.), and the film played to its end.
  var FILM_BASE = "https://do-productivity.github.io/tutorial/";
  var FILM_SRC = FILM_BASE + "do-tutorial-tall.mp4";
  var FILM_POSTER = FILM_BASE + "poster-tall.jpg";
  var FILM_CHAPTERS = FILM_BASE + "chapters.vtt";
  // the app's languages, each with a subtitles file named by its code
  var FILM_SUBS = ["en", "ar", "es", "fr", "de", "pt", "it", "ja", "ko", "zh", "tr"];
  var FILM_SRCLANG = { pt: "pt-BR", zh: "zh-Hans" };
  // how long the film may take to start loading before it counts as not loading
  var FILM_WAIT = 15000;

  function filmShown() {
    var f = document.getElementById("film");
    return !!(f && f.classList.contains("show"));
  }

  // "00:01:02.500" or "01:02.500" as seconds
  function filmSeconds(t) {
    var p = String(t).split(":"), s = 0;
    for (var i = 0; i < p.length; i++) s = s * 60 + parseFloat(p[i]);
    return s;
  }
  // The cues of a WebVTT file: { id, start, end, text }. Only what the
  // chapters need; anything it does not understand is passed over.
  function filmCues(text) {
    var out = [];
    String(text || "").replace(/\r\n?/g, "\n").split(/\n{2,}/).forEach(function (block) {
      var lines = block.split("\n"), at = -1;
      for (var i = 0; i < lines.length; i++) if (lines[i].indexOf("-->") > 0) { at = i; break; }
      if (at < 0) return;
      var m = /^\s*([\d:.]+)\s+-->\s+([\d:.]+)/.exec(lines[at]);
      if (!m) return;
      out.push({ id: at > 0 ? lines[at - 1].trim() : "", start: filmSeconds(m[1]), end: filmSeconds(m[2]),
                 text: lines.slice(at + 1).join(" ").trim() });
    });
    return out;
  }

  var openFilm = (function () {
    var root = document.getElementById("film"), video = document.getElementById("film-video");
    if (!root || !video) return function () {};
    var msg = document.getElementById("film-msg"), list = document.getElementById("film-chapters");
    var from = 0, played = false, finished = false, timer = null, lastFocus = null;
    var chapters = [], current = -1, asked = false;
    function tr(s) { return typeof T === "function" ? T(s) : s; }

    function langName(code) {
      for (var i = 0; i < LANGS.length; i++) if (LANGS[i][0] === code) return LANGS[i][1];
      return code;
    }
    // A subtitles track for each language. Only the one switched on is fetched.
    function addTracks() {
      [].slice.call(video.querySelectorAll("track")).forEach(function (t) { video.removeChild(t); });
      FILM_SUBS.forEach(function (code) {
        var t = document.createElement("track");
        t.kind = "subtitles";
        t.srclang = FILM_SRCLANG[code] || code;
        t.label = langName(code);
        t.src = FILM_BASE + "subs/" + code + ".vtt";
        t.setAttribute("data-lang", code);
        if (code === LANG && code !== "en") t.default = true;
        video.appendChild(t);
      });
      pickTrack();
    }
    function pickTrack() {
      [].forEach.call(video.querySelectorAll("track"), function (t) {
        var on = LANG !== "en" && t.getAttribute("data-lang") === LANG;
        try { if (t.track) t.track.mode = on ? "showing" : "disabled"; } catch (e) {}
      });
    }

    function drawChapters() {
      list.textContent = "";
      list.hidden = !chapters.length;
      chapters.forEach(function (c, i) {
        var b = el("button", "film-ch");
        b.type = "button";
        var n = /^step-(\d+)$/.exec(c.id);
        if (n) b.appendChild(el("b", "film-ch-n", n[1]));
        b.appendChild(el("span", "", tr(c.text)));
        b.addEventListener("click", function () {
          if (!msg.hidden) return;
          try { video.currentTime = c.start + 0.05; } catch (e) {}
          var p = video.play();
          if (p && p.catch) p.catch(function () {});
          mark(i);
        });
        list.appendChild(b);
      });
      current = -1;
      mark(0);
    }
    function mark(i) {
      if (i === current || !list.children[i]) return;
      current = i;
      [].forEach.call(list.children, function (b, j) {
        b.classList.toggle("on", j === i);
        if (j === i) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current");
      });
      var b = list.children[i];
      try { b.scrollIntoView({ block: "nearest", inline: "nearest" }); } catch (e) {}
    }
    function askChapters() {
      if (asked && chapters.length) return;
      asked = true;
      fetch(FILM_CHAPTERS, { cache: "no-cache" }).then(function (r) {
        if (!r.ok) throw new Error("chapters " + r.status);
        return r.text();
      }).then(function (text) {
        chapters = filmCues(text);
        drawChapters();
      }).catch(function () { asked = false; list.hidden = true; });
    }

    function fail() {
      clearTimeout(timer); timer = null;
      try { video.pause(); } catch (e) {}
      video.hidden = true;
      list.hidden = true;
      msg.hidden = false;
    }
    function load() {
      clearTimeout(timer); timer = null;
      msg.hidden = true;
      video.hidden = false;
      if (navigator.onLine === false) { fail(); return; }
      if (video.getAttribute("src") !== FILM_SRC) {
        addTracks();
        video.poster = FILM_POSTER;
        video.src = FILM_SRC;
      }
      list.hidden = !chapters.length;
      askChapters();
      timer = setTimeout(function () { timer = null; if (video.readyState < 1) fail(); }, FILM_WAIT);
      // opened by a tap, so it may start with its music
      var p = video.play();
      if (p && p.catch) p.catch(function () {});
    }
    // Let go of the film altogether: a closed player keeps nothing loading.
    function unload() {
      clearTimeout(timer); timer = null;
      try { video.pause(); } catch (e) {}
      video.removeAttribute("src");
      try { video.load(); } catch (e) {}
    }

    video.addEventListener("loadedmetadata", function () { clearTimeout(timer); timer = null; pickTrack(); });
    video.addEventListener("error", function () { if (video.getAttribute("src")) fail(); });
    video.addEventListener("playing", function () {
      if (played) return;
      played = true;
      usageCount("film_played", from);
    });
    video.addEventListener("ended", function () {
      if (finished) return;
      finished = true;
      usageCount("film_finished", from);
    });
    video.addEventListener("timeupdate", function () {
      var t = video.currentTime, at = 0;
      for (var i = 0; i < chapters.length; i++) if (chapters[i].start <= t + 0.2) at = i;
      if (chapters.length) mark(at);
    });

    function close() {
      unload();
      root.classList.remove("show");
      window.removeEventListener("keydown", onKey, true);
      if (!document.querySelector(".guide.show, .tut.show")) document.body.classList.remove("guide-open");
      if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (e) {} }
    }
    // The player listens before the tour and the steps under it (the window
    // hears a key before the document does), so Escape closes the film and
    // not what it was opened from.
    function onKey(e) {
      if (!filmShown()) return;
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === "Tab") {
        var f = [].filter.call(root.querySelectorAll("button, video[controls]"), function (b) {
          return b.offsetParent !== null && !b.hidden;
        });
        if (!f.length) return;
        var i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
        e.stopPropagation();
      }
    }

    document.getElementById("film-close").addEventListener("click", close);
    document.getElementById("film-retry").addEventListener("click", function () {
      unload();
      load();
    });
    // the steps with pictures, which need no internet: under the player when
    // it was opened from them, opened on top of the tour otherwise
    document.getElementById("film-steps").addEventListener("click", function () {
      var tut = document.getElementById("tut");
      close();
      if (!(tut && tut.classList.contains("show"))) openTutorial(0);
    });

    return function open(where) {
      from = where === "tour" ? 1 : 2;
      played = false; finished = false;
      lastFocus = document.activeElement;
      root.classList.add("show");
      document.body.classList.add("guide-open");
      window.addEventListener("keydown", onKey, true);
      load();
      if (!window.matchMedia("(pointer: coarse)").matches) setTimeout(function () { document.getElementById("film-close").focus(); }, 30);
    };
  })();

  // Menu › How to use Do.: the film at the top of the steps
  (function () {
    var b = document.getElementById("tut-film");
    if (b) b.addEventListener("click", function () { openFilm("menu"); });
  })();
