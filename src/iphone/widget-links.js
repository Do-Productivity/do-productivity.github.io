  // ── What the widgets ask of the app (1.7) ────────────────
  // Two things come back from the home screen and the lock screen.
  //
  // Links. A tap on a task in a widget opens that task; the + opens the add
  // box of that list; a tap on the calendar part opens the Calendar, and on
  // a widget's heading, Today. All as doproductivity://widget/... links,
  // through the same one listener as every other link into the app.
  //
  // Ticks. A widget's circle cannot write to a list: the lists live here,
  // in the app's own storage, and are synced (and in a shared list, sent to
  // others) from here. So the widget only notes the tick in the App Group,
  // shows it ticked straight away, and the app makes it real the next time
  // it opens or comes back — through todayToggle, the same road a tick on
  // the Today screen takes: the repeat carried forward, saved, synced, the
  // lists drawn again. A tick is only ever applied to a task that is still
  // open and has not been changed since the widget was tapped; anything
  // else (ticked elsewhere, edited, its list gone) the tick is simply let
  // go and the task stays as it is. Nothing is taken away by a tick that
  // came late, and a tick that is let go loses nothing.
  (function () {
    if (!NATIVE) return;
    var Widget = plug("WidgetBridge");
    var AppPlug = plug("App");

    function findList(id) {
      return taskLists().filter(function (l) { return l.id === id; })[0] || null;
    }

    var applying = false;
    function applyWidgetTicks() {
      if (!Widget || !Widget.ticks || !Widget.clearTicks || applying) return Promise.resolve(0);
      applying = true;
      return Promise.resolve(Widget.ticks()).then(function (r) {
        var list = [];
        try { list = JSON.parse((r && r.value) || "[]"); } catch (e) { list = []; }
        if (!Array.isArray(list) || !list.length) return 0;
        var seen = [], ticked = 0;
        list.forEach(function (k) {
          if (!k || typeof k.l !== "string" || typeof k.t !== "string") return;
          seen.push(k.l + "|" + k.t + "|" + k.at);
          try {
            var l = findList(k.l);
            if (!l || !l.storageKey) return;
            var t = loadTasks(l.storageKey).filter(function (x) { return x.id === k.t; })[0];
            if (!t || t.done || t.deleted) return;
            // changed after the tap (on another device, or here): the newer word stands
            if (typeof t.mt === "number" && typeof k.at === "number" && t.mt > k.at) return;
            todayToggle({ listId: l.id, listTitle: l.title, task: t });
            ticked++;
          } catch (e) {
            errRecord("native", "a tick from the widget was not applied: " + e.message, "widgetTick");
          }
        });
        if (ticked) flashStatus(ticked === 1 ? T("1 task ticked off from the widget")
                                             : TF("{n} tasks ticked off from the widget", { n: ticked }));
        // Only the ones read here are cleared: one tapped meanwhile stays for next time.
        return Promise.resolve(Widget.clearTicks({ keys: seen })).then(function () { return ticked; });
      }).catch(function (e) {
        errRecord("native", "the widget's ticks could not be read: " + (e && e.message), "widgetTick");
        return 0;
      }).then(function (n) { applying = false; return n; });
    }

    function param(url, name) {
      var m = new RegExp("[?&]" + name + "=([^&#]*)").exec(url);
      try { return m ? decodeURIComponent(m[1]) : ""; } catch (e) { return ""; }
    }

    // To a list, the way a search result goes there, and back out of Today.
    function goToList(id) {
      if (PANEL_IDS.indexOf(id) === -1) return null;
      showList(id);
      if (todayOpen) showToday(false);
      if (id === "runs" && document.body.classList.contains("hide-runs") && !onPhone()) {
        localStorage.setItem(RUNS_KEY, "1");
        applyRunsVisibility();
      }
      if (onPhone()) setMobileTab(id);
      return panelEl(id);
    }

    function showTask(listId, taskId) {
      var panel = goToList(listId);
      if (!panel) return;
      setTimeout(function () {
        var p = panelEl(listId);
        if (!p) return;
        var attr = listId === "runs" ? "sched-id" : "task-id";
        var id = listId === "runs" ? String(taskId).replace(/^[wr]:/, "").replace(/@.*$/, "") : taskId;
        var node = null;
        Array.prototype.forEach.call(p.querySelectorAll("[data-" + attr + "]"), function (n) {
          if (!node && n.getAttribute("data-" + attr) === id) node = n;
        });
        if (!node) { p.scrollIntoView({ behavior: "smooth", block: "nearest" }); return; }
        node.classList.remove("hit");
        void node.offsetWidth;
        node.classList.add("hit");
        node.scrollIntoView({ behavior: "smooth", block: "center" });
        setTimeout(function () { node.classList.remove("hit"); }, 2000);
      }, 120);
    }

    function addTo(listId) {
      var panel = goToList(listId) || goToList(PANEL_IDS[0]);
      if (!panel) return;
      setTimeout(function () {
        var box = (panelEl(listId) || panel).querySelector("input.add-input");
        if (box) { try { box.focus(); box.scrollIntoView({ block: "center" }); } catch (e) {} }
      }, 150);
    }

    function openCalendar() {
      if (todayOpen) showToday(false);
      if (onPhone()) {
        if (PANEL_IDS.indexOf("cal") !== -1) setMobileTab("cal");
      } else if (!calSolo()) {
        localStorage.setItem(CAL_SHOW_KEY, "solo");
        applyCalVisibility();
      }
      if (typeof paintCalBtn === "function") paintCalBtn();
    }

    onAppLink(function (url) {
      url = String(url || "");
      var m = /^doproductivity:\/\/widget\/([a-z]+)/.exec(url);
      if (!m) return;
      // the ticks first, so a task opened from the widget is drawn as it is
      applyWidgetTicks().then(function () {
        try {
          if (m[1] === "task") showTask(param(url, "l"), param(url, "t"));
          else if (m[1] === "add") addTo(param(url, "l"));
          else if (m[1] === "list") goToList(param(url, "l"));
          else if (m[1] === "calendar") {
            openCalendar();
            // 1.9: ?d=2026-12-10, a day tapped on the week widget
            var d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(param(url, "d") || "");
            if (d && typeof window.calShowDay === "function") {
              window.calShowDay(new Date(+d[1], +d[2] - 1, +d[3]).getTime());
            }
          }
          else if (m[1] === "today") showToday(true);
        } catch (e) {
          errRecord("native", "a widget link could not be followed: " + e.message, "widgetLink");
        }
      });
    });

    if (AppPlug && AppPlug.addListener) {
      AppPlug.addListener("appStateChange", function (s) { if (s && s.isActive) applyWidgetTicks(); });
    }
    // after the whole script has run and the lists are on the page
    setTimeout(applyWidgetTicks, 0);
  })();
