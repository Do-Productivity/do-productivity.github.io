#!/usr/bin/env python3
"""Stamp a new build id into index.html, sw.js and version.json.

Run after editing the app or sw.js:   python3 bump-build.py

The app is written in src/ and build-app.py joins it into index.html, so run
python3 build-app.py first. The build id and the policy's hash are stamped
into the source files that hold them, and index.html is then built again.

Devices poll version.json and reload themselves when the id changes, so a
phone can't sit on a stale cached copy. The same id names the service
worker's cache, so a new build also retires the old offline copy instead of
letting it linger.
"""
import os
import shutil
import base64, datetime, hashlib, importlib.util, json, pathlib, re, subprocess, sys

here = pathlib.Path(__file__).parent


def node_bin():
    found = shutil.which("node")
    if not found:
        sys.exit("preflight needs node on PATH (or SKIP_PREFLIGHT=1 to bypass)")
    return found


# Preflight first, and refuse to stamp if it fails. A build id is a promise to
# every device that polls version.json: take this one, it is better than what
# you have. Minting one for a file with a syntax error, an unbalanced
# stylesheet or a handler pointing at an id that is not there turns that
# promise into an outage on every phone at once. Skip it only on purpose:
#   SKIP_PREFLIGHT=1 python3 bump-build.py
if not os.environ.get("SKIP_PREFLIGHT"):
    check = subprocess.run([node_bin(), str(here / "preflight.js"), "--quiet", "--pre-stamp"])
    if check.returncode != 0:
        sys.exit("preflight failed — nothing stamped, nothing deployed")

build = datetime.datetime.now().strftime("%Y-%m-%d-%H%M")

# index.html is not written by hand: build-app.py makes it from the files in
# src/. So the two things stamped into the app, the build id and the policy's
# hash, go into the source file that holds each one, and index.html is then
# built again. Stamped straight into index.html they would only last until
# the next build.
# build-app.py has a dash in its name, so it is loaded by its path (and
# without leaving a __pycache__ folder behind in the repository).
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("build_app", here / "build-app.py")
app = importlib.util.module_from_spec(spec)
spec.loader.exec_module(app)

# Building writes over index.html. If it holds something src/ does not (an
# edit made by hand), stop before that edit is lost. Preflight checks this
# too, but this must hold even when preflight is skipped.
problem = app.check()
if problem:
    sys.exit("nothing stamped: " + problem)


def stamp(files, pattern, new, missing):
    """Replace the first match of pattern in the first of these files that has one."""
    for f in files:
        text, n = re.subn(pattern, new, f.read_text(encoding="utf-8"), count=1)
        if n:
            f.write_text(text, encoding="utf-8")
            return
    raise SystemExit(missing)


stamp(app.pieces(), r'var BUILD = "[^"]*";', f'var BUILD = "{build}";',
      "BUILD constant not found in src/")
stamp([here / "sw.js"], r'var BUILD = "[^"]*";', f'var BUILD = "{build}";',
      "BUILD constant not found in sw.js")
app.build()


# The Content-Security-Policy names the inline script by hash, so nothing else
# can execute in this page - and the script just changed, because the build id
# lives inside it. Recompute the hash now, last, or the app ships with a policy
# that forbids its own code and every device loads a blank page at once.
#
# The bytes hashed must be exactly what sits between the script tags: no
# trailing newline of our own, no re-encoding. The browser hashes the raw text.
index = here / "index.html"
html = index.read_text()
m = re.search(r"<script>(.*?)</script>", html, re.S)
if not m:
    raise SystemExit("no inline <script> found in index.html")
digest = base64.b64encode(hashlib.sha256(m.group(1).encode("utf-8")).digest()).decode()
stamp(app.pieces(), r"'sha256-[^']*'", f"'sha256-{digest}'",
      "no Content-Security-Policy script hash to update in src/")
app.build()

(here / "version.json").write_text(json.dumps({"build": build}) + "\n")
print("stamped build", build)
print("csp script hash sha256-" + digest[:16] + "...")
