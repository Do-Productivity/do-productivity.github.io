  // ── Counting (1.7) ───────────────────────────────────────
  // To see where people stop between opening Do. and paying, the iPhone app
  // counts a few steps: opened Do. today, reached a page of the tour, added
  // a first task, saw the plans, subscribed, shared a referral code. Nothing
  // goes to another company: the counts go to Do.'s own server, through one
  // function that can only add rows (supabase-part-9-usage.sql). Nobody can
  // read them back with the app's key; the owner reads them with SQL in
  // Supabase (13 Dec: the in-app numbers page was taken out).
  //
  // What is sent is a fixed word for the step and at most two numbers, for
  // example "tour_step 4" or "task_added 3" (three tasks added that day).
  // Never a word the person wrote: no task, list, note or calendar text, no
  // name, no email address, no location. With each batch go the app's
  // version, its language and the country part of the phone's language
  // setting ("US" from "en-US"), which is a setting, not a place.
  //
  // Each phone is told apart by a random number made on it the first time,
  // kept in localStorage and in the Keychain (through secrets), so the same
  // phone after a reinstall is not counted as a new one. It is not linked to
  // anything else: not to sync, not to a shared list, not to a purchase.
  //
  // Only the iPhone app counts. The web app counts nothing.
  //
  // Counts wait in a short queue and are sent at most every few minutes, and
  // when the app goes to the background. Offline, or if the server does not
  // answer, they are dropped: a lost count costs nothing, a retry loop costs
  // battery.
  var USAGE_ID_KEY = "dia_todo_install_v1";          // in secrets: the Keychain on iPhone
  var USAGE_ID_COPY = "dia_todo_install_copy_v1";    // and a copy in localStorage
  var USAGE_STATE_KEY = "dia_todo_usage_v1";
  var USAGE_QUEUE_KEY = "dia_todo_usage_q_v1";
  var USAGE_EVERY = 3 * 60 * 1000;
  var USAGE_MAX_QUEUE = 100;
  // the only words that are ever sent; the server keeps the same list and refuses any other
  var USAGE_EVENTS = ["app_opened", "tour_step", "tour_finished", "tour_skipped",
    "first_task_added", "task_added", "list_created", "plans_seen", "subscribed",
    "referral_sent", "referral_code_used", "your_day_on", "calendar_connected",
    "shared_list_created", "widget_step_done", "film_played", "film_finished"];
  // numbers instead of words for the few things that have a "which":
  // the tour's pages (owner-numbers has the same list, with their titles)
  var USAGE_TOUR_PAGES = ["hello", "write", "date", "zone", "voice", "cards", "columns", "share", "team",
    "today", "bell", "find", "newphone", "friend", "accounts", "cal", "widget", "three",
    // the tour over the real app (1.7, interactive-tour.js)
    "coach_hello", "coach_write", "coach_add", "coach_tick", "coach_cards", "coach_today", "coach_cal", "coach_give", "coach_menu",
    // 1.8: added at the end, so the numbers before them stay the same
    "coach_private", "coach_pics",
    // 17 Dec, after them for the same reason
    "coach_arrange"];
  // where the plans were opened from
  var USAGE_PLANS_FROM = { list: 1, scheduled: 2, menu: 3, share: 4, refer: 5, todos: 6, todos_soon: 7 };   // 6, 7 (1.9): the free plan's 5 to-dos: a 6th tried / the "3 of 5" line
  // which plan was bought
  var USAGE_PLAN_NO = { "io.github.doproductivity.do.monthly": 1, "io.github.doproductivity.do.yearly": 2,
    "io.github.doproductivity.do.team.monthly": 3, "io.github.doproductivity.do.team.yearly": 4 };

  var usageOn = false, usageInstall = null, usageVersion = "", usageLastSend = 0;

  function usageDay(ms) {
    var d = new Date(ms);
    return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  }
  // whole days between two moments, by the phone's own calendar
  function usageDaysBetween(a, b) {
    var x = new Date(a), y = new Date(b);
    x.setHours(12, 0, 0, 0); y.setHours(12, 0, 0, 0);
    return Math.round((y - x) / 86400000);
  }
  function usageState() {
    try { var s = JSON.parse(localStorage.getItem(USAGE_STATE_KEY) || "{}"); return (s && typeof s === "object") ? s : {}; }
    catch (e) { return {}; }
  }
  function usageSaveState(s) { try { localStorage.setItem(USAGE_STATE_KEY, JSON.stringify(s)); } catch (e) {} }
  function usageQueue() {
    try { var q = JSON.parse(localStorage.getItem(USAGE_QUEUE_KEY) || "[]"); return Array.isArray(q) ? q : []; }
    catch (e) { return []; }
  }
  function usageSaveQueue(q) { try { localStorage.setItem(USAGE_QUEUE_KEY, JSON.stringify(q.slice(-USAGE_MAX_QUEUE))); } catch (e) {} }
  function usageNumber(x) { x = Math.round(+x || 0); return Math.max(-1000000, Math.min(1000000, x)); }

  // The install record: the random id, when it was made, and whether it was
  // made on a fresh install (somebody new) or by an update from 1.6 or before
  // (somebody who already had Do.: not a new phone).
  function usageReadInstall(raw) {
    try { var r = JSON.parse(raw || "null"); return (r && /^[0-9a-f]{32}$/.test(r.id) && +r.at > 0) ? r : null; }
    catch (e) { return null; }
  }
  function usageLoadInstall() {
    var kept = usageReadInstall(secrets.getItem(USAGE_ID_KEY)), copy = null;
    try { copy = usageReadInstall(localStorage.getItem(USAGE_ID_COPY)); } catch (e) {}
    var rec = kept || copy;
    if (!rec) {
      var b = new Uint8Array(16), hex = "";
      crypto.getRandomValues(b);
      for (var i = 0; i < b.length; i++) hex += ("0" + b[i].toString(16)).slice(-2);
      rec = { id: hex, at: Date.now(), fresh: typeof FIRST_VISIT !== "undefined" && !!FIRST_VISIT };
    }
    var text = JSON.stringify(rec);
    if (!kept) { try { secrets.setItem(USAGE_ID_KEY, text); } catch (e) {} }
    if (!copy) { try { localStorage.setItem(USAGE_ID_COPY, text); } catch (e) {} }
    return rec;
  }

  // Count one step. n and m are small numbers whose meaning belongs to the
  // event (see the list in supabase-part-9-usage.sql); nothing else is kept.
  // The few steps the ad networks hear about (1.7, see analytics.js), told
  // to AppsFlyer as they happen: fixed names and numbers, nothing typed.
  // countStep is set further on, in analytics.js; until then nothing goes.
  function usageToAds(event, n, m) {
    if (typeof countStep !== "function") return;
    if (event === "tour_finished") countStep("onboarding_finished", { pages: n || 0, completed: true });
    else if (event === "tour_skipped") countStep("onboarding_finished", { page_reached: n || 0, pages: m || 0, completed: false });
    else if (event === "first_task_added" || event === "list_created") countStep(event, {});
    else if (event === "plans_seen") countStep("paywall_viewed", {});
  }

  function usageCount(event, n, m, at) {
    try { usageToAds(event, n, m); } catch (e) {}
    if (!usageOn || USAGE_EVENTS.indexOf(event) < 0) return;
    var q = usageQueue();
    q.push([event, usageNumber(n), usageNumber(m), Math.round(at || Date.now())]);
    usageSaveQueue(q);
  }

  // Tasks added are counted as one number a day, sent once that day is over.
  function usageTaskAdded() {
    try { if (typeof countStep === "function") countStep("task_added", {}); } catch (e) {}
    if (!usageOn) return;
    var s = usageState(), today = usageDay(Date.now());
    // the first task matters for somebody new; somebody who had Do. before 1.7 added theirs long ago
    if (!s.first) {
      s.first = 1;
      if (usageInstall.fresh) usageCount("first_task_added", usageDaysBetween(usageInstall.at, Date.now()), 0);
    }
    if (s.td && s.td !== today && s.tn > 0) usageCount("task_added", s.tn, 0, new Date(s.td + "T12:00:00").getTime());
    if (s.td !== today) { s.td = today; s.tn = 0; }
    s.tn = (s.tn || 0) + 1;
    usageSaveState(s);
  }
  function usagePlansSeen(from) { usageCount("plans_seen", USAGE_PLANS_FROM[from] || 0, 0); }
  function usageTourPage(pg) {
    if (!pg) return 0;
    return USAGE_TOUR_PAGES.indexOf(pg.three ? "three" : pg.art) + 1;
  }

  // Once a day: the day's open, yesterday's task count, and the few things
  // that are a setting rather than a tap (the calendar, Your day), each sent
  // when it changes.
  function usageDaily() {
    if (!usageOn) return;
    var s = usageState(), now = Date.now(), today = usageDay(now), changed = false;
    if (s.d !== today) {
      s.d = today; changed = true;
      usageCount("app_opened", usageDaysBetween(usageInstall.at, now), usageInstall.fresh ? 1 : 0);
    }
    if (s.td && s.td !== today) {
      if (s.tn > 0) usageCount("task_added", s.tn, 0, new Date(s.td + "T12:00:00").getTime());
      delete s.td; delete s.tn; changed = true;
    }
    var cal = 0;
    try { cal = typeof CAL_PERM_KEY !== "undefined" && localStorage.getItem(CAL_PERM_KEY) === "1" ? 1 : 0; } catch (e) {}
    if (cal && !s.cal) { s.cal = 1; changed = true; usageCount("calendar_connected", 1, 0); }
    if (typeof ydSettings === "function") {
      var y = ydSettings(), yd = (y.morning ? 1 : 0) + (y.evening ? 2 : 0);
      if (s.yd !== yd) { s.yd = yd; changed = true; usageCount("your_day_on", yd, 0); }
    }
    if (changed) usageSaveState(s);
  }

  // A purchase seen by the plans screen: counted once per plan on this phone
  // (Apple also reports renewals through the same listener).
  function usagePurchase(product) {
    var no = USAGE_PLAN_NO[product];
    if (!usageOn || !no) return;
    var s = usageState();
    s.subs = Array.isArray(s.subs) ? s.subs : [];
    if (s.subs.indexOf(no) >= 0) return;
    s.subs.push(no);
    usageSaveState(s);
    usageCount("subscribed", no, 0);
  }

  function usageCountry() {
    var tag = (navigator.languages && navigator.languages[0]) || navigator.language || "";
    var m = /[-_]([A-Z]{2})(?:$|[-_])/.exec(tag);
    return m ? m[1] : "";
  }

  function usageFlush(leaving) {
    if (!usageOn) return;
    var q = usageQueue();
    if (!q.length) return;
    // taken off the queue before it is sent: a count that does not arrive is not sent again
    usageSaveQueue([]);
    usageLastSend = Date.now();
    if (navigator.onLine === false || typeof CLOUD_URL !== "string" || !CLOUD_URL) return;
    var batch = { i: usageInstall.id, v: usageVersion, l: typeof LANG === "string" ? LANG : "", c: usageCountry(), e: q.slice(-50) };
    try { vaultRpc("usage_add", { batch: batch }, !!leaving).catch(function () {}); } catch (e) {}
  }

  (function () {
    if (!NATIVE) return;
    // the iPhone app runs from capacitor://; a copy of the page opened from a
    // file (the tests) counts nothing, so it never writes to the real server
    if (location.protocol === "file:") return;
    secrets.whenReady(function () {
      setTimeout(function () {
        usageInstall = usageLoadInstall();
        usageOn = true;
        usageVersion = typeof NEWS_VERSION === "string" ? NEWS_VERSION : "";
        var app = plug("App");
        if (app && app.getInfo) app.getInfo().then(function (i) {
          if (i && i.version) usageVersion = String(i.version + (i.build ? " (" + i.build + ")" : "")).slice(0, 24);
        }, function () {});
        var shop = plug("StoreBridge");
        if (shop && shop.addListener) shop.addListener("purchase", function (p) { if (p && p.product) usagePurchase(p.product); });
        usageDaily();
        setInterval(function () {
          if (!document.hidden && Date.now() - usageLastSend >= USAGE_EVERY) usageFlush(false);
        }, 30000);
        document.addEventListener("visibilitychange", function () {
          if (document.hidden) usageFlush(true); else usageDaily();
        });
        window.addEventListener("pagehide", function () { usageFlush(true); });
      }, 0);
    });
  })();

