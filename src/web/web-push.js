  // ── Web Push (real notifications with the app closed) ────

  var VAPID_PUBLIC_KEY = "BJUYqeW4BwJljjm3uodpK1Vdq9nPl8qiQNDrqMUKwDsJ8RFQw3rhlNddzd5XtFv8ZWQxWGF7RkhxE48hha6962o";

  if (!NATIVE && "serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(function () { /* unsupported context */ });
  }

  function urlBase64ToUint8Array(base64String) {
    var padding = "=".repeat((4 - (base64String.length % 4)) % 4);
    var base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
    var raw = atob(base64);
    var arr = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
    return arr;
  }

  function enablePush() {
    var cfg = getSyncCfg();
    var statusLine = document.getElementById("push-status-line");
    if (!cfg) { alert("Turn on Sync first — push subscriptions are stored with your sync data."); return; }
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      alert("This browser doesn't support Web Push. On iPhone: add the app to your Home Screen (Share → Add to Home Screen), open it from that icon, then tap this again.");
      return;
    }
    statusLine.textContent = "Setting up…";
    Notification.requestPermission().then(function (perm) {
      if (perm !== "granted") throw new Error("Notification permission was not granted.");
      return navigator.serviceWorker.ready;
    }).then(function (reg) {
      return reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
      });
    }).then(function (subscription) {
      var sub = subscription.toJSON();
      sub.ua = navigator.userAgent.slice(0, 80);
      sub.addedAt = Date.now();
      sub.tz = deviceZone();     // so the reminder's time reads on this device's clock
      // upsert into push-subs.json in the sync gist
      return ghFetch(cfg.token, "/gists/" + cfg.gistId).then(function (r) { return r.json(); }).then(function (gist) {
        var subs = [];
        try {
          var f = gist.files && gist.files["push-subs.json"];
          if (f && f.content) subs = JSON.parse(f.content);
        } catch (e) { /* start fresh */ }
        if (!Array.isArray(subs)) subs = [];
        subs = subs.filter(function (s) { return s.endpoint !== sub.endpoint; });
        subs.push(sub);
        var files = { "push-subs.json": { content: JSON.stringify(subs) } };
        return ghFetch(cfg.token, "/gists/" + cfg.gistId, { method: "PATCH", body: JSON.stringify({ files: files }) });
      });
    }).then(function (res) {
      if (res && !res.ok) throw new Error("Saving the subscription failed (HTTP " + res.status + ")");
      statusLine.textContent = "✅ Push is on for this device. Reminders arrive within ~5 minutes of the due time, even with the app closed.";
      flashStatus("Push notifications enabled.");
    }).catch(function (err) {
      statusLine.textContent = "Push setup failed: " + err.message;
    });
  }

  document.getElementById("push-enable-btn").addEventListener("click", enablePush);

  // The sender writes each reminder's time on the clock of the device it
  // goes to, and it only knows that clock if the subscription says so. One
  // made before zones were stored, or made before a move, is told here.
  // The answer is remembered so an ordinary visit asks nothing of the gist.
  var PUSH_ZONE_KEY = "dia_todo_push_zone_v1";
  function refreshPushZone() {
    var cfg = getSyncCfg(), zone = deviceZone();
    if (NATIVE || !cfg || !zone) return;
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
    navigator.serviceWorker.ready.then(function (reg) {
      return reg.pushManager.getSubscription();
    }).then(function (subscription) {
      if (!subscription) return null;
      var mark = subscription.endpoint + "|" + zone;
      try { if (localStorage.getItem(PUSH_ZONE_KEY) === mark) return null; } catch (e) {}
      var done = function () { try { localStorage.setItem(PUSH_ZONE_KEY, mark); } catch (e) {} };
      return ghFetch(cfg.token, "/gists/" + cfg.gistId).then(function (r) { return r.json(); }).then(function (gist) {
        var subs = null;
        try { subs = JSON.parse(gist.files["push-subs.json"].content); } catch (e) { return null; }
        if (!Array.isArray(subs)) return null;
        var mine = subs.filter(function (x) { return x && x.endpoint === subscription.endpoint; })[0];
        if (!mine) return null;
        if (mine.tz === zone) { done(); return null; }
        mine.tz = zone;
        return ghFetch(cfg.token, "/gists/" + cfg.gistId, {
          method: "PATCH",
          body: JSON.stringify({ files: { "push-subs.json": { content: JSON.stringify(subs) } } })
        }).then(function (res) { if (res && res.ok) done(); });
      });
    }).catch(function () { /* asked again on the next visit */ });
  }
  secrets.whenReady(refreshPushZone);

