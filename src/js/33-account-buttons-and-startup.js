  // ── Sync now: it is plain that it was pressed ───────────
  // The button turns into "Syncing…" with a turning arrow and cannot be
  // pressed twice, then says "Synced" or "Did not sync" for a moment, and
  // the line under it tells when. It stays at least a moment, so a quick
  // sync is still seen to happen.
  function syncPress(btn, run) {
    if (!btn || btn.classList.contains("sync-busy")) return;
    var label = btn.getAttribute("data-idle") || btn.textContent;
    btn.setAttribute("data-idle", label);
    clearTimeout(btn._syncT);
    btn.classList.remove("sync-ok", "sync-bad");
    btn.classList.add("sync-busy");
    btn.disabled = true;
    btn.setAttribute("aria-busy", "true");
    btn.innerHTML = '<span class="sync-turn" aria-hidden="true">&#x21BB;</span> Syncing&hellip;';
    syncState.lastError = null;
    ["vault-status-line", "cloud-status-line", "sync-status-line"].forEach(function (id) { var n = document.getElementById(id); if (n) n.textContent = "Syncing your lists\u2026"; });
    var started = Date.now(), work;
    try { work = Promise.resolve(run()); } catch (e) { work = Promise.reject(e); }
    work.catch(function (e) { syncState.lastError = (e && e.message) || "could not sync"; }).then(function () {
      setTimeout(function () {
        var bad = !navigator.onLine || !!syncState.lastError;
        btn.classList.remove("sync-busy");
        btn.removeAttribute("aria-busy");
        btn.classList.add(bad ? "sync-bad" : "sync-ok");
        btn.textContent = bad ? (navigator.onLine ? "Did not sync. Try again" : "No connection. Try again") : "\u2713 Synced";
        btn.disabled = false;
        try { setCloudStatusLine(); } catch (e) {}
        btn._syncT = setTimeout(function () { btn.classList.remove("sync-ok", "sync-bad"); btn.textContent = label; }, 2500);
      }, Math.max(0, 700 - (Date.now() - started)));
    });
  }

  // ── No Outlook connection ────────────────────────────────
  // Do. on the web follows the iPhone: calendars are connected on the phone
  // (Apple Calendar, which already holds any Outlook account added in
  // iPhone Settings) and reach the web only as meetings the phone shares.
  // These stay as no-ops so the older call sites need no special case.
  function msConnected() { return false; }
  function syncTaskToOutlook() {}
  function refreshMsSection() {}
  // A sign-in kept from the old Outlook connection is of no use now.
  secrets.whenReady(function () {
    if (secrets.getItem("dia_todo_ms_v1")) secrets.removeItem("dia_todo_ms_v1");
  });

  // configs saved before the subscribe feature lack the owner login — backfill it
  secrets.whenReady(function ensureOwner() {
    var cfg = getSyncCfg();
    if (!cfg || cfg.owner) return;
    ghFetch(cfg.token, "/gists/" + cfg.gistId).then(function (r) { return r.json(); }).then(function (gist) {
      if (gist.owner && gist.owner.login) {
        cfg.owner = gist.owner.login;
        secrets.setItem(SYNC_CFG_KEY, JSON.stringify(cfg));
      }
    }).catch(function () { /* retry next visit */ });
  });

  (function wireCloudButtons() {
    var g = document.getElementById("cloud-google-btn");
    var mailBtn = document.getElementById("cloud-email-btn");
    var mailIn = document.getElementById("cloud-email-input");
    var out = document.getElementById("cloud-signout-btn");
    var now = document.getElementById("cloud-sync-now");
    if (g) g.addEventListener("click", function () {
      cloudAuthMessage("Opening Google…");
      cloudSignInGoogle();
    });
    function sendLink() {
      var email = (mailIn.value || "").trim();
      if (!email || email.indexOf("@") < 1) {
        cloudAuthMessage("Type the email address you want the link sent to.");
        mailIn.focus();
        return;
      }
      mailBtn.disabled = true;
      cloudAuthMessage("Sending…");
      cloudSendMagicLink(email).then(function () {
        mailBtn.disabled = false;
        cloudAuthMessage("Link sent to " + email + ". Open it on this device and you are in — check spam if it hasn't arrived in a minute.");
      }).catch(function (err) {
        mailBtn.disabled = false;
        cloudAuthMessage("Couldn't send it: " + ((err && err.message) || "unknown error"));
      });
    }
    var passIn = document.getElementById("cloud-pass-input");
    var inBtn = document.getElementById("cloud-signin-btn");
    var upBtn = document.getElementById("cloud-signup-btn");

    function credentials() {
      var email = (mailIn.value || "").trim();
      var pass = passIn.value || "";
      if (!email || email.indexOf("@") < 1) {
        cloudAuthMessage("Type your email address.");
        mailIn.focus();
        return null;
      }
      if (pass.length < 6) {
        cloudAuthMessage("Your password needs at least 6 characters.");
        passIn.focus();
        return null;
      }
      return { email: email, pass: pass };
    }

    function runAuth(fn, busyText) {
      var c = credentials();
      if (!c) return;
      inBtn.disabled = upBtn.disabled = true;
      cloudAuthMessage(busyText);
      fn(c.email, c.pass).then(function (result) {
        inBtn.disabled = upBtn.disabled = false;
        if (result === "confirm") {
          cloudAuthMessage("Account created, but it needs confirming by email before you can sign in — check your inbox.");
          return;
        }
        passIn.value = "";
        cloudAuthMessage("");
        refreshCloudAccount();
        setSyncDot("busy");
        startSyncLoop();
        syncPullNow();
        flashStatus("Signed in — syncing your lists…");
      }).catch(function (err) {
        inBtn.disabled = upBtn.disabled = false;
        cloudAuthMessage((err && err.message) || "Sign-in failed.");
      });
    }

    if (inBtn) inBtn.addEventListener("click", function () {
      runAuth(cloudSignInPassword, "Signing in…");
    });
    if (upBtn) upBtn.addEventListener("click", function () {
      runAuth(cloudSignUp, "Creating your account…");
    });
    if (passIn) passIn.addEventListener("keydown", function (e) {
      if (e.key !== "Enter") return;
      e.preventDefault();
      // Try signing in first; if there is no such account yet, make one.
      // Guessing wrong either way costs the person a second attempt, and
      // most people arriving here have no account at all.
      runAuth(function (email, pass) {
        return cloudSignInPassword(email, pass).catch(function () {
          return cloudSignUp(email, pass);
        });
      }, "Signing in…");
    });

    var forgotBtn = document.getElementById("cloud-forgot-btn");
    if (forgotBtn) forgotBtn.addEventListener("click", function () {
      var email = (mailIn.value || "").trim();
      if (!email || email.indexOf("@") < 1) {
        cloudAuthMessage("Type your email address first, then tap this again.");
        mailIn.focus();
        return;
      }
      forgotBtn.disabled = true;
      cloudAuthMessage("Sending a reset link…");
      cloudRequestReset(email).then(function () {
        forgotBtn.disabled = false;
        cloudAuthMessage("If " + email + " has an account, a reset link is on its way. " +
          "It lasts an hour, and it has to be opened on a device you want to sign in on.");
      }).catch(function (err) {
        forgotBtn.disabled = false;
        cloudAuthMessage((err && err.message) || "Couldn't send it.");
      });
    });

    var newPass = document.getElementById("cloud-newpass-input");
    var newPassBtn = document.getElementById("cloud-newpass-btn");
    function resetMsg(t) {
      var n = document.getElementById("cloud-reset-msg");
      if (n) n.textContent = t;
    }
    function saveNewPassword() {
      var pass = newPass.value || "";
      if (pass.length < 8) {
        resetMsg("Make it at least 8 characters — this is the one protecting your list.");
        newPass.focus();
        return;
      }
      newPassBtn.disabled = true;
      resetMsg("Saving…");
      cloudSetPassword(pass).then(function () {
        newPass.value = "";
        newPassBtn.disabled = false;
        cloudResetMode = false;
        refreshCloudAccount();
        setSyncDot("busy");
        startSyncLoop();
        syncPullNow();
        flashStatus("Password changed — you are signed in.");
      }).catch(function (err) {
        newPassBtn.disabled = false;
        resetMsg((err && err.message) || "Couldn't save it.");
      });
    }
    if (newPassBtn) newPassBtn.addEventListener("click", saveNewPassword);
    if (newPass) newPass.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); saveNewPassword(); }
    });

    if (mailBtn) mailBtn.addEventListener("click", sendLink);
    if (mailIn) mailIn.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); passIn.focus(); }
    });
    if (now) now.addEventListener("click", function () {
      syncState.lastRemote = null;   // force a re-read even if nothing changed
      syncPress(now, function () { cloudPull(); return new Promise(function (r) { setTimeout(r, 1200); }); });
    });
    if (out) out.addEventListener("click", function () {
      cloudSignOut();
      refreshCloudAccount();
      // The gist route may still be configured, in which case it takes over.
      setSyncDot("busy");
      if (syncActive()) syncPullNow();
      flashStatus("Signed out. Your tasks are still here on this device.");
    });

    // Calendar alerts, on or off. Either way the next sync carries it out:
    // on uploads the calendar, off uploads an empty one in its place.
    function chooseFeed(on) {
      setFeedChoice(on);
      feedChecked = null;
      refreshCloudAccount();
      scheduleSyncPush();
      flashStatus(on ? "Calendar alerts are on." : "Calendar alerts are off. The published copy is being erased.");
    }
    var calOn = document.getElementById("cloud-cal-on-btn");
    var calOff = document.getElementById("cloud-cal-off-btn");
    if (calOn) calOn.addEventListener("click", function () { chooseFeed(true); });
    if (calOff) calOff.addEventListener("click", function () { chooseFeed(false); });

    // Deleting the account takes two taps on purpose: the first only arms
    // the button, and it disarms itself if the second does not follow.
    var del = document.getElementById("cloud-delete-btn");
    var delMsg = document.getElementById("cloud-delete-msg");
    var armedAt = 0, armTimer = null;
    function disarmDelete() {
      armedAt = 0;
      clearTimeout(armTimer);
      del.disabled = false;
      del.classList.remove("armed");
      del.textContent = "Delete my account for good";
    }
    if (del) del.addEventListener("click", function () {
      if (!armedAt) {
        armedAt = Date.now();
        delMsg.textContent = "";
        del.classList.add("armed");
        del.textContent = "Tap again to delete for good";
        armTimer = setTimeout(disarmDelete, 8000);
        return;
      }
      clearTimeout(armTimer);
      del.disabled = true;
      del.textContent = "Deleting…";
      cloudDeleteAccount().then(function () {
        disarmDelete();
        var box = document.getElementById("cloud-delete");
        if (box) box.open = false;
        refreshCloudAccount();
        setSyncDot("busy");
        if (syncActive()) syncPullNow();
        say("vault-off-msg", "Your account and everything synced to it have been deleted. The lists on this device are still here.");
        flashStatus("Account deleted. Your lists are still here on this device.");
      }).catch(function (err) {
        disarmDelete();
        delMsg.textContent = (err && err.message) || "The account could not be deleted. Nothing was deleted.";
      });
    });

    // The Advanced section is hidden unless this device asked for it.
    (function () {
      var KEY = "dia_todo_advanced", root = document.documentElement;
      try { if (localStorage.getItem(KEY) === "1") root.classList.add("show-advanced"); } catch (e) {}
      var title = document.querySelector("#sync-modal h2"), taps = [];
      if (title) title.addEventListener("click", function () {
        var now = Date.now();
        taps = taps.filter(function (t) { return now - t < 2500; });
        taps.push(now);
        if (taps.length < 5) return;
        taps = [];
        var on = !root.classList.contains("show-advanced");
        root.classList.toggle("show-advanced", on);
        try { if (on) localStorage.setItem(KEY, "1"); else localStorage.removeItem(KEY); } catch (e) {}
      });
    })();

    // ── Private sync ──
    function el(id) { return document.getElementById(id); }
    function say(id, text) { var n = el(id); if (n) n.textContent = text || ""; }
    function busy(btn, label) { btn.disabled = true; btn.dataset.label = btn.textContent; btn.textContent = label; }
    function idle(btn) { btn.disabled = false; if (btn.dataset.label) btn.textContent = btn.dataset.label; }

    el("vault-start-btn").addEventListener("click", function () {
      say("vault-off-msg", "");
      vaultStart();
      flashStatus("Sync is on. Your lists are scrambled before they leave this device.");
    });

    function join() {
      var btn = el("vault-join-btn"), box = el("vault-code-input");
      say("vault-off-msg", "");
      busy(btn, "Checking the code…");
      pairAccept(box.value, function () {
        btn.textContent = "Waiting for approval…";
        say("vault-off-msg", "Now approve this device on your other device, where the code is.");
      }, function (message) {
        btn.textContent = "Approved";
        say("vault-off-msg", message || "Approved. Now type the 4-digit number your other device is showing.");
        el("vault-number").style.display = "";
        el("vault-number-input").value = "";
        el("vault-number-input").focus();
        return new Promise(function (resolve) { numberWaiter = resolve; });
      }).then(function () {
        idle(btn);
        el("vault-number").style.display = "none";
        box.value = "";
        flashStatus("This device is linked. Your lists are syncing.");
      }).catch(function (err) {
        idle(btn);
        numberWaiter = null;
        el("vault-number").style.display = "none";
        say("vault-off-msg", (err && err.message) || "That code did not work.");
      });
    }
    var numberWaiter = null;
    function giveNumber() {
      if (!numberWaiter) return;
      var done = numberWaiter;
      numberWaiter = null;
      say("vault-off-msg", "Checking the number…");
      done(el("vault-number-input").value);
    }
    el("vault-number-btn").addEventListener("click", giveNumber);
    el("vault-number-input").addEventListener("keydown", function (e) { if (e.key === "Enter") giveNumber(); });
    el("vault-join-btn").addEventListener("click", join);
    el("vault-code-input").addEventListener("keydown", function (e) { if (e.key === "Enter") join(); });

    el("vault-sync-now").addEventListener("click", function () {
      syncState.lastRemote = null;   // force a re-read even if nothing changed
      syncState.vaultAt = null;
      syncPress(el("vault-sync-now"), vaultPull);
    });

    function codeAway(message) {
      el("vault-code-out").style.display = "none";
      el("vault-ask").style.display = "none";
      el("vault-number-out").style.display = "none";
      el("vault-code-text").textContent = "";
      say("vault-number-text", "");
      say("vault-on-msg", message || "");
    }
    el("vault-pair-btn").addEventListener("click", function () {
      var btn = el("vault-pair-btn");
      codeAway("");
      busy(btn, "Making a code…");
      pairOffer(function () {
        el("vault-wait").style.display = "none";
        el("vault-ask").style.display = "";
      }, codeAway).then(function (code) {
        idle(btn);
        el("vault-code-text").textContent = showPairCode(code);
        el("vault-wait").style.display = "";
        el("vault-code-out").style.display = "";
      }).catch(function (err) {
        idle(btn);
        codeAway((err && err.message) || "The code could not be made.");
      });
    });
    function answer(approve) {
      pairAnswer(approve).then(function (number) {
        if (!approve) { codeAway("Refused. Nothing was shared, and the code no longer works."); return; }
        el("vault-ask").style.display = "none";
        say("vault-number-text", number);
        el("vault-number-out").style.display = "";
      }).catch(function (err) {
        codeAway("The answer could not be sent: " + ((err && err.message) || "no connection") + ". Make a new code.");
      });
    }
    el("vault-approve-btn").addEventListener("click", function () { answer(true); });
    el("vault-refuse-btn").addEventListener("click", function () { answer(false); });

    el("vault-stop-btn").addEventListener("click", function () {
      forgetVault();
      refreshCloudAccount();
      setSyncDot("busy");
      if (syncActive()) syncPullNow();
      flashStatus("Sync is off on this device. Your lists are still here.");
    });

    // Erasing takes two taps, like deleting an account did.
    var erase = el("vault-erase-btn"), eraseArmed = 0, eraseTimer = null;
    function disarmErase() {
      eraseArmed = 0;
      clearTimeout(eraseTimer);
      erase.disabled = false;
      erase.classList.remove("armed");
      erase.textContent = "Erase the synced copy for good";
    }
    erase.addEventListener("click", function () {
      if (!eraseArmed) {
        eraseArmed = Date.now();
        say("vault-erase-msg", "");
        erase.classList.add("armed");
        erase.textContent = "Tap again to erase for good";
        eraseTimer = setTimeout(disarmErase, 8000);
        return;
      }
      clearTimeout(eraseTimer);
      erase.disabled = true;
      erase.textContent = "Erasing…";
      vaultErase().then(function () {
        disarmErase();
        el("vault-erase").open = false;
        refreshCloudAccount();
        setSyncDot("busy");
        if (syncActive()) syncPullNow();
        say("vault-off-msg", "The synced copy has been erased. The lists on this device are still here.");
        flashStatus("Synced copy erased. Your lists are still here on this device.");
      }).catch(function (err) {
        disarmErase();
        say("vault-erase-msg", (err && err.message) || "The copy could not be erased. Nothing was erased.");
      });
    });

    el("legacy-switch-btn").addEventListener("click", function () {
      var btn = el("legacy-switch-btn");
      say("legacy-switch-msg", "");
      busy(btn, "Switching…");
      legacySwitch().then(function (leftover) {
        idle(btn);
        refreshCloudAccount();
        say("vault-on-msg", leftover
          ? "Private sync is on. Your old email account is still on the server: " + leftover
          : "Private sync is on. Your email address and the old readable copy have been erased from the server.");
        flashStatus("Private sync is on.");
      }).catch(function (err) {
        idle(btn);
        say("legacy-switch-msg", (err && err.message) || "The switch did not finish. Nothing was changed.");
      });
    });

    el("legacy-remove-btn").addEventListener("click", function () {
      var btn = el("legacy-remove-btn");
      busy(btn, "Removing…");
      cloudDeleteAccount().then(function () {
        idle(btn);
        refreshCloudAccount();
        say("vault-on-msg", "Your email address and the old readable copy have been erased from the server.");
      }).catch(function (err) {
        idle(btn);
        say("vault-on-msg", (err && err.message) || "The old account could not be removed.");
      });
    });
  })();

  // Boot the right backend. A sign-in redirect has to be consumed first,
  // otherwise the loop starts before the session exists and the first pull
  // is wasted.
  if (!navigator.onLine) setNetBanner(true);

  // The app used to count opens with a random id per device. It sends
  // nothing of the kind any more; this only forgets the id it once made.
  try {
    localStorage.removeItem("dia_todo_device_id");
    localStorage.removeItem("dia_todo_pinged_at");
  } catch (e) { /* storage blocked, so nothing was kept either */ }

  // Whether this device is signed in is a question for the Keychain on a
  // phone, and the Keychain has to be asked. Nothing that depends on the
  // answer starts before it has given one.
  secrets.whenReady(function () {
    captureCloudRedirect().then(function (justSignedIn) {
      refreshCloudAccount();
      refreshSyncModal();
      refreshMsSection();
      if (cloudResetMode) {
        showSyncModal("devices");
        var np = document.getElementById("cloud-newpass-input");
        if (np) np.focus();
      }
      if (!syncActive()) return;
      setSyncDot("busy");
      startSyncLoop();
      if (justSignedIn) flashStatus("Signed in — syncing your lists…");
      syncPullNow();
    });
  });

