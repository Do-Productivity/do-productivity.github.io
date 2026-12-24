  // ── Asking before anything is deleted (1.9) ─────────────────
  // Ahmed, 23 Dec 2026: "a confirmation needed before deleting anything",
  // the small × too. One question, the same everywhere: what goes and where
  // it goes, then Delete or Cancel. Cancel is where the focus starts, so a
  // second tap in the same place never deletes.
  //
  // A single thing (a task, a note, a notification, a picture) offers
  // "Don't ask me again". Menu › Ask before deleting turns it back on; that
  // row is only there once it has been turned off, so the Menu stays short.
  // Several at once (Clear completed, Clear All) and anything that cannot be
  // undone always ask.
  var ASK_DELETE_OFF = "dia_todo_noaskdelete_v1";
  function askDeleteOn() {
    try { return localStorage.getItem(ASK_DELETE_OFF) !== "1"; } catch (e) { return true; }
  }
  function paintAskDeleteRow() {
    var row = document.getElementById("askdel-row"), sw = document.getElementById("askdel-switch");
    if (!row || !sw) return;
    var on = askDeleteOn();
    sw.checked = on;
    // shown once it has been turned off, and kept for the rest of the visit so it can be turned back off
    if (!on) row.style.display = "";
  }
  // o: { title, note, yes, single, go }
  function askDelete(o) {
    if (o.single && !askDeleteOn()) { o.go(); return; }
    var old = document.getElementById("ask-del-modal");
    if (old) old.remove();
    var ov = el("div", "modal-overlay card-picker show del-list ask-del");
    ov.id = "ask-del-modal";
    ov.setAttribute("role", "alertdialog");
    ov.setAttribute("aria-modal", "true");
    var sh = el("div", "picker-sheet");
    ov.appendChild(sh);
    var head = el("div", "picker-head", o.title);
    head.id = "ask-del-head";
    ov.setAttribute("aria-labelledby", "ask-del-head");
    sh.appendChild(head);
    if (o.note) sh.appendChild(el("p", "rn-note", o.note));
    var box = null;
    if (o.single) {
      var lab = el("label", "dl-done ad-never");
      box = document.createElement("input");
      box.type = "checkbox";
      lab.appendChild(box);
      lab.appendChild(el("span", null, T("Don\u2019t ask me again")));
      sh.appendChild(lab);
    }
    var go = el("button", "modal-btn danger dl-delete ad-yes", o.yes || T("Delete"));
    go.type = "button";
    var no = el("button", "picker-close dl-cancel ad-no", T("Cancel"));
    no.type = "button";
    sh.appendChild(go);
    sh.appendChild(no);
    var was = document.activeElement;
    function close() {
      ov.remove();
      document.removeEventListener("keydown", key, true);
      try { if (was && was.focus && document.contains(was)) was.focus(); } catch (e) {}
    }
    function key(e) { if (e.key === "Escape") { e.stopPropagation(); close(); } }
    go.addEventListener("click", function () {
      if (box && box.checked) {
        try { localStorage.setItem(ASK_DELETE_OFF, "1"); } catch (e) {}
        paintAskDeleteRow();
      }
      close();
      haptic("MEDIUM");
      o.go();
      if (box && box.checked) flashStatus(T("To be asked again, turn on Menu \u203a Ask before deleting."));
    });
    no.addEventListener("click", close);
    ov.addEventListener("click", function (e) { if (e.target === ov) close(); });
    document.addEventListener("keydown", key, true);
    document.body.appendChild(ov);
    try { no.focus({ preventScroll: true }); } catch (e) {}
  }
  (function () {
    var sw = document.getElementById("askdel-switch");
    if (!sw) return;
    sw.addEventListener("change", function () {
      try { if (sw.checked) localStorage.removeItem(ASK_DELETE_OFF); else localStorage.setItem(ASK_DELETE_OFF, "1"); } catch (e) {}
    });
    paintAskDeleteRow();
  })();
