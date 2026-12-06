// Shared lists (1.3): the parts with no screen. Run on their own, with the app's own seal and unseal.
const fs = require("fs"), nodeCrypto = require("crypto");
const ROOT = __dirname;
const sync = fs.readFileSync(ROOT + "/src/sync/private-sync.js", "utf8");
const cut = (from, to) => { const a = sync.indexOf(from), b = sync.indexOf(to, a); if (a < 0 || b < 0) throw new Error("not found: " + from); return sync.slice(a, b); };
const helpers = `var utf8 = new TextEncoder();\n` + cut("  function randomBytes(", "  function newVaultId(") + cut("  function seal(", "  function vaultRpc(");
const core = fs.existsSync(ROOT + "/src/sharing/lists/core.js") ? fs.readFileSync(ROOT + "/src/sharing/lists/core.js", "utf8") : fs.readFileSync(__dirname + "/team-core.js", "utf8");
const M = new Function("crypto", "btoa", "atob", "TextEncoder", "TextDecoder", helpers + core +
  "\nreturn { teamNewPair, teamBox, teamUnbox, teamCleanTask, teamLandTask, teamCleanPerson, teamMergePeople, teamLivePeople, teamPerson, teamOwnerOf, teamDocOf, teamReadDoc, teamCloseDoc, teamReadClosed, teamInviteKeys, TEAM_MAX, toB64, toHex, randomBytes, seal, unseal };")(globalThis.crypto, btoa, atob, TextEncoder, TextDecoder);
let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => { if (cond) pass++; else { fail++; console.log("FAIL  " + name + (detail ? "  -> " + String(detail).slice(0, 240) : "")); } };
const id = () => "m" + nodeCrypto.randomBytes(6).toString("hex");
const copy = () => ({ s: nodeCrypto.randomUUID(), k: nodeCrypto.randomBytes(32).toString("base64") });

(async () => {
  // ── key pairs and sealed notes ──
  const owner = await M.teamNewPair(), sara = await M.teamNewPair(), omar = await M.teamNewPair(), stranger = await M.teamNewPair();
  ok("a key pair is a 65-byte public key and a private key, as text", Buffer.from(owner.pub, "base64").length === 65 && owner.priv.length > 100);
  ok("two key pairs are never the same", owner.pub !== sara.pub && owner.priv !== sara.priv);
  const box = await M.teamBox(owner.priv, sara.pub, { hello: "Sara", n: 7 });
  ok("a note is sealed text that shows nothing", /^v1\./.test(box) && !/Sara|hello/.test(box) && !/Sara/.test(Buffer.from(box.slice(3), "base64").toString("latin1")));
  ok("the person it was sealed for opens it with the writer's public key", JSON.stringify(await M.teamUnbox(sara.priv, owner.pub, box)) === JSON.stringify({ hello: "Sara", n: 7 }));
  const no = async (p) => { try { await p; return false; } catch (e) { return true; } };
  ok("somebody else cannot open it", await no(M.teamUnbox(omar.priv, owner.pub, box)));
  ok("it does not open as if somebody else had written it", await no(M.teamUnbox(sara.priv, stranger.pub, box)));
  ok("a changed note does not open", await no(M.teamUnbox(sara.priv, owner.pub, box.slice(0, -6) + (box.slice(-6, -5) === "A" ? "B" : "A") + box.slice(-5))));
  ok("the same words sealed twice look different", box !== await M.teamBox(owner.priv, sara.pub, { hello: "Sara", n: 7 }));

  // ── what travels in a task ──
  const task = { id: "n123", text: "Buy milk", done: false, due: 1796000000000, tz: "Africa/Cairo", mt: 5, to: "mabc123", notified: true, msEventId: "evt-1", secret: "x", rep: { every: "week" } };
  const sent = M.teamCleanTask(task);
  ok("a shared task carries its words, date, zone, repeat and who it is for", sent.text === "Buy milk" && sent.due === task.due && sent.tz === "Africa/Cairo" && sent.to === "mabc123" && sent.rep.every === "week" && sent.mt === 5);
  ok("and nothing that belongs to one phone: no reminder mark, no calendar entry, no stray field", !("notified" in sent) && !("msEventId" in sent) && !("secret" in sent));
  const landed = M.teamLandTask({ id: "n123", text: "Buy oat milk", mt: 9, notified: false, msEventId: "theirs" }, { id: "n123", text: "Buy milk", mt: 5, notified: true, msEventId: "mine" });
  ok("landing keeps this phone's own reminder mark and calendar entry, and takes the new words", landed.text === "Buy oat milk" && landed.notified === true && landed.msEventId === "mine" && landed.mt === 9);
  ok("a task this phone has never seen lands with no marks of anyone's", !("notified" in M.teamLandTask({ id: "n9", text: "New", notified: true, msEventId: "theirs" }, null)) && !("msEventId" in M.teamLandTask({ id: "n9", text: "New", msEventId: "theirs" }, null)));

  // ── people ──
  const P = (o) => ({ id: id(), name: "X", pub: sara.pub, role: "member", mt: 1, gone: "", ...o });
  const o1 = P({ name: "Ahmed", pub: owner.pub, role: "owner" }), s1 = P({ name: "Sara", pub: sara.pub }), m1 = P({ name: "Omar", pub: omar.pub });
  ok("a person is cleaned: a long or strange name is cut and tidied, a bad id is refused", M.teamCleanPerson({ ...s1, name: "  S\u0007ara " + "x".repeat(80) }).name.length === 40 && M.teamCleanPerson({ ...s1, id: "<script>" }) === null && M.teamCleanPerson({ ...s1, name: "" }).name === "Someone");
  let merged = M.teamMergePeople([o1, s1], [o1, m1]);
  ok("people from both sides are all there, once each", merged.length === 3 && merged.map((p) => p.name).join(",") === "Ahmed,Omar,Sara");
  ok("and in the same order whichever side they came from: the owner, then by name", M.teamMergePeople([m1, s1], [o1]).map((p) => p.name).join(",") === "Ahmed,Omar,Sara" && M.teamMergePeople([s1], [m1, o1]).map((p) => p.name).join(",") === "Ahmed,Omar,Sara");
  merged = M.teamMergePeople([o1, s1], [{ ...s1, name: "Sara K", mt: 5 }]);
  ok("a newer name wins", M.teamPerson(merged, s1.id).name === "Sara K");
  merged = M.teamMergePeople([{ ...s1, name: "Sara K", mt: 5 }], [{ ...s1, name: "Old", mt: 2 }]);
  ok("an older name does not", M.teamPerson(merged, s1.id).name === "Sara K");
  merged = M.teamMergePeople([o1, s1], [{ ...s1, pub: stranger.pub, role: "owner", mt: 99 }]);
  ok("nobody can swap a person's public key or make themselves the owner by sending a newer record", M.teamPerson(merged, s1.id).pub === sara.pub && M.teamPerson(merged, s1.id).role === "member" && M.teamOwnerOf(merged).id === o1.id);
  merged = M.teamMergePeople([o1, s1, m1], [{ ...m1, gone: "removed", mt: 8 }]);
  ok("someone removed is still on record but no longer counted as in the list", merged.length === 3 && M.teamLivePeople(merged).length === 2 && M.teamPerson(merged, m1.id).gone === "removed");
  ok("gone does not wait on anybody's clock: a phone whose clock is behind still gets its leaving heard", M.teamPerson(M.teamMergePeople([{ ...s1, mt: 500 }], [{ ...s1, gone: "left", mt: 3 }]), s1.id).gone === "left");
  ok("and nobody comes back by sending a newer record without it", M.teamPerson(M.teamMergePeople([{ ...s1, gone: "removed", mt: 5 }], [{ ...s1, gone: "", mt: 999 }]), s1.id).gone === "removed" && M.teamPerson(M.teamMergePeople([{ ...s1, gone: "left", mt: 5 }], [{ ...s1, gone: "removed", mt: 1 }]), s1.id).gone === "removed");
  ok("the cap is ten people", M.TEAM_MAX === 10);

  // ── the document ──
  const c1 = copy();
  const share = { u: nodeCrypto.randomUUID(), s: c1.s, k: c1.k, g: 1, me: o1.id, ow: o1.id, op: owner.pub, kp: owner, role: "owner" };
  const doc = M.teamDocOf(share, { title: "Groceries", sub: "Home", tint: "green", mt: 3, secret: 1 }, [task], [o1, s1, m1], 1800000000000);
  ok("the document names the list, its tasks and its people, and nothing else of the list", doc.app === "do-shared" && doc.v === 1 && doc.u === share.u && doc.g === 1 && doc.list.title === "Groceries" && !("secret" in doc.list) && doc.tasks.length === 1 && doc.people.length === 3 && doc.paid === 1800000000000);
  ok("its tasks are the travelling kind", !("notified" in doc.tasks[0]) && !("msEventId" in doc.tasks[0]));
  const read = M.teamReadDoc(share, JSON.parse(JSON.stringify(doc)));
  ok("it reads back as an open list", read && read.kind === "open" && read.tasks[0].text === "Buy milk" && read.people.length === 3 && read.g === 1);
  ok("a document for another list is not ours", M.teamReadDoc(share, { ...doc, u: nodeCrypto.randomUUID() }) === null);
  ok("something that is not a shared list is refused", M.teamReadDoc(share, { app: "dia-todo", lists: {} }) === null && M.teamReadDoc(share, null) === null && M.teamReadDoc(share, { ...doc, tasks: "x" }) === null);
  ok("tasks without an id are dropped on reading", M.teamReadDoc(share, { ...doc, tasks: [{ text: "no id" }, task] }).tasks.length === 1);

  // ── the owner moves the list to a new key: Omar is removed, Sara stays ──
  const people2 = M.teamMergePeople([o1, s1, m1], [{ ...m1, gone: "removed", mt: 8 }]);
  const c2 = copy();
  const closed = await M.teamCloseDoc(share, people2, c2);
  ok("the closed copy holds a note for each person who stays, and none for the owner or the one removed", closed.closed === 1 && Object.keys(closed.notes).join() === s1.id && closed.u === share.u);
  ok("the closed copy shows no key and no name", !JSON.stringify(closed).includes(c2.k) && !JSON.stringify(closed).includes(c2.s) && !/Sara|Omar|Ahmed/.test(JSON.stringify(closed)));
  const saraShare = { u: share.u, s: c1.s, k: c1.k, g: 1, me: s1.id, ow: o1.id, op: owner.pub, kp: sara, role: "member" };
  const omarShare = { ...saraShare, me: m1.id, kp: omar };
  const rc = M.teamReadDoc(saraShare, JSON.parse(JSON.stringify(closed)));
  ok("it reads back as a closed copy", rc && rc.kind === "closed");
  const moved = await M.teamReadClosed(saraShare, rc);
  ok("Sara's phone opens her note and learns the new copy", moved.moved && moved.moved.s === c2.s && moved.moved.k === c2.k && moved.moved.g === 2, JSON.stringify(moved));
  ok("Omar, removed, has no note: the list is lost to him", (await M.teamReadClosed(omarShare, rc)).lost === true);
  ok("Omar cannot open Sara's note either", (await M.teamReadClosed({ ...omarShare, me: s1.id }, rc)).lost === true);

  // ── a removed member forges a move, to pull the others into a copy he controls ──
  const trap = copy();
  const forgedShare = { ...omarShare, g: 1 };          // Omar still holds the old key, so he can write to the old copy
  const forged = await M.teamCloseDoc(forgedShare, [o1, s1], trap);
  const fake = await M.teamReadClosed(saraShare, M.teamReadDoc(saraShare, JSON.parse(JSON.stringify(forged))));
  ok("a move written by anyone but the owner is refused: Sara's phone calls the list lost and does not follow", fake.lost === true && !fake.moved, JSON.stringify(fake));
  // he also rewrites the people so that he looks like the owner: her phone still uses the key it pinned
  const liar = { ...saraShare };                        // op stays the real owner's
  ok("rewriting who the owner is inside the document does not help him", (await M.teamReadClosed(liar, { kind: "closed", notes: forged.notes })).lost === true);
  // a replayed old note (an earlier move) is refused once she has moved on
  ok("an old note is not followed twice", (await M.teamReadClosed({ ...saraShare, g: 2 }, rc)).lost === true);

  // ── the owner stops sharing ──
  const ended = await M.teamCloseDoc(share, [o1, s1], null);
  ok("when sharing ends, each person is told so, and only by the owner", (await M.teamReadClosed(saraShare, M.teamReadDoc(saraShare, ended))).ended === true);
  ok("a note that is not text is no note", (await M.teamReadClosed(saraShare, { kind: "closed", notes: { [s1.id]: { s: "x" } } })).lost === true);

  // ── the invitation code ──
  const k1 = await M.teamInviteKeys("ABCDEFGHJKLM"), k2 = await M.teamInviteKeys("ABCDEFGHJKLM"), k3 = await M.teamInviteKeys("ABCDEFGHJKLN");
  ok("a code always leads to the same two slots", k1.ask === k2.ask && k1.answer === k2.answer && /^[0-9a-f]{32}$/.test(k1.ask) && k1.ask !== k1.answer);
  ok("another code leads elsewhere", k1.ask !== k3.ask && k1.answer !== k3.answer);
  // the device-linking code is stretched with other words: the same letters must not meet
  const pair = await (async (code) => { const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(code), "PBKDF2", false, ["deriveBits"]);
    const b = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode("do-pair-v3"), iterations: 600000 }, base, 512)); return Buffer.from(b.slice(0, 16)).toString("hex"); })("ABCDEFGHJKLM");
  ok("a list invitation and a device-linking code with the same letters do not meet on the server", pair !== k1.ask && pair !== k1.answer);
  const sealed = await M.seal(k1.key, JSON.stringify({ join: 1, name: "Sara" }));
  ok("what is sealed with the code opens with the code, and not with another", JSON.parse(await M.unseal(k2.key, sealed)).name === "Sara" && await no(M.unseal(k3.key, sealed)));

  console.log(fail ? `test-team: ${fail} FAILED of ${pass + fail}` : `test-team: all ${pass} passed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("test-team: crashed: " + (e && e.stack || e)); process.exit(1); });
