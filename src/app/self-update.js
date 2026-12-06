  // ── Self-update ──────────────────────────────────────────
  // iOS caches the page hard, which has repeatedly left a phone running an
  // old build while the server had the fix. Poll a tiny version file and
  // reload once when it changes. Data lives in localStorage, so a reload
  // costs nothing.
  var BUILD = "2026-12-06-1531";

  function checkForUpdate() {
    // In the shell this would be a reload loop: the bundled file cannot climb
    // to the build it is being told about. The shell is updated by rebuilding
    // it, and shows which build it is carrying in the Sync panel.
    if (NATIVE) return;
    fetch("version.json?cb=" + Date.now(), { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (v) {
        if (!v || !v.build || v.build === BUILD) return;
        if (sessionStorage.getItem("dia_todo_updated_to") === v.build) return;
        sessionStorage.setItem("dia_todo_updated_to", v.build);
        location.replace(location.pathname + "?b=" + encodeURIComponent(v.build));
      })
      .catch(function () { /* offline — try again next time */ });
  }

