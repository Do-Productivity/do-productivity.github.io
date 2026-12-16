  // ── Shared lists: the parts with no screen (1.3) ─────────
  // A shared list is a private-sync copy of its own: an id the server files
  // the scrambled list under, and a key the server never sees. Everybody in
  // the list holds that key. This file is the arithmetic of it: each
  // person's own key pair, notes sealed from one person to another, what
  // goes into the shared document and what must not, and how the owner
  // closes a copy and moves the people who stay to a new one.
  //
  // Two things here are for safety and are easy to undo by accident:
  //
  //  - Every member holds the same key, so any of them, and anyone removed
  //    who kept the old one, can write to the old copy. A note that says
  //    "the list has moved, here is the new key" therefore proves who wrote
  //    it: it is sealed between the owner's private key and the member's
  //    public key, and the member opens it with the owner's public key as
  //    it was when they joined (share.op), never the one in the document.
  //    A note that does not open is no note: the list is "lost" and goes
  //    read-only. It is never deleted on a stranger's say-so.
  //  - A shared task carries nothing that belongs to one phone: no reminder
  //    mark and no calendar entry of its owner's.
  var TEAM_DOC = "do-shared";
  var TEAM_MAX = 10;                 // people in one shared list, the owner included
  var TEAM_TASK_FIELDS = ["id", "text", "done", "completedAt", "due", "tz", "deleted", "deletedAt", "mt", "rep", "tpl", "spawned", "to", "to2", "mins", "allDay"];

  // A key pair for one person in one list (ECDH on the P-256 curve). The
  // public half is shown to the others; the private half stays with them.
  function teamNewPair() {
    return crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]).then(function (pair) {
      return Promise.all([crypto.subtle.exportKey("raw", pair.publicKey), crypto.subtle.exportKey("pkcs8", pair.privateKey)]);
    }).then(function (out) {
      return { pub: toB64(new Uint8Array(out[0])), priv: toB64(new Uint8Array(out[1])) };
    });
  }
  // The one key two people share without ever sending it: mine private,
  // theirs public. The same key comes out the other way round.
  function teamBoxKey(privB64, pubB64) {
    return Promise.all([
      crypto.subtle.importKey("pkcs8", fromB64(privB64), { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]),
      crypto.subtle.importKey("raw", fromB64(pubB64), { name: "ECDH", namedCurve: "P-256" }, false, [])
    ]).then(function (k) {
      return crypto.subtle.deriveBits({ name: "ECDH", public: k[1] }, k[0], 256);
    }).then(function (bits) {
      return crypto.subtle.importKey("raw", bits, "HKDF", false, ["deriveKey"]);
    }).then(function (base) {
      return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: utf8.encode("do-team-box-v1"), info: utf8.encode("note") },
                                     base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    });
  }
  function teamBox(privB64, pubB64, obj) {
    return teamBoxKey(privB64, pubB64).then(function (key) { return seal(key, JSON.stringify(obj)); });
  }
  // Rejects when the note was not sealed by the holder of the other half.
  function teamUnbox(privB64, pubB64, box) {
    return teamBoxKey(privB64, pubB64).then(function (key) { return unseal(key, box); }).then(function (text) { return JSON.parse(text); });
  }

  // A task as it travels: the listed fields and nothing else.
  function teamCleanTask(t) {
    var out = {};
    TEAM_TASK_FIELDS.forEach(function (f) { if (t && t[f] !== undefined && t[f] !== null) out[f] = t[f]; });
    return out;
  }
  // A task as it lands: what travelled, plus what this phone already knew
  // about it for itself (its reminder mark, its calendar entry).
  function teamLandTask(remote, local) {
    var out = teamCleanTask(remote);
    // (1.8) "pc", its picture count: the pictures are this phone's, never sent
    if (local) ["notified", "msEventId", "pc"].forEach(function (f) { if (local[f] !== undefined) out[f] = local[f]; });
    return out;
  }

  // People: { id, name, pub, role: "owner" | "member", mt, gone: "" | "left" | "removed" }.
  // Merged one by one: the newer word on each person wins, and the names
  // are kept short and plain because they are shown to everyone.
  function teamCleanPerson(p) {
    if (!p || typeof p.id !== "string" || !/^[a-z0-9]{6,40}$/.test(p.id) || typeof p.pub !== "string" || p.pub.length > 200) return null;
    return { id: p.id, name: String(p.name || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 40) || "Someone",
             pub: p.pub, role: p.role === "owner" ? "owner" : "member", mt: +p.mt || 0,
             gone: p.gone === "left" || p.gone === "removed" ? p.gone : "" };
  }
  function teamMergePeople(mine, theirs) {
    var by = {}, order = [];
    function take(list, local) {
      (list || []).forEach(function (raw) {
        var p = teamCleanPerson(raw);
        if (!p) return;
        var had = by[p.id];
        if (!had) { by[p.id] = p; order.push(p.id); return; }
        // A person's public key and role are fixed the day they join: only
        // the name and "gone" move. The newer name wins. Gone is one-way and
        // does not wait on anybody's clock: once either side says a person
        // has left or been removed, they have (coming back is a new person).
        var newer = p.mt > had.mt || (p.mt === had.mt && local);
        var gone = had.gone === "removed" || p.gone === "removed" ? "removed" : (had.gone || p.gone);
        by[p.id] = { id: had.id, name: newer ? p.name : had.name, pub: had.pub, role: had.role, mt: Math.max(p.mt, had.mt), gone: gone };
      });
    }
    take(mine, true); take(theirs, false);
    // the same order on every device: the owner, then the others by name
    return order.map(function (id) { return by[id]; }).sort(function (a, b) {
      if ((a.role === "owner") !== (b.role === "owner")) return a.role === "owner" ? -1 : 1;
      var an = a.name.toLowerCase(), bn = b.name.toLowerCase();
      return an < bn ? -1 : an > bn ? 1 : (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    });
  }
  function teamLivePeople(people) { return (people || []).filter(function (p) { return !p.gone; }); }
  function teamPerson(people, id) {
    for (var i = 0; i < (people || []).length; i++) if (people[i].id === id) return people[i];
    return null;
  }
  // The public key of the owner as the document tells it. Only for a person
  // who is joining now; everyone already in uses the one they pinned.
  function teamOwnerOf(people) {
    for (var i = 0; i < (people || []).length; i++) if (people[i].role === "owner") return people[i];
    return null;
  }

  // The open document: what every member reads and writes.
  function teamDocOf(share, list, tasks, people, paid) {
    return { app: TEAM_DOC, v: 1, u: share.u, g: share.g,
             list: { title: String((list && list.title) || "").slice(0, 80), sub: String((list && list.sub) || "").slice(0, 80), tint: (list && list.tint) || "", mt: +(list && list.mt) || 0 },
             tasks: (tasks || []).map(teamCleanTask), people: (people || []).map(teamCleanPerson).filter(Boolean),
             paid: +paid || 0, updatedAt: Date.now() };
  }
  // What came back from the server, checked before anything is believed:
  // { kind: "open", ... } | { kind: "closed", g, notes } | null (not ours, or not a shape we know).
  function teamReadDoc(share, doc) {
    if (!doc || doc.app !== TEAM_DOC || doc.u !== share.u) return null;
    if (doc.closed) {
      return { kind: "closed", g: +doc.g || 0, notes: (doc.notes && typeof doc.notes === "object") ? doc.notes : {} };
    }
    if (doc.v !== 1 || !Array.isArray(doc.tasks) || !Array.isArray(doc.people)) return null;
    return { kind: "open", g: +doc.g || 0, list: doc.list || {}, tasks: doc.tasks.filter(function (t) { return t && typeof t.id === "string"; }),
             people: doc.people.map(teamCleanPerson).filter(Boolean), paid: +doc.paid || 0, updatedAt: +doc.updatedAt || 0 };
  }

  // The owner closes a copy. `next` is the new copy { s, k } for the people
  // who stay, or null when sharing has ended. Each of them gets a note only
  // they can open and only the owner could have written.
  function teamCloseDoc(share, people, next) {
    var stay = teamLivePeople(people).filter(function (p) { return p.id !== share.me; });
    var word = next ? { u: share.u, s: next.s, k: next.k, g: share.g + 1 } : { u: share.u, ended: 1, g: share.g + 1 };
    return Promise.all(stay.map(function (p) {
      return teamBox(share.kp.priv, p.pub, word).then(function (box) { return [p.id, box]; });
    })).then(function (boxes) {
      var notes = {};
      boxes.forEach(function (b) { notes[b[0]] = b[1]; });
      return { app: TEAM_DOC, closed: 1, u: share.u, g: share.g, notes: notes, updatedAt: Date.now() };
    });
  }
  // A member reads a closed copy. Answers { moved: { s, k, g } }, { ended: true },
  // or { lost: true } when there is no note for them or it does not open with
  // the owner's key they pinned. "Lost" covers being removed: the two cannot
  // be told apart, and should not be.
  function teamReadClosed(share, closed) {
    var note = closed && closed.notes && closed.notes[share.me];
    if (typeof note !== "string") return Promise.resolve({ lost: true });
    return teamUnbox(share.kp.priv, share.op, note).then(function (word) {
      if (!word || word.u !== share.u || !(+word.g > share.g)) return { lost: true };
      if (word.ended) return { ended: true };
      if (typeof word.s === "string" && typeof word.k === "string") return { moved: { s: word.s, k: word.k, g: +word.g } };
      return { lost: true };
    }, function () { return { lost: true }; });
  }

  // The invitation's one-time code is stretched the way a device-linking
  // code is, but with words of its own: a list code typed where a device
  // code belongs must open nothing there, and the other way round.
  function teamInviteKeys(code) {
    return crypto.subtle.importKey("raw", utf8.encode(code), "PBKDF2", false, ["deriveBits"]).then(function (base) {
      return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: utf8.encode("do-team-v1"), iterations: 600000 }, base, 512);
    }).then(function (bits) {
      var b = new Uint8Array(bits);
      return crypto.subtle.importKey("raw", b.slice(32, 64), "AES-GCM", false, ["encrypt", "decrypt"]).then(function (key) {
        return { ask: toHex(b.slice(0, 16)), answer: toHex(b.slice(16, 32)), key: key };
      });
    });
  }
