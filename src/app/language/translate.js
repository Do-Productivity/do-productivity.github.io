  // ── The app's language (1.5) ─────────────────────────────
  // Do. is written in English. In another language the words come from
  // lang/<code>.js, which lang/pick.js loads before the page is drawn (it
  // sets DO_LANG_PACK). A pack is a table from the English, exactly as the
  // app shows it, to the same words in that language.
  //
  // The English stays the source everywhere: the page is drawn in English
  // and each piece of text is looked up as it appears, so nothing in the
  // rest of the app has to know which language is showing. Three kinds of
  // entry:
  //   "Ask to join"                       a piece of text as it is
  //   "Free days ended. <b>Subscribe</b>" a short paragraph with its bold or
  //                                       link, so a sentence is translated
  //                                       whole and not word group by word group
  //   "{n} days left"                     text with a part that changes; the
  //                                       part goes through as it is ({n},
  //                                       {1}...), or translated too when its
  //                                       name starts with an underscore ({_d})
  //
  // What people write themselves is never translated: tasks, notes, list
  // names, people's names, meetings. Those sit in the places listed in
  // L10N_MINE, and a list's name is translated only when it is one of the
  // app's own (Notes, Calendar...).
  var LANG_KEY = "dia_todo_lang_v1";
  var LANG_PACK = (typeof window !== "undefined" && window.DO_LANG_PACK) || null;
  var LANG = (LANG_PACK && LANG_PACK.code) || "en";
  var LANG_LOCALE = (LANG_PACK && LANG_PACK.locale) || undefined;
  var LANGS = [
    ["en", "English"], ["ar", "العربية"], ["zh", "中文（简体）"], ["fr", "Français"], ["de", "Deutsch"],
    ["it", "Italiano"], ["ja", "日本語"], ["ko", "한국어"], ["pt", "Português (Brasil)"], ["es", "Español"], ["tr", "Türkçe"]
  ];
  var L10N = (LANG_PACK && LANG_PACK.s) || null;
  var L10N_PAT = {}, L10N_PAT_ANY = [];
  var L10N_MINE = ".task-text, .today-text, .team-name, .run-step-text, .run-name, .rep-name, .pc-text, .pc-note, .pc-name, " +
                  ".note-text, .copy-text, .pv-title, .pv-line-text, .pv-gone-title, .cal-wtext, .cal-text, .cal-calname, .ev-title, .ev-where, " +
                  "input, textarea, script, style, svg, [translate=no], [contenteditable=true]";
  var L10N_TITLES = ".panel-title, .fc-title, .deck-title, .pt-title, .panel-subtitle";
  // the app's own words that can sit where people's words do
  var L10N_ALWAYS = { "(no title)": 1, "Someone": 1, "Shared list": 1 };
  var L10N_OURS = { "Notes": 1, "Private": 1, "Scheduled tasks": 1, "Calendar": 1, "Today": 1, "All Lists": 1, "Lists": 1, "Search": 1 };

  function l10nNorm(s) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim(); }
  (function compile() {
    if (!L10N) return;
    Object.keys(L10N).forEach(function (k) {
      if (!/\{_?[A-Za-z0-9]+\}/.test(k)) return;
      var names = [], src = "^", parts = k.split(/(\{_?[A-Za-z0-9]+\})/);
      parts.forEach(function (p) {
        var m = /^\{(_?[A-Za-z0-9]+)\}$/.exec(p);
        if (m) { names.push(m[1]); src += "(.+?)"; }
        else src += p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      });
      var pat = { re: new RegExp(src + "$"), names: names, to: L10N[k] };
      pat.weight = k.replace(/\{_?[A-Za-z0-9]+\}/g, "").length;
      var head = parts[0];
      if (head.length >= 3) { var b = head.slice(0, 3); (L10N_PAT[b] = L10N_PAT[b] || []).push(pat); }
      else L10N_PAT_ANY.push(pat);
    });
    // the more of it is fixed wording, the surer the match: those are tried first
    var byWeight = function (a, b) { return b.weight - a.weight; };
    Object.keys(L10N_PAT).forEach(function (b) { L10N_PAT[b].sort(byWeight); });
    L10N_PAT_ANY.sort(byWeight);
  })();
  // A part in {_name} must itself be the app's words: "Every {_1}" fits
  // "Every Monday" but not "Every Sam". Parts inside parts go at most three
  // deep, and each answer is kept, so a long line can never keep the page
  // busy trying pattern inside pattern.
  var L10N_SEEN = {}, L10N_SEEN_N = 0, L10N_DEPTH = 0;
  function l10nPattern(s) {
    if (s.length > 300 || L10N_DEPTH > 3) return null;
    var list = (L10N_PAT[s.slice(0, 3)] || []).concat(L10N_PAT_ANY);
    L10N_DEPTH++;
    try {
      for (var i = 0; i < list.length; i++) {
        var m = list[i].re.exec(s);
        if (!m) continue;
        var vals = {}, ok = true;
        for (var j = 0; j < list[i].names.length && ok; j++) {
          var n = list[i].names[j], x = m[j + 1];
          if (n.charAt(0) !== "_") { vals[n] = x; continue; }
          var t = T(x);
          if (t === x && /[A-Za-z]/.test(x)) ok = false; else vals[n] = t;
        }
        if (!ok) continue;
        return list[i].to.replace(/\{(_?[A-Za-z0-9]+)\}/g, function (all, n) { return vals[n] != null ? vals[n] : all; });
      }
      return null;
    } finally { L10N_DEPTH--; }
  }
  // ── the iPad (1.8) ──
  // The app's own words were written for the iPhone. On an iPad, in every
  // language, they say iPad instead: "Pictures stay on this iPad", "iPad
  // Settings". People's own words are never touched (L10N_MINE), and the
  // iPhone Duo stays the iPhone Duo. Its web view calls itself a Mac with a
  // touch screen, so that is how an iPad is told apart.
  var L10N_IPAD = null;
  function l10nIPad() {
    if (L10N_IPAD === null) {
      var ua = navigator.userAgent || "", app = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
      L10N_IPAD = app && (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1));
    }
    return L10N_IPAD;
  }
  // iPhone has back vowels and ends in a consonant, iPad the other way round:
  // Turkish endings and Korean particles change with it
  var L10N_TR = { a: "e", "ı": "i", u: "i", o: "ö" };
  var L10N_KO = { "이": "가", "을": "를", "은": "는", "과": "와", "으로": "로" };
  function l10nDevice(t) {
    if (typeof t !== "string" || t.indexOf("iPhone") < 0 || !l10nIPad()) return t;
    if (LANG === "tr") t = t.replace(/iPhone(['\u2019])([a-z\u0131\u00fc\u00f6\u00e7\u015f\u011f]+)/g, function (all, q, end) {
      return "iPad" + q + end.replace(/[a\u0131uo]/g, function (v) { return L10N_TR[v]; }); });
    if (LANG === "ko") t = t.replace(/iPhone(\uC73C\uB85C|[\uC774\uC744\uC740\uACFC])/g, function (all, p) { return "iPad" + L10N_KO[p]; });
    return t.replace(/iPhone(?! Duo)/g, "iPad");
  }
  // The words for a piece of English, or the English when there are none.
  function T(s) { return l10nDevice(l10nWords(s)); }
  function l10nWords(s) {
    if (!L10N || s == null) return s;
    var k = l10nNorm(s);
    if (!k) return s;
    var v = L10N[k];
    if (typeof v === "string") return v;
    if (L10N_SEEN.hasOwnProperty(k)) return L10N_SEEN[k] == null ? s : L10N_SEEN[k];
    var out = l10nFind(k);
    if (!L10N_DEPTH && L10N_SEEN_N < 5000) { L10N_SEEN[k] = out; L10N_SEEN_N++; }
    return out == null ? s : out;
  }
  function l10nFind(k) {
    // a clock the app wrote the English way ("6pm", "9:30 AM") reads as this language's clock
    var c = LANG_LOCALE && /^(\d{1,2})(?::(\d\d))? ?([AaPp])\.?[Mm]\.?$/.exec(k);
    if (c) { var hh = (+c[1] % 12) + (/[Pp]/.test(c[3]) ? 12 : 0), cl = l10nClock(hh, +(c[2] || 0), !c[2]); if (cl) return cl; }
    var p = l10nPattern(k);
    if (p != null) return p;
    // a line made of short parts ("2 tasks · Shared") is translated part by part
    if (k.indexOf(" \u00b7 ") > 0) return k.split(/\s+\u00b7\s+/).map(function (x) { return T(x); }).join(" \u00b7 ");
    return null;
  }
  // The same with parts filled in: TF("{n} days left", { n: 3 }).
  function TF(s, vals) {
    var out = L10N && typeof L10N[s] === "string" ? L10N[s] : s;
    return l10nDevice(out).replace(/\{(_?[A-Za-z0-9]+)\}/g, function (all, n) { return vals && vals[n] != null ? vals[n] : all; });
  }

  // ── translating the page as it is drawn ──
  var L10N_ATTRS = ["placeholder", "aria-label", "title", "alt", "data-label"];
  function l10nMine(el) {
    return !!(el && el.closest && el.closest(L10N_MINE));
  }
  // what the translator itself wrote last into each piece of text, so its own
  // writing never sets it off again
  var L10N_MADE = typeof WeakMap === "function" ? new WeakMap() : null;
  function l10nText(n) {
    if (L10N_MADE && L10N_MADE.get(n) === n.nodeValue) return;
    var el = n.parentElement;
    var raw = n.nodeValue, k = l10nNorm(raw);
    if (!el || (l10nMine(el) && !L10N_ALWAYS[k])) return;
    if (!k || !/[A-Za-z]/.test(k)) return;
    if (el.closest(L10N_TITLES) && !L10N_OURS[k.replace(/\.$/, "")]) return;
    var t = T(k);
    if (t == null) return;
    t = String(t).trim();
    if (t === k) return;
    var lead = /^\s*/.exec(raw)[0], tail = /\s*$/.exec(raw)[0];
    n.nodeValue = lead + t + tail;
    if (L10N_MADE) L10N_MADE.set(n, n.nodeValue);
  }
  function l10nAttrs(el) {
    for (var i = 0; i < L10N_ATTRS.length; i++) {
      var a = L10N_ATTRS[i], v = el.getAttribute(a);
      if (!v || !/[A-Za-z]/.test(v)) continue;
      var t = T(v);
      if (t == null) continue;
      t = String(t).trim();
      if (t !== v.trim()) el.setAttribute(a, t);
    }
  }
  var L10N_INLINE = /^(B|I|EM|STRONG|A|BR|SMALL|SPAN|KBD)$/;
  // a box people type in: what they type is theirs, but its hint and its name are the app's
  var L10N_FIELD = "input, textarea";
  function l10nEl(el) {
    if (el.nodeType !== 1) return;
    if (l10nMine(el)) { if (el.matches(L10N_FIELD)) l10nAttrs(el); return; }
    l10nAttrs(el);
    // a short paragraph with bold or a link in it is one sentence: whole, if the pack has it whole
    var kids = el.children;
    if (kids.length && el.childNodes.length > 1) {
      var inline = true;
      for (var i = 0; i < kids.length; i++) if (!L10N_INLINE.test(kids[i].tagName) || kids[i].children.length || kids[i].id) { inline = false; break; }
      if (inline) {
        var key = l10nNorm(el.innerHTML), whole = L10N ? l10nDevice(L10N[key]) : (l10nIPad() && key.indexOf("iPhone") >= 0 ? l10nDevice(key) : null);
        if (typeof whole === "string") { if (whole !== key) el.innerHTML = whole; return; }
      }
    }
    for (var c = el.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) l10nText(c);
      else if (c.nodeType === 1) l10nEl(c);
    }
  }
  function l10nStart() {
    if (!L10N && !l10nIPad()) return;
    l10nEl(document.body);
    new MutationObserver(function (ms) {
      for (var i = 0; i < ms.length; i++) {
        var m = ms[i];
        if (m.type === "characterData") l10nText(m.target);
        else if (m.type === "attributes") { if (!l10nMine(m.target) || m.target.matches(L10N_FIELD)) l10nAttrs(m.target); }
        else for (var j = 0; j < m.addedNodes.length; j++) {
          var n = m.addedNodes[j];
          if (n.nodeType === 3) l10nText(n);
          else if (n.nodeType === 1) l10nEl(n);
        }
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: L10N_ATTRS });
    // the browser's own boxes say what the app asks
    var al = window.alert, cf = window.confirm, pr = window.prompt;
    window.alert = function (m) { return al.call(window, T(m)); };
    window.confirm = function (m) { return cf.call(window, T(m)); };
    window.prompt = function (m, d) { return pr.call(window, T(m), d); };
  }
  // Dates written by the device follow the app's language, not only the device's.
  (function () {
    if (!LANG_LOCALE) return;
    ["toLocaleDateString", "toLocaleTimeString", "toLocaleString"].forEach(function (f) {
      var orig = Date.prototype[f];
      Date.prototype[f] = function (loc, opts) { return orig.call(this, loc == null ? LANG_LOCALE : loc, opts); };
    });
  })();
  // The short month and weekday names the app writes itself ("4 Dec",
  // "Fri"), in the app's language. Called where each list is made.
  function l10nNames(arr, kind) {
    if (!LANG_LOCALE || !arr) return arr;
    try {
      for (var i = 0; i < arr.length; i++) {
        var d = kind === "month" ? new Date(2026, i, 15) : new Date(2026, 10, 1 + i);   // 1 Nov 2026 is a Sunday
        arr[i] = d.toLocaleDateString(LANG_LOCALE, kind === "month" ? { month: "short" } : kind === "day" ? { weekday: "long" } : { weekday: "short" });
      }
    } catch (e) {}
    return arr;
  }
  // A time of day the way the app's language writes it ("9:30", "21:30",
  // "午後9:30"), or null in English, where each place keeps its own style.
  function l10nClock(h, m, short) {
    if (!LANG_LOCALE) return null;
    var o = { hour: "numeric" };
    if (!short || m) o.minute = "2-digit";
    try { return new Date(2026, 0, 1, h, m || 0).toLocaleTimeString(LANG_LOCALE, o); } catch (e) { return null; }
  }
  // A day and time given as its parts ({y, mo, d, h, mi}: a clock somewhere,
  // not this device's), written the way the app's language writes them.
  function l10nClockDay(p) {
    var o = { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };
    if (p.y !== new Date().getFullYear()) o.year = "numeric";
    return new Date(p.y, p.mo, p.d, p.h, p.mi).toLocaleString(LANG_LOCALE, o);
  }
  // words the style sheet draws itself (the small LISTS above the cards...)
  (function () {
    if (!L10N) return;
    var up = function (s) { try { return s.toLocaleUpperCase(LANG_LOCALE); } catch (e) { return s.toUpperCase(); } };
    var css = { "--t-lists": up(T("Lists")), "--t-due": up(T("Due")), "--t-all-lists": up(T("All Lists")), "--t-tap-open": T("Tap to open") };
    for (var k in css) document.documentElement.style.setProperty(k, JSON.stringify(css[k]));
  })();
  l10nStart();

