  // ── Cloud accounts ───────────────────────────────────────
  // Everyone who signs in gets their own private copy of the data. Rows are
  // isolated in the database itself by Row Level Security (RLS), so one
  // person's token can only ever read their own row — the browser is not
  // trusted to filter. The anon key below is meant to be public; RLS is what
  // guards the data, not secrecy of the key.
  //
  // Only the TRANSPORT is new. buildSyncDoc / mergeRemoteIntoLocal /
  // applySyncDoc are reused exactly as the gist path uses them, so conflict
  // handling lives in one place and behaves identically on both backends.

  var CLOUD_URL = "https://mxlbafuzdbnypexhgptw.supabase.co";
  // Publishable key. Meant to be public — it ships in the page on every
  // Supabase site. The row level security policies are what protect the
  // data, not secrecy of this string.
  var CLOUD_KEY = "sb_publishable_vG0EHaoQQAXvZ6i1cOJXlQ_OkIKML6A";
  // Only true once Google is actually enabled as a provider on the project.
  // Showing the button before that gives people a sign-in that always fails.
  var CLOUD_GOOGLE = false;
  var CLOUD_SESSION_KEY = "dia_todo_cloud_session_v1";

  function cloudConfigured() { return !!(CLOUD_URL && CLOUD_KEY); }

  function loadCloudSession() {
    if (!cloudConfigured()) return null;
    try {
      var s = JSON.parse(secrets.getItem(CLOUD_SESSION_KEY));
      return (s && s.access_token && s.uid) ? s : null;
    } catch (e) { return null; }
  }

  function saveCloudSession(s) {
    secrets.setItem(CLOUD_SESSION_KEY, JSON.stringify(s));
  }

  function clearCloudSession() {
    secrets.removeItem(CLOUD_SESSION_KEY);
    secrets.removeItem("dia_todo_feed_token");
    // The calendar choice belongs to the account, not to the device.
    try { localStorage.removeItem("dia_todo_feed_choice"); } catch (e) { /* nothing kept */ }
  }

  function cloudSignedIn() { return !!loadCloudSession(); }

  // The calendar feed address. Apple polls it with no headers we control,
  // so the key travels as a query parameter and the token identifies the
  // account — row level security never sees a login here, which is why the
  // database function behind it returns one person's calendar and nothing
  // else.
  var FEED_TOKEN_KEY = "dia_todo_feed_token";

  function rememberFeedToken(tok) {
    if (!tok || secrets.getItem(FEED_TOKEN_KEY) === tok) return;
    secrets.setItem(FEED_TOKEN_KEY, tok);
    refreshCloudAccount();
  }

  function feedToken() {
    return cloudSignedIn() ? secrets.getItem(FEED_TOKEN_KEY) : null;
  }

  // The feed puts the titles of dated tasks at an address anyone holding it
  // can read. So it is off until the person turns it on, and while it is off
  // every sync uploads an empty feed, which erases whatever was published.
  // The choice rides in the sync document with the time it was made, so the
  // latest decision wins on every device.
  var FEED_CHOICE_KEY = "dia_todo_feed_choice";

  function feedChoice() {
    try {
      var c = JSON.parse(localStorage.getItem(FEED_CHOICE_KEY));
      if (c && typeof c.on === "boolean") return { on: c.on, at: +c.at || 0 };
    } catch (e) { /* unreadable is the same as never chosen */ }
    return { on: false, at: 0 };
  }

  function feedOn() { return feedChoice().on; }

  function setFeedChoice(on) {
    localStorage.setItem(FEED_CHOICE_KEY, JSON.stringify({ on: !!on, at: Date.now() }));
  }

  function adoptFeedChoice(remoteDoc) {
    var r = remoteDoc && remoteDoc.feed;
    if (!r || typeof r.on !== "boolean" || !(+r.at > feedChoice().at)) return;
    localStorage.setItem(FEED_CHOICE_KEY, JSON.stringify({ on: r.on, at: +r.at }));
    refreshCloudAccount();
  }

  // Whether the database is actually answering that address with a real
  // calendar. The feed depends on a function being installed server side,
  // and a Subscribe button that leads nowhere is worse than no button:
  // the phone keeps retrying a subscription that will never parse.
  var feedChecked = null;   // null = not established yet, false = not a calendar

  function verifyFeed() {
    var path = feedPath();
    if (!path || feedChecked !== null) return;
    // Ask the way a calendar app asks. PostgREST decides what to send from
    // the Accept header, and a bare */* gets a JSON-quoted string back —
    // checking with the default Accept would condemn a feed that Apple
    // itself would read perfectly.
    fetch("https://" + path, {
      cache: "no-store",
      headers: { Accept: "text/calendar, */*;q=0.8" }
    }).then(function (res) {
      var ct = (res.headers.get("content-type") || "").toLowerCase();
      if (res.ok && ct.indexOf("text/calendar") === 0) feedChecked = true;
      else feedChecked = false;
      refreshCloudAccount();
    }).catch(function () {
      // Offline, or a blocked request. Nothing proven either way, so leave
      // it unknown and keep showing the button.
    });
  }

  function feedPath() {
    var tok = feedToken();
    if (!tok) return null;
    return CLOUD_URL.replace(/^https?:\/\//, "") +
      "/rest/v1/rpc/feed?t=" + encodeURIComponent(tok) +
      "&apikey=" + encodeURIComponent(CLOUD_KEY);
  }

  // Which backend owns the data right now. Cloud wins when signed in; the
  // gist stays available on its own for anyone who never makes an account.
  function syncActive() {
    if (vaultActive()) return "vault";
    if (cloudSignedIn()) return "cloud";
    if (getSyncCfg()) return "gist";
    return null;
  }

  function storeCloudTokens(j, extra) {
    var s = loadCloudSession() || {};
    if (j.access_token) s.access_token = j.access_token;
    if (j.refresh_token) s.refresh_token = j.refresh_token;
    if (j.expires_in) s.expires_at = Date.now() + (j.expires_in * 1000);
    if (j.user && j.user.id) s.uid = j.user.id;
    if (j.user && j.user.email) s.email = j.user.email;
    if (extra) {
      if (extra.uid) s.uid = extra.uid;
      if (extra.email) s.email = extra.email;
    }
    if (s.access_token && s.uid) saveCloudSession(s);
    return s;
  }

  function refreshCloudSession() {
    var s = loadCloudSession();
    if (!s || !s.refresh_token) return Promise.resolve(false);
    return fetch(CLOUD_URL + "/auth/v1/token?grant_type=refresh_token", {
      method: "POST",
      headers: { apikey: CLOUD_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: s.refresh_token })
    }).then(function (res) {
      // A rejected refresh token is terminal — the session is gone for good,
      // so drop it rather than retrying every 20 seconds forever.
      if (res.status === 400 || res.status === 401) { clearCloudSession(); return false; }
      if (!res.ok) return false;
      return res.json().then(function (j) { storeCloudTokens(j); return true; });
    }).catch(function () { return false; });
  }

  function cloudFetch(path, init, retried) {
    var s = loadCloudSession();
    var opts = { method: (init && init.method) || "GET" };
    var h = { apikey: CLOUD_KEY, "Content-Type": "application/json" };
    h.Authorization = "Bearer " + (s && s.access_token ? s.access_token : CLOUD_KEY);
    if (init && init.prefer) h.Prefer = init.prefer;
    opts.headers = h;
    if (init && init.body) opts.body = init.body;
    if (init && init.keepalive) opts.keepalive = true;
    if (opts.method === "GET") opts.cache = "no-store";
    return fetch(CLOUD_URL + path, opts).then(function (res) {
      if (res.status === 401 && !retried && s && s.refresh_token) {
        return refreshCloudSession().then(function (ok) {
          return ok ? cloudFetch(path, init, true) : res;
        });
      }
      return res;
    });
  }

  // ── Signing in ───────────────────────────────────────────
  // The app is a static page, so it uses the implicit flow: the provider sends
  // the tokens back in the URL fragment, which never reaches a server.

  function cloudRedirectTarget() {
    return location.origin + location.pathname;
  }

  function cloudSignInGoogle() {
    location.href = CLOUD_URL + "/auth/v1/authorize?provider=google&redirect_to=" +
      encodeURIComponent(cloudRedirectTarget());
  }

  function cloudSendMagicLink(email) {
    // redirect_to is a QUERY parameter on the REST endpoint. The nested
    // `options: { email_redirect_to }` shape belongs to the supabase-js
    // client, and this endpoint silently ignores it — the link then falls
    // back to the project's Site URL, which is wrong on localhost and is
    // only accidentally right in production.
    var url = CLOUD_URL + "/auth/v1/otp?redirect_to=" +
      encodeURIComponent(cloudRedirectTarget());
    return fetch(url, {
      method: "POST",
      headers: { apikey: CLOUD_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ email: email, create_user: true })
    }).then(function (res) {
      if (res.ok) return null;
      return res.json().then(function (j) {
        var code = j && j.error_code;
        // The built-in mail sender allows only a couple of messages an hour.
        // Said plainly this is a wait; said as "email rate limit exceeded" it
        // reads as a fault and people retry, which makes it worse.
        if (code === "over_email_send_rate_limit" || res.status === 429) {
          throw new Error("Too many sign-in emails in the last hour. Wait about an hour and try again.");
        }
        if (code === "email_address_invalid") {
          throw new Error("That address was rejected. Check the spelling.");
        }
        throw new Error((j && (j.msg || j.error_description || j.message)) || ("HTTP " + res.status));
      }, function () { throw new Error("HTTP " + res.status); });
    });
  }

  // Password accounts send no email at all, which sidesteps the built-in
  // mail sender entirely — it allows about two messages an hour and is not
  // meant for real use.
  function cloudAuthError(j, status) {
    var code = j && (j.error_code || j.code);
    var msg = j && (j.msg || j.message || j.error_description);
    if (code === "invalid_credentials" || status === 400 && /invalid login/i.test(msg || "")) {
      return "Wrong email or password. If you have not made an account yet, tap Create an account.";
    }
    if (code === "user_already_exists" || code === "email_exists") {
      return "That email already has an account — tap Sign in instead.";
    }
    if (code === "weak_password") return "Password needs to be at least 6 characters.";
    if (code === "email_address_invalid") return "That address was rejected. Check the spelling.";
    if (code === "signup_disabled") return "New accounts are switched off for this app.";
    if (code === "over_email_send_rate_limit" || status === 429) {
      return "Too many attempts in the last hour. Wait a while and try again.";
    }
    return msg || ("Something went wrong (HTTP " + status + ").");
  }

  function cloudCredentialPost(path, email, password) {
    return fetch(CLOUD_URL + path, {
      method: "POST",
      headers: { apikey: CLOUD_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ email: email, password: password })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (j) {
        if (!res.ok) throw new Error(cloudAuthError(j, res.status));
        return j;
      });
    });
  }

  function cloudSignUp(email, password) {
    return cloudCredentialPost("/auth/v1/signup", email, password).then(function (j) {
      // With "Confirm email" still on, signup returns the user but no
      // session, and a confirmation mail is queued instead.
      if (!j.access_token) return "confirm";
      storeCloudTokens(j);
      return "in";
    });
  }

  function cloudSignInPassword(email, password) {
    return cloudCredentialPost("/auth/v1/token?grant_type=password", email, password)
      .then(function (j) {
        storeCloudTokens(j);
        return "in";
      });
  }

  // Password recovery. GoTrue answers 200 whether or not the address has an
  // account, which is deliberate — it stops the form being used to find out
  // who has signed up — so the wording back to the person has to be the same
  // either way.
  function cloudRequestReset(email) {
    return fetch(CLOUD_URL + "/auth/v1/recover?redirect_to=" +
      encodeURIComponent(cloudRedirectTarget()), {
      method: "POST",
      headers: { apikey: CLOUD_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ email: email })
    }).then(function (res) {
      if (res.ok) return true;
      return res.json().catch(function () { return {}; }).then(function (j) {
        throw new Error(cloudAuthError(j, res.status));
      });
    });
  }

  // The recovery link signs the person in with a short-lived token. That
  // token is the only authority for changing the password, so this has to
  // happen while it is still in hand.
  function cloudSetPassword(password) {
    var s = loadCloudSession();
    if (!s || !s.access_token) {
      return Promise.reject(new Error("That reset link has expired. Ask for a new one."));
    }
    return fetch(CLOUD_URL + "/auth/v1/user", {
      method: "PUT",
      headers: {
        apikey: CLOUD_KEY, "Content-Type": "application/json",
        Authorization: "Bearer " + s.access_token
      },
      body: JSON.stringify({ password: password })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (j) {
        if (!res.ok) throw new Error(cloudAuthError(j, res.status));
        return true;
      });
    });
  }

  function cloudSignOut() {
    var s = loadCloudSession();
    clearCloudSession();
    syncState.lastRemote = null;
    syncState.lastApplied = 0;
    if (s && s.access_token) {
      fetch(CLOUD_URL + "/auth/v1/logout", {
        method: "POST",
        headers: { apikey: CLOUD_KEY, Authorization: "Bearer " + s.access_token }
      }).catch(function () { /* the local session is already gone */ });
    }
  }

  // Erases the account on the server: the sign-in, the synced lists and the
  // calendar feed go with it. The database does the deleting, as the person
  // who is signed in and nobody else. Nothing local is touched until the
  // server has said yes, so a failure leaves everything as it was.
  function cloudDeleteAccount() {
    if (!cloudSignedIn()) return Promise.reject(new Error("You are not signed in on this device."));
    return cloudFetch("/rest/v1/rpc/delete_account", { method: "POST", body: "{}" }).then(function (res) {
      if (res.status === 404) throw new Error("Deleting accounts is not switched on for this app yet. Nothing was deleted.");
      if (res.status === 401) throw new Error("This device's sign-in has expired. Sign in again, then delete. Nothing was deleted.");
      if (!res.ok) throw new Error("The account could not be deleted (error " + res.status + "). Nothing was deleted.");
      clearTimeout(syncState.pushTimer);
      clearCloudSession();
      syncState.lastRemote = null;
      syncState.lastApplied = 0;
      syncState.dirty = false;
      return true;
    }, function () {
      throw new Error("No connection. Nothing was deleted. Try again when you are online.");
    });
  }

  // Tokens come back in the fragment. Capture them, learn who it is, then
  // strip the fragment so a refresh or a shared URL carries no credentials.
  function captureCloudRedirect() {
    if (!cloudConfigured()) return Promise.resolve(false);
    var frag = location.hash || "";
    if (frag.indexOf("access_token=") < 0 && frag.indexOf("error=") < 0) return Promise.resolve(false);
    var q = new URLSearchParams(frag.replace(/^#/, ""));
    var recovery = q.get("type") === "recovery";
    history.replaceState(null, "", location.pathname + location.search);
    if (q.get("error")) {
      // An expired or already-used reset link lands here. The message is
      // useless behind a closed modal, so open it.
      cloudAuthMessage(q.get("error_description") || q.get("error"));
      showSyncModal("devices");
      return Promise.resolve(false);
    }
    var tokens = {
      access_token: q.get("access_token"),
      refresh_token: q.get("refresh_token"),
      expires_in: parseInt(q.get("expires_in"), 10) || 3600
    };
    if (!tokens.access_token) return Promise.resolve(false);
    // The fragment carries no identity, so ask who this token belongs to.
    return fetch(CLOUD_URL + "/auth/v1/user", {
      headers: { apikey: CLOUD_KEY, Authorization: "Bearer " + tokens.access_token }
    }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    }).then(function (u) {
      storeCloudTokens(tokens, { uid: u.id, email: u.email });
      if (recovery) cloudResetMode = true;
      return true;
    }).catch(function () {
      cloudAuthMessage("Signed in, but the account couldn't be read. Try again.");
      return false;
    });
  }

  function cloudAuthMessage(text) {
    var el = document.getElementById("cloud-auth-msg");
    if (el) el.textContent = text || "";
  }

  // ── Cloud transport ──────────────────────────────────────

  function cloudPull() {
    if (!cloudSignedIn()) return;
    if (syncState.dirty) { cloudPush(); return; }
    if (document.querySelector(".task-edit, .due-edit-row")) return;
    cloudFetch("/rest/v1/documents?select=doc,updated_at,feed_token").then(function (res) {
      if (res.status === 401) {
        syncState.lastError = "session expired — sign in again";
        setSyncDot("bad");
        return null;
      }
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    }).then(function (rows) {
      if (!rows) return;
      // Grab the feed token before any of the early returns below — the
      // calendar button needs it even on a tick that changes nothing.
      if (rows.length && rows[0].feed_token) rememberFeedToken(rows[0].feed_token);
      // No row yet: this account is brand new, so what is on this device
      // becomes its starting point.
      if (!rows.length || !rows[0].doc || !rows[0].doc.lists) { scheduleSyncPush(); return; }
      var doc = rows[0].doc;
      adoptFeedChoice(doc);
      var json = JSON.stringify(doc);
      if (json === syncState.lastRemote) return;
      var weHaveMore = mergeRemoteIntoLocal(doc);
      syncState.lastRemote = json;
      syncState.lastApplied = doc.updatedAt || Date.now();
      syncState.lastError = null;
      if (weHaveMore) scheduleSyncPush();
      else setSyncDot("ok");
    }).catch(function () {
      setSyncDot("bad");   // offline or transient — the next tick retries
    });
  }

  function cloudPush() {
    var s = loadCloudSession();
    if (!s) return;
    cloudFetch("/rest/v1/documents?select=doc,updated_at,feed_token").then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    }).then(function (rows) {
      if (rows && rows.length && rows[0].feed_token) rememberFeedToken(rows[0].feed_token);
      var remoteDoc = (rows && rows.length) ? rows[0].doc : null;
      adoptFeedChoice(remoteDoc);
      // Merge before overwriting, exactly as the gist path does — another
      // device may have pushed since this one last looked.
      if (remoteDoc && remoteDoc.lists && (remoteDoc.updatedAt || 0) > syncState.lastApplied) {
        var mergedLists = {};
        var seen = {};
        taskLists().forEach(function (l) { seen[l.id] = true; });
        Object.keys(remoteDoc.lists || {}).forEach(function (k) { seen[k] = true; });
        Object.keys(seen).forEach(function (id) {
          mergedLists[id] = mergeTaskLists(loadTasks(keyForListId(id)),
                                           normalizeTasks(remoteDoc.lists[id] || []));
        });
        applySyncDoc({
          lists: mergedLists,
          customLists: mergeTaskLists(loadCustomLists(), normalizeLists(remoteDoc.customLists || []))
        });
      }
      var doc = buildSyncDoc();
      var json = JSON.stringify(doc);
      return cloudFetch("/rest/v1/documents", {
        method: "POST",
        prefer: "resolution=merge-duplicates,return=minimal",
        body: JSON.stringify({
          user_id: s.uid,
          doc: doc,
          // The finished calendar rides along only when the person turned
          // calendar alerts on. Otherwise null, which empties the feed.
          ics: feedOn() ? buildRemindersICS() : null,
          updated_at: new Date().toISOString()
        })
      }).then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        syncState.dirty = false;
        syncState.lastError = null;
        syncState.lastApplied = doc.updatedAt;
        syncState.lastRemote = json;
        setSyncDot("ok");
        gistMirror();   // keep the widget and the calendar feed alive
      });
    }).catch(function (err) {
      syncState.lastError = (err && err.message) || "upload failed";
      setSyncDot("bad");
    });
  }

  function cloudFlush() {
    var s = loadCloudSession();
    if (!s || !syncState.dirty) return;
    clearTimeout(syncState.pushTimer);
    var doc = buildSyncDoc();
    try {
      cloudFetch("/rest/v1/documents", {
        method: "POST",
        keepalive: true,
        prefer: "resolution=merge-duplicates,return=minimal",
        body: JSON.stringify({
          user_id: s.uid,
          doc: doc,
          // The finished calendar rides along only when the person turned
          // calendar alerts on. Otherwise null, which empties the feed.
          ics: feedOn() ? buildRemindersICS() : null,
          updated_at: new Date().toISOString()
        })
      });
      syncState.dirty = false;
    } catch (e) { /* the next launch retries */ }
  }

  // When an account owns the data, the gist becomes a one-way publish target
  // so the Scriptable widget and the Apple Calendar feed keep reading it.
  // It deliberately touches no syncState — the account is the source of truth.
  function gistMirror() {
    var cfg = getSyncCfg();
    if (!cfg) return;
    var files = {};
    files[GIST_FILE] = { content: JSON.stringify(buildSyncDoc()) };
    files["reminders.ics"] = { content: buildRemindersICS() };
    ghFetch(cfg.token, "/gists/" + cfg.gistId, {
      method: "PATCH",
      body: JSON.stringify({ files: files })
    }).catch(function () { /* the mirror is best-effort */ });
  }

