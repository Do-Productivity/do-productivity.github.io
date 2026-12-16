  // ── Secrets ──────────────────────────────────────────────
  // Four things here are worth stealing: the GitHub sync token, the cloud
  // session with its refresh token, the calendar feed token and the
  // Microsoft refresh token. In a browser they live in localStorage, which
  // is all a browser offers. In the iOS app they live in the Keychain —
  // encrypted by the phone, never in a backup, never synced anywhere — and
  // localStorage keeps no copy.
  //
  // The Keychain answers asynchronously and nearly everything that reads a
  // token is synchronous, so the values are read once at launch into
  // memory and served from there. Code that runs at startup and needs to
  // know whether the device is signed in waits on whenReady(); in a
  // browser that is immediate.
  //
  // Anything already in localStorage is moved across the first time this
  // runs, and removed from localStorage only after the Keychain has
  // confirmed it holds it. If the Keychain ever refuses a write the value
  // stays where it was: a token stored less well beats a sync that
  // silently stopped.
  //
  // 1.7: two more live here. The random number that tells this phone apart
  // in the counts, because the Keychain outlasts a reinstall, so the same
  // phone is not counted as a new one; and the owner's key for Do. numbers.
  var secrets = (function () {
    var KEYS = ["dia_todo_sync_v1", "dia_todo_cloud_session_v1",
                "dia_todo_feed_token", "dia_todo_ms_v1", "dia_todo_vault_v1", "dia_todo_shared_v1",
                "dia_todo_member_v1", "dia_todo_team_pending_v1",
                "dia_todo_install_v1", "dia_todo_owner_numbers_v1", "dia_todo_private_v1"];
    var store = plug("SecureStore");
    var vault = {};
    var ready = !store;
    var waiting = [];
    var refused = false;

    function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
    function local(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
    function unlocal(key) { try { localStorage.removeItem(key); } catch (e) {} }

    function push(key, value) {
      store.set({ key: key, value: value }).then(function () {
        // only if nothing has changed it again in the meantime
        if (vault[key] === value) unlocal(key);
      }, function () {
        refused = true;
        try { if (vault[key] === value) localStorage.setItem(key, value); } catch (e) {}
      });
    }

    function getItem(key) {
      if (!store) return local(key);
      if (has(vault, key)) return vault[key];
      return local(key);
    }

    function setItem(key, value) {
      if (!store) { localStorage.setItem(key, value); return; }
      vault[key] = String(value);
      push(key, vault[key]);
    }

    function removeItem(key) {
      if (!store) { localStorage.removeItem(key); return; }
      vault[key] = null;
      unlocal(key);
      store.remove({ key: key }).catch(function () { refused = true; });
    }

    function whenReady(fn) {
      if (ready) fn(); else waiting.push(fn);
    }

    function open(items) {
      KEYS.forEach(function (key) {
        if (has(vault, key)) return;            // written this session: newest
        var here = local(key);
        if (here !== null) { vault[key] = here; push(key, here); }
        else if (items && has(items, key)) vault[key] = items[key];
      });
      ready = true;
      var run = waiting; waiting = [];
      run.forEach(function (fn) { try { fn(); } catch (e) {} });
    }

    if (store) {
      store.getAll().then(function (r) { open(r && r.items); },
                          function () { refused = true; open(null); });
    }

    return {
      getItem: getItem, setItem: setItem, removeItem: removeItem,
      whenReady: whenReady,
      isReady: function () { return ready; },
      where: function () { return !store ? "browser" : (refused ? "partly" : "keychain"); }
    };
  })();

