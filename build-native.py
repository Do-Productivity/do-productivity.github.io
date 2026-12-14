#!/usr/bin/env python3
"""Bundle the web app into the iOS shell.

The whole point of the native app is wrap-not-rewrite: `native/www/index.html`
is a BYTE-IDENTICAL copy of the shipped `index.html`. No transformation, no
preprocessor, no second copy of the UI to keep in step — if the two files ever
differ, something is wrong. Everything the native build needs to behave
differently is decided at runtime inside index.html by looking for the
Capacitor bridge (see NATIVE in the script).

Also copied (1.7): the 1-minute film from landing/tutorial/ into tutorial/,
so it plays offline inside the app.

What is deliberately NOT copied:

  sw.js        a service worker cannot register on capacitor://localhost, and
               the native bundle is already local — there is nothing to cache.
  version.json the self-updater must stay off in the shell. The bundled copy
               of index.html can never change on its own, so polling a newer
               build id would reload forever. index.html guards this, and
               leaving the file out means a mistake there fails closed.

Usage:
    python3 build-native.py            bundle, then report what was bundled
    python3 build-native.py --check    verify the bundle matches index.html
"""

import hashlib
import json
import pathlib
import re
import shutil
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent
WWW = ROOT / "native" / "www"
COPY = ["index.html", "manifest.json", "apple-touch-icon.png"]
# How to use Do. (1.5): the pictures of its steps, every one in tour/ (15 from 1.6)
COPY += sorted("tour/" + p.name for p in (ROOT / "tour").glob("[0-9][0-9].jpg"))
# The pictures of nature people can put on a card (1.7), and their small ones
COPY += sorted("cards/" + p.name for p in (ROOT / "cards").glob("*.jpg"))
# Other languages (1.5): what picks one, and the words of each
COPY += sorted("lang/" + p.name for p in (ROOT / "lang").glob("*.js"))
# The 1-minute film (1.7), inside the app so it plays offline and never waits
# for the website: the same files the website serves from landing/tutorial/,
# under tutorial/ in the bundle (tutorial-film.js plays "tutorial/..." in the app).
# Only the upright film and what goes with it: the wide one is the home page's.
FILM_SRC = ROOT / "landing" / "tutorial"
FILM = ["do-tutorial-tall.mp4", "poster-tall.jpg", "chapters.vtt"] + \
       ["subs/%s.vtt" % c for c in ["en", "ar", "es", "fr", "de", "pt", "it", "ja", "ko", "zh", "tr"]]
# (where it is read from, where it goes in the bundle)
# (13 Dec: the film is out of the app, so it is no longer copied)
PAIRS = [(ROOT / n, n) for n in COPY]
STAMP = WWW / "native-build.json"

# The share card (1.7) reads days and times with the app's own code, run on
# the phone by JavaScriptCore. It is put together here from the same files in
# src/, so "tomorrow 4pm" can never mean one thing in the card and another in
# the add box.
READER = ROOT / "native" / "ios" / "App" / "TodoShare" / "reading.js"


def reader():
    due = ROOT / "src" / "tasks" / "due-dates"
    parts = [(due / n).read_text("utf-8") for n in
             ("event-length.js", "time-zones-and-repeats.js", "typed-dates.js")]
    # the number of a task's reminder, from where the app plans them
    rem = (ROOT / "src" / "iphone" / "reminders-and-widgets.js").read_text("utf-8")
    ours = re.search(r"^    var OURS = \d+;", rem, re.M)
    nid = re.search(r"^    function nid\(key\) \{.*?^    \}", rem, re.M | re.S)
    if not ours or not nid:
        sys.exit("cannot make the share card's reader: nid() is not where it was in reminders-and-widgets.js")
    return ("// Made by build-native.py from src/tasks/due-dates/: edit those, not this.\n"
            "(function (root) {\n"
            "  function l10nNames(a) { return a; }\n" + "\n".join(parts) + "\n" +
            ours.group(0) + "\n" + nid.group(0) + "\n"
            "  root.doReminderId = nid;\n"
            "  root.doRead = function (text, now) {\n"
            "    var r = parseNaturalDue(String(text), now);\n"
            "    return r ? JSON.stringify(r) : \"\";\n"
            "  };\n"
            "})(this);\n")


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()[:12]


def build_id():
    m = re.search(r'var BUILD = "([^"]*)"', (ROOT / "index.html").read_text())
    if not m:
        sys.exit("no BUILD constant in index.html — run preflight first")
    return m.group(1)


def check():
    missing = [n for _, n in PAIRS if not (WWW / n).exists()]
    if missing:
        return "bundle is missing " + ", ".join(missing)
    for src, name in PAIRS:
        if digest(src) != digest(WWW / name):
            return name + " in the bundle differs from the one being shipped"
    if not READER.exists() or READER.read_text("utf-8") != reader():
        return "the share card's date reader is behind src/"
    if not STAMP.exists():
        return "no native-build.json in the bundle"
    if json.loads(STAMP.read_text()).get("build") != build_id():
        return "the bundle was made from a different build of index.html"
    return None


if "--check" in sys.argv:
    problem = check()
    if problem:
        sys.exit("native bundle is stale: " + problem + "\n  run: python3 build-native.py")
    print("native bundle matches index.html (build " + build_id() + ")")
    sys.exit(0)

# index.html is built from the files in src/ (build-app.py). Bundling one
# that is out of step with them would put an app on the phone that is missing
# a change, with nothing to say so.
fresh = subprocess.run([sys.executable, str(ROOT / "build-app.py"), "--check"],
                       capture_output=True, text=True)
if fresh.returncode != 0:
    sys.exit("cannot bundle: " + (fresh.stderr or fresh.stdout).strip())

WWW.mkdir(parents=True, exist_ok=True)
for src, name in PAIRS:
    if not src.exists():
        sys.exit("cannot bundle: " + str(src.relative_to(ROOT)) + " is missing")
    (WWW / name).parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, WWW / name)

# The AppsFlyer dev key (1.7) is kept out of the public repository: it lives
# in native/appsflyer-key.txt (ignored by git, written by
# native/set-appsflyer-key.py) and travels into the app bundle from here.
# Without the file, AppsFlyer stays off.
KEY_SRC, KEY_DST = ROOT / "native" / "appsflyer-key.txt", WWW / "appsflyer-key.txt"
if KEY_SRC.exists() and KEY_SRC.read_text().strip():
    shutil.copy2(KEY_SRC, KEY_DST)
elif KEY_DST.exists():
    KEY_DST.unlink()

READER.write_text(reader(), "utf-8")

STAMP.write_text(json.dumps({"build": build_id(), "note":
                             "written by build-native.py; the shell shows this "
                             "so a stale bundle is visible at a glance"}) + "\n")

problem = check()
if problem:
    sys.exit("bundled, but the result does not verify: " + problem)

print("bundled build " + build_id() + " -> native/www")
for _, name in PAIRS:
    print("  " + name + "  " + str((WWW / name).stat().st_size // 1024) + " KB")
print("\nnext: cd native && npx cap sync ios")
