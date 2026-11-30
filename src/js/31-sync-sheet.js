  function refreshCloudAccount() {
    var out = document.getElementById("cloud-signed-out");
    var inn = document.getElementById("cloud-signed-in");
    var un = document.getElementById("cloud-unconfigured");
    var reset = document.getElementById("cloud-reset");
    if (!out || !inn || !un) return;
    refreshVaultBox();
    // A recovery token signs you in, so without this the person would be
    // shown the ordinary signed-in panel and never get to set a password.
    if (reset) reset.style.display = cloudResetMode ? "" : "none";
    if (cloudResetMode) {
      out.style.display = "none";
      inn.style.display = "none";
      un.style.display = "none";
      return;
    }
    if (!cloudConfigured()) {
      out.style.display = "none";
      inn.style.display = "none";
      un.style.display = "";
      return;
    }
    un.style.display = "none";
    var g = document.getElementById("cloud-google-btn");
    var or = document.getElementById("cloud-or");
    if (g) g.style.display = CLOUD_GOOGLE ? "" : "none";
    if (or) or.style.display = CLOUD_GOOGLE ? "" : "none";
    var s = loadCloudSession();
    // No new email accounts are made. The old panel shows only for a device
    // that is still signed in to one and has not switched to private sync.
    out.style.display = "none";
    inn.style.display = (s && !vaultActive()) ? "" : "none";
    if (s) {
      document.getElementById("cloud-email").textContent = s.email || "your account";
      document.getElementById("cloud-avatar").textContent =
        (s.email || "?").charAt(0).toUpperCase();
      setCloudStatusLine();
      var cal = document.getElementById("cloud-cal");
      var path = feedPath();
      if (cal) {
        cal.style.display = "";
        var alertsOn = feedOn();
        document.getElementById("cloud-cal-off").style.display = alertsOn ? "none" : "";
        document.getElementById("cloud-cal-on").style.display = alertsOn ? "" : "none";
        var feedOk = feedChecked !== false;
        document.getElementById("cloud-subscribe-link").style.display = (path && feedOk) ? "" : "none";
        document.getElementById("cloud-cal-wait").style.display = path ? "none" : "";
        document.getElementById("cloud-cal-bad").style.display = (path && !feedOk) ? "" : "none";
        if (path && alertsOn) verifyFeed();
        if (path) {
          document.getElementById("cloud-subscribe-link").href = "webcal://" + path;
          document.getElementById("cloud-feed-box").value = "https://" + path;
        }
      }
    }
  }

  function refreshSyncModal() {
    var cfg = getSyncCfg();
    document.getElementById("sync-off-view").style.display = cfg ? "none" : "";
    document.getElementById("sync-on-view").style.display = cfg ? "" : "none";
    if (cfg) {
      setSyncStatusLine();
      var link = document.getElementById("sync-subscribe-link");
      var feedBox = document.getElementById("feed-url-box");
      if (cfg.owner) {
        var feedPath = "gist.githubusercontent.com/" + cfg.owner + "/" + cfg.gistId + "/raw/reminders.ics";
        link.style.display = "";
        link.href = "webcal://" + feedPath;
        feedBox.value = "https://" + feedPath;
      } else {
        link.style.display = "none";
        feedBox.value = "Turn sync on to get your feed address.";
      }
    }
  }

  document.getElementById("sync-btn").addEventListener("click", function () {
    refreshSyncModal();
    refreshCloudAccount();
    refreshMsSection();
    refreshMembership();
    // GitHub token names must be unique per account, so suggest a fresh one each time
    document.getElementById("sync-token-link").href =
      "https://github.com/settings/tokens/new?scopes=gist&description=todo-sync-" +
      Math.random().toString(36).slice(2, 7);
    document.getElementById("sync-modal").classList.add("show");
    // Opened from the button it starts at the top, not wherever it was
    // left last time: the first rows are the ones everyone comes for.
    var sheetBody = document.querySelector("#sync-modal .modal");
    if (sheetBody) sheetBody.scrollTop = 0;
  });

  (function () {
    var sheet = document.getElementById("sync-modal");
    function shut() { sheet.classList.remove("show"); }
    document.getElementById("sync-modal-close").addEventListener("click", shut);
    document.getElementById("sync-modal-x").addEventListener("click", shut);
    // The dimmed page around the sheet is the other way out, as it is for
    // every sheet on the phone. Only a press that both starts and ends out
    // there counts: selecting the text in a field and letting go a little
    // outside the sheet must not throw away what was being typed.
    var downOutside = false;
    sheet.addEventListener("pointerdown", function (e) { downOutside = e.target === sheet; });
    sheet.addEventListener("click", function (e) {
      if (e.target === sheet && downOutside) shut();
      downOutside = false;
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && sheet.classList.contains("show")) shut();
    });
  })();

  document.getElementById("sync-now-btn").addEventListener("click", syncNow);

  // Last resort when a device is stuck on an old build: the self-updater
  // only runs if the cached copy already contains it, so a phone that
  // predates it can never climb out on its own.
  document.getElementById("force-update-btn").addEventListener("click", function () {
    sessionStorage.removeItem("dia_todo_updated_to");
    location.replace(location.pathname + "?u=" + Date.now());
  });

  // Token expired? Show the paste box without disconnecting — reconnecting
  // merges with the existing list rather than replacing it.
  // A browser that was never synced (e.g. Safari, when the Home Screen app is
  // the synced one) holds its own stale list. This throws that away and takes
  // the shared copy, instead of merging the stale tasks back up.
  document.getElementById("sync-adopt-btn").addEventListener("click", function () {
    if (!getSyncCfg()) { setSyncStatusLine("Turn sync on first."); return; }
    if (!confirm("Replace this device's tasks with the synced list?\n\nAnything stored only on this device is discarded.")) return;
    taskLists().forEach(function (l) { localStorage.setItem(l.storageKey, JSON.stringify([])); });
    syncState.lastRemote = null;
    syncState.dirty = false;
    panelReloaders.forEach(function (r) { r(); });
    setSyncStatusLine("Fetching the synced list…");
    pullSync();
    setTimeout(function () { setSyncStatusLine(); flashStatus("Synced list loaded."); }, 1500);
  });

  document.getElementById("sync-replace-token-btn").addEventListener("click", function () {
    document.getElementById("sync-off-view").style.display = "";
    document.getElementById("sync-on-view").style.display = "none";
    document.getElementById("sync-token-input").focus();
  });

  document.getElementById("sync-enable-btn").addEventListener("click", function () {
    var input = document.getElementById("sync-token-input");
    var token = input.value.trim();
    if (!token) { input.focus(); return; }
    var btn = document.getElementById("sync-enable-btn");
    btn.disabled = true;
    btn.textContent = "Connecting…";
    enableSync(token, function (err) {
      btn.disabled = false;
      btn.textContent = "Enable sync";
      if (err) {
        alert("Couldn't enable sync: " + err.message);
        return;
      }
      input.value = "";
      refreshSyncModal();
    refreshCloudAccount();
      flashStatus("Sync enabled.");
    });
  });

  document.getElementById("sync-disable-btn").addEventListener("click", function () {
    secrets.removeItem(SYNC_CFG_KEY);
    refreshSyncModal();
    refreshCloudAccount();
    flashStatus("Sync turned off on this device. Your tasks stay put.");
  });

