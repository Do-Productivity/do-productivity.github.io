  // ── Private (1.8) ────────────────────────────────────────
  // A card of its own for the things that are nobody else's business: the
  // Wi-Fi password, a door code, a locker number, a thought. The whole card
  // is shut until Face ID (or Touch ID, or the phone's passcode) says yes,
  // and it shuts again the moment Do. is left. Closed, it shows nothing:
  // not a name, not a line.
  //
  // Each thing has a name and any number of lines under it; every line has
  // its own Copy button, because the reason to open it is usually to paste
  // something somewhere else.
  //
  // Where it lives: in the iPhone's Keychain (secrets.js), so it is not in a
  // plain phone backup, and in the sealed copy that syncs, never in the
  // older GitHub copy. Never in search, widgets, Today, shared lists or a
  // copy sent to someone. Only on the iPhone: the web cannot ask Face ID,
  // so it does not show the card at all.
  //
  // Adding comes with a plan. Opening, copying, editing and deleting never
  // do: nobody is ever shut out of what they already kept here.
  var PRIVATE_KEY = "dia_todo_private_v1";
  var privateOpen = false;
  var privateKind = "";                // "face", "touch", "optic", "passcode" or "none", once asked
  var privateReloaders = [];

  function privateLocker() {
    var s = NATIVE ? plug("SecureStore") : null;
    return s && typeof s.unlock === "function" ? s : null;
  }
  // The card is only drawn where it can be opened.
  function privateShown() { return !!privateLocker(); }

  function normalizePrivate(parsed) {
    if (!Array.isArray(parsed)) return [];
    var purgeBefore = Date.now() - 30 * 24 * 3600 * 1000;
    return parsed.filter(function (p) {
      return p && typeof p.id === "string" && p.id && typeof p.title === "string";
    }).map(function (p) {
      var o = { id: p.id, title: p.title.slice(0, 120), body: typeof p.body === "string" ? p.body.slice(0, 4000) : "" };
      o.created = typeof p.created === "number" ? p.created : Date.now();
      if (typeof p.mt === "number") o.mt = p.mt;
      if (p.deleted) { o.deleted = true; if (typeof p.deletedAt === "number") o.deletedAt = p.deletedAt; }
      return o;
    }).filter(function (p) {
      return !(p.deleted && p.deletedAt && p.deletedAt < purgeBefore);
    });
  }
  function loadPrivate() {
    try { return normalizePrivate(JSON.parse(secrets.getItem(PRIVATE_KEY) || "[]")); }
    catch (e) { return []; }
  }
  function persistPrivate(items) {
    secrets.setItem(PRIVATE_KEY, JSON.stringify(items));
    scheduleSyncPush();
  }
  function livePrivate() { return loadPrivate().filter(function (p) { return !p.deleted; }); }

  function refreshPrivateUI() {
    privateReloaders.forEach(function (fn) { fn(); });
    if (typeof refreshFanText === "function" && document.getElementById("card-fan")) {
      try { refreshFanText(); } catch (e) {}
    }
  }
  function privateOpenLabel() {
    return privateKind === "touch" ? "Open with Touch ID"
         : privateKind === "optic" ? "Open with Optic ID"
         : privateKind === "face" ? "Open with Face ID" : "Open with passcode";
  }
  // While it is open, the app switcher's picture of Do. is covered, so the
  // lines cannot be read over someone's shoulder from there.
  function privateShield(on) {
    var s = privateLocker();
    if (s && typeof s.shield === "function") {
      try { var p = s.shield({ on: !!on }); if (p && p.catch) p.catch(function () {}); } catch (e) {}
    }
  }
  function closePrivate() {
    if (!privateOpen) return;
    privateOpen = false;
    privateShield(false);
    refreshPrivateUI();
  }
  function openPrivate(then) {
    if (privateOpen) { if (then) then(); return; }
    var s = privateLocker();
    if (!s) return;
    s.unlock({ reason: T("Open Private"), cancel: T("Cancel") }).then(function (r) {
      if (r && r.ok) {
        privateOpen = true;
        privateShield(true);
        refreshPrivateUI();
        if (then) then();
      } else if (r && r.why === "nopasscode") {
        flashStatus("Private needs a passcode on this iPhone. Set one in Settings › Face ID & Passcode.");
      }
    }, function () {});
  }
  function mayAddPrivate() {
    if (typeof membership === "object" && membership && !membership.entitled) {
      flashStatus("Private comes with a plan.");
      if (typeof showPlans === "function") showPlans("personal", "private");
      return false;
    }
    return true;
  }
  (function () {
    var s = privateLocker();
    if (!s) return;
    if (typeof s.lockKind === "function") {
      s.lockKind().then(function (r) { privateKind = (r && r.kind) || ""; refreshPrivateUI(); }, function () {});
    }
    // Leaving Do. shuts it. Coming back asks again.
    document.addEventListener("visibilitychange", function () { if (document.hidden) closePrivate(); });
  })();

  function copyLine(text, btn) {
    function done() {
      btn.textContent = T("Copied");
      btn.classList.add("copied");
      setTimeout(function () { btn.textContent = T("Copy"); btn.classList.remove("copied"); }, 1400);
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, function () { fallback(); });
        return;
      }
    } catch (e) {}
    fallback();
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text; ta.setAttribute("readonly", "");
      ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); done(); } catch (e) {}
      document.body.removeChild(ta);
    }
  }

  function createPrivatePanel() {
    var ptint = tintFor("private", "violet");
    var panel = el("section", "panel private themed");
    panel.style.setProperty("--tint", tint(ptint).solid);
    panel.style.setProperty("--tint-soft", softTint(tint(ptint).solid));

    var header = el("div", "panel-header");
    var title = el("h2", "panel-title", builtinName("private").title);
    title.appendChild(el("span", "dot", "."));
    var headCount = el("span", "panel-count", "0");
    title.appendChild(headCount);
    header.appendChild(title);
    header.appendChild(el("div", "panel-subtitle", builtinName("private").sub));
    header.appendChild(el("div", "panel-peek"));
    header.appendChild(el("div", "divider"));
    panel.appendChild(header);

    // ── shut ──
    var shut = el("div", "pv-shut");
    shut.appendChild(el("div", "pv-shut-icon", "🔒"));
    var shutLine = el("div", "pv-shut-line", "");
    shut.appendChild(shutLine);
    // 1.8: why the card is shut, for whoever has not opened it yet
    shut.appendChild(el("div", "pv-shut-why", "Hidden from everyone but you. Keep codes, numbers and notes here."));
    var shutBtn = el("button", "pv-open-btn", "");
    shut.appendChild(shutBtn);
    shut.appendChild(el("div", "pv-shut-note", "Shuts again when you leave Do."));
    panel.appendChild(shut);
    shutBtn.addEventListener("click", function () { openPrivate(); });

    // ── open ──
    var body = el("div", "pv-body");
    var bar = el("div", "pv-bar");
    bar.appendChild(el("span", "pv-bar-icon", "🔓"));
    bar.appendChild(el("span", "pv-bar-text", "Open. Shuts when you leave Do."));
    var lockBtn = el("button", "pv-lock-btn", "Lock now");
    bar.appendChild(lockBtn);
    body.appendChild(bar);
    lockBtn.addEventListener("click", closePrivate);

    var addBtn = el("button", "pv-add-btn", "+ Add to Private");
    body.appendChild(addBtn);
    var form = buildForm(null);
    body.appendChild(form.node);
    addBtn.addEventListener("click", function () {
      if (!mayAddPrivate()) return;
      form.show(null);
    });

    var list = el("ul", "pv-list");
    body.appendChild(list);
    var empty = el("div", "pv-empty", "");
    body.appendChild(empty);

    var trashOpen = false;
    var trashSection = el("div", "completed-section trash");
    var trashToggle = el("button", "completed-toggle");
    trashToggle.appendChild(el("span", "arrow", "▶"));
    trashToggle.appendChild(el("span", null, "Recently deleted"));
    var trashBadge = el("span", "count-badge", "0");
    trashToggle.appendChild(trashBadge);
    trashSection.appendChild(trashToggle);
    var trashList = el("ul", "completed-list");
    trashSection.appendChild(trashList);
    body.appendChild(trashSection);
    trashToggle.addEventListener("click", function () { trashOpen = !trashOpen; render(); });
    panel.appendChild(body);

    // Name + lines, for a new thing or one being changed.
    function buildForm(item) {
      var node = el("div", "pv-form");
      var name = el("input", "pv-name");
      name.type = "text"; name.maxLength = 120;
      name.placeholder = "Name, e.g. Home Wi-Fi";
      name.setAttribute("autocomplete", "off");
      var lines = el("textarea", "pv-lines");
      lines.rows = 4;
      lines.placeholder = "Details. Each line gets its own Copy button.";
      lines.setAttribute("autocomplete", "off");
      lines.setAttribute("autocorrect", "off");
      lines.setAttribute("autocapitalize", "off");
      lines.setAttribute("spellcheck", "false");
      var row = el("div", "pv-form-row");
      var cancel = el("button", "pv-cancel", "Cancel");
      var save = el("button", "pv-save", "Save");
      row.appendChild(cancel); row.appendChild(save);
      node.appendChild(name); node.appendChild(lines); node.appendChild(row);
      var editing = null;
      function hide() { node.classList.remove("on"); addBtn.classList.remove("hidden"); editing = null; }
      function show(it) {
        editing = it;
        name.value = it ? it.title : "";
        lines.value = it ? it.body : "";
        node.classList.add("on");
        if (!it) addBtn.classList.add("hidden");
        name.focus();
      }
      function sync() { save.disabled = !name.value.trim(); }
      name.addEventListener("input", sync);
      cancel.addEventListener("click", hide);
      save.addEventListener("click", function () {
        var t = name.value.trim();
        if (!t || !privateOpen) return;
        var all = loadPrivate(), now = Date.now();
        var b = lines.value.replace(/\s+$/, "");
        if (editing) {
          all.forEach(function (p) { if (p.id === editing.id) { p.title = t; p.body = b; p.mt = now; } });
        } else {
          all.unshift({ id: "p" + now.toString(36) + Math.random().toString(36).slice(2, 6),
                        title: t, body: b, created: now, mt: now });
        }
        persistPrivate(all);
        hide();
        render();
        flashStatus(editing ? "Saved." : "Kept in Private.");
      });
      var api = { node: node, show: function (it) { show(it); sync(); }, hide: hide };
      return api;
    }

    function itemRow(it) {
      var li = el("li", "pv-item");
      li.appendChild(el("div", "pv-title", it.title));
      li.lastChild.setAttribute("dir", "auto");
      var shown = it.body.split("\n").filter(function (l) { return l.trim(); });
      shown.forEach(function (line) {
        var r = el("div", "pv-line");
        var txt = el("span", "pv-line-text", line);
        txt.setAttribute("dir", "auto");
        r.appendChild(txt);
        var cb = el("button", "pv-copy", "Copy");
        // "Password: blue-river-42" copies just the password; a web address
        // (no space after its colon) is copied whole
        var m = line.match(/^\s*[^:\/]{1,30}:\s+(\S.*)$/);
        var value = m ? m[1] : line;
        cb.addEventListener("click", function () { copyLine(value, cb); });
        r.appendChild(cb);
        li.appendChild(r);
      });
      var foot = el("div", "pv-foot");
      var edit = el("button", "pv-edit", "Edit");
      var del = el("button", "pv-del", "Delete");
      foot.appendChild(edit); foot.appendChild(del);
      li.appendChild(foot);
      edit.addEventListener("click", function () {
        var f = buildForm(it);
        li.replaceWith(f.node);
        f.show(it);
        f.node.querySelector(".pv-cancel").addEventListener("click", function () { render(); });
      });
      del.addEventListener("click", function () {
        // 1.9: asked first
        askDelete({ single: true, title: T("Delete this?"), note: T("It goes to Recently deleted. You can bring it back for 30 days."),
          go: function () {
        var all = loadPrivate(), now = Date.now();
        all.forEach(function (p) { if (p.id === it.id) { p.deleted = true; p.deletedAt = now; p.mt = now; } });
        persistPrivate(all);
        render();
        flashStatus("Moved to Recently deleted.");
          } });
      });
      return li;
    }

    function render() {
      var all = loadPrivate();
      var live = all.filter(function (p) { return !p.deleted; });
      var gone = all.filter(function (p) { return p.deleted; });
      headCount.textContent = String(live.length);
      panel.classList.toggle("is-open", privateOpen);
      shutLine.textContent = live.length === 0 ? T("Nothing kept here yet.")
        : live.length === 1 ? T("1 thing kept here.") : TF("{n} things kept here.", { n: live.length });
      shutBtn.textContent = T(privateOpenLabel());
      if (!privateOpen) {
        // closed: nothing of what is inside is left on the page
        list.textContent = ""; trashList.textContent = "";
        form.hide();
        return;
      }
      list.textContent = "";
      live.forEach(function (it) { list.appendChild(itemRow(it)); });
      empty.textContent = live.length ? "" : T("Keep a code, a password or anything just for you. Only you can open it.");
      trashBadge.textContent = String(gone.length);
      trashSection.style.display = gone.length ? "" : "none";
      trashSection.classList.toggle("open", trashOpen);
      trashList.textContent = "";
      if (trashOpen) {
        gone.forEach(function (it) {
          var li = el("li", "pv-gone");
          li.appendChild(el("span", "pv-gone-title", it.title));
          var back = el("button", "pv-restore", "Put back");
          back.addEventListener("click", function () {
            var a = loadPrivate();
            a.forEach(function (p) { if (p.id === it.id) { delete p.deleted; delete p.deletedAt; p.mt = Date.now(); } });
            persistPrivate(a);
            render();
          });
          li.appendChild(back);
          trashList.appendChild(li);
        });
      }
    }
    privateReloaders.push(render);
    secrets.whenReady(render);
    return panel;
  }
