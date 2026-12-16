  // ── Private sync: no account, and nothing the server can read ────
  // A device makes a random key and a random id. The lists are encrypted
  // with the key before they leave, and the server keeps the result under
  // the id. It never sees the key, so it holds something it cannot read,
  // belonging to nobody it can name.
  //
  // Two things are derived from the key, and neither can be turned back
  // into it: the key that encrypts the lists, and a token that proves to
  // the server that this device may replace or erase the copy.
  //
  // A second device joins with a one-time code. The code is stretched into
  // a key that wraps the real one; the wrapped key waits on the server for
  // ten minutes and is deleted the first time it is fetched.
  // Where the same app lives on the web. One address for everybody: a
  // browser becomes one of your devices by joining with a one-time code,
  // never by a link that carries the key.
  var WEB_URL = "https://do-productivity.github.io/app/";
  var VAULT_KEY = "dia_todo_vault_v1";
  var vaultKeysCache = null;
  var utf8 = new TextEncoder();

  function loadVault() {
    if (!cloudConfigured()) return null;
    try {
      var v = JSON.parse(secrets.getItem(VAULT_KEY));
      return (v && v.id && v.k) ? v : null;
    } catch (e) { return null; }
  }

  function saveVault(v) { secrets.setItem(VAULT_KEY, JSON.stringify(v)); }

  function vaultActive() { return !!loadVault(); }

  // Still the vault this request started with? A reply that lands after
  // the person stopped syncing must not switch it back on.
  function vaultIs(v) { var now = loadVault(); return !!now && now.id === v.id; }

  function forgetVault() {
    secrets.removeItem(VAULT_KEY);
    // Another device's meetings were only ever here because of sync.
    try { localStorage.removeItem(MEETINGS_KEY); } catch (e) {}
    vaultKeysCache = null;
    clearTimeout(syncState.pushTimer);
    syncState.vaultAt = null;
    syncState.lastRemote = null;
    syncState.lastApplied = 0;
    syncState.dirty = false;
    syncState.lastError = null;
  }

  function randomBytes(n) { var b = new Uint8Array(n); crypto.getRandomValues(b); return b; }

  function toB64(bytes) {
    var out = "";
    for (var i = 0; i < bytes.length; i += 0x8000) {
      out += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(out);
  }

  function fromB64(text) {
    var raw = atob(text), out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  function toHex(bytes) {
    var out = "";
    for (var i = 0; i < bytes.length; i++) out += (bytes[i] + 0x100).toString(16).slice(1);
    return out;
  }

  function newVaultId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    var b = randomBytes(16);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    var h = toHex(b);
    return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
  }

  function vaultKeys(v) {
    if (vaultKeysCache && vaultKeysCache.k === v.k) return Promise.resolve(vaultKeysCache);
    var salt = utf8.encode("do-vault-v1");
    return crypto.subtle.importKey("raw", fromB64(v.k), "HKDF", false, ["deriveKey", "deriveBits"]).then(function (base) {
      return Promise.all([
        crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: salt, info: utf8.encode("lists") },
                                base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]),
        crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: salt, info: utf8.encode("server-token") },
                                 base, 256)
      ]);
    }).then(function (made) {
      vaultKeysCache = { k: v.k, enc: made[0], auth: toHex(new Uint8Array(made[1])) };
      return vaultKeysCache;
    });
  }

  // AES-256-GCM with a fresh random nonce each time. The nonce travels in
  // front of the ciphertext; "v1." is there so the format can change later.
  function seal(key, text) {
    var iv = randomBytes(12);
    return crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, key, utf8.encode(text)).then(function (ct) {
      var out = new Uint8Array(12 + ct.byteLength);
      out.set(iv, 0);
      out.set(new Uint8Array(ct), 12);
      return "v1." + toB64(out);
    });
  }

  function unseal(key, blob) {
    if (typeof blob !== "string" || blob.slice(0, 3) !== "v1.") {
      return Promise.reject(new Error("the synced copy is in a format this build does not know"));
    }
    var raw = fromB64(blob.slice(3));
    return crypto.subtle.decrypt({ name: "AES-GCM", iv: raw.subarray(0, 12) }, key, raw.subarray(12)).then(function (pt) {
      return new TextDecoder().decode(pt);
    }, function () {
      throw new Error("the synced copy could not be opened with this device's key");
    });
  }

  function vaultRpc(name, body, keepalive) {
    var opts = {
      method: "POST",
      cache: "no-store",
      headers: { apikey: CLOUD_KEY, Authorization: "Bearer " + CLOUD_KEY, "Content-Type": "application/json" },
      body: JSON.stringify(body)
    };
    if (keepalive) opts.keepalive = true;
    return fetch(CLOUD_URL + "/rest/v1/rpc/" + name, opts);
  }

  function vaultProblem(res) {
    if (res.status === 404) return "private sync is not switched on for this app yet";
    if (res.status === 401 || res.status === 403) return "this device's key does not match the synced copy";
    return "the server answered with error " + res.status;
  }

  function vaultFetch(v, keys) {
    return vaultRpc("vault_get", { v: v.id, auth: keys.auth, since: syncState.vaultAt || null }).then(function (res) {
      if (!res.ok) throw new Error(vaultProblem(res));
      return res.json();
    });
  }

  // The copy was there and now is not: another device erased it. Sync
  // stops here too, and the lists on this device are left alone.
  function vaultGone() {
    var was = loadVault();
    if (was) keyCloudForget(was.id);
    forgetVault();
    refreshCloudAccount();
    setSyncDot("ok");
    flashStatus("The synced copy was erased from another device. Your lists are still here.");
  }

  function vaultMarkLive(v) {
    if (v.live || !vaultIs(v)) return;
    v.live = true;
    saveVault(v);
  }

  function vaultPull() {
    var v = loadVault();
    if (!v) return;
    if (syncState.dirty) return vaultPush();
    if (document.querySelector(".task-edit, .due-edit-row")) return;
    return vaultKeys(v).then(function (keys) {
      return vaultFetch(v, keys).then(function (j) {
        if (!vaultIs(v)) return;
        if (!j || !j.found) {
          if (v.live) vaultGone();
          else scheduleSyncPush();        // brand new: this device's lists are its start
          return;
        }
        vaultMarkLive(v);
        if (!j.changed) { syncState.lastError = null; setSyncDot("ok"); return; }
        return unseal(keys.enc, j.blob).then(function (text) {
          if (!vaultIs(v)) return;
          var doc = JSON.parse(text);
          var weHaveMore = mergeRemoteIntoLocal(doc, true);
          if (adoptMember(doc)) weHaveMore = true;
          if (adoptMeetings(doc)) weHaveMore = true;
          syncState.vaultAt = j.at;
          syncState.lastRemote = text;
          syncState.lastApplied = doc.updatedAt || Date.now();
          syncState.lastError = null;
          if (weHaveMore) scheduleSyncPush();
          else setSyncDot("ok");
          setCloudStatusLine();
        });
      });
    }).catch(function (err) {
      syncState.lastError = (err && err.message) || "could not sync";
      setSyncDot("bad");
      setCloudStatusLine();
    });
  }

  function vaultPush() {
    var v = loadVault();
    if (!v) return;
    return vaultKeys(v).then(function (keys) {
      return vaultFetch(v, keys).then(function (j) {
        if (!vaultIs(v)) return false;
        if ((!j || !j.found) && v.live) { vaultGone(); return false; }
        if (!j || !j.found || !j.changed) return true;
        // Merge before overwriting: another device may have uploaded since
        // this one last looked.
        return unseal(keys.enc, j.blob).then(function (text) {
          var theirs = JSON.parse(text);
          mergeRemoteIntoLocal(theirs, true);
          adoptMember(theirs);
          adoptMeetings(theirs);
          return true;
        });
      }).then(function (goOn) {
        if (!goOn || !vaultIs(v)) return;
        var doc = buildVaultDoc();
        var json = JSON.stringify(doc);
        return seal(keys.enc, json).then(function (blob) {
          return vaultRpc("vault_put", { v: v.id, auth: keys.auth, body: blob });
        }).then(function (res) {
          if (!res.ok) throw new Error(vaultProblem(res));
          return res.json();
        }).then(function (at) {
          if (!vaultIs(v)) return;
          vaultMarkLive(v);
          syncState.vaultAt = at;
          syncState.dirty = false;
          syncState.lastError = null;
          syncState.lastApplied = doc.updatedAt;
          syncState.lastRemote = json;
          setSyncDot("ok");
          setCloudStatusLine();
          gistMirror();
        });
      });
    }).catch(function (err) {
      syncState.lastError = (err && err.message) || "upload failed";
      setSyncDot("bad");
      setCloudStatusLine();
    });
  }

  // Leaving the page with a change not yet uploaded. Encrypting takes a
  // moment the page may not have, so this is a best effort; the merge on
  // the next launch uploads whatever it missed.
  function vaultFlush() {
    var v = loadVault(), keys = vaultKeysCache;
    if (!v || !keys || keys.k !== v.k || !syncState.dirty) return;
    clearTimeout(syncState.pushTimer);
    seal(keys.enc, JSON.stringify(buildVaultDoc())).then(function (blob) {
      return vaultRpc("vault_put", { v: v.id, auth: keys.auth, body: blob }, true);
    }).catch(function () { /* the next launch retries */ });
  }

  function vaultBegin(v) {
    saveVault(v);
    vaultKeysCache = null;
    syncState.vaultAt = null;
    syncState.lastRemote = null;
    syncState.lastApplied = 0;
    syncState.lastError = null;
    startSyncLoop();
    refreshCloudAccount();
    setSyncDot("busy");
  }

  function vaultStart() {
    vaultBegin({ id: newVaultId(), k: toB64(randomBytes(32)), live: false });
    scheduleSyncPush();
  }

  // ── Linking a second device with a one-time code ─────────
  // Twelve characters from an alphabet with no look-alikes: sixty bits.
  // PBKDF2 with 600,000 rounds stretches it, so that even someone holding
  // a copy of the wrapped key cannot try codes fast enough to matter.
  var PAIR_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

  function newPairCode() {
    var b = randomBytes(12), out = "";
    for (var i = 0; i < 12; i++) out += PAIR_ALPHABET.charAt(b[i] & 31);
    return out;
  }

  function showPairCode(code) { return code.slice(0, 4) + "-" + code.slice(4, 8) + "-" + code.slice(8); }

  function readPairCode(text) {
    var out = "", up = String(text || "").toUpperCase();
    for (var i = 0; i < up.length; i++) if (PAIR_ALPHABET.indexOf(up.charAt(i)) >= 0) out += up.charAt(i);
    return out;
  }

  // One stretch of the code gives three things: where the request waits,
  // where the answer waits, and the key that seals both.
  function pairKeys(code) {
    return crypto.subtle.importKey("raw", utf8.encode(code), "PBKDF2", false, ["deriveBits"]).then(function (base) {
      return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: utf8.encode("do-pair-v3"), iterations: 600000 }, base, 512);
    }).then(function (bits) {
      var b = new Uint8Array(bits);
      return crypto.subtle.importKey("raw", b.slice(32, 64), "AES-GCM", false, ["encrypt", "decrypt"]).then(function (key) {
        return { ask: toHex(b.subarray(0, 16)), answer: toHex(b.subarray(16, 32)), key: key };
      });
    });
  }

  function pairTake(slot) {
    return vaultRpc("pair_take", { p: slot }).then(function (res) {
      if (!res.ok) throw new Error(vaultProblem(res));
      // nothing waiting comes back as "null", or as no body at all
      return res.text().then(function (body) { return body ? JSON.parse(body) : null; });
    });
  }

  function pairPut(slot, key, message) {
    return seal(key, JSON.stringify(message)).then(function (blob) {
      return vaultRpc("pair_put", { p: slot, body: blob });
    }).then(function (res) {
      if (!res.ok) throw new Error(vaultProblem(res));
      return true;
    });
  }

  // Linking goes back and forth. The device that already syncs shows a
  // code and waits. The new device types it and asks to join. The first
  // device's owner approves, and that device then shows a four-digit
  // number, which has to be typed on the new device. The key is sealed
  // with the code and that number together, so a stranger who saw or
  // guessed the code, and even got approved by mistake, still holds
  // something that will not open.
  var pairing = null;       // { timer, until, keys, onAsk } on the device that offers
  var joining = null;       // { timer } on the device that asks

  function pairStop() {
    if (pairing) clearInterval(pairing.timer);
    pairing = null;
  }

  function joinStop() {
    if (joining) clearInterval(joining.timer);
    joining = null;
  }

  // On the device that already syncs. Resolves with the code; onAsk(number)
  // runs when another device has typed it.
  function pairOffer(onAsk, onEnd) {
    if (!loadVault()) return Promise.reject(new Error("Sync is not on for this device."));
    pairStop();
    var code = newPairCode();
    return pairKeys(code).then(function (pk) {
      // an empty read first, so a server that is not set up says so now
      return pairTake(pk.ask).then(function () {
        var mine = pairing = { keys: pk, code: code, until: Date.now() + 10 * 60000, asked: false, timer: 0 };
        mine.timer = setInterval(function () {
          if (pairing !== mine) return;
          if (Date.now() > mine.until || !loadVault()) { pairStop(); if (onEnd) onEnd("The code has expired. Make a new one."); return; }
          if (mine.asked) return;
          pairTake(pk.ask).then(function (blob) {
            if (!blob || pairing !== mine || mine.asked) return;
            return unseal(pk.key, blob).then(function (text) {
              var ask = JSON.parse(text);
              if (!ask || !ask.join) return;
              mine.asked = true;
              onAsk();
            });
          }).catch(function () { /* a missed tick; the next one asks again */ });
        }, 2000);
        return code;
      });
    }).catch(function (err) {
      throw new Error("The code could not be made: " + ((err && err.message) || "no connection") + ".");
    });
  }

  // The owner's answer. Approving is the only moment the key leaves this
  // device, sealed with the key made from the code.
  function pairAnswer(approve) {
    var mine = pairing, v = loadVault();
    if (!mine || !mine.asked) return Promise.reject(new Error("No device is asking."));
    pairStop();
    if (!approve || !v) {
      return pairPut(mine.keys.answer, mine.keys.key, { ok: false }).then(function () { return ""; });
    }
    var r = randomBytes(2), number = String(1000 + ((r[0] * 256 + r[1]) % 9000));
    return pairKeys(mine.code + "#" + number).then(function (nk) {
      return seal(nk.key, JSON.stringify({ id: v.id, k: v.k }));
    }).then(function (box) {
      return pairPut(mine.keys.answer, mine.keys.key, { ok: true, box: box });
    }).then(function () { return number; });
  }

  // On the new device. onSent() runs once the request is out. When the
  // other device approves, askNumber(message) must resolve with the number
  // its owner types; the promise settles when that number opens the key.
  function pairAccept(text, onSent, askNumber) {
    var code = readPairCode(text);
    if (code.length !== 12) return Promise.reject(new Error("The code has 12 letters and digits. Check it and try again."));
    joinStop();
    return pairKeys(code).then(function (pk) {
      return pairPut(pk.ask, pk.key, { join: 1 }).then(function () {
        onSent();
        return new Promise(function (resolve, reject) {
          var mine = joining = { timer: 0 }, until = Date.now() + 10 * 60000;
          mine.timer = setInterval(function () {
            if (joining !== mine) { clearInterval(mine.timer); reject(new Error("Stopped.")); return; }
            if (Date.now() > until) { joinStop(); reject(new Error("Nobody approved it in time. Make a new code and try again.")); return; }
            pairTake(pk.answer).then(function (blob) {
              if (!blob || joining !== mine) return;
              joinStop();
              return unseal(pk.key, blob).then(function (json) {
                var got = JSON.parse(json);
                if (!got || !got.ok || !got.box) { reject(new Error("The other device refused. Nothing was shared.")); return; }
                var tries = 0;
                (function ask(message) {
                  askNumber(message).then(function (typed) {
                    var number = String(typed || "").replace(/\D/g, "");
                    return pairKeys(code + "#" + number).then(function (nk) {
                      return unseal(nk.key, got.box);
                    }).then(function (inner) {
                      var key = JSON.parse(inner);
                      vaultBegin({ id: key.id, k: key.k, live: true });
                      syncState.dirty = false;
                      vaultPull();
                      resolve(true);
                    }, function () {
                      tries++;
                      if (tries >= 5) { reject(new Error("The number did not match five times. Make a new code and start again.")); return; }
                      ask("That number does not match. Check the other device and try again.");
                    });
                  }, reject);
                })("");
              });
            }).catch(function () { /* a missed tick; the next one asks again */ });
          }, 2000);
        });
      }, function (err) {
        throw new Error("The request could not be sent: " + ((err && err.message) || "no connection") + ".");
      });
    });
  }

  function vaultErase() {
    var v = loadVault();
    if (!v) return Promise.reject(new Error("Sync is not on for this device."));
    return vaultKeys(v).then(function (keys) {
      return vaultRpc("vault_delete", { v: v.id, auth: keys.auth }).then(null, function () {
        throw new Error("No connection. Nothing was erased.");
      });
    }).then(function (res) {
      if (!res.ok) throw new Error("The copy could not be erased: " + vaultProblem(res) + ". Nothing was erased.");
      keyCloudForget(v.id);
      forgetVault();
      return true;
    });
  }

  // A device still signed in to an email account from before. One tap
  // moves it over: read the old copy a last time, make the private copy,
  // and only then delete the account, so there is never a moment with no
  // copy at all.
  function legacySwitch() {
    return cloudFetch("/rest/v1/documents?select=doc").then(function (res) {
      if (!res.ok) throw new Error("The old synced copy could not be read (error " + res.status + "). Nothing was changed.");
      return res.json();
    }, function () {
      throw new Error("No connection. Nothing was changed.");
    }).then(function (rows) {
      if (rows && rows.length && rows[0].doc && rows[0].doc.lists) mergeRemoteIntoLocal(rows[0].doc);
      var v = { id: newVaultId(), k: toB64(randomBytes(32)), live: false };
      return vaultKeys(v).then(function (keys) {
        var doc = buildSyncDoc();
        var json = JSON.stringify(doc);
        return seal(keys.enc, json).then(function (blob) {
          return vaultRpc("vault_put", { v: v.id, auth: keys.auth, body: blob });
        }).then(function (res) {
          if (!res.ok) throw new Error("Private sync could not be started: " + vaultProblem(res) + ". Nothing was changed.");
          return res.json();
        }).then(function (at) {
          v.live = true;
          vaultBegin(v);
          syncState.vaultAt = at;
          syncState.lastApplied = doc.updatedAt;
          syncState.lastRemote = json;
          syncState.dirty = false;
          setSyncDot("ok");
          return cloudDeleteAccount().then(function () {
            // deleting the account clears the sync marks; these belong to the new copy
            syncState.lastApplied = doc.updatedAt;
            syncState.lastRemote = json;
            return "";
          }, function (err) {
            return (err && err.message) || "The old account could not be removed.";
          });
        });
      });
    });
  }

  function refreshVaultBox() {
    var box = document.getElementById("vault-box");
    if (!box) return;
    var on = vaultActive(), legacy = cloudSignedIn();
    box.style.display = (!cloudConfigured() || cloudResetMode || (legacy && !on)) ? "none" : "";
    document.getElementById("vault-off").style.display = on ? "none" : "";
    document.getElementById("vault-on").style.display = on ? "" : "none";
    document.getElementById("legacy-remove").style.display = (on && legacy) ? "" : "none";
    if (!on) {
      pairStop();
      document.getElementById("vault-code-out").style.display = "none";
      document.getElementById("vault-code-text").textContent = "";
    }
    var web = document.getElementById("vault-web-url");
    if (web) web.textContent = WEB_URL.replace(/^https:\/\//, "").replace(/\/$/, "");
    if (on) setCloudStatusLine();
    paintRecovery();
  }

