#!/usr/bin/env python3
"""Keeps the AppsFlyer dev key on this Mac, out of the public repository (1.7).

Run it, paste the dev key from AppsFlyer (the dev key under Implement the SDK
or App settings), press Return. What you paste is not shown. It is saved to
native/appsflyer-key.txt, which git ignores, and build-native.py puts it in
the app the next time the app is built. Run it again to change the key; type
nothing and press Return to remove it (AppsFlyer then stays off).
"""
import getpass, os, pathlib, re, sys

dest = pathlib.Path(__file__).resolve().parent / "appsflyer-key.txt"
key = getpass.getpass("Paste the AppsFlyer dev key and press Return (it will not show): ").strip()
if not key:
    if dest.exists():
        dest.unlink()
        print("Removed. AppsFlyer stays off in the next build.")
    else:
        print("Nothing saved.")
    sys.exit(0)
if not re.fullmatch(r"[A-Za-z0-9]{10,64}", key):
    sys.exit("That does not look like a dev key (letters and numbers only). Nothing saved.")
dest.write_text(key + "\n")
os.chmod(dest, 0o600)
print("Saved (%d characters, ending …%s). It goes into the app at the next build." % (len(key), key[-3:]))
