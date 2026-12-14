  // ── The recovery key (1.3) ───────────────────────────────
  // A synced copy is an id the server files it under and a key the server
  // never sees. Somebody whose only device is gone has neither, and nobody
  // else has the key, so the copy stays locked. The recovery key is both of
  // them written out, for the person to keep: 48 bytes and two check bytes,
  // as 80 characters from the pairing alphabet (no look-alikes), shown in
  // groups of four. It is made here and shown here; it is never sent.
  //
  // The check bytes are there for typing mistakes, not for secrecy: a key
  // with a wrong character is refused instead of quietly opening nothing.
  // They are worked out over a label as well as the bytes, so a later
  // format cannot be mistaken for this one.
  var RECOVERY_LABEL = "do-recovery-v1";
  var RECOVERY_LINK = "doproductivity://recover#";

  function crc16(bytes) {
    var crc = 0xffff;
    for (var i = 0; i < bytes.length; i++) {
      crc ^= bytes[i] << 8;
      for (var b = 0; b < 8; b++) crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
    return crc;
  }
  function recoveryCheck(body) {
    var all = [], i;
    for (i = 0; i < RECOVERY_LABEL.length; i++) all.push(RECOVERY_LABEL.charCodeAt(i));
    for (i = 0; i < body.length; i++) all.push(body[i]);
    return crc16(all);
  }

  // { id, k } as the 80 characters, or "" if this is not a whole synced copy
  function recoveryKeyOf(v) {
    var hex = String((v && v.id) || "").replace(/-/g, "").toLowerCase(), key;
    if (!/^[0-9a-f]{32}$/.test(hex)) return "";
    try { key = fromB64(v.k); } catch (e) { return ""; }
    if (key.length !== 32) return "";
    var body = [], i;
    for (i = 0; i < 32; i += 2) body.push(parseInt(hex.substr(i, 2), 16));
    for (i = 0; i < 32; i++) body.push(key[i]);
    var c = recoveryCheck(body);
    body.push(c >>> 8, c & 255);
    var out = "", acc = 0, bits = 0;
    for (i = 0; i < body.length; i++) {
      acc = (acc << 8) | body[i]; bits += 8;
      while (bits >= 5) { out += PAIR_ALPHABET.charAt((acc >>> (bits - 5)) & 31); bits -= 5; acc &= (1 << bits) - 1; }
    }
    return out;
  }
  function showRecoveryKey(key) { return (String(key).match(/.{1,4}/g) || []).join(" "); }

  // What somebody typed, pasted or scanned, back into { id, k }. Spaces,
  // dashes, line breaks, lower case and the link in front are all fine.
  // Answers { vault } or { error: "short" | "long" | "wrong" }.
  function readRecoveryKey(text) {
    var raw = String(text || ""), at = raw.indexOf(RECOVERY_LINK);
    if (at >= 0) raw = raw.slice(at + RECOVERY_LINK.length);
    var up = raw.toUpperCase(), clean = "", i;
    for (i = 0; i < up.length; i++) if (PAIR_ALPHABET.indexOf(up.charAt(i)) >= 0) clean += up.charAt(i);
    if (clean.length < 80) return { error: "short" };
    if (clean.length > 80) return { error: "long" };
    var body = [], acc = 0, bits = 0;
    for (i = 0; i < 80; i++) {
      acc = (acc << 5) | PAIR_ALPHABET.indexOf(clean.charAt(i)); bits += 5;
      if (bits >= 8) { body.push((acc >>> (bits - 8)) & 255); bits -= 8; acc &= (1 << bits) - 1; }
    }
    var c = (body[48] << 8) | body[49];
    if (body.length !== 50 || recoveryCheck(body.slice(0, 48)) !== c) return { error: "wrong" };
    var hex = toHex(new Uint8Array(body.slice(0, 16)));
    return { vault: {
      id: hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) + "-" + hex.slice(16, 20) + "-" + hex.slice(20),
      k: toB64(new Uint8Array(body.slice(16, 48)))
    } };
  }

  // ── The recovery key's page (1.3) ────────────────────────
  // One sheet to print or keep as a PDF: the QR code first, because that is
  // how most people will use it, then the key itself for typing or for a
  // password manager, then what it is and how to treat it. Black on white,
  // no colours to lose on a printer. Answers the page as HTML text.
  var RECOVERY_CSS =
    "#print-key{font-family:-apple-system,'Helvetica Neue',Helvetica,Arial,sans-serif;color:#2b2620;font-size:11.5pt;line-height:1.45;background:#fff}" +
    "#print-key .rk{max-width:500pt;margin:0 auto}" +
    "#print-key .rk-mark{font-family:Georgia,'Times New Roman',serif;font-size:20pt;font-weight:700;letter-spacing:-.5px}" +
    "#print-key .rk-dot{color:#c8553d}" +
    "#print-key h1{font-family:Georgia,'Times New Roman',serif;font-size:24pt;font-weight:700;margin:12pt 0 2pt;line-height:1.2}" +
    "#print-key .rk-sub{font-size:9.5pt;color:#6b6259;margin-bottom:14pt;padding-bottom:10pt;border-bottom:1px solid #d9d2c2}" +
    "#print-key .rk-top{display:flex;gap:22pt;align-items:center;margin:16pt 0 14pt}" +
    "#print-key .rk-qr{flex:none;width:170pt;height:170pt;border:1px solid #d9d2c2;border-radius:8pt;padding:6pt;box-sizing:border-box}" +
    "#print-key .rk-qr svg{display:block;width:100%;height:100%}" +
    "#print-key h2{font-size:10pt;letter-spacing:.14em;text-transform:uppercase;color:#c8553d;margin:0 0 5pt}" +
    "#print-key ol{margin:0;padding:0 0 0 15pt}" +
    "#print-key li{margin:3pt 0}" +
    "#print-key .rk-key{font-family:ui-monospace,'SF Mono',Menlo,Consolas,monospace;font-size:13.5pt;letter-spacing:.06em;line-height:1.75;border:1px solid #d9d2c2;border-radius:8pt;padding:9pt 12pt;margin:4pt 0 14pt;word-spacing:.5em}" +
    "#print-key .rk-keep{border-top:1px solid #d9d2c2;padding-top:10pt}" +
    "#print-key .rk-keep p{margin:0 0 6pt}" +
    "#print-key .rk-foot{margin-top:14pt;font-size:8.5pt;color:#8a8177}";

  function recoveryPage(key, madeOn) {
    var groups = showRecoveryKey(key).split(" "), rows = [];
    for (var i = 0; i < groups.length; i += 5) rows.push(groups.slice(i, i + 5).join(" "));
    return '<div class="rk">' +
      '<div class="rk-mark">Do<span class="rk-dot">.</span></div>' +
      "<h1>Recovery key</h1>" +
      '<div class="rk-sub">Made on ' + madeOn + ". It opens the synced copy of your lists on a new device.</div>" +
      '<div class="rk-top"><div class="rk-qr">' + qrSvg(RECOVERY_LINK + key) + "</div>" +
      "<div><h2>On a new iPhone</h2><ol><li>Install Do. from the App Store.</li>" +
      "<li>Point the iPhone camera at this code and tap the link that appears.</li>" +
      "<li>Do. opens and brings your lists back.</li></ol></div></div>" +
      "<h2>Or type the key</h2>" +
      "<div>In Do., open the <b>Menu</b>, choose <b>I have a recovery key</b>, and type or paste these 80 characters. Spaces and capitals do not matter.</div>" +
      '<div class="rk-key">' + rows.join("<br>") + "</div>" +
      '<div class="rk-keep"><h2>Keep it safe</h2>' +
      "<p><b>Anyone who has this page can read your synced lists.</b> Keep it where you keep a passport, or in a password manager. Do not send it by email or in a message.</p>" +
      "<p><b>Nobody else has a copy.</b> The key was made on your device and is not stored by Do. or sent to us, so we cannot give it to you again. While you still have a device with your lists, you can make this page again from the Menu.</p>" +
      "<p><b>If this page is lost or seen by someone else,</b> open the Menu on your device, choose <b>Erase the synced copy</b>, then start syncing again. That makes a new key, and this one opens nothing.</p></div>" +
      '<div class="rk-foot">Do. To-Do List &amp; Calendar. This page was made on your device.</div>' +
      "</div>";
  }

  // ── Saving the recovery key, and coming back with one (1.3) ──
  function recoveryDate() {
    try { return new Date().toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }); }
    catch (e) { return new Date().toDateString(); }
  }
  function recoveryHtml(key) {
    var made = recoveryDate().replace(/[<>&"]/g, "");
    return '<div id="print-key">' + recoveryPage(key, made) + "</div>";
  }
  // The whole page as one string, for the phone to turn into a PDF.
  function recoveryDoc(key) {
    return "<!doctype html><html><head><meta charset=\"utf-8\">" +
      "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">" +
      "<style>html,body{margin:0;padding:0;background:#fff}" + RECOVERY_CSS + "</style></head><body>" +
      recoveryHtml(key) + "</body></html>";
  }
  // In a browser the page is printed, which is where "Save as PDF" lives.
  // It borrows the holder Share a copy prints from.
  function recoveryPrint(key) {
    var holder = document.getElementById("print-copy");
    if (!document.getElementById("print-key-css")) {
      var st = document.createElement("style");
      st.id = "print-key-css";
      st.textContent = RECOVERY_CSS;
      document.head.appendChild(st);
    }
    holder.innerHTML = recoveryHtml(key);
    document.documentElement.classList.add("print-copy");
    var tidy = function () {
      document.documentElement.classList.remove("print-copy");
      holder.textContent = "";            // the key does not stay in the page
      window.removeEventListener("afterprint", tidy);
    };
    window.addEventListener("afterprint", tidy);
    try { window.print(); } catch (e) { tidy(); throw e; }
  }
  function recoverySave() {
    var key = recoveryKeyOf(loadVault());
    if (!key) return Promise.reject(new Error("Sync is not on for this device, so there is no key to save."));
    var way = copyPdfWay();
    if (way === "native") return Promise.resolve(plug("ShareBridge").sharePdf({ html: recoveryDoc(key), name: "Do recovery key" }));
    if (way === "print") { recoveryPrint(key); return Promise.resolve(); }
    return Promise.reject(new Error("This device cannot make a PDF. Copy the key instead."));
  }

  // A key that reads correctly is still only a claim until the server has a
  // copy filed under it. Ask first; only then does this device start to sync.
  function recoveryBegin(v) {
    if (vaultActive()) return Promise.reject(new Error("This device is already syncing. Stop syncing first to use a different key."));
    var mine = { id: v.id, k: v.k, live: true };
    return vaultKeys(mine).then(function (keys) {
      return vaultRpc("vault_get", { v: mine.id, auth: keys.auth, since: null }).then(null, function () {
        throw new Error("No connection. Nothing was changed.");
      });
    }).then(function (res) {
      if (!res.ok) throw new Error("The synced copy could not be opened: " + vaultProblem(res) + ". Nothing was changed.");
      return res.json();
    }).then(function (j) {
      if (!j || !j.found) throw new Error("No synced copy answers to this key. It may have been erased since the key was saved.");
      if (vaultActive()) throw new Error("This device is already syncing.");
      vaultBegin(mine);
      syncPullNow();
      return true;
    });
  }
  function recoveryProblem(code) {
    return code === "short" ? "That is shorter than a recovery key. A key has 80 letters and numbers."
         : code === "long" ? "That is longer than a recovery key. A key has 80 letters and numbers."
         : "That key has a mistake in it. Check each group against your page.";
  }

  // ── The key in iCloud Keychain, if the person asks (1.3) ──
  // In the iPhone app only. Off unless switched on. What is stored is the
  // same id and key the recovery page holds; Apple carries it between the
  // person's own devices. KEYCLOUD_NO remembers a "not now", for that copy.
  var KEYCLOUD_NO = "dia_todo_keycloud_no_v1";
  function keyCloud() {
    var s = NATIVE && plug("SecureStore");
    return (s && typeof s.cloudGet === "function" && typeof s.cloudSet === "function") ? s : null;
  }
  function keyCloudRead() {
    var s = keyCloud();
    if (!s) return Promise.resolve(null);
    return Promise.resolve(s.cloudGet()).then(function (r) {
      try {
        var v = JSON.parse((r && r.value) || "null");
        return (v && recoveryKeyOf(v)) ? { id: String(v.id).toLowerCase(), k: v.k } : null;
      } catch (e) { return null; }
    }, function () { return null; });
  }
  function keyCloudWrite(v) {
    var s = keyCloud();
    if (!s || !recoveryKeyOf(v)) return Promise.reject(new Error("The key could not be put in iCloud Keychain."));
    return Promise.resolve(s.cloudSet({ value: JSON.stringify({ id: v.id, k: v.k }) }));
  }
  function keyCloudClear() {
    var s = keyCloud();
    return s ? Promise.resolve(s.cloudRemove()).then(null, function () {}) : Promise.resolve();
  }
  // The copy this key opened is gone (erased here, or from another device):
  // a key to nothing should not stay in iCloud Keychain.
  function keyCloudForget(id) {
    return keyCloudRead().then(function (v) { if (v && id && v.id === String(id).toLowerCase()) return keyCloudClear(); });
  }

  // Run something once nothing else is in front of the person: the tour,
  // "what is new" and other sheets come first, and it waits for them.
  function whenClear(run, tries) {
    if (document.querySelector(".modal-overlay.show, .guide.show, .coach.show, .cal-new")) {
      if ((tries || 0) < 600) setTimeout(function () { whenClear(run, (tries || 0) + 1); }, 1000);
      return;
    }
    run();
  }

  // What the Sync sheet shows about all this, each time it is drawn.
  function paintRecovery() {
    var on = vaultActive();
    var cloudBox = document.getElementById("keycloud-box"), offer = document.getElementById("keycloud-offer");
    if (!cloudBox || !offer) return;
    if (!keyCloud()) { cloudBox.style.display = "none"; offer.style.display = "none"; return; }
    if (on) {
      offer.style.display = "none";
      cloudBox.style.display = "";
      var v = loadVault(), sw = document.getElementById("keycloud-switch");
      keyCloudRead().then(function (c) { if (vaultIs(v)) sw.checked = !!c && c.id === String(v.id).toLowerCase(); });
    } else {
      cloudBox.style.display = "none";
      keyCloudRead().then(function (c) {
        var no = "";
        try { no = localStorage.getItem(KEYCLOUD_NO) || ""; } catch (e) {}
        offer.style.display = (c && !vaultActive() && no !== c.id) ? "" : "none";
      });
    }
  }

  (function () {
    function el(id) { return document.getElementById(id); }
    function say(id, text) { var e = el(id); if (e) e.textContent = text || ""; }
    var saveBtn = el("recover-save-btn");
    if (!saveBtn) return;

    saveBtn.addEventListener("click", function () {
      say("recover-save-msg", "");
      recoverySave().then(function () {
        say("recover-save-msg", "Keep the page somewhere safe. Anyone who has it can read your synced lists.");
      }, function (err) { say("recover-save-msg", (err && err.message) || "The page could not be made."); });
    });
    el("recover-copy-btn").addEventListener("click", function () {
      var key = recoveryKeyOf(loadVault());
      if (!key) { say("recover-save-msg", "Sync is not on for this device, so there is no key to copy."); return; }
      var text = showRecoveryKey(key);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          say("recover-save-msg", "Copied. Paste it into your password manager now, then copy something else so it does not stay on the clipboard.");
        }, function () { say("recover-save-msg", "Copying was blocked. Save the page instead."); });
      } else say("recover-save-msg", "This browser cannot copy. Save the page instead.");
    });

    function bring(v, btn, msgId) {
      var label = btn.textContent;
      btn.disabled = true; btn.textContent = "Opening your synced copy…";
      say(msgId, "");
      return recoveryBegin(v).then(function () {
        btn.disabled = false; btn.textContent = label;
        el("recover-input").value = "";
        el("recover-box").open = false;
        flashStatus("Your lists are back. This device is syncing.");
      }, function (err) {
        btn.disabled = false; btn.textContent = label;
        say(msgId, (err && err.message) || "That did not work. Nothing was changed.");
      });
    }
    function useTyped() {
      var read = readRecoveryKey(el("recover-input").value);
      if (read.error) { say("recover-msg", recoveryProblem(read.error)); return; }
      bring(read.vault, el("recover-btn"), "recover-msg");
    }
    el("recover-btn").addEventListener("click", useTyped);

    // the switch
    el("keycloud-switch").addEventListener("change", function () {
      var sw = this, v = loadVault();
      if (!v) { sw.checked = false; return; }
      sw.disabled = true;
      (sw.checked ? keyCloudWrite(v) : keyCloudClear()).then(function () {
        sw.disabled = false;
        say("keycloud-msg", sw.checked
          ? "On. Your key is in iCloud Keychain, for your own Apple devices."
          : "Off. The key has been removed from iCloud Keychain.");
      }, function (err) {
        sw.disabled = false; sw.checked = !sw.checked;
        say("keycloud-msg", (err && err.message) || "iCloud Keychain could not be changed.");
      });
    });
    // the offer, on a phone that is not syncing yet
    el("keycloud-bring-btn").addEventListener("click", function () {
      var btn = this;
      keyCloudRead().then(function (c) {
        if (!c) { el("keycloud-offer").style.display = "none"; return; }
        bring(c, btn, "keycloud-offer-msg");
      });
    });
    el("keycloud-not-btn").addEventListener("click", function () {
      keyCloudRead().then(function (c) {
        try { if (c) localStorage.setItem(KEYCLOUD_NO, c.id); } catch (e) {}
        el("keycloud-offer").style.display = "none";
      });
    });

    // The QR code on the page opens the app with the key. It is put in the
    // box for the person to confirm; a scanned code never starts sync alone.
    function fromUrl(url) {
      url = String(url || "");
      if (url.indexOf(RECOVERY_LINK) !== 0) return;
      var read = readRecoveryKey(url);
      whenClear(function () {
        if (vaultActive()) { flashStatus("This device is already syncing, so the recovery key was not used."); return; }
        showSyncModal("devices");
        el("recover-box").open = true;
        if (read.error) { say("recover-msg", "That code is not a whole recovery key. Type the key from your page instead."); return; }
        el("recover-input").value = (showRecoveryKey(recoveryKeyOf(read.vault)).match(/(?:\S+ ?){1,5}/g) || []).map(function (r) { return r.trim(); }).join("\n");
        say("recover-msg", "Your recovery key was read from the page. Tap Bring my lists back.");
        try { el("recover-btn").scrollIntoView({ block: "center" }); } catch (e) {}
      });
    }
    onAppLink(fromUrl);

    // A new iPhone whose key Apple has already brought over: say so, once
    // the tour is out of the way, instead of waiting for Sync to be opened.
    // (Only once the Keychain has been read: before that, a phone that is
    // syncing looks as if it is not.)
    if (keyCloud()) secrets.whenReady(function () {
      setTimeout(function () {
        if (vaultActive()) return;
        keyCloudRead().then(function (c) {
          var no = "";
          try { no = localStorage.getItem(KEYCLOUD_NO) || ""; } catch (e) {}
          if (!c || no === c.id) return;
          whenClear(function () { if (!vaultActive()) showSyncModal("devices"); });
        });
      }, 1500);
    });
  })();
