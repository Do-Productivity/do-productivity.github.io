  // ── Notifications inside the app: the page (1.4) ─────────
  // A page of the Menu, laid out the way iPhone apps show notifications:
  // a blue dot for what is unread, the list's name and the time on top,
  // swipe left to delete, Clear All at the top. People asking to join one
  // of your lists come first, with Let in and No right there. Tapping a
  // line opens its list.
  // The count shows in three places: the bell in the toolbar, the
  // Notifications row of the Menu, and the red number on the app's icon
  // on the Home Screen. Opening the page reads what is on it, and letting
  // someone in or saying no acts on it; either way the count goes down.
  var inboxRepaint = function () {};
  var inboxShown = function () {};
  var inboxCount = function () {};
  (function () {
    var ul = document.getElementById("inbox-list"), bell = document.getElementById("bell-btn");
    if (!ul) return;
    function say(t) { document.getElementById("inbox-msg").textContent = t || ""; }
    // short times, as iPhone notifications have them
    function ago(at) {
      var d = Date.now() - at;
      if (d < 60000) return "now";
      if (d < 3600000) return Math.round(d / 60000) + "m ago";
      if (d < 86400000) return Math.round(d / 3600000) + "h ago";
      var day = new Date(at), y = new Date(); y.setHours(0, 0, 0, 0); y.setDate(y.getDate() - 1);
      if (day >= y) return "Yesterday";
      if (d < 6 * 86400000) return day.toLocaleDateString(undefined, { weekday: "long" });
      return day.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    }
    function listTitle(id) {
      var l = id ? taskLists().filter(function (x) { return x.id === id; })[0] : null;
      return l ? (l.title || "List") : id === "runs" ? "Scheduled" : "Do.";
    }
    var fresh = {};   // what was unread when the page opened: its dot stays until the page is left
    function onPage() { return document.getElementById("sync-modal").classList.contains("show") && menuShown === "inbox"; }

    // the red number on the app's icon: iPhone through the app's own
    // bridge (it shows once notifications are allowed), an installed web
    // app through the browser's badge
    var iconWas = -1;
    function iconBadge(n) {
      if (n === iconWas) return;
      iconWas = n;
      try {
        var wb = window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.WidgetBridge;
        if (wb && wb.badge) { wb.badge({ count: n }).catch(function () {}); return; }
        if (navigator.setAppBadge) { (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(function () {}); }
      } catch (e) {}
    }
    function badge() {
      var n = inboxBadge(), row = document.getElementById("inbox-row-count");
      if (row && row.textContent !== (n ? String(n) : "")) row.textContent = n ? String(n) : "";
      if (bell) {
        var c = bell.querySelector(".bell-count"), t = n > 99 ? "99+" : n ? String(n) : "";
        if (c && c.textContent !== t) c.textContent = t;
        bell.setAttribute("aria-label", n === 0 ? "Notifications" : n === 1 ? "Notifications, 1 new" : "Notifications, " + n + " new");
      }
      iconBadge(n);
    }
    function head(title, at) {
      var top = el("span", "inbox-top");
      top.appendChild(el("span", null, title));
      top.appendChild(el("span", "inbox-when", ago(at)));
      return top;
    }
    function paint() {
      ul.textContent = "";
      var asks = inboxAsks(), events = inboxRead();
      asks.forEach(function (x) {
        var li = el("li", "inbox-item inbox-ask"), slide = el("div", "inbox-slide"), body = el("div", "inbox-body");
        slide.appendChild(el("span", "inbox-dot"));
        body.appendChild(head(((teamListDef(x.share) || {}).title || x.share.title || "Your list"), x.ask.at));
        var t = el("span", "inbox-text");
        t.appendChild(el("b", null, x.ask.name));
        t.appendChild(document.createTextNode(" asks to join this list."));
        body.appendChild(t);
        var acts = el("div", "inbox-acts");
        var yes = el("button", "team-ask-yes", "Let in"), no = el("button", "team-ask-no", "No");
        yes.type = no.type = "button";
        [yes, no].forEach(function (b) { b.setAttribute("data-u", x.share.u); b.setAttribute("data-r", x.ask.r); });
        acts.appendChild(yes); acts.appendChild(no);
        body.appendChild(acts);
        slide.appendChild(body);
        li.appendChild(slide);
        ul.appendChild(li);
      });
      events.forEach(function (e) {
        var li = el("li", "inbox-item inbox-" + e.kind + (e.seen && !fresh[e.id] ? "" : " unseen"));
        li.setAttribute("data-id", e.id);
        var del = el("button", "inbox-del", "Delete");
        del.type = "button";
        del.tabIndex = -1;
        li.appendChild(del);
        var slide = el("div", "inbox-slide"), b = el("button", "inbox-open");
        b.type = "button";
        if (e.list) b.setAttribute("data-list", e.list);
        b.appendChild(head(listTitle(e.list), e.at));
        b.appendChild(el("span", "inbox-text", e.text));
        slide.appendChild(el("span", "inbox-dot"));
        slide.appendChild(b);
        li.appendChild(slide);
        ul.appendChild(li);
      });
      document.getElementById("inbox-empty").style.display = (asks.length || events.length) ? "none" : "";
      document.getElementById("inbox-clear").style.display = events.length ? "" : "none";
      badge();
    }
    var drag = null, held = false;   // a swipe under way: the list is not redrawn under the finger
    inboxRepaint = function () { if (drag && drag.on) { held = true; badge(); return; } if (onPage()) paint(); else badge(); };
    inboxOnChange(inboxRepaint);
    inboxCount = badge;
    // the page is open: what is on it has been read (the blue dots stay
    // until the page is left, so it is clear what was new)
    inboxShown = function () {
      say("");
      fresh = {};
      var all = inboxRead();
      all.forEach(function (e) { if (!e.seen) fresh[e.id] = true; });
      paint();
      if (all.some(function (e) { return !e.seen; })) {
        all.forEach(function (e) { e.seen = true; });
        try { localStorage.setItem(INBOX_KEY, JSON.stringify(all)); } catch (x) {}
      }
      badge();
    };
    openInbox = function () { showSyncModal("inbox"); };
    if (bell) bell.addEventListener("click", function () { openInbox(); });
    document.getElementById("inbox-clear").addEventListener("click", function () {
      // 1.9: asked first, always
      askDelete({ title: T("Clear all notifications?"), note: T("They are gone from this list. This cannot be undone."),
        yes: T("Clear All"), go: function () { inboxClear(); paint(); } });
    });

    // swipe left to delete, as in Mail and Messages: past half the row it
    // goes at once; less leaves the red Delete showing
    var DEL_W = 88;
    function shut(except) {
      Array.prototype.forEach.call(ul.querySelectorAll(".inbox-item.open"), function (li) {
        if (li === except) return;
        li.classList.remove("open");
        li.querySelector(".inbox-slide").style.transform = "";
      });
    }
    function remove(li) {
      var slide = li.querySelector(".inbox-slide");
      slide.style.transform = "translateX(-100%)";
      setTimeout(function () { inboxRemove(li.getAttribute("data-id")); paint(); }, 200);
    }
    ul.addEventListener("pointerdown", function (e) {
      var li = e.target.closest ? e.target.closest(".inbox-item[data-id]") : null;
      if (!li || e.target.closest(".inbox-del") || e.button > 0) return;
      drag = { li: li, x: e.clientX, y: e.clientY, from: li.classList.contains("open") ? -DEL_W : 0, dx: 0, on: false, id: e.pointerId };
    });
    ul.addEventListener("pointermove", function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.on) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { drag = null; return; }
        if (Math.abs(dx) < 8) return;
        drag.on = true;
        shut(drag.li);
        drag.li.classList.add("dragging");
        try { drag.li.setPointerCapture(e.pointerId); } catch (x) {}
      }
      drag.dx = Math.min(0, drag.from + dx);
      drag.li.querySelector(".inbox-slide").style.transform = "translateX(" + drag.dx + "px)";
    });
    function end() {
      if (!drag) return;
      var d = drag;
      drag = null;
      if (!d.on) return;
      if (held) { held = false; setTimeout(function () { if (!drag && onPage()) paint(); }, 260); }
      d.li.classList.remove("dragging");
      d.li.setAttribute("data-swiped", "1");
      setTimeout(function () { d.li.removeAttribute("data-swiped"); }, 50);
      var slide = d.li.querySelector(".inbox-slide");
      if (-d.dx > (d.li.offsetWidth || ul.offsetWidth) / 2) { remove(d.li); return; }
      if (-d.dx > DEL_W / 2) { d.li.classList.add("open"); slide.style.transform = "translateX(-" + DEL_W + "px)"; }
      else { d.li.classList.remove("open"); slide.style.transform = ""; }
    }
    ul.addEventListener("pointerup", end);
    ul.addEventListener("pointercancel", end);

    ul.addEventListener("click", function (e) {
      var del = e.target && e.target.closest ? e.target.closest(".inbox-del") : null;
      if (del) {
        var item = del.closest(".inbox-item");
        // 1.9: asked first
        askDelete({ single: true, title: T("Delete this notification?"), note: T("It is gone from this list. This cannot be undone."),
          go: function () { remove(item); } });
        return;
      }
      var li = e.target && e.target.closest ? e.target.closest(".inbox-item") : null;
      if (li && li.hasAttribute("data-swiped")) return;           // the end of a swipe, not a tap
      if (li && li.classList.contains("open")) { shut(); return; } // a tap closes an open row
      var yn = e.target && e.target.closest ? e.target.closest("button[data-r]") : null;
      if (yn) {
        var yes = yn.classList.contains("team-ask-yes");
        yn.disabled = true;
        teamAnswer(yn.getAttribute("data-u"), yn.getAttribute("data-r"), yes).then(function (name) {
          paint();
          say(yes ? name + " is in. If that was a mistake, remove them from the list's people." : "Not let in.");
        }, function (err) { yn.disabled = false; say((err && err.message) || "That did not work."); });
        return;
      }
      var go = e.target && e.target.closest ? e.target.closest("button.inbox-open[data-list]") : null;
      if (go) {
        var id = go.getAttribute("data-list");
        document.getElementById("sync-modal").classList.remove("show");
        if (taskLists().some(function (l) { return l.id === id; })) { try { setMobileTab(id); } catch (x) {} }
      }
    });
    badge();
    secrets.whenReady(function () { setTimeout(badge, 0); });
  })();
