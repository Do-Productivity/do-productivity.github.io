#!/usr/bin/env node
/* Preflight: refuse to ship a build that is broken in a way a machine can see.
 *
 *   node preflight.js            check the working copy
 *   node preflight.js --quiet    only print failures
 *
 * bump-build.py runs this BEFORE stamping, so a build id is never minted for
 * a file that fails. The point is not to prove the app works — the browser
 * harnesses do that — it is to catch the specific ways this file has broken
 * before, each of which shipped silently and was found by a person:
 *
 *   - a syntax error in the inline script (the whole app is one <script>, so
 *     one stray brace takes everything with it)
 *   - index.html, sw.js and version.json disagreeing about the build id, so
 *     devices never learn there is an update
 *   - getElementById for an id that is not in the page: the button that was
 *     never added, the handler that quietly does nothing (tab-count-runs)
 *   - two ids the same, so one of them is unreachable
 *   - unbalanced braces in the stylesheet, which silently drops every rule
 *     after the mistake
 *   - a service worker that names a file it does not have
 *   - index.html out of step with the source files in src/ it is built from
 */
"use strict";

var fs = require("fs");
var path = require("path");
var vm = require("vm");

var here = __dirname;
var quiet = process.argv.indexOf("--quiet") !== -1;
/* bump-build.py runs this BEFORE it stamps, and stamping is what rewrites the
   policy's hash. So before a stamp the hash is expected to be stale, and
   failing on it would make the one command that fixes it refuse to run. */
var preStamp = process.argv.indexOf("--pre-stamp") !== -1;
var fails = [];
var warns = [];
var notes = [];

function fail(what, detail) { fails.push({ what: what, detail: detail || "" }); }
function warn(what, detail) { warns.push({ what: what, detail: detail || "" }); }
function note(what, detail) { notes.push({ what: what, detail: detail || "" }); }

function read(name) {
  try { return fs.readFileSync(path.join(here, name), "utf8"); }
  catch (e) { fail("missing file", name); return null; }
}

var html = read("index.html");
var sw = read("sw.js");
var versionRaw = read("version.json");
if (html === null || sw === null) { report(); process.exit(1); }

/* ── 1. the inline script compiles ─────────────────────────────────────── */
var scripts = [];
html.replace(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g, function (_, body) {
  scripts.push(body);
  return _;
});
if (!scripts.length) fail("no inline script found in index.html");
scripts.forEach(function (src, i) {
  try { new vm.Script(src, { filename: "index.html:script[" + i + "]" }); }
  catch (e) { fail("inline script " + i + " does not compile", e.message); }
});
[["sw.js", sw]].forEach(function (pair) {
  try { new vm.Script(pair[1], { filename: pair[0] }); }
  catch (e) { fail(pair[0] + " does not compile", e.message); }
});
["test-search.js", "test-due-dates.js", "test-app.js", "test-ics.js"].forEach(function (name) {
  var p = path.join(here, name);
  if (!fs.existsSync(p)) return;
  try { new vm.Script(fs.readFileSync(p, "utf8"), { filename: name }); }
  catch (e) { fail(name + " does not compile", e.message); }
});

/* ── 2. one build id, agreed everywhere ────────────────────────────────── */
function buildIn(text, label) {
  var all = text.match(/var BUILD = "([^"]*)"/g) || [];
  if (all.length === 0) { fail("no BUILD constant in " + label); return null; }
  if (all.length > 1) fail("more than one BUILD constant in " + label, all.length + " found");
  return /var BUILD = "([^"]*)"/.exec(all[0])[1];
}
var htmlBuild = buildIn(html, "index.html");
var swBuild = buildIn(sw, "sw.js");
var jsonBuild = null;
try { jsonBuild = JSON.parse(versionRaw || "{}").build; }
catch (e) { fail("version.json is not valid JSON", e.message); }

if (htmlBuild && swBuild && htmlBuild !== swBuild) {
  fail("index.html and sw.js disagree about the build", htmlBuild + " vs " + swBuild);
}
if (htmlBuild && jsonBuild && htmlBuild !== jsonBuild) {
  fail("version.json disagrees with index.html", jsonBuild + " vs " + htmlBuild +
       " — devices poll version.json, so they would never be told to update");
}
if (htmlBuild) note("build id", htmlBuild);

/* ── 3. ids: unique, and every one the script asks for exists ──────────── */
var staticIds = Object.create(null);
var dupes = [];
var idRe = /\bid="([^"]+)"/g, m;
while ((m = idRe.exec(html))) {
  if (staticIds[m[1]]) dupes.push(m[1]);
  staticIds[m[1]] = true;
}
if (dupes.length) fail("duplicate element ids", dupes.join(", "));

/* ids the script creates for itself count as present */
var madeIds = Object.create(null);
var mk = /\.id\s*=\s*"([^"]+)"/g;
while ((m = mk.exec(html))) madeIds[m[1]] = true;

var missing = [];
var get = /getElementById\(\s*"([^"]+)"\s*\)/g;
while ((m = get.exec(html))) {
  var id = m[1];
  if (!staticIds[id] && !madeIds[id] && missing.indexOf(id) === -1) missing.push(id);
}
if (missing.length) {
  fail("getElementById for ids that are not in the page", missing.join(", ") +
       " — the handler compiles, finds nothing, and does nothing");
}

/* ── 4. the stylesheet is balanced ─────────────────────────────────────── */
var styles = [];
html.replace(/<style[^>]*>([\s\S]*?)<\/style>/g, function (_, body) { styles.push(body); return _; });
if (!styles.length) fail("no <style> block found");
styles.forEach(function (css, i) {
  var depth = 0, line = 1, badLine = 0;
  for (var c = 0; c < css.length; c++) {
    var ch = css[c];
    if (ch === "\n") line++;
    else if (ch === "{") depth++;
    else if (ch === "}") { depth--; if (depth < 0 && !badLine) badLine = line; }
  }
  if (depth !== 0 || badLine) {
    fail("stylesheet " + i + " braces are unbalanced",
         "depth ends at " + depth + (badLine ? ", first stray } near line " + badLine : "") +
         " — everything after the mistake is silently dropped");
  }
});

/* ── 5. the service worker's shell exists ──────────────────────────────── */
var shell = /var SHELL = \[([\s\S]*?)\];/.exec(sw);
if (!shell) warn("no SHELL list in sw.js");
else {
  (shell[1].match(/"([^"]+)"/g) || []).forEach(function (q) {
    var f = q.slice(1, -1);
    if (f === "./" || /^https?:/.test(f)) return;
    if (!fs.existsSync(path.join(here, f))) {
      fail("service worker caches a file that does not exist", f);
    }
  });
}

/* ── 6. warnings: the quiet overrides that keep biting ─────────────────── */
/* Same selector, same media block, same property declared twice. Sometimes
   deliberate, so it is a warning — but it is how "the rule I added did
   nothing" has happened three times here. */
(function () {
  var css = styles.join("\n");
  var media = "";
  var depth = 0;
  var seen = Object.create(null);
  var dupProps = [];
  var re = /@media([^{]*)\{|([^{}@]+)\{([^{}]*)\}|\}/g;
  var tok;
  while ((tok = re.exec(css))) {
    if (tok[1] !== undefined) { media = tok[1].trim(); depth++; continue; }
    if (tok[2] !== undefined) {
      var sel = tok[2].trim().replace(/\s+/g, " ");
      if (!sel || sel.charAt(0) === "@") continue;
      /* keyframe steps repeat properties by definition */
      if (/^(from|to|\d+%)$/.test(sel)) continue;
      var props = (tok[3] || "").split(";").map(function (p) {
        var at = p.indexOf(":");
        if (at === -1) return null;
        return { name: p.slice(0, at).trim(), value: p.slice(at + 1).trim() };
      }).filter(Boolean);
      props.forEach(function (prop) {
        var key = media + "||" + sel + "||" + prop.name;
        var before = seen[key];
        /* A second declaration is usually a deliberate fallback: the older
           unit first, the newer one after, for browsers that ignore it.
           Only the ones that are NOT that pattern are worth reporting. */
        var isFallback = /dvh|dvw|env\(|min\(|max\(|clamp\(|-webkit-|-moz-/.test(prop.value) ||
                         (before && /dvh|dvw|env\(/.test(before));
        if (before && !isFallback) {
          if (dupProps.length < 12) {
            dupProps.push((media ? "@media" + media + " " : "") + sel + " { " + prop.name + " }");
          }
        }
        seen[key] = prop.value;
      });
      continue;
    }
    if (depth > 0) { depth--; if (depth === 0) media = ""; }
  }
  if (dupProps.length) {
    warn("same property set twice for one selector in one block",
         dupProps.join("  |  ") + (dupProps.length >= 12 ? "  …" : ""));
  }
})();

/* ── 7. the iOS shell carries the same file ────────────────────────────── */
/* A warning, not a failure: bumping the build id makes the bundle stale by
   definition, and a web deploy should not be blocked on rebuilding the app.
   But a shell quietly running last week's code is exactly the kind of silent
   drift this file exists to catch. */
(function () {
  var bundled = path.join(here, "native", "www", "index.html");
  if (!fs.existsSync(bundled)) return;
  if (fs.readFileSync(bundled, "utf8") !== html) {
    warn("the iOS bundle is not the file being shipped",
         "run: python3 build-native.py && (cd native && npx cap copy ios)");
  } else {
    note("iOS bundle", "matches index.html");
  }
})();

/* ── 8. the policy still matches the code it is protecting ─────────────── */
/* The Content-Security-Policy names the inline script by hash. If the two
   drift apart the browser refuses to run the app at all - not a subtle bug,
   a blank page on every device the moment it updates. bump-build.py rewrites
   the hash after it stamps the build id; this is the check that it did. */
(function () {
  var policy = html.match(/<meta http-equiv="Content-Security-Policy"[^>]*>/);
  if (!policy) {
    warn("no Content-Security-Policy", "the page will run any script injected into it");
    return;
  }
  var named = policy[0].match(/'sha256-([A-Za-z0-9+/=]+)'/);
  var code = html.match(/<script>([\s\S]*?)<\/script>/);
  if (!named || !code) {
    fail("the Content-Security-Policy has no script hash",
         "run: python3 bump-build.py");
    return;
  }
  var actual = require("crypto").createHash("sha256")
    .update(code[1], "utf8").digest("base64");
  if (actual !== named[1] && preStamp) {
    note("content security policy", "stale, about to be restamped");
  } else if (actual !== named[1]) {
    fail("the Content-Security-Policy does not match the script",
         "the app would load to a blank page. run: python3 bump-build.py");
  } else {
    note("content security policy", "hash matches the inline script");
  }
})();

/* ── 9. every calendar widget shows a meeting's start and end ─────────── */
/* 1.1 put "2–3:45pm" on the calendar widgets, and one view, the lock
   screen with two or more meetings, kept calling label() and showed the
   start alone. Nobody saw it until a busy morning on the phone. So a
   time drawn in a widget goes through span(); label() is allowed only in
   span() itself and in the one-line widget above the clock, whose few
   characters are the meeting's name. A new label() call fails here.
   1.7: the configurable widgets (Flex*.swift) are held to the same rule,
   with no exception at all, not even on the one-line lock screen. */
(function () {
  var dir = path.join(here, "native", "ios", "App", "TodoWidget");
  var files = ["CalendarWidget.swift"];
  if (fs.existsSync(dir)) files = files.concat(fs.readdirSync(dir).filter(function (n) { return /^Flex.*\.swift$/.test(n); }).sort());
  var bad = [], seen = 0;
  files.forEach(function (name) {
    var f = path.join(dir, name);
    if (!fs.existsSync(f)) return;
    seen++;
    var cal = name === "CalendarWidget.swift";
    fs.readFileSync(f, "utf8").split("\n").forEach(function (ln, i) {
      if (!/\blabel\(\s*\w+\s*,\s*at:/.test(ln)) return;
      if (cal && /static func label/.test(ln)) return;
      if (cal && /isAllDay \|\| it\.isTask/.test(ln)) return;   // inside span()
      if (cal && /allow-start-only/.test(ln)) return;                // the inline widget
      bad.push(name + ":" + (i + 1) + "  " + ln.trim());
    });
  });
  if (!seen) return;
  if (bad.length) fail("a calendar widget draws a meeting's start without its end (use CalStore.span)", bad.join("\n      "));
  else note("calendar widgets", "every time is drawn with its end (" + seen + " files)");
})();

/* ── 10. index.html is what the source files build ────────────────────── */
/* The app is written as many files in src/ and build-app.py lays them end
   to end to make index.html. When the two are out of step, either an edit in
   src/ never reached the app, or index.html was edited by hand and the next
   build will write over it. Both have the same cure and build-app.py knows
   the line, so it is asked, rather than the joining being done twice. */
(function () {
  var run = require("child_process").spawnSync(
    "python3", [path.join(here, "build-app.py"), "--check"], { encoding: "utf8" });
  if (run.error) {
    fail("could not run build-app.py --check", run.error.message);
  } else if (run.status !== 0) {
    var said = (run.stderr || run.stdout || "").trim().split("\n").map(function (ln) { return ln.trim(); });
    fail(said[0] || "index.html is not what src/ builds", said.slice(1).join("\n      "));
  } else {
    note("source", "index.html matches src/");
  }
})();

/* ── 11. the privacy files say "tracking" and "where" together ─────────── */
/* Build 11 of 1.7 was refused (ITMS-91064, 15 Dec 2026): tracking was true
   with no domains beside it. Apple wants both or neither, and each domain
   bare: no scheme, no path, no slash at the end. */
(function () {
  var dir = path.join(here, "native", "ios", "App");
  if (!fs.existsSync(dir)) return;
  var seen = 0, bad = [];
  fs.readdirSync(dir).forEach(function (target) {
    var f = path.join(dir, target, "PrivacyInfo.xcprivacy");
    if (!fs.existsSync(f)) return;
    seen++;
    var xml = fs.readFileSync(f, "utf8").replace(/<!--[\s\S]*?-->/g, "");
    var on = /<key>NSPrivacyTracking<\/key>\s*<true\s*\/>/.test(xml);
    var list = /<key>NSPrivacyTrackingDomains<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(xml);
    var domains = list ? (list[1].match(/<string>[\s\S]*?<\/string>/g) || []).map(function (d) {
      return d.replace(/<\/?string>/g, "");
    }) : [];
    if (on && !domains.length) bad.push(target + ": tracking is true but no domain is listed");
    if (!on && domains.length) bad.push(target + ": domains are listed but tracking is not true");
    domains.forEach(function (d) {
      if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)) bad.push(target + ": not a bare domain: " + d);
    });
  });
  if (!seen) return;
  if (bad.length) fail("a privacy file Apple would refuse", bad.join("\n      "));
  else note("privacy files", seen + " checked");
})();

var kb = Math.round(html.length / 1024);
note("index.html", kb + " KB");
if (kb > 900) warn("index.html is getting large", kb + " KB");

var logs = (html.match(/console\.log\(/g) || []).length;
if (logs) note("console.log calls", String(logs));

/* ── report ────────────────────────────────────────────────────────────── */
function report() {
  if (!quiet) {
    notes.forEach(function (n) { console.log("  · " + n.what + ": " + n.detail); });
    warns.forEach(function (w) {
      console.log("  ! " + w.what + (w.detail ? "\n      " + w.detail : ""));
    });
  }
  fails.forEach(function (f) {
    console.error("  ✗ " + f.what + (f.detail ? "\n      " + f.detail : ""));
  });
  if (!fails.length && !quiet) {
    console.log("preflight OK — " + warns.length + " warning(s)");
  }
}
report();
process.exit(fails.length ? 1 : 0);
