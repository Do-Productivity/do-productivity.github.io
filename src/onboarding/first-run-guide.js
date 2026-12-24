  // ── The first-run guide ──────────────────────────────────
  // Shown once, to somebody who has just installed Do.: no list had ever
  // been saved on this device. Somebody
  // updating from 1.0 already knows the app and is not stopped by it; the
  // Sync sheet has "Show the quick tour again" for anyone who wants it.
  // It explains only what is on their screen: the cards on a phone, the
  // columns where lists stand side by side.
  var GUIDE_KEY = "dia_todo_onboarded_v1";
  // The same sheet also says what is new, once, to somebody who already had
  // Do. before this version (openGuide("news")). NEWS_VERSION changes only
  // when there is something worth stopping a person for.
  var NEWS_KEY = "dia_todo_whatsnew_v1", NEWS_VERSION = "1.9";
  var openGuide = (function () {
    var root = document.getElementById("guide");
    var track = document.getElementById("guide-track");
    var viewport = document.getElementById("guide-viewport");
    var dotsEl = document.getElementById("guide-dots");
    var backBtn = document.getElementById("guide-back");
    var nextBtn = document.getElementById("guide-next");
    var skipBtn = document.getElementById("guide-skip");
    var live = document.getElementById("guide-live");
    if (!root) return function () {};
    var page = 0, pages = [], lastFocus = null, mode = "tour";

    function phone() { return window.matchMedia("(max-width: 600px)").matches; }
    function calConnected() { try { return localStorage.getItem(CAL_PERM_KEY) === "1"; } catch (e) { return false; } }
    var calAnswer = null;   // "yes" or "no" once Apple's sheet has been answered here
    var tourFurthest = -1, tourSkipped = false;   // for the counts (1.7): the furthest page reached, and whether Skip was used
    function calPage() { return !!(pages[page] && pages[page].calendar); }
    function calNote(text) {
      var sec = track.children[page], n = sec && sec.querySelector(".guide-note");
      if (!sec) return;
      if (!n) { n = el("p", "guide-body guide-note"); sec.appendChild(n); }
      n.textContent = text;
    }
    function connectCalendar() {
      var cb = calBridge();
      if (!cb) { finish(); return; }
      nextBtn.disabled = true;
      cb.access().then(function (res) {
        nextBtn.disabled = false;
        nativeAsked = true;
        if (res && res.granted) {
          calAnswer = "yes";
          try { localStorage.setItem(CAL_PERM_KEY, "1"); } catch (e) {}
          for (var k in msEventsAt) {
            if (Object.prototype.hasOwnProperty.call(msEventsAt, k)) delete msEventsAt[k];
          }
          if (typeof refreshCalendar === "function") refreshCalendar();
          flashStatus("Reading your calendars\u2026");
          if (page < pages.length - 1) go(page + 1); else finish();
        } else {
          calAnswer = "no";
          msEvNote("no calendar permission");
          calNote("No problem. You can turn it on any time in Settings \u203a Do. \u203a Calendars.");
          go(page);
        }
      }).catch(function () {
        nextBtn.disabled = false;
        calAnswer = "no";
        calNote("Calendar access did not open. You can turn it on in Settings \u203a Do. \u203a Calendars.");
        go(page);
      });
    }
    function duoOpen() { return !phone() && /has-pill|pill-top/.test(document.documentElement.className); }

    // Drawings in the app's own line and colours, not screenshots: they
    // stay true when the app changes shade, and say one thing each.
    var S = 'xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 150" fill="none" stroke-linecap="round" stroke-linejoin="round"';
    var ART = {
      // 1.8: the Private card, shut; a note with two pictures; Do. on an iPad
      private: '<svg ' + S + '><rect x="30" y="16" width="140" height="118" rx="14" fill="#6b4f96" stroke="none"/><path d="M86 70v-10a14 14 0 0 1 28 0v10" stroke="#fffdf7" stroke-width="5"/><rect x="78" y="68" width="44" height="36" rx="7" fill="#fffdf7" stroke="none"/><circle cx="100" cy="83" r="4.5" fill="#6b4f96" stroke="none"/><path d="M100 86v8" stroke="#6b4f96" stroke-width="3"/><g fill="#fffdf7" stroke="none" opacity=".7"><circle cx="70" cy="120" r="3.5"/><circle cx="84" cy="120" r="3.5"/><circle cx="98" cy="120" r="3.5"/><circle cx="112" cy="120" r="3.5"/></g></svg>',
      pics: '<svg ' + S + '><rect x="22" y="14" width="156" height="122" rx="14" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><circle cx="42" cy="38" r="8" stroke="#4a8a5c" stroke-width="2.4"/><path d="M58 38h80" stroke="#2b2620" stroke-width="3"/><clipPath id="picsa"><rect x="58" y="56" width="50" height="50" rx="8"/></clipPath><g clip-path="url(#picsa)"><rect x="58" y="56" width="50" height="50" fill="#cfe0ea" stroke="none"/><circle cx="96" cy="68" r="6" fill="#e2b04a" stroke="none"/><path d="M58 98l16-18 12 12 8-7 14 15v6H58z" fill="#4a8a5c" stroke="none"/></g><clipPath id="picsb"><rect x="116" y="56" width="50" height="50" rx="8"/></clipPath><g clip-path="url(#picsb)"><rect x="116" y="56" width="50" height="50" fill="#f2d6cf" stroke="none"/><path d="M116 106V86c10-8 22-8 34 0s14 4 16 2v18z" fill="#c8553d" stroke="none"/></g><g transform="translate(57 108) scale(1.05)" stroke="#2b2620" stroke-width="1.8"><path d="M14 4.5H5.5A2.5 2.5 0 0 0 3 7v10a2.5 2.5 0 0 0 2.5 2.5h13A2.5 2.5 0 0 0 21 17v-6"/><circle cx="8.5" cy="10" r="1.5"/><path d="M3.5 17l4.5-4.5 3.5 3.5 2-2 4.5 4.5"/><path d="M19 2.5v6M16 5.5h6"/></g></svg>',
      ipad: '<svg ' + S + '><rect x="22" y="16" width="156" height="118" rx="14" fill="#fffdf7" stroke="#2b2620" stroke-width="3"/><rect x="34" y="28" width="30" height="94" rx="5" stroke="#c8553d" stroke-width="2"/><rect x="69" y="28" width="30" height="94" rx="5" stroke="#3d6b8c" stroke-width="2"/><rect x="104" y="28" width="30" height="94" rx="5" stroke="#4a8a5c" stroke-width="2"/><rect x="139" y="28" width="27" height="94" rx="5" stroke="#b8862e" stroke-width="2"/><g stroke="#d9d2c2" stroke-width="2.4"><path d="M40 44h18M40 54h14M75 44h18M75 54h12M110 44h18M110 54h16M145 44h15"/></g></svg>',
      // 1.7: a card part way round, the next one coming, and one with a photo
      spin: '<svg ' + S + '><path d="M14 46l26 6v54l-26 6z" fill="#4a8a5c" stroke="none"/><path d="M186 46l-26 6v54l26 6z" fill="#3d6b8c" stroke="none"/><clipPath id="spinc"><rect x="50" y="42" width="100" height="72" rx="11"/></clipPath><g clip-path="url(#spinc)"><rect x="50" y="42" width="100" height="72" fill="#f1c9a5" stroke="none"/><circle cx="124" cy="66" r="10" fill="#fff3d6" stroke="none"/><path d="M44 104l28-30 20 20 18-16 46 40v10H44z" fill="#8c5a6e" stroke="none"/><path d="M44 112l36-18 30 12 46-14v30H44z" fill="#5a3f57" stroke="none"/></g><path d="M62 57h34" stroke="#fffdf7" stroke-width="4"/><path d="M70 26q30-14 60 0M130 26l-9 .5M130 26l-4-8" stroke="#c8553d" stroke-width="2.4"/><path d="M130 130q-30 12-60 0M70 130l9-.5M70 130l4 8" stroke="#c8553d" stroke-width="2.4"/></svg>',
      // 1.7: a task with a time, and how long it lasts
      from: '<svg ' + S + '><rect x="16" y="18" width="76" height="114" rx="14" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><rect x="25" y="32" width="46" height="13" rx="6.5" fill="#eee7da" stroke="none"/><rect x="38" y="51" width="46" height="13" rx="6.5" fill="#d9ecd2" stroke="none"/><rect x="25" y="70" width="58" height="32" rx="8" fill="#eee7da" stroke="none"/><path d="M32 81h44M32 91h28" stroke="#9dc0ec" stroke-width="7" stroke-linecap="butt"/><path d="M32 81h44M32 91h28" stroke="#2b2620" stroke-width="2"/><path d="M98 84c8-10 16-12 26-8" stroke="#c8553d" stroke-width="3"/><path d="M117 69l8 7-9 6" stroke="#c8553d" stroke-width="3"/><rect x="130" y="44" width="56" height="62" rx="12" fill="#f7f3e9" stroke="#c8553d" stroke-width="2.4"/><text x="158" y="68" text-anchor="middle" font-family="Iowan Old Style, Georgia, serif" font-weight="700" font-size="17" fill="#2b2620" stroke="none">Do<tspan fill="#c8553d">.</tspan></text><rect x="138" y="80" width="40" height="15" rx="7.5" fill="#c8553d" stroke="none"/><path d="M152 87.5l4 4 7-8" stroke="#fffdf7" stroke-width="2.2"/></svg>',
      length: '<svg ' + S + '><rect x="22" y="14" width="156" height="122" rx="14" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><circle cx="42" cy="38" r="8" stroke="#3d6b8c" stroke-width="2.4"/><text x="58" y="43" font-family="Iowan Old Style, Georgia, serif" font-weight="700" font-size="15" fill="#2b2620" stroke="none">Dentist</text><text x="164" y="43" text-anchor="end" font-family="-apple-system, Helvetica, sans-serif" font-weight="600" font-size="11" fill="#3d6b8c" stroke="none">3pm</text><rect x="34" y="58" width="36" height="18" rx="9" stroke="#d9d2c2" stroke-width="1.6"/><rect x="76" y="58" width="44" height="18" rx="9" fill="#3d6b8c" stroke="#3d6b8c" stroke-width="1.6"/><text x="98" y="71" text-anchor="middle" font-family="-apple-system, Helvetica, sans-serif" font-weight="700" font-size="10" fill="#fffdf7" stroke="none">1 hour</text><rect x="126" y="58" width="40" height="18" rx="9" stroke="#d9d2c2" stroke-width="1.6"/><path d="M34 92h132" stroke="#e7e0d0" stroke-width="1.6"/><text x="34" y="108" font-family="-apple-system, Helvetica, sans-serif" font-size="9" fill="#a89f93" stroke="none">3 PM</text><text x="34" y="128" font-family="-apple-system, Helvetica, sans-serif" font-size="9" fill="#a89f93" stroke="none">4 PM</text><rect x="62" y="100" width="104" height="28" rx="6" fill="#d3dee6" stroke="#3d6b8c" stroke-width="1.6"/><text x="70" y="118" font-family="-apple-system, Helvetica, sans-serif" font-weight="600" font-size="10" fill="#2b2620" stroke="none">Dentist \u00b7 3\u20134pm</text></svg>',
      hello: '<svg ' + S + '><rect x="38" y="22" width="124" height="106" rx="16" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><text x="100" y="92" text-anchor="middle" font-family="Iowan Old Style, Georgia, serif" font-weight="700" font-size="46" fill="#2b2620" stroke="none">Do<tspan fill="#c8553d">.</tspan></text></svg>',
      write: '<svg ' + S + '><rect x="22" y="14" width="156" height="122" rx="14" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><rect x="36" y="28" width="92" height="22" rx="6" stroke="#d9d2c2" stroke-width="2"/><rect x="134" y="28" width="30" height="22" rx="6" fill="#c8553d"/><circle cx="46" cy="76" r="8" stroke="#c8553d" stroke-width="2.4"/><path d="M62 76h74" stroke="#2b2620" stroke-width="3"/><circle cx="46" cy="108" r="8" fill="#c8553d" stroke="#c8553d" stroke-width="2.4"/><path d="M42 108l3 3 6-6" stroke="#fffdf7" stroke-width="2.4"/><path d="M62 108h58" stroke="#a89f93" stroke-width="3"/></svg>',
      date: '<svg ' + S + '><rect x="22" y="30" width="156" height="90" rx="14" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><circle cx="46" cy="62" r="8" stroke="#3d6b8c" stroke-width="2.4"/><path d="M62 62h66" stroke="#2b2620" stroke-width="3"/><path d="M62 88h50" stroke="#a89f93" stroke-width="2.4"/><rect x="140" y="48" width="26" height="26" rx="5" fill="#fff" stroke="#c8553d" stroke-width="2"/><path d="M140 56h26" stroke="#c8553d" stroke-width="5"/><text x="153" y="71" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="11" font-weight="700" fill="#2b2620" stroke="none">17</text><path d="M124 82c0-5 4-9 9-9s9 4 9 9v5l3 4h-24l3-4z" fill="#e6b93c" stroke="#b8902a" stroke-width="1.6"/></svg>',
      dots: '<svg ' + S + '><rect x="14" y="20" width="98" height="66" rx="12" fill="#e7b2a4" stroke="#c8553d" stroke-width="2.4"/><path d="M26 38h40" stroke="#fffdf7" stroke-width="4"/><rect x="72" y="62" width="30" height="16" rx="8" fill="#fffdf7" fill-opacity=".35" stroke="#fffdf7" stroke-width="1.8"/><circle cx="80" cy="70" r="2.2" fill="#fffdf7"/><circle cx="87" cy="70" r="2.2" fill="#fffdf7"/><circle cx="94" cy="70" r="2.2" fill="#fffdf7"/><rect x="98" y="52" width="88" height="84" rx="12" fill="#fffdf7" stroke="#2b2620" stroke-width="2"/><path d="M110 68h44M110 86h52M110 104h36M110 122h46" stroke="#a89f93" stroke-width="2.6"/><path d="M170 64l4 4 6-8" stroke="#c8553d" stroke-width="2.4"/></svg>',
      cards: '<svg ' + S + '><rect x="44" y="18" width="112" height="30" rx="10" fill="#d3dee6" stroke="#3d6b8c" stroke-width="2"/><rect x="36" y="32" width="128" height="30" rx="10" fill="#dfeadf" stroke="#4a8a5c" stroke-width="2"/><rect x="26" y="48" width="148" height="88" rx="14" fill="#fffdf7" stroke="#c8553d" stroke-width="2.4"/><path d="M42 72h60" stroke="#2b2620" stroke-width="3"/><path d="M42 94h96M42 114h70" stroke="#a89f93" stroke-width="2.4"/><path d="M176 92h18M186 84l8 8-8 8" stroke="#2b2620" stroke-width="2.4"/></svg>',
      columns: '<svg ' + S + '><rect x="14" y="20" width="54" height="112" rx="10" fill="#fffdf7" stroke="#c8553d" stroke-width="2.4"/><rect x="73" y="20" width="54" height="112" rx="10" fill="#fffdf7" stroke="#3d6b8c" stroke-width="2.4"/><rect x="132" y="20" width="54" height="112" rx="10" fill="#fffdf7" stroke="#4a8a5c" stroke-width="2.4" stroke-dasharray="6 5"/><path d="M24 40h30M83 40h30M142 40h30" stroke="#2b2620" stroke-width="3"/><path d="M24 60h34M24 76h26M83 60h34M83 76h22M142 60h30" stroke="#a89f93" stroke-width="2.2"/></svg>',
      today: '<svg ' + S + '><rect x="22" y="14" width="156" height="122" rx="14" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><text x="38" y="40" font-family="Iowan Old Style, Georgia, serif" font-weight="700" font-size="17" fill="#2b2620" stroke="none">Today<tspan fill="#c8553d">.</tspan></text><path d="M38 58v20" stroke="#3d6b8c" stroke-width="4"/><path d="M48 62h20" stroke="#a89f93" stroke-width="2.4"/><path d="M48 73h80" stroke="#2b2620" stroke-width="3"/><path d="M38 92v20" stroke="#c8553d" stroke-width="4"/><path d="M48 96h20" stroke="#a89f93" stroke-width="2.4"/><path d="M48 107h64" stroke="#2b2620" stroke-width="3"/></svg>',
      cal: '<svg ' + S + '><rect x="50" y="22" width="100" height="106" rx="16" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><path d="M50 50h100" stroke="#c8553d" stroke-width="2"/><rect x="51" y="23" width="98" height="26" rx="15" fill="#c8553d" stroke="none"/><text x="100" y="41" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="12" font-weight="700" fill="#fffdf7" stroke="none" letter-spacing="1.5">TODAY</text><rect x="64" y="62" width="72" height="18" rx="5" fill="#d3dee6" stroke="#3d6b8c" stroke-width="1.6"/><rect x="64" y="86" width="52" height="14" rx="5" fill="#dfeadf" stroke="#4a8a5c" stroke-width="1.6"/><circle cx="72" cy="114" r="5" stroke="#c8553d" stroke-width="2"/><path d="M82 114h40" stroke="#2b2620" stroke-width="2.6"/></svg>',
      zone: '<svg ' + S + '><rect x="18" y="26" width="164" height="98" rx="14" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><circle cx="42" cy="60" r="8" stroke="#c8553d" stroke-width="2.4"/><path d="M58 60h52" stroke="#2b2620" stroke-width="3"/><circle cx="150" cy="58" r="17" fill="#d3dee6" stroke="#3d6b8c" stroke-width="2.2"/><path d="M133 58h34M150 41c-7 5-7 29 0 34M150 41c7 5 7 29 0 34" stroke="#3d6b8c" stroke-width="1.8"/><text x="34" y="100" font-family="-apple-system, Helvetica, Arial" font-size="12" font-weight="700" fill="#b8702a" stroke="none">12:00 PM</text><text x="94" y="100" font-family="-apple-system, Helvetica, Arial" font-size="10.5" fill="#8a8176" stroke="none">\u00b7 2:00 PM Cairo</text></svg>',
      share: '<svg ' + S + '><rect x="16" y="24" width="92" height="104" rx="12" fill="#fffdf7" stroke="#c8553d" stroke-width="2.4"/><path d="M30 44h44" stroke="#2b2620" stroke-width="3"/><circle cx="34" cy="68" r="5" stroke="#c8553d" stroke-width="2"/><path d="M46 68h44" stroke="#a89f93" stroke-width="2.4"/><circle cx="34" cy="88" r="5" stroke="#c8553d" stroke-width="2"/><path d="M46 88h34" stroke="#a89f93" stroke-width="2.4"/><circle cx="34" cy="108" r="5" stroke="#c8553d" stroke-width="2"/><path d="M46 108h40" stroke="#a89f93" stroke-width="2.4"/><path d="M114 76h14M122 69l7 7-7 7" stroke="#2b2620" stroke-width="2.4"/><rect x="136" y="30" width="48" height="24" rx="7" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><text x="160" y="46" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="11" font-weight="700" fill="#2b2620" stroke="none">Text</text><rect x="136" y="64" width="48" height="24" rx="7" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><text x="160" y="80" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="11" font-weight="700" fill="#2b2620" stroke="none">PDF</text><rect x="136" y="98" width="48" height="24" rx="7" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><text x="160" y="114" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="11" font-weight="700" fill="#2b2620" stroke="none">Link</text></svg>',
      connect: '<svg ' + S + '><rect x="22" y="14" width="156" height="122" rx="14" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><rect x="36" y="30" width="24" height="16" rx="5" fill="#2b2620" stroke="none"/><rect x="64" y="30" width="24" height="16" rx="5" stroke="#d9d2c2" stroke-width="1.8"/><rect x="98" y="27" width="68" height="22" rx="11" fill="#3f8f8a" stroke="none"/><path d="M108 38h8M112 34v8" stroke="#fffdf7" stroke-width="2.2"/><path d="M122 38h36" stroke="#fffdf7" stroke-width="2.6"/><path d="M36 66h130M36 90h130M36 114h130" stroke="#e7e0d0" stroke-width="1.6"/><rect x="54" y="70" width="80" height="16" rx="5" fill="#d3dee6" stroke="#3d6b8c" stroke-width="1.6"/><rect x="54" y="94" width="58" height="16" rx="5" fill="#fbe6d4" stroke="#d98a3d" stroke-width="1.6"/></svg>',
      friend: '<svg ' + S + '><rect x="26" y="14" width="148" height="122" rx="14" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><rect x="40" y="28" width="120" height="24" rx="7" stroke="#d9d2c2" stroke-width="2"/><path d="M54 33l2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5-3.6-3.5 5-.7z" fill="#e6b93c" stroke="#b8902a" stroke-width="1.2"/><path d="M70 40h50" stroke="#2b2620" stroke-width="2.6"/><path d="M148 36l4 4-4 4" stroke="#a89f93" stroke-width="2"/><path d="M40 68h46" stroke="#a89f93" stroke-width="2.4"/><rect x="40" y="80" width="120" height="40" rx="8" stroke="#c8553d" stroke-width="2" stroke-dasharray="5 5"/><path d="M62 100h18M88 100h4M100 100h18M126 100h12" stroke="#2b2620" stroke-width="4"/></svg>',
      newphone: '<svg ' + S + '><rect x="20" y="22" width="52" height="104" rx="11" fill="#fffdf7" stroke="#a89f93" stroke-width="2" stroke-dasharray="5 5"/><path d="M32 46h28M32 60h22M32 74h26" stroke="#d9d2c2" stroke-width="2.4"/><rect x="128" y="22" width="52" height="104" rx="11" fill="#fffdf7" stroke="#c8553d" stroke-width="2.4"/><path d="M140 46h28" stroke="#2b2620" stroke-width="3"/><path d="M140 60h22M140 74h26M140 88h18" stroke="#a89f93" stroke-width="2.4"/><rect x="84" y="52" width="32" height="32" rx="5" fill="#fffdf7" stroke="#2b2620" stroke-width="2"/><rect x="89" y="57" width="8" height="8" fill="#2b2620" stroke="none"/><rect x="103" y="57" width="8" height="8" fill="#2b2620" stroke="none"/><rect x="89" y="71" width="8" height="8" fill="#2b2620" stroke="none"/><path d="M104 72h6M104 77h3M109 77v1" stroke="#2b2620" stroke-width="2.2"/><path d="M90 100h20M103 94l7 6-7 6" stroke="#2b2620" stroke-width="2.4"/></svg>',
      accounts: '<svg ' + S + '><rect x="22" y="14" width="156" height="122" rx="14" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><path d="M36 34h46" stroke="#a89f93" stroke-width="2.4"/><rect x="36" y="46" width="60" height="26" rx="13" fill="#e6f1f0" stroke="#3f8f8a" stroke-width="2"/><text x="66" y="63" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="11" font-weight="700" fill="#2f7773" stroke="none">Google</text><rect x="104" y="46" width="60" height="26" rx="13" fill="#e6f1f0" stroke="#3f8f8a" stroke-width="2"/><text x="134" y="63" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="11" font-weight="700" fill="#2f7773" stroke="none">Outlook</text><path d="M36 86h128M36 108h128" stroke="#e7e0d0" stroke-width="1.6"/><rect x="52" y="90" width="76" height="14" rx="5" fill="#d3dee6" stroke="#3d6b8c" stroke-width="1.6"/><rect x="52" y="112" width="54" height="14" rx="5" fill="#fbe6d4" stroke="#d98a3d" stroke-width="1.6"/></svg>',
      team: '<svg ' + S + '><rect x="62" y="20" width="76" height="110" rx="12" fill="#fffdf7" stroke="#c8553d" stroke-width="2.4"/><path d="M76 40h40" stroke="#2b2620" stroke-width="3"/><circle cx="80" cy="62" r="6" stroke="#c8553d" stroke-width="2.2"/><path d="M92 62h32" stroke="#a89f93" stroke-width="2.4"/><circle cx="80" cy="84" r="6" stroke="#c8553d" stroke-width="2.2"/><path d="M92 84h26" stroke="#a89f93" stroke-width="2.4"/><circle cx="80" cy="106" r="6" fill="#c8553d" stroke="#c8553d" stroke-width="2.2"/><path d="M92 106h30" stroke="#a89f93" stroke-width="2.4"/><circle cx="30" cy="54" r="9" fill="#d3dee6" stroke="#3d6b8c" stroke-width="2.2"/><path d="M16 82c2-10 9-14 14-14s12 4 14 14" stroke="#3d6b8c" stroke-width="2.2"/><circle cx="170" cy="38" r="9" fill="#dfeadf" stroke="#4a8a5c" stroke-width="2.2"/><path d="M156 66c2-10 9-14 14-14s12 4 14 14" stroke="#4a8a5c" stroke-width="2.2"/><circle cx="170" cy="90" r="9" fill="#fbe6d4" stroke="#d98a3d" stroke-width="2.2"/><path d="M156 118c2-10 9-14 14-14s12 4 14 14" stroke="#d98a3d" stroke-width="2.2"/><path d="M47 68h12M141 54h12M141 104h12" stroke="#a89f93" stroke-width="2" stroke-dasharray="3 4"/></svg>',
      voice: '<svg ' + S + '><rect x="22" y="26" width="156" height="98" rx="14" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><rect x="45" y="46" width="18" height="34" rx="9" fill="#fbe1da" stroke="#c8553d" stroke-width="2.4"/><path d="M37 70a17 17 0 0 0 34 0M54 87v10M46 97h16" stroke="#c8553d" stroke-width="2.4"/><path d="M83 62v16M91 54v32M99 64v12" stroke="#a89f93" stroke-width="2.6"/><path d="M108 70h10M114 65l5 5-5 5" stroke="#2b2620" stroke-width="2.2"/><circle cx="134" cy="62" r="7" stroke="#c8553d" stroke-width="2.4"/><path d="M146 62h20" stroke="#2b2620" stroke-width="3"/><path d="M128 82h34" stroke="#a89f93" stroke-width="2.4"/></svg>',
      menu: '<svg ' + S + '><rect x="40" y="12" width="120" height="126" rx="14" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><text x="54" y="36" font-family="Iowan Old Style, Georgia, serif" font-weight="700" font-size="15" fill="#2b2620" stroke="none">Menu</text><path d="M54 56h44" stroke="#2b2620" stroke-width="2.6"/><rect x="118" y="48" width="28" height="16" rx="8" fill="#4a8a5c" stroke="none"/><circle cx="138" cy="56" r="6" fill="#fffdf7" stroke="none"/><path d="M54 80h40" stroke="#2b2620" stroke-width="2.6"/><rect x="118" y="72" width="28" height="16" rx="8" fill="#e7e0d0" stroke="none"/><circle cx="126" cy="80" r="6" fill="#fffdf7" stroke="none"/><path d="M54 104h56M54 124h46" stroke="#a89f93" stroke-width="2.4"/><path d="M140 100l4 4-4 4M140 120l4 4-4 4" stroke="#a89f93" stroke-width="2"/></svg>',
      bell: '<svg ' + S + '><rect x="58" y="34" width="84" height="84" rx="20" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><text x="94" y="88" text-anchor="middle" font-family="Iowan Old Style, Georgia, serif" font-weight="700" font-size="34" fill="#2b2620" stroke="none">Do<tspan fill="#c8553d">.</tspan></text><circle cx="140" cy="36" r="15" fill="#e5484d" stroke="none"/><text x="140" y="42" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="16" font-weight="700" fill="#fff" stroke="none">2</text><path d="M18 96c0-9 6-15 13-15s13 6 13 15v8l4 5H14l4-5z" fill="#fffdf7" stroke="#2b2620" stroke-width="2"/><path d="M27 114a4 4 0 0 0 8 0" stroke="#2b2620" stroke-width="2"/><circle cx="168" cy="104" r="5" fill="#0a84ff" stroke="none"/><path d="M178 100h12M178 110h8" stroke="#a89f93" stroke-width="2.2"/></svg>',
      invite: '<svg ' + S + '><rect x="22" y="22" width="156" height="106" rx="14" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><rect x="36" y="36" width="128" height="22" rx="7" fill="#c8553d" stroke="none"/><path d="M62 47h76" stroke="#fffdf7" stroke-width="2.6"/><circle cx="48" cy="82" r="8" fill="#d3dee6" stroke="#3d6b8c" stroke-width="2"/><path d="M62 82h34" stroke="#2b2620" stroke-width="2.6"/><rect x="104" y="73" width="30" height="18" rx="9" fill="#4a8a5c" stroke="none"/><path d="M113 82l4 4 7-7" stroke="#fffdf7" stroke-width="2.2"/><rect x="138" y="73" width="26" height="18" rx="9" stroke="#d9d2c2" stroke-width="1.8"/><circle cx="48" cy="110" r="8" fill="#dfeadf" stroke="#4a8a5c" stroke-width="2"/><path d="M62 110h48" stroke="#a89f93" stroke-width="2.4"/></svg>',
      two: '<svg ' + S + '><rect x="22" y="38" width="156" height="76" rx="14" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><circle cx="44" cy="62" r="8" stroke="#c8553d" stroke-width="2.4"/><path d="M60 62h84" stroke="#2b2620" stroke-width="3"/><rect x="60" y="80" width="50" height="20" rx="10" fill="#d3dee6" stroke="#3d6b8c" stroke-width="1.8"/><text x="85" y="94" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="10.5" font-weight="700" fill="#2b2620" stroke="none">For Lina</text><rect x="116" y="80" width="46" height="20" rx="10" fill="#dfeadf" stroke="#4a8a5c" stroke-width="1.8"/><text x="139" y="94" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="10.5" font-weight="700" fill="#2b2620" stroke="none">&amp; Sam</text></svg>',
      month: '<svg ' + S + '><rect x="28" y="14" width="144" height="124" rx="14" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><path d="M46 35l-5 5 5 5M154 35l5 5-5 5" stroke="#8a8176" stroke-width="2"/><text x="100" y="45" text-anchor="middle" font-family="Iowan Old Style, Georgia, serif" font-weight="700" font-size="14" fill="#2b2620" stroke="none">March</text><text x="81" y="64" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">1</text><text x="100" y="64" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">2</text><text x="119" y="64" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">3</text><text x="138" y="64" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">4</text><text x="157" y="64" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">5</text><circle cx="157" cy="68" r="1.5" fill="#c8553d" stroke="none"/><text x="43" y="79" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">6</text><text x="62" y="79" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">7</text><text x="81" y="79" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">8</text><text x="100" y="79" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">9</text><text x="119" y="79" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">10</text><text x="138" y="79" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">11</text><text x="157" y="79" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">12</text><circle cx="157" cy="83" r="1.5" fill="#c8553d" stroke="none"/><text x="43" y="94" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">13</text><text x="62" y="94" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">14</text><text x="81" y="94" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">15</text><text x="100" y="94" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">16</text><rect x="111" y="84" width="16" height="14" rx="4" fill="#2b2620" stroke="none"/><text x="119" y="94" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" font-weight="700" fill="#fffdf7" stroke="none">17</text><text x="138" y="94" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">18</text><text x="157" y="94" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">19</text><text x="43" y="109" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">20</text><text x="62" y="109" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">21</text><text x="81" y="109" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">22</text><text x="100" y="109" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">23</text><circle cx="100" cy="113" r="1.5" fill="#c8553d" stroke="none"/><text x="119" y="109" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">24</text><text x="138" y="109" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">25</text><text x="157" y="109" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">26</text><text x="43" y="124" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">27</text><text x="62" y="124" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">28</text><circle cx="62" cy="128" r="1.5" fill="#c8553d" stroke="none"/><text x="81" y="124" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">29</text><text x="100" y="124" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">30</text><text x="119" y="124" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#2b2620" stroke="none">31</text></svg>',
      fixes: '<svg ' + S + '><rect x="30" y="20" width="140" height="110" rx="14" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><circle cx="52" cy="48" r="9" fill="#4a8a5c" stroke="none"/><path d="M47 48l3.5 3.5 6.5-6.5" stroke="#fffdf7" stroke-width="2.4"/><path d="M70 48h80" stroke="#2b2620" stroke-width="3"/><circle cx="52" cy="76" r="9" fill="#4a8a5c" stroke="none"/><path d="M47 76l3.5 3.5 6.5-6.5" stroke="#fffdf7" stroke-width="2.4"/><path d="M70 76h62" stroke="#a89f93" stroke-width="2.6"/><circle cx="52" cy="104" r="9" fill="#4a8a5c" stroke="none"/><path d="M47 104l3.5 3.5 6.5-6.5" stroke="#fffdf7" stroke-width="2.4"/><path d="M70 104h72" stroke="#a89f93" stroke-width="2.6"/></svg>',
      colours: '<svg ' + S + '><rect x="30" y="24" width="140" height="102" rx="14" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><circle cx="56" cy="54" r="11" fill="#c8553d"/><circle cx="85" cy="54" r="11" fill="#3d6b8c"/><circle cx="114" cy="54" r="11" fill="#4a8a5c"/><circle cx="143" cy="54" r="11" fill="#d98a3d"/><circle cx="56" cy="84" r="11" fill="#b8577a"/><circle cx="85" cy="84" r="11" fill="#3f8fc4"/><circle cx="114" cy="84" r="11" fill="#7d8a3a"/><circle cx="143" cy="84" r="11" fill="#5d6b7a"/><circle cx="56" cy="112" r="4" fill="#8e4a7e"/><circle cx="72" cy="112" r="4" fill="#2f6b45"/><circle cx="88" cy="112" r="4" fill="#a0522d"/><circle cx="104" cy="112" r="4" fill="#3f3b38"/></svg>',
      find: '<svg ' + S + '><rect x="22" y="24" width="122" height="34" rx="17" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><circle cx="42" cy="41" r="7" stroke="#2b2620" stroke-width="2.4"/><path d="M47 46l5 5" stroke="#2b2620" stroke-width="2.4"/><path d="M60 41h50" stroke="#a89f93" stroke-width="2.4"/><rect x="104" y="76" width="74" height="54" rx="12" fill="#fffdf7" stroke="#4a8a5c" stroke-width="2.2"/><rect x="128" y="96" width="26" height="22" rx="4" fill="#dfeadf" stroke="#4a8a5c" stroke-width="2"/><path d="M134 96v-6a7 7 0 0 1 14 0v6" stroke="#4a8a5c" stroke-width="2.2"/><path d="M52 92c16 0 30 6 44 14" stroke="#a89f93" stroke-width="2" stroke-dasharray="4 5"/></svg>',
      // 1.5: things that repeat, dark, eleven languages, a shared list that rings
      repeat: '<svg ' + S + '><rect x="22" y="14" width="156" height="122" rx="14" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><rect x="22" y="14" width="156" height="26" rx="14" fill="#c98a2b" stroke="none"/><rect x="22" y="30" width="156" height="10" fill="#c98a2b" stroke="none"/><path d="M36 28h52" stroke="#fffdf7" stroke-width="3"/><path d="M150 22a7 7 0 1 1-6 3.4M143 21v5h5" stroke="#fffdf7" stroke-width="2"/><circle cx="42" cy="60" r="8" fill="#c98a2b" stroke="#c98a2b" stroke-width="2.4"/><path d="M38 60l3 3 6-6" stroke="#fffdf7" stroke-width="2.4"/><path d="M58 57h64" stroke="#a89f93" stroke-width="3"/><path d="M58 69h24" stroke="#4a8a5c" stroke-width="2.4"/><rect x="88" y="64" width="34" height="10" rx="5" stroke="#d9d2c2" stroke-width="1.6"/><circle cx="62" cy="81" r="2.6" fill="#c98a2b" stroke="none"/><circle cx="70" cy="81" r="2.6" fill="#c98a2b" stroke="none"/><circle cx="78" cy="81" r="2.6" fill="#c98a2b" stroke="none"/><circle cx="86" cy="81" r="2.6" fill="#c98a2b" stroke="none"/><circle cx="94" cy="81" r="2.6" fill="#c98a2b" stroke="none"/><circle cx="102" cy="81" r="2.6" stroke="#c98a2b" stroke-width="1.4"/><path d="M30 94h140" stroke="#e7e0d0" stroke-width="1.6"/><circle cx="42" cy="112" r="8" stroke="#c98a2b" stroke-width="2.4"/><path d="M58 109h50" stroke="#2b2620" stroke-width="3"/><path d="M58 121h22" stroke="#c98a2b" stroke-width="2.4"/><rect x="86" y="116" width="40" height="10" rx="5" stroke="#d9d2c2" stroke-width="1.6"/><path d="M152 104c0-5 4-9 9-9s9 4 9 9v5l3 4h-24l3-4z" fill="#e6b93c" stroke="#b8902a" stroke-width="1.6"/></svg>',
      dark: '<svg ' + S + '><rect x="20" y="20" width="84" height="112" rx="14" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><circle cx="40" cy="40" r="7" stroke="#e6b93c" stroke-width="2.4"/><path d="M40 27v3M40 50v3M27 40h3M50 40h3M31 31l2 2M47 47l2 2M31 49l2-2M47 33l2-2" stroke="#e6b93c" stroke-width="2"/><circle cx="36" cy="72" r="6" stroke="#c8553d" stroke-width="2.2"/><path d="M48 72h40" stroke="#2b2620" stroke-width="3"/><circle cx="36" cy="94" r="6" stroke="#c8553d" stroke-width="2.2"/><path d="M48 94h32" stroke="#a89f93" stroke-width="2.6"/><circle cx="36" cy="116" r="6" stroke="#c8553d" stroke-width="2.2"/><path d="M48 116h36" stroke="#a89f93" stroke-width="2.6"/><rect x="96" y="20" width="84" height="112" rx="14" fill="#1b1814" stroke="#3a342c" stroke-width="2"/><path d="M164 32a9 9 0 1 0 6 13 7 7 0 0 1-6-13z" fill="#ede6d9" stroke="none"/><circle cx="112" cy="72" r="6" stroke="#e07a62" stroke-width="2.2"/><path d="M124 72h40" stroke="#ede6d9" stroke-width="3"/><circle cx="112" cy="94" r="6" stroke="#e07a62" stroke-width="2.2"/><path d="M124 94h32" stroke="#81786c" stroke-width="2.6"/><circle cx="112" cy="116" r="6" stroke="#e07a62" stroke-width="2.2"/><path d="M124 116h36" stroke="#81786c" stroke-width="2.6"/></svg>',
      langs: '<svg ' + S + '><rect x="60" y="40" width="80" height="70" rx="18" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><text x="100" y="86" text-anchor="middle" font-family="Iowan Old Style, Georgia, serif" font-weight="700" font-size="30" fill="#2b2620" stroke="none">Do<tspan fill="#c8553d">.</tspan></text><rect x="14" y="16" width="44" height="28" rx="10" fill="#d3dee6" stroke="#3d6b8c" stroke-width="1.8"/><text x="36" y="35" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="13" font-weight="700" fill="#2b2620" stroke="none">Aa</text><rect x="142" y="14" width="44" height="28" rx="10" fill="#fbe1da" stroke="#c8553d" stroke-width="1.8"/><text x="164" y="33" text-anchor="middle" font-family="-apple-system, Geeza Pro, Arial" font-size="14" font-weight="700" fill="#2b2620" stroke="none">ع</text><rect x="10" y="110" width="44" height="28" rx="10" fill="#dfeadf" stroke="#4a8a5c" stroke-width="1.8"/><text x="32" y="129" text-anchor="middle" font-family="-apple-system, Hiragino Sans, Arial" font-size="13" font-weight="700" fill="#2b2620" stroke="none">あ</text><rect x="146" y="108" width="44" height="28" rx="10" fill="#fbe6d4" stroke="#d98a3d" stroke-width="1.8"/><text x="168" y="127" text-anchor="middle" font-family="-apple-system, Apple SD Gothic Neo, Arial" font-size="13" font-weight="700" fill="#2b2620" stroke="none">가</text><path d="M58 40l8 8M142 42l-8 8M54 112l10-8M146 110l-10-8" stroke="#a89f93" stroke-width="1.8"/></svg>',
      free: '<svg ' + S + '><rect x="24" y="30" width="104" height="100" rx="14" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><path d="M24 44a14 14 0 0 1 14-14h76a14 14 0 0 1 14 14v6H24z" fill="#c8553d" stroke="none"/><path d="M38 40h40" stroke="#fffdf7" stroke-width="3"/><circle cx="44" cy="72" r="7" fill="#c8553d" stroke="none"/><path d="M40.5 72l2.6 2.6 4.6-5" stroke="#fffdf7" stroke-width="2"/><path d="M58 72h50" stroke="#2b2620" stroke-width="2.6"/><circle cx="44" cy="100" r="7" stroke="#c8553d" stroke-width="2"/><path d="M58 100h38" stroke="#a89f93" stroke-width="2.4"/><rect x="112" y="58" width="68" height="62" rx="10" fill="#fffdf7" stroke="#3d6b8c" stroke-width="2"/><path d="M112 76h68" stroke="#3d6b8c" stroke-width="2"/><circle cx="126" cy="90" r="3" fill="#a89f93" stroke="none"/><circle cx="140" cy="90" r="3" fill="#a89f93" stroke="none"/><circle cx="154" cy="90" r="3" fill="#c8553d" stroke="none"/><circle cx="168" cy="90" r="3" fill="#a89f93" stroke="none"/><circle cx="126" cy="105" r="3" fill="#a89f93" stroke="none"/><circle cx="140" cy="105" r="3" fill="#a89f93" stroke="none"/><path d="M150 14l22 0 10 10-22 22-20-20z" fill="#4f8a5f" stroke="none"/><circle cx="170" cy="22" r="3.2" fill="#fffdf7" stroke="none"/><path d="M152 30l6 6 10-12" stroke="#fffdf7" stroke-width="2.6"/></svg>',
      ping: '<svg ' + S + '><rect x="40" y="52" width="120" height="86" rx="14" fill="#fffdf7" stroke="#3d6b8c" stroke-width="2.4"/><path d="M56 74h50" stroke="#2b2620" stroke-width="3"/><circle cx="60" cy="96" r="5" stroke="#3d6b8c" stroke-width="2"/><path d="M72 96h56" stroke="#a89f93" stroke-width="2.4"/><circle cx="60" cy="118" r="5" stroke="#3d6b8c" stroke-width="2"/><path d="M72 118h40" stroke="#a89f93" stroke-width="2.4"/><rect x="22" y="12" width="156" height="40" rx="12" fill="#f4efe4" stroke="#d9d2c2" stroke-width="1.8"/><rect x="32" y="21" width="22" height="22" rx="6" fill="#fffdf7" stroke="#d9d2c2" stroke-width="1.4"/><text x="43" y="37" text-anchor="middle" font-family="Iowan Old Style, Georgia, serif" font-weight="700" font-size="11" fill="#2b2620" stroke="none">Do<tspan fill="#c8553d">.</tspan></text><path d="M62 27h54" stroke="#2b2620" stroke-width="2.6"/><path d="M62 37h88" stroke="#a89f93" stroke-width="2.2"/><circle cx="166" cy="14" r="7" fill="#c8553d" stroke="none"/></svg>',
      // 1.6: a widget on the Home Screen
      yourday: '<svg ' + S + '><rect x="24" y="22" width="152" height="50" rx="12" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><circle cx="46" cy="47" r="10" fill="#e6b93c" stroke="none"/><path d="M64 40h70" stroke="#2b2620" stroke-width="3"/><path d="M64 54h92" stroke="#a89f93" stroke-width="2.4"/><text x="166" y="36" text-anchor="end" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#8a8176" stroke="none">8:00</text><rect x="24" y="82" width="152" height="50" rx="12" fill="#fffdf7" stroke="#d9d2c2" stroke-width="2"/><path d="M52 98a10 10 0 1 0 0 18 8 8 0 0 1 0-18z" fill="#3d6b8c" stroke="none"/><path d="M64 100h56" stroke="#2b2620" stroke-width="3"/><rect x="64" y="110" width="66" height="13" rx="6.5" fill="#c8553d" stroke="none"/><text x="97" y="120" text-anchor="middle" font-family="-apple-system, Helvetica, Arial" font-size="7.5" font-weight="700" fill="#fff" stroke="none">TOMORROW</text><text x="166" y="96" text-anchor="end" font-family="-apple-system, Helvetica, Arial" font-size="9" fill="#8a8176" stroke="none">20:00</text></svg>',
      widget: '<svg ' + S + '><rect x="56" y="8" width="88" height="136" rx="16" fill="#e9dcc6" stroke="#a89f93" stroke-width="2"/><rect x="64" y="22" width="72" height="44" rx="9" fill="#fffdf7" stroke="#d9d2c2" stroke-width="1.6"/><text x="71" y="36" font-family="Iowan Old Style, Georgia, serif" font-size="10" font-weight="700" fill="#2b2620">To do<tspan fill="#c8553d">.</tspan></text><path d="M71 45h34M71 53h26M71 61h30" stroke="#c8553d" stroke-width="2.4"/><path d="M112 45h16M112 53h12" stroke="#a89f93" stroke-width="2"/><rect x="66" y="76" width="16" height="16" rx="4" fill="#fffdf7" opacity=".7"/><rect x="88" y="76" width="16" height="16" rx="4" fill="#fffdf7" opacity=".7"/><rect x="110" y="76" width="16" height="16" rx="4" fill="#fffdf7" stroke="#c8553d" stroke-width="1.6"/><rect x="66" y="98" width="16" height="16" rx="4" fill="#fffdf7" opacity=".7"/><rect x="88" y="98" width="16" height="16" rx="4" fill="#fffdf7" opacity=".7"/><rect x="110" y="98" width="16" height="16" rx="4" fill="#fffdf7" opacity=".7"/><circle cx="170" cy="40" r="14" fill="#c8553d"/><path d="M170 33v14M163 40h14" stroke="#fff" stroke-width="2.6"/></svg>',
    };

    // The pages about what came in this version. They are in the tour for
    // everybody, and on their own (marked "New in ...") for somebody who
    // already had Do. and will not take the tour again. Only what this
    // device has: the calendar button and referrals are in the iPhone app,
    // so the web does not promise them.
    function canRefer() { try { return typeof refOn === "function" && refOn(); } catch (e) { return false; } }
    var ZONE_PAGE = { art: "zone", title: "Times that follow you",
      body: "Type a time with a place, like <b>2pm Cairo time</b>. Do. puts it on your own clock and keeps the place beside it, in your lists, in Today and in the Calendar." };
    var SHARE_PAGE = { art: "share", title: "Share a copy",
      body: "Tap <b>Share</b> under a list, then send a copy as <b>text</b>, a <b>PDF</b> or a <b>Do. link</b>. It is a copy: what they change never changes yours." };
    // 1.3: a new phone without the old one, and Google and Outlook calendars.
    function recoveryTourPage() {
      var cloud = false;
      try { cloud = typeof keyCloud === "function" && !!keyCloud(); } catch (e) {}
      return { art: "newphone", title: "A new phone, the same lists",
        body: "With <b>Sync</b> on, save a <b>recovery key</b> from <b>Devices and recovery</b> in the <b>Menu</b>: a page with a QR code. If you lose your phone, that page opens your lists on the new one. Nobody else has the key, so keep the page safe." +
          (cloud ? " Or keep the key in <b>iCloud Keychain</b>, and a new iPhone finds your lists by itself." : "") };
    }
    var ACCOUNTS_PAGE = { art: "accounts", title: "Google and Outlook, step by step",
      body: "In the <b>Calendar</b>, tap the calendars button beside Day and Week, then <b>Add Google</b> or <b>Add Outlook</b>. Three steps add the account to your iPhone, and its calendar shows in Do. by itself. Do. never sees your password." };
    // 1.3: a list several people keep together, and tasks said aloud.
    // Starting a shared list and the microphone are in the iPhone app; a
    // browser can join a list somebody shared and use it like everyone else.
    function inApp() { return typeof voiceBridge === "function" ? NATIVE : false; }
    function teamTourPage() {
      return { art: "team", title: "Share a list with people",
        body: inApp()
          ? "Tap <b>Share</b> under a list, then <b>Share with people</b>, and send the <b>invitation link</b>. Each person asks to join and you let them in with one tap. Everyone sees the same list, adds to it and gives tasks to each other. It stays encrypted: only its people hold the key."
          : "Invited to someone’s list? Open their link, or use <b>Join a shared list</b> in the <b>Menu</b>. You see the same list as everyone in it, and can add to it, tick things off and give tasks to each other. Starting a shared list is in the iPhone app." };
    }
    var VOICE_PAGE = { art: "voice", title: "Say it, and it is on the list",
      body: "Tap the <b>microphone</b> beside the add box and say the task: <b>“Meeting with Sam tomorrow at 5 pm, in Personal”</b>. Do. shows what it understood before adding it. Your voice is turned into words on your iPhone and is not sent anywhere." };
    function canSpeak() { return typeof voiceBridge === "function" && !!voiceBridge(); }
    // 1.8 (17 Dec): the Menu cut to seven rows, Devices and recovery first
    var MENU_PAGE = { art: "menu", title: "A simpler Menu",
      body: "Tap <b>Menu</b>: it is shorter now. <b>Devices and recovery</b> is at the top, to add a device or save your recovery key in one tap. Help, rating Do. and privacy are under <b>Help and feedback</b>." };
    function bellPage() {
      return { art: "bell", title: "Nothing missed",
        body: "The <b>bell</b> beside Menu holds your notifications: a reminder that is due, a task given to you, new tasks in a shared list, someone asking to join yours." +
          (inApp() ? " The number shows on Do.’s icon too, and goes once you have read them." : "") };
    }
    function invitePage() {
      return { art: "invite", title: "One link per list",
        body: inApp()
          ? "Each shared list has one <b>invitation link</b>. Send it to anyone; each person asks to join and you tap <b>Let in</b> or <b>No</b>. Let in the wrong person? Remove them from the list’s people."
          : "A shared list now has one <b>invitation link</b>. Open it, type your name, and you are in as soon as the owner lets you in." };
    }
    var TWO_PAGE = { art: "two", title: "A task for two",
      body: "In a shared list, give a task to someone, then tap <b>+ Add</b> beside their name to give it to a second person. It shows under <b>Mine</b> for both of you." };
    var DAY_PAGE = { art: "month", title: "Today, and any day",
      body: "<b>Today</b> now shows just today: what is due and your meetings. Older open tasks are counted at the bottom and stay in their lists. In the <b>Calendar</b>, tap the <b>date</b> at the top to see the whole month and pick any day." };
    var COLOURS_PAGE = { art: "colours", title: "More colours",
      body: "Twelve more colours for your lists. Spread the cards out, tap <b>Colours &amp; more</b> and pick one." };
    // the rest of 1.4, together: what was mended rather than added
    function fixesPage() {
      return { art: "fixes", title: "And smaller things",
        body: "<b>Sync</b> shows that it is working, and tells you when it is done." +
          (onDuo() ? " On the <b>iPhone Duo</b> unfolded, every button fits beside the clock." : "") };
    }
    // only a Duo has the status area down the side or across a wide top
    function onDuo() {
      var r = document.documentElement.classList;
      return inApp() && (r.contains("has-pill") || r.contains("pill-top"));
    }
    // 1.5: what is shown to somebody updating. Things that repeat, dark,
    // eleven languages first; the rest together on one page.
    function repeatPage() {
      return { art: "repeat", title: "Things that repeat",
        body: "Medication every day, rent every month: add it once to <b>Scheduled tasks</b>, with its time. Do. reminds you, you tick it off each time, and the next one is already waiting." +
          (inApp() ? " When the reminder rings, press and hold it and tap <b>Done</b>." : "") };
    }
    function darkPage() {
      return { art: "dark", title: "Dark theme",
        body: (inApp() ? "Do. turns dark with your iPhone, widgets too." : "Do. turns dark with your device.") +
          " To choose for yourself, open <b>Menu</b> \u203a <b>Appearance</b>: <b>Auto</b>, <b>Light</b> or <b>Dark</b>." };
    }
    function langPage() {
      return { art: "langs", title: "Eleven languages",
        body: "Do. now speaks English, \u0627\u0644\u0639\u0631\u0628\u064a\u0629, Deutsch, Espa\u00f1ol, Fran\u00e7ais, Italiano, \u65e5\u672c\u8a9e, \ud55c\uad6d\uc5b4, Portugu\u00eas, T\u00fcrk\u00e7e and \u4e2d\u6587. " +
          (inApp() ? "It follows your iPhone\u2019s language" : "It follows your browser\u2019s language") +
          "; to pick another, open <b>Menu</b> \u203a <b>Language</b>." };
    }
    function morePage() {
      return { art: "ping", title: "And more",
        body: (inApp() ? "When someone adds to a <b>shared list</b>, your iPhone tells you. An <b>invitation link</b> now opens straight in Do. " : "") +
          "And <b>How to use Do.</b> in the Menu shows everything in 14 steps." };
    }
    // 1.5: what is free for good; told only on the iPhone, where the plans are
    function freePage() { return { art: "free", title: "Do. is free",
      body: "Your <b>Personal</b> list, your calendar, notes and one scheduled task are free for good. Subscribers get the full package." }; }
    // 1.6: a widget, so the day is in sight without opening Do.
    // Apple lets no app put one there itself, so the page says how.
    function widgetPage() {
      return { art: "widget", tag: "One more thing", title: "Keep your day in sight",
        body: "Put Do. on your <b>Home Screen</b> and <b>Lock Screen</b>. You see what is next every time you pick up your phone.",
        steps: ["Press and hold an empty spot on your <b>Home Screen</b>.",
                "Tap <b>Edit</b>, then <b>Add Widget</b>, and search for <b>Do.</b>",
                "Pick <b>every list</b> or <b>today</b>, and tap <b>Add Widget</b>."] };
    }
    // 1.6: the last step of the tour, three real things written down, so
    // nobody leaves the tour with an empty app
    var THREE_PAGE = { three: true, tag: "Last step", title: "Write down three things",
      body: "What is on your mind? Add a day or a time in plain words, like <b translate=\"no\">tomorrow 3pm</b>, and Do. sets the reminder." };
    var THREE_IDEAS = ["Gym Monday 7am", "Pay rent on the 1st", "Book the dentist", "Call Mum on Sunday"];
    var threeText = ["", "", ""];
    function threeFilled() { return threeText.filter(function (t) { return t.trim(); }); }

    // 1.7: what is shown to somebody updating. How long a task lasts first
    // (it changes the calendar they already use), then Give & get, which
    // has its own button now, then the rest together.
    function lengthNewsPage() {
      return { art: "length", title: "How long it takes",
        body: "Give a task a time and Do. asks <b>how long</b>: 30 min, 1 hour, all day, or an <b>end time</b>. You can type it too, like <b translate=\"no\">dentist 3-4pm</b>. Your calendar keeps the whole block and shows you as busy." };
    }
    // the share sheet and the paste bar are the iPhone app's
    function fromAppsNewsPage() {
      return { art: "from", title: "From any app to your list",
        body: "Highlight words in a message or on a page, tap <b>Share</b> and pick <b>Do.</b> The day and time are read for you. If you don\u2019t see Do., it is under <b>More</b>. No Share there? Tap <b>Copy</b> and open Do.: it offers to add them." };
    }
    // the cards are the first thing somebody updating sees changed
    function cardsNewsPage() {
      return { art: "spin", title: "Cards that turn, with your photo",
        body: "Swipe, and your lists turn like real cards. Tap the front card, then <b>Cards style</b>, for four looks, or to put <b>a photo</b> on a list: one of your own, which stays on this device, or one of 16 from nature." };
    }
    function giveNewsPage() {
      return { art: "friend", title: "Give a month, get a month",
        body: "Tap the <b>gift</b> at the top and send a friend your code. When they subscribe, you both get a <b>free month</b>. You see each friend join, as it happens." };
    }
    function moreNewsPage() {
      return { art: "ping", title: "And more",
        body: "Tap the <b>arrow</b> beside a task to move it to another list. Wherever the free plan stops, Do. now shows <b>what a plan adds</b>. Something missing? Open <b>Menu</b> \u203a <b>Tell us what would help</b>. It goes straight to the person who makes Do." };
    }
    // 1.8: Private and pictures live in the iPhone app; the iPad is news to everybody
    // (the app on an iPad says iPad: its web view calls itself a Mac with a touch screen)
    function onIPad() { var ua = navigator.userAgent || ""; return inApp() && (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)); }
    function privateNewsPage() {
      return { art: "private", title: "Private: only you open it",
        body: onIPad()
          ? "A new card for the gate code, the Wi-Fi password, the locker number. It opens only with <b>Face ID</b>, <b>Touch ID</b> or your iPad\u2019s passcode, and shuts again when you leave Do. Each line has its own <b>Copy</b> button."
          : "A new card for the gate code, the Wi-Fi password, the locker number. It opens only with <b>Face ID</b> or your iPhone\u2019s passcode, and shuts again when you leave Do. Each line has its own <b>Copy</b> button." };
    }
    function picsNewsPage() {
      return { art: "pics", title: "Pictures on tasks and notes",
        body: onIPad()
          ? "Tap the <b>picture button</b> by <b>Add</b> in a list or in Notes, or share a photo or a screenshot to <b>Do.</b> from any app. The receipt, the parking spot, the page of the manual, right on the task or the note. Pictures stay on this iPad."
          : "Tap the <b>picture button</b> by <b>Add</b> in a list or in Notes, or share a photo or a screenshot to <b>Do.</b> from any app. The receipt, the parking spot, the page of the manual, right on the task or the note. Pictures stay on this iPhone." };
    }
    // 1.8 (17 Dec): hold a card to arrange, pin one where it is. The cards are a phone's
    function arrangeNewsPage() {
      return { art: "cards", title: "Your cards, in your order",
        body: "<b>Hold a card</b> to arrange your lists: drag one up or down, and tap its <b>bookmark</b> to pin it where it is." };
    }
    // 1.8 (17 Dec): a scheduled task that happens once, and moving a task there (Ahmed:
    // "I don't want to have it every day on my Personal card")
    function onceNewsPage() {
      return { art: "repeat", title: "Once, on a day ahead",
        body: "In <b>Scheduled tasks</b>, choose <b>Once</b> for one thing on a day ahead, like renewing a passport. Or tap the <b>arrow</b> on a task and pick <b>Scheduled tasks</b>: it waits there, out of your list, until its day." };
    }
    function laterNewsPage() {
      return { art: "month", title: "The next 7 days first",
        body: "Your lists, and Scheduled tasks, now open on the <b>next 7 days</b>. The tabs under the box where you add a task show <b>This month</b> and <b>All</b>. And in the calendar, tap the date to choose whether your week starts on <b>Sunday</b> or <b>Monday</b>." };
    }
    function ipadNewsPage() {
      return { art: "ipad", title: "Do. on iPad",
        body: "Do. now runs on <b>iPad</b> too, with your lists side by side. Get it from the App Store on your iPad." };
    }
    function more18NewsPage() {
      return { art: "ping", title: "And more",
        body: "Shared list notifications now follow you to a <b>new iPhone</b>, or after Do. is installed again. Something missing? Open <b>Menu</b> \u203a <b>Tell us what would help</b>." };
    }
    // 1.9 (20 Dec): a card's own menu, by its three dots; on an iPad (and an
    // unfolded Duo), the dots at the top of each list. No holding since 21 Dec
    // (Ahmed: "please remove the long press and just keep the 3 dots").
    // "Try it" puts the sheet away and makes the dots pulse.
    function menuNewsPage() {
      return phone()
        ? { art: "dots", title: "A menu on every card", tryIt: true,
            body: "Tap the <b>three dots</b> on a card for its menu: pin it where it is, put your cards in order, rename it, or change its colour or photo." }
        : { art: "dots", title: "A menu on every list", tryIt: true,
            body: "Tap the <b>three dots</b> at the top of a list for its menu: pin it where it is, put your lists in order, rename it, or change its colour or photo." };
    }
    // 1.9 (Ahmed, 23 Dec 2026): many never found the card styles. Phones
    // only (an iPad's columns have none), and first, as Try it on the menu
    // page after it closes the sheet.
    function styleNewsPage() {
      return { art: "spin", title: "Change how your cards look",
        body: "Tap the <b>three dots</b> on a card, then <b>Style, colour &amp; photo</b>. Pick <b>Spin</b>, <b>Stack</b>, <b>Fan</b> or <b>Row</b>, or give a card its own colour or a photo." };
    }
    function newsPages() {
      var out = phone() ? [styleNewsPage(), menuNewsPage()] : [menuNewsPage()];
      return out.map(function (pg) { return { art: pg.art, title: pg.title, body: pg.body, steps: pg.steps, tryIt: pg.tryIt, tag: "New in " + NEWS_VERSION }; });
    }

    function build() {
      var lists;
      if (mode === "news") { pages = newsPages(); draw(); return; }
      if (phone()) {
        lists = { art: "cards", title: "One list at a time",
          body: "<b>Swipe the cards</b> to move between your lists. <b>Tap them</b> to spread them all out: from there you can add a list, and rename one or change its colour under <b>Colours &amp; more</b>." };
      } else {
        lists = { art: "columns", title: "Every list side by side",
          body: "Your lists stand in columns. <b>Tap a list’s name</b> to rename it. " +
            (duoOpen() ? "The <b>columns button</b> chooses which lists show, and closing the phone brings back one list at a time."
                       : "<b>Lists</b> in the toolbar chooses which ones show, on a wide window.") };
      }
      pages = [
        { art: "hello", title: "Welcome to Do<span class=\"dot\">.</span>",
          body: "Your lists and your day, in one calm place. Here is the short tour: it takes a minute." },
        { art: "write", title: "Write it down",
          body: "Type what needs doing and tap <b>Add</b>. <b>Tap the circle</b> when it is done. Finished tasks wait under <b>Completed</b>, and a deleted one can be brought back for 30 days." },
        { art: "date", title: "Give it a day",
          body: "Tap the <b>calendar</b> beside a task to give it a date and a time. A <b>bell</b> means Do. will remind you when it is due." },
        ZONE_PAGE,
        lists,
        SHARE_PAGE,
        teamTourPage(),
        { art: "today", title: "Your day, in order",
          body: "<b>Today</b> puts today’s tasks and meetings in time order. The <b>Calendar</b> shows your meetings beside your tasks; tap its <b>date</b> to pick any day from the month." +
            (inApp() ? " Each morning at 8, your iPhone tells you what the day holds, and at 8 in the evening what is left, with <b>Move to tomorrow</b>." : "") },
        bellPage(),
        { art: "find", title: "Find it. Keep it with you.",
          body: "<b>Search</b> finds any task, note or step, even finished ones. <b>Sync</b>, in the <b>Menu</b>, is optional and needs no account: your lists are encrypted on your device before they leave it." },
        recoveryTourPage()
      ];
      if (canSpeak()) pages.splice(3, 0, VOICE_PAGE);      // straight after writing a task and giving it a day
      if (canRefer()) pages.push({ art: "friend", title: "Give a month, get a month",
        body: "Like Do.? Tap the <b>gift</b> at the top to send a friend your code. When they subscribe with it, you both get a free month." });
      // 1.7: somebody who came with a friend's code can give it on the first page
      if (plug("StoreBridge")) pages[0].code = true;
      // 1.7: and anybody who would rather watch than read can see the film (tutorial-film.js)
      pages[0].film = true;
      if (calBridge()) pages.push(ACCOUNTS_PAGE);
      // In the app, the last page asks for the phone's calendar: the day
      // is only whole with the meetings in it. The words come before
      // Apple's sheet, because a permission that appears out of nowhere
      // gets declined.
      if (calBridge()) {
        pages.push({ art: "cal", title: "Bring in your calendar", calendar: true,
          body: calConnected()
            ? "Your iPhone’s calendar is connected. Your meetings show in the <b>Calendar</b> and in <b>Today</b>, beside your tasks."
            : "Show your meetings beside your tasks. Do. reads the calendars already on this iPhone: iCloud, Google, Outlook, whatever the Calendar app has. They are read on this phone, and stay on it unless you choose to share them with your other devices." });
      }
      if (inApp()) pages.push(widgetPage());
      threeText = ["", "", ""];
      pages.push(THREE_PAGE);
      draw();
    }
    function draw() {
      track.textContent = ""; dotsEl.textContent = "";
      // more pages than the row has room for at full size, beside Back and a long last button
      dotsEl.classList.toggle("many", pages.length > 7);
      dotsEl.classList.toggle("lots", pages.length > 10);
      dotsEl.classList.toggle("heaps", pages.length > 13);
      pages.forEach(function (pg, i) {
        var sec = el("section", "guide-page");
        sec.setAttribute("aria-roledescription", "page");
        sec.id = "guide-p" + i;
        var art = el("div", "guide-art"); art.innerHTML = pg.art ? ART[pg.art] : ""; art.setAttribute("aria-hidden", "true");
        var h = el("h2", "guide-title"); h.innerHTML = pg.title; h.id = "guide-h" + i;
        var p = el("p", "guide-body"); p.innerHTML = pg.body;
        sec.setAttribute("aria-labelledby", h.id);
        if (pg.art) sec.appendChild(art);
        if (pg.tag) sec.appendChild(el("p", "guide-tag", pg.tag));
        sec.appendChild(h); sec.appendChild(p);
        if (pg.steps) {
          sec.classList.add("has-steps");
          var ol = el("ol", "guide-steps");
          pg.steps.forEach(function (st) { var li = el("li"); li.innerHTML = st; ol.appendChild(li); });
          sec.appendChild(ol);
        }
        if (pg.three) drawThree(sec);
        // 1.9: "Try it" shuts the sheet and waits for the person to do it (card-menu.js)
        if (pg.tryIt && typeof startMenuCoach === "function") {
          var tryBtn = el("button", "guide-try", "Try it");
          tryBtn.type = "button";
          tryBtn.addEventListener("click", function () { finish(); setTimeout(startMenuCoach, 420); });
          sec.appendChild(tryBtn);
        }
        // "Got a code from a friend?" (1.7): a place that refer-a-friend.js fills
        if (pg.code) {
          var slot = el("div", "guide-code-slot");
          sec.appendChild(slot);
          try { if (typeof refGuideFill === "function") refGuideFill(slot); } catch (e) { /* filled once that part has started */ }
        }
        track.appendChild(sec);
        var d = el("button", "guide-dot"); d.appendChild(el("i"));
        d.setAttribute("aria-label", "Page " + (i + 1) + " of " + pages.length);
        d.addEventListener("click", function () { go(i); });
        dotsEl.appendChild(d);
      });
    }

    // the three boxes, and ideas that fill the next empty one
    function drawThree(sec) {
      sec.classList.add("guide-three-page");
      var box = el("div", "guide-three");
      var inputs = threeText.map(function (t, i) {
        var line = el("label", "guide-three-line");
        line.appendChild(el("span", "guide-three-circle"));
        var inp = el("input", "guide-three-input");
        inp.type = "text"; inp.maxLength = 200; inp.value = t;
        inp.placeholder = i === 0 ? T("Call the bank tomorrow 3pm") : i === 1 ? T("Buy milk") : T("One more\u2026");
        inp.setAttribute("aria-label", TF("Task {n}", { n: i + 1 }));
        inp.enterKeyHint = i < 2 ? "next" : "done";
        inp.addEventListener("input", function () { threeText[i] = inp.value; go(page); });
        line.appendChild(inp);
        var when = el("span", "guide-three-when");
        line.appendChild(when);
        box.appendChild(line);
        return inp;
      });
      sec.appendChild(box);
      sec.appendChild(el("p", "guide-three-or", "Or tap one"));
      var ideas = el("div", "guide-ideas");
      THREE_IDEAS.forEach(function (idea) {
        // already in the person's language, and holding English date words the
        // translator must not take for its own ("7am"), so it is left alone
        var b = el("button", "guide-idea", "+ " + T(idea));
        b.type = "button";
        b.setAttribute("translate", "no");
        b.addEventListener("click", function () {
          var k = threeText.findIndex(function (t) { return !t.trim(); });
          if (k < 0) return;
          threeText[k] = T(idea);
          inputs[k].value = threeText[k];
          go(page);
        });
        ideas.appendChild(b);
      });
      sec.appendChild(ideas);
    }
    // what each box will become: "Fri 11 Dec · 3:00 PM", read the way the list reads it
    function paintThree() {
      [].forEach.call(track.querySelectorAll(".guide-three-line"), function (line, i) {
        var w = line.querySelector(".guide-three-when"), t = threeText[i].trim(), read = null;
        try { read = t ? parseNaturalDue(t) : null; } catch (e) {}
        w.textContent = read && read.due ? formatDateTime(read.due) + " \ud83d\udd14" : "";
      });
    }
    function addThree() {
      var list = panelAdders.personal ? "personal" : Object.keys(panelAdders)[0];
      var put = panelAdders[list], n = 0;
      if (!put) return 0;
      threeFilled().forEach(function (t) { if (put(t.replace(/\s+/g, " ").trim())) n++; });
      return n;
    }

    // right to left (Arabic, 1.5): page 2 lies to the left of page 1, so the
    // row moves the other way, and a swipe to the right is "next"
    function rtl() { return document.documentElement.getAttribute("dir") === "rtl"; }
    function paint(offset) {
      track.style.transform = "translateX(calc(" + ((rtl() ? 1 : -1) * page * 100) + "% + " + (offset || 0) + "px))";
    }
    function go(i) {
      var was = page;
      page = Math.max(0, Math.min(pages.length - 1, i));
      // the counts (1.7): each page of the tour reached for the first time in this showing
      if (mode === "tour" && page > tourFurthest) { tourFurthest = page; usageCount("tour_step", page + 1, usageTourPage(pages[page])); }
      paint(0);
      [].forEach.call(dotsEl.children, function (d, j) {
        if (j === page) d.setAttribute("aria-current", "step"); else d.removeAttribute("aria-current");
      });
      [].forEach.call(track.children, function (sec, j) {
        sec.setAttribute("aria-hidden", j === page ? "false" : "true");
        sec.inert = j !== page;
        if (j === page && (page !== was || !sec.contains(document.activeElement))) sec.scrollTop = 0;
      });
      var first = page === 0, last = page === pages.length - 1;
      backBtn.setAttribute("aria-hidden", first ? "true" : "false");
      backBtn.tabIndex = first ? -1 : 0;
      var asking = calPage() && !calConnected() && calAnswer !== "no";
      var three = !!(pages[page] && pages[page].three), n = threeFilled().length;
      nextBtn.textContent = asking ? T("Connect calendar")
        : three && n ? (n === 1 ? T("Add 1 task") : TF("Add {n} tasks", { n: n }))
        : (last ? (mode === "news" ? T("Done") : T("Get started")) : T("Next"));
      // on the calendar page the top button is the way to say no; on the
      // three boxes, it is the way to leave them for later
      skipBtn.textContent = asking ? T("Not now") : three ? T("Later") : T("Skip");
      skipBtn.style.visibility = last && !asking && !three ? "hidden" : "";
      if (three) paintThree();
      root.setAttribute("aria-labelledby", "guide-h" + page);
      if (live) live.textContent = "Page " + (page + 1) + " of " + pages.length + ": " +
        document.getElementById("guide-h" + page).textContent;
    }
    // the three boxes, written into Personal, and the day they made shown
    function finishThree() {
      var n = addThree();
      finish();
      if (!n) return;
      if (typeof showToday === "function") showToday(true);
      flashStatus(n === 1 ? T("1 task added. Do. will remind you when it is due.") : TF("{n} tasks added. Do. will remind you when they are due.", { n: n }));
    }
    function finish() {
      // the counts (1.7): closed on the last page is finished, closed earlier is skipped
      if (mode === "tour" && root.classList.contains("show")) {
        if (page === pages.length - 1) usageCount("tour_finished", pages.length, tourSkipped ? 1 : 0);
        else usageCount("tour_skipped", page + 1, pages.length);
      }
      // either way they have now seen this version: the tour covers it
      try { localStorage.setItem(NEWS_KEY, NEWS_VERSION); if (mode !== "news") localStorage.setItem(GUIDE_KEY, "1"); } catch (e) {}
      root.classList.remove("show");
      document.body.classList.remove("guide-open");
      document.removeEventListener("keydown", onKey, true);
      if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (e) {} }
      if (mode === "news") return;
      // the cards' own first-run nudge, held back until now
      setTimeout(function () {
        if (typeof playFanHint === "function") playFanHint(localStorage.getItem(MTAB_KEY) || PANEL_IDS[0]);
      }, 450);
    }
    function onKey(e) {
      if (!root.classList.contains("show")) return;
      // the film, opened from the first page, has the keys while it is on top (1.7)
      if (filmShown()) return;
      // typing in the three boxes: the arrows move the cursor, not the page
      // (the guide listens first, so Return moving to the next box is done here)
      if (e.target && e.target.tagName === "INPUT" && e.key !== "Escape" && e.key !== "Tab") {
        e.stopPropagation();
        if (e.key === "Enter" && e.target.classList.contains("guide-three-input")) {
          e.preventDefault();
          var boxes = [].slice.call(track.querySelectorAll(".guide-page[aria-hidden=false] .guide-three-input"));
          var k = boxes.indexOf(e.target);
          if (k >= 0 && k < boxes.length - 1) boxes[k + 1].focus(); else e.target.blur();
        }
        return;
      }
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(); }
      else if (e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); go(page + (rtl() ? -1 : 1)); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); go(page + (rtl() ? 1 : -1)); }
      else if (e.key === "Tab") {
        // keep the keyboard inside the guide
        var f = [].filter.call(root.querySelectorAll("button"), function (b) {
          return b.offsetParent !== null && b.tabIndex !== -1 && b.style.visibility !== "hidden" && b.getAttribute("aria-hidden") !== "true";
        });
        if (!f.length) return;
        var i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
      } else { e.stopPropagation(); }
    }
    nextBtn.addEventListener("click", function () {
      if (calPage() && !calConnected() && calAnswer !== "no") { connectCalendar(); return; }
      if (pages[page] && pages[page].art === "widget") usageCount("widget_step_done", mode === "news" ? 2 : 1);
      if (pages[page] && pages[page].three) { finishThree(); return; }
      if (page === pages.length - 1) finish(); else go(page + 1);
    });
    backBtn.addEventListener("click", function () { go(page - 1); });
    // Skip goes to the next question left, as Material's Skip goes to the
    // end: the calendar, then the three boxes. On the calendar it is "Not
    // now" and moves on; on the three boxes it is "Later" and closes.
    function nextAsk(from) {
      for (var k = from + 1; k < pages.length; k++) {
        if (pages[k].calendar && !calConnected() && calAnswer !== "no") return k;
        if (pages[k].three) return k;
      }
      return -1;
    }
    skipBtn.addEventListener("click", function () {
      tourSkipped = true;
      if (calPage() && !calConnected() && calAnswer !== "no") {
        calAnswer = "no";
        var t3 = nextAsk(page);
        if (t3 >= 0) { go(t3); return; }
        finish(); return;
      }
      if (pages[page] && pages[page].three) { finish(); return; }
      var k = nextAsk(page);
      if (k >= 0) { go(k); return; }
      finish();
    });

    // the swipe: the page follows the finger, and a third of a flick turns it
    var sx = null, sy = 0, dx = 0, horiz = null, pid = null;
    viewport.addEventListener("pointerdown", function (e) {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      sx = e.clientX; sy = e.clientY; dx = 0; horiz = null; pid = e.pointerId;
    });
    viewport.addEventListener("pointermove", function (e) {
      if (sx === null || e.pointerId !== pid) return;
      var mx = e.clientX - sx, my = e.clientY - sy;
      if (horiz === null && (Math.abs(mx) > 8 || Math.abs(my) > 8)) {
        horiz = Math.abs(mx) > Math.abs(my);
        if (horiz) { track.classList.add("dragging"); try { viewport.setPointerCapture(pid); } catch (er) {} }
      }
      if (!horiz) return;
      dx = mx;
      // resistance past the first and last page
      var back = rtl() ? dx < 0 : dx > 0;
      if ((page === 0 && back) || (page === pages.length - 1 && !back)) dx = dx / 3;
      paint(dx);
    });
    function release() {
      if (sx === null) return;
      track.classList.remove("dragging");
      var w = viewport.clientWidth || 1;
      var fwd = rtl() ? dx : -dx;
      if (horiz && fwd > Math.min(80, w / 4)) go(page + 1);
      else if (horiz && fwd < -Math.min(80, w / 4)) go(page - 1);
      else paint(0);
      sx = null; horiz = null; dx = 0;
    }
    viewport.addEventListener("pointerup", release);
    viewport.addEventListener("pointercancel", release);

    return function open(what) {
      mode = what === "news" ? "news" : "tour";
      root.setAttribute("aria-label", mode === "news" ? "What is new in Do. " + NEWS_VERSION : "Welcome to Do.");
      lastFocus = document.activeElement;
      calAnswer = null;
      tourFurthest = -1; tourSkipped = false;
      build();
      root.classList.add("show");
      document.body.classList.add("guide-open");
      document.addEventListener("keydown", onKey, true);
      go(0);
      // a keyboard starts on Next; a finger needs no focus ring
      if (!window.matchMedia("(pointer: coarse)").matches) setTimeout(function () { nextBtn.focus(); }, 30);
    };
  })();

  // 1.7: somebody new gets the tour over the real app instead of these
  // picture pages (interactive-tour.js): it shows where to write and tap, and
  // waits for them to do it. "Show the quick tour again" opens it too. The
  // pages above stay for What is new.
  (function () {
    var replay = document.getElementById("guide-replay");
    if (replay) replay.addEventListener("click", function () {
      document.getElementById("sync-modal").classList.remove("show");
      openCoach("replay");
    });
    // 1.8: the tour was left half way (the app closed): it starts again, until Finish
    var due = null;
    try { due = localStorage.getItem("dia_todo_tour_due_v1"); } catch (e) {}
    if (due && !COPY_AT_LAUNCH) { setTimeout(function () { openCoach("first"); }, 0); return; }
    var seen = null;
    try { seen = localStorage.getItem(GUIDE_KEY); } catch (e) { return; }
    if (seen) return;
    // A fresh install: no list had ever been saved when the app started
    // (the starter tasks are written on that same start, so counting tasks
    // would not tell).
    if (!FIRST_VISIT) { try { localStorage.setItem(GUIDE_KEY, "1"); } catch (e) {} return; }
    if (COPY_AT_LAUNCH) return;
    // 1.8 (Ahmed, 17 Dec): somebody new goes straight into the tour over the
    // app ("Show me"), and through it to Finish. The steps with pictures are
    // only in the Menu (Help and feedback › How to use Do.), to look at or skip.
    // once the lists are on the page: the tour points at them
    setTimeout(function () { openCoach("first"); }, 0);
  })();

  // What is new, once, for somebody who had Do. before this version. A
  // first visit gets the tour instead, and is not then told what changed in
  // an app they have never seen. It waits its turn: a shared list or a
  // friend's code that opened the app is what the person came for, and it
  // is shown the next time instead.
  (function () {
    var news = document.getElementById("news-replay");
    if (news) {
      news.textContent = "See what is new in " + NEWS_VERSION;
      news.addEventListener("click", function () {
        document.getElementById("sync-modal").classList.remove("show");
        openGuide("news");
      });
    }
    var seen = null;
    try { seen = localStorage.getItem(NEWS_KEY); } catch (e) { return; }
    if (seen === NEWS_VERSION) return;
    if (FIRST_VISIT) { try { localStorage.setItem(NEWS_KEY, NEWS_VERSION); } catch (e) {} return; }
    if (COPY_AT_LAUNCH || /^#ref=/.test(location.hash || "")) return;
    // once everything below has been set up: the pages ask what this device has
    setTimeout(function () {
      if (document.querySelector(".modal-overlay.show, .guide.show, .coach.show, .cal-new")) return;
      openGuide("news");
    }, 0);
  })();

