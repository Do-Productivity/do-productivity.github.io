// The recovery key and its QR code (1.3). Pure functions, run on their own.
// usage: node test-recovery.js [dir to write QR grids into, for the reader check]
const fs = require("fs"), crypto = require("crypto");
const helpers = `
  var PAIR_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  function toB64(bytes) { return Buffer.from(bytes).toString("base64"); }
  function fromB64(text) { if (!/^[A-Za-z0-9+/]*={0,2}$/.test(text)) throw new Error("not base64"); return new Uint8Array(Buffer.from(text, "base64")); }
  function toHex(bytes) { return Buffer.from(bytes).toString("hex"); }
`;
// The app's own source: the recovery key file up to where its screens begin (those need a page), and the QR file.
const keySrc = fs.readFileSync(__dirname + "/src/js/26c-recovery-key.js", "utf8").split("// ── Saving the recovery key")[0];
const src = helpers + keySrc + fs.readFileSync(__dirname + "/src/js/26b-qr-code.js", "utf8") +
  "\nreturn { recoveryKeyOf, showRecoveryKey, readRecoveryKey, recoveryPage, qrMatrix, qrSvg, RECOVERY_LINK, PAIR_ALPHABET };";
const M = new Function("Buffer", "unescape", "encodeURIComponent", src)(Buffer, unescape, encodeURIComponent);
let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => { if (cond) pass++; else { fail++; console.log("FAIL  " + name + (detail ? "  -> " + String(detail).slice(0, 200) : "")); } };
const vault = () => ({ id: crypto.randomUUID(), k: crypto.randomBytes(32).toString("base64") });

// the key: 80 characters, every one from the alphabet, and it comes back the same
for (let i = 0; i < 300; i++) {
  const v = vault(), key = M.recoveryKeyOf(v);
  ok("80 characters", key.length === 80, key.length);
  ok("only the pairing alphabet", [...key].every((c) => M.PAIR_ALPHABET.includes(c)));
  const back = M.readRecoveryKey(key);
  ok("comes back as the same id and key", back.vault && back.vault.id === v.id && back.vault.k === v.k, JSON.stringify(back));
  const shown = M.showRecoveryKey(key);
  ok("shown in 20 groups of four", shown.split(" ").length === 20 && shown.split(" ").every((g) => g.length === 4));
  ok("read back from the way it is shown", M.readRecoveryKey(shown).vault.k === v.k);
  ok("read back in lower case with dashes and line breaks", M.readRecoveryKey(shown.toLowerCase().replace(/ /g, "-\n")).vault.id === v.id);
  ok("read back from the scanned link", M.readRecoveryKey(M.RECOVERY_LINK + key).vault.k === v.k);
  // one wrong character is refused, wherever it is
  const at = i % 80, other = M.PAIR_ALPHABET[(M.PAIR_ALPHABET.indexOf(key[at]) + 1 + (i % 30)) % 32];
  ok("one wrong character is refused", M.readRecoveryKey(key.slice(0, at) + other + key.slice(at + 1)).error === "wrong");
  // two neighbours swapped is refused (unless they are the same letter)
  if (key[at] !== key[(at + 1) % 80] && at < 79) ok("two characters swapped is refused", M.readRecoveryKey(key.slice(0, at) + key[at + 1] + key[at] + key.slice(at + 2)).error === "wrong");
}
const v0 = vault(), k0 = M.recoveryKeyOf(v0);
ok("too short says so", M.readRecoveryKey(k0.slice(0, 79)).error === "short");
ok("too long says so", M.readRecoveryKey(k0 + "A").error === "long");
ok("nothing at all is short", M.readRecoveryKey("").error === "short" && M.readRecoveryKey(null).error === "short");
ok("a one-time pairing code is not a recovery key", M.readRecoveryKey("ABCD-EFGH-JKLM").error === "short");
ok("not a synced copy gives no key", M.recoveryKeyOf(null) === "" && M.recoveryKeyOf({ id: "x", k: "y" }) === "" && M.recoveryKeyOf({ id: v0.id, k: "AAAA" }) === "");
ok("an upper-case id is the same copy", M.recoveryKeyOf({ id: v0.id.toUpperCase(), k: v0.k }) === k0);
ok("two different copies never share a key", M.recoveryKeyOf(vault()) !== M.recoveryKeyOf(vault()));

// the QR code: right size for what it holds, the three corner squares in place, and a picture comes out
const link = M.RECOVERY_LINK + k0, grid = M.qrMatrix(link);
ok("the recovery link fits a QR code", !!grid);
ok("it is a version 6 code, 41 squares a side (105 characters)", link.length === 105 && grid.length === 41, link.length + " / " + (grid && grid.length));
const corner = (x, y) => [0, 1, 2, 3, 4, 5, 6].every((d) => grid[y][x + d] && grid[y + 6][x + d] && grid[y + d][x] && grid[y + d][x + 6]) && grid[y + 3][x + 3] && !grid[y + 1][x + 1];
ok("three corner squares", corner(0, 0) && corner(34, 0) && corner(0, 34));
ok("every row is as long as the grid", grid.every((r) => r.length === 41));
for (const [text, size] of [["A", 21], ["x".repeat(14), 21], ["x".repeat(15), 25], ["x".repeat(106), 41], ["x".repeat(107), 45], ["x".repeat(180), 53], ["x".repeat(181), 57], ["x".repeat(213), 57]]) {
  const g = M.qrMatrix(text); ok("size for " + text.length + " characters", g && g.length === size, g && g.length);
}
ok("too long for these sizes gives nothing", M.qrMatrix("x".repeat(214)) === null && M.qrSvg("x".repeat(214)) === "");
const svg = M.qrSvg(link, 240);
ok("the picture is black on white with a quiet border", /^<svg [^>]*viewBox="0 0 49 49"/.test(svg) && /fill="#fff"/.test(svg) && /fill="#000"/.test(svg) && /width="240"/.test(svg));
ok("the same text draws the same code", M.qrSvg(link) === M.qrSvg(link));

// the page: the QR code, the key in four rows of five groups, and the three things to know
const page = M.recoveryPage(k0, "30 November 2026"), shown = M.showRecoveryKey(k0).split(" ");
ok("the page carries the QR code for this key", page.includes(M.qrSvg(M.RECOVERY_LINK + k0)));
ok("the page shows the whole key, in four rows of five groups", [0, 5, 10, 15].every((i) => page.includes(shown.slice(i, i + 5).join(" "))) && (page.match(/<br>/g) || []).length === 3);
ok("the page says when it was made, and that anyone holding it can read the lists", page.includes("Made on 30 November 2026") && page.includes("Anyone who has this page can read your synced lists"));
ok("the page never says we can recover anything", !/we can (recover|restore|give)/i.test(page) && /we cannot give it to you again/.test(page));
ok("the page says to erase the synced copy if it is lost, not only to stop syncing", /Erase the synced copy/.test(page));
ok("the page sends them to the Menu, the tab's name since 1.3, never to a tab called Sync", /open the <b>Menu<\/b>/.test(page) && /from the Menu/.test(page) && !/open (<b>)?Sync|from Sync/.test(page));

// for the reader check: write the grids out, with what each one should say
const out = process.argv[2];
if (out) {
  const cases = [link, M.RECOVERY_LINK + M.recoveryKeyOf(vault()), "A", "https://do-productivity.github.io/app/", "x".repeat(107), "Do. " + "é".repeat(40), "y".repeat(213)];
  fs.writeFileSync(out + "/qr-cases.json", JSON.stringify(cases.map((t) => ({ text: t, grid: M.qrMatrix(t).map((r) => r.map((c) => (c ? 1 : 0)).join("")) }))));
}
console.log(fail ? `test-recovery: ${fail} FAILED of ${pass + fail}` : `test-recovery: all ${pass} passed`);
process.exit(fail ? 1 : 0);
