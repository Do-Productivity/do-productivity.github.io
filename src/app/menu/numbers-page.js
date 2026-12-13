  // ── Do. numbers (1.7) ────────────────────────────────────
  // The owner's page: how many new phones, how many come back, where people
  // stop between opening Do. and paying, referrals and the latest sales. The
  // numbers come from the owner-numbers function, which answers only to the
  // owner's key, and are totals only: no install id, no person.
  //
  // The page exists only on a phone that holds that key. Nobody else sees a
  // row, a button or a hint of it. The owner unlocks it once: press and hold
  // the version line at the foot of Menu › Privacy, tour, what's new, and a
  // box for the key appears. The key is checked with the server before it is
  // kept, and kept with the other secrets (the Keychain on iPhone). It is
  // never in the app's code, which is public. "Forget this key" takes the
  // page away again.
  var OWNER_KEY = "dia_todo_owner_numbers_v1";
  var numbersDays = 30;

  function ownerKey() { var k = secrets.getItem(OWNER_KEY); return typeof k === "string" && k ? k : ""; }

  // Answers the numbers, or fails with .bad (the key was refused) or a
  // plain error (the server could not be reached).
  function numbersFetch(key, days) {
    return fetch(CLOUD_URL + "/functions/v1/owner-numbers?days=" + days, {
      method: "GET", cache: "no-store",
      headers: { apikey: CLOUD_KEY, Authorization: "Bearer " + CLOUD_KEY, "x-owner-key": key }
    }).then(function (res) {
      if (res.status === 401 || res.status === 403) { var e = new Error("refused"); e.bad = true; throw e; }
      if (!res.ok) throw new Error("the server answered " + res.status);
      return res.json();
    });
  }

  function numbersPct(r) { return r === null || r === undefined ? "–" : Math.round(r * 100) + "%"; }
  function numbersMoney(v, cur) {
    if (v === null || v === undefined) return "";
    try { return new Intl.NumberFormat(LANG, { style: "currency", currency: cur || "USD" }).format(v); }
    catch (e) { return (+v).toFixed(2) + (cur ? " " + cur : ""); }
  }
  function numbersDate(iso) {
    var d = new Date(iso);
    return isNaN(d) ? "" : d.toLocaleDateString(LANG, { month: "short", day: "numeric" });
  }

  // label | bar | number; the bar's length is its share of the biggest in the group
  function numbersBars(rows, max) {
    var box = el("div", "nb-bars");
    rows.forEach(function (r) {
      var row = el("div", "nb-bar-row");
      row.appendChild(el("span", "nb-bar-label", T(r.label)));
      var track = el("span", "nb-bar-track"), bar = el("span", "nb-bar");
      bar.style.width = (max > 0 ? Math.max(r.n > 0 ? 1.5 : 0, r.n / max * 100) : 0) + "%";
      track.appendChild(bar);
      row.appendChild(track);
      row.appendChild(el("span", "nb-bar-n", String(r.n)));
      box.appendChild(row);
      if (r.note) box.appendChild(el("p", "nb-stop", r.note));
    });
    return box;
  }

  function numbersDraw(d) {
    var body = document.getElementById("nb-body");
    body.textContent = "";
    document.getElementById("nb-sub").textContent = TF("Last {n} days · only for you", { n: d.days || numbersDays });

    var kpis = el("div", "nb-kpis");
    [[String(d.newPhones || 0), "new phones"], [numbersPct(d.day1 && d.day1.rate), "back next day"],
     [numbersPct(d.day7 && d.day7.rate), "back after 7 days"]].forEach(function (k) {
      var t = el("div", "nb-kpi");
      t.appendChild(el("b", null, k[0]));
      t.appendChild(el("span", null, T(k[1])));
      kpis.appendChild(t);
    });
    body.appendChild(kpis);
    body.appendChild(el("p", "nb-note", TF("{n} phones opened Do. in these days.", { n: d.active || 0 })));

    // new phones, a day at a time
    var per = d.newPerDay || [];
    if (per.length) {
      body.appendChild(el("div", "menu-group", T("New phones a day")));
      var cols = el("div", "nb-cols"), top = Math.max.apply(null, per.map(function (p) { return +p.n || 0; }).concat(1));
      per.forEach(function (p) {
        var c = el("span", "nb-col");
        c.style.height = Math.max(4, (+p.n || 0) / top * 100) + "%";
        c.title = numbersDate(p.d + "T12:00:00") + ": " + p.n;
        cols.appendChild(c);
      });
      body.appendChild(cols);
      var ends = el("div", "nb-cols-ends");
      ends.appendChild(el("span", null, numbersDate(per[0].d + "T12:00:00")));
      ends.appendChild(el("span", null, numbersDate(per[per.length - 1].d + "T12:00:00")));
      body.appendChild(ends);
    }

    // first open to paying, and where the most people stop
    var f = d.funnel || {}, steps = f.steps || [];
    if (steps.length) {
      body.appendChild(el("div", "menu-group", T("From first open to paying")));
      var at = -1;
      steps.forEach(function (s, i) { if (f.stop && s.key === f.stop.after) at = i + 1; });
      var rows = steps.map(function (s, i) {
        var r = { label: s.label, n: s.n };
        if (i === at && f.stop) {
          var ts = f.tourStop;
          r.note = s.key === "tour_finished" && ts && ts.page
            ? TF("{n} stop at step {s} of {t}, “{p}”", { n: ts.lost, s: ts.step, t: ts.of, p: ts.page })
            : TF("{n} stop before this step", { n: f.stop.lost });
        }
        return r;
      });
      body.appendChild(numbersBars(rows, steps[0].n || Math.max.apply(null, steps.map(function (s) { return s.n; }))));
    }

    // referrals
    var rf = d.referrals || {};
    body.appendChild(el("div", "menu-group", T("Give & get")));
    var rrows = [{ label: "Sent a link", n: +rf.sent || 0 }, { label: "Friend got Do.", n: +rf.used || 0 },
                 { label: "Friend subscribed", n: +rf.subscribed || 0 }];
    body.appendChild(numbersBars(rrows, Math.max(rrows[0].n, rrows[1].n, rrows[2].n)));

    // sales
    body.appendChild(el("div", "menu-group", T("Sales")));
    var kinds = d.salesByKind || [];
    if (kinds.length) {
      var tot = el("ul", "nb-kinds");
      kinds.forEach(function (k) {
        var li = el("li");
        li.appendChild(el("span", null, k.kind));
        li.appendChild(el("b", null, k.count + (k.total ? " · " + numbersMoney(k.total, k.currency) : "")));
        tot.appendChild(li);
      });
      body.appendChild(tot);
    }
    var sales = d.sales || [];
    if (!sales.length) body.appendChild(el("p", "modal-hint", T("No sales in these days.")));
    else {
      var ul = el("ul", "nb-sales");
      sales.forEach(function (s) {
        var li = el("li");
        li.appendChild(el("span", "nb-sale-date", numbersDate(s.at)));
        var what = el("span", "nb-sale-what");
        what.appendChild(el("b", null, s.kind || ""));
        what.appendChild(el("small", null, [s.plan, s.country].filter(Boolean).join(" · ")));
        li.appendChild(what);
        li.appendChild(el("span", "nb-sale-price", s.price === 0 ? T("Free") : numbersMoney(s.price, s.currency)));
        ul.appendChild(li);
      });
      body.appendChild(ul);
    }
  }

  function numbersPaintRow() {
    var row = document.getElementById("menu-go-numbers");
    if (row) row.style.display = NATIVE && ownerKey() ? "" : "none";
  }

  function numbersLoad() {
    var key = ownerKey(), msg = document.getElementById("nb-msg");
    if (!key) return;
    msg.textContent = T("Loading…");
    [].forEach.call(document.querySelectorAll("[data-nb-days]"), function (b) {
      b.setAttribute("aria-checked", +b.getAttribute("data-nb-days") === numbersDays ? "true" : "false");
    });
    numbersFetch(key, numbersDays).then(function (d) {
      msg.textContent = "";
      numbersDraw(d || {});
    }, function (err) {
      msg.textContent = err && err.bad ? T("The server no longer accepts this key. Forget it, then enter the new one.")
                                       : T("Could not reach the server. Check the connection and try Refresh.");
    });
  }

  function numbersForget() {
    if (!confirm(T("Forget the numbers key on this iPhone?\n\nDo. numbers goes away until the key is entered again."))) return;
    secrets.removeItem(OWNER_KEY);
    document.getElementById("nb-body").textContent = "";
    numbersPaintRow();
    menuGo("root");
    flashStatus(T("The numbers key was forgotten on this iPhone."));
  }

  (function () {
    if (!NATIVE) return;
    var line = document.getElementById("version-line"), box = document.getElementById("nb-key");
    var input = document.getElementById("nb-key-input"), btn = document.getElementById("nb-key-btn"), say = document.getElementById("nb-key-msg");
    var row = document.getElementById("menu-go-numbers");
    if (!line || !box || !row) return;

    // the hidden way in: press and hold the version line for a second and a half
    var held = null;
    function stop() { if (held) { clearTimeout(held); held = null; } }
    line.addEventListener("pointerdown", function () {
      stop();
      held = setTimeout(function () {
        held = null;
        if (ownerKey()) { menuGo("numbers"); numbersLoad(); return; }
        box.hidden = false;
        say.textContent = "";
        input.focus();
      }, 1500);
    });
    ["pointerup", "pointerleave", "pointercancel"].forEach(function (t) { line.addEventListener(t, stop); });
    line.addEventListener("contextmenu", function (e) { e.preventDefault(); });

    function unlock() {
      var key = input.value.trim();
      if (!key) { input.focus(); return; }
      btn.disabled = true;
      say.textContent = T("Checking…");
      numbersFetch(key, numbersDays).then(function (d) {
        btn.disabled = false;
        secrets.setItem(OWNER_KEY, key);
        input.value = ""; say.textContent = ""; box.hidden = true;
        numbersPaintRow();
        menuGo("numbers");
        document.getElementById("nb-msg").textContent = "";
        numbersDraw(d || {});
      }, function (err) {
        btn.disabled = false;
        say.textContent = err && err.bad ? T("That key was not accepted. Nothing was saved.")
                                         : T("Could not reach the server. Nothing was saved.");
      });
    }
    btn.addEventListener("click", unlock);
    input.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); unlock(); } });

    row.addEventListener("click", numbersLoad);
    document.getElementById("nb-refresh").addEventListener("click", numbersLoad);
    document.getElementById("nb-forget").addEventListener("click", numbersForget);
    document.getElementById("nb-range").addEventListener("click", function (e) {
      var b = e.target.closest("[data-nb-days]");
      if (!b) return;
      numbersDays = +b.getAttribute("data-nb-days") || 30;
      numbersLoad();
    });
    // the page is the owner's only: reached any other way without the key, it goes back
    new MutationObserver(function () {
      var sheet = document.querySelector("#sync-modal .menu-sheet");
      if (sheet && sheet.getAttribute("data-page") === "numbers" && !ownerKey()) menuGo("root");
    }).observe(document.querySelector("#sync-modal .menu-sheet"), { attributes: true, attributeFilter: ["data-page"] });
    secrets.whenReady(numbersPaintRow);
  })();
