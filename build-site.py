#!/usr/bin/env python3
"""Assemble the public website into one folder, ready to publish.

    python3 build-site.py [out folder]        (default: _site)

What goes where:
    /                       the landing page             <- landing/
    /app/                   the web app                  <- index.html, sw.js, manifest.json, version.json, icon
    /support/  /privacy/    the support page and the privacy policy
    /widget/  /size/  /brand/friends-family/   pages that already had an address
    /sw.js                  retires the helper the app used to run at the top address  <- landing/sw.js
    /version.json           so a tab still open on the old address notices there is a new build
    /tutorial/              the walkthrough film, wide (the home page) and tall (the 1-minute film, streamed by the web app; the iPhone app carries its own copy), its posters,
                            its chapters and its subtitles in every language of the app  <- landing/tutorial/

The app's own files stay where the tools expect them, at the top of the
repository; only the published copy lives under /app/.
"""
import os
import shutil
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "_site"))
APP_FILES = ["index.html", "sw.js", "manifest.json", "version.json", "apple-touch-icon.png"]
FOLDERS = ["support", "privacy", "widget", "size", os.path.join("brand", "friends-family")]

if os.path.exists(OUT):
    shutil.rmtree(OUT)
shutil.copytree(os.path.join(ROOT, "landing"), OUT, ignore=shutil.ignore_patterns(".DS_Store"))
os.makedirs(os.path.join(OUT, "app"))
for name in APP_FILES:
    shutil.copy2(os.path.join(ROOT, name), os.path.join(OUT, "app", name))
shutil.copy2(os.path.join(ROOT, "version.json"), os.path.join(OUT, "version.json"))
# How to use Do. (1.5): the pictures of the 14 steps, beside the app
shutil.copytree(os.path.join(ROOT, "tour"), os.path.join(OUT, "app", "tour"), ignore=shutil.ignore_patterns(".DS_Store"))
# The pictures people can put on a card (1.7), beside the app
shutil.copytree(os.path.join(ROOT, "cards"), os.path.join(OUT, "app", "cards"), ignore=shutil.ignore_patterns(".DS_Store", "*.md"))
# Other languages (1.5): what picks one, and the words of each
shutil.copytree(os.path.join(ROOT, "lang"), os.path.join(OUT, "app", "lang"), ignore=shutil.ignore_patterns(".DS_Store", "*.json", "*.py"))
for folder in FOLDERS:
    shutil.copytree(os.path.join(ROOT, folder), os.path.join(OUT, folder),
                    ignore=shutil.ignore_patterns(".DS_Store", "*.py", "*.mjs"))
open(os.path.join(OUT, ".nojekyll"), "w").close()

# The film inside the web app (1.7) streams from /tutorial/: a site without these files is a player with nothing to play.
FILM = ["tutorial/do-tutorial.mp4", "tutorial/do-tutorial-tall.mp4", "tutorial/poster.jpg", "tutorial/poster-tall.jpg",
        "tutorial/chapters.vtt", "tutorial/chapters-long.vtt"] + \
       ["tutorial/subs/%s.vtt" % c for c in ["en", "ar", "es", "fr", "de", "pt", "it", "ja", "ko", "zh", "tr"]] + \
       ["tutorial/subs/long/%s.vtt" % c for c in ["en", "ar", "es", "fr", "de", "pt", "it", "ja", "ko", "zh", "tr"]]
for must in ["index.html", "sw.js", "app/index.html", "app/sw.js", "support/index.html", "privacy/index.html",
             "app/tour/14.jpg", "app/cards/16.jpg", "app/lang/pick.js", "media/duo-fold-wide.mp4", "media/duo-fold-tall.mp4"] + FILM:
    if not os.path.exists(os.path.join(OUT, must)):
        raise SystemExit("missing from the site: " + must)
if "id=\"today-btn\"" in open(os.path.join(OUT, "index.html"), encoding="utf-8").read():
    raise SystemExit("the top page is the app, not the landing page")
size = sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(OUT) for f in fs)
print("site built in %s: %.1f MB" % (OUT, size / 1e6))
