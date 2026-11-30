#!/usr/bin/env python3
"""Put the app's source files together into index.html.

The app ships as ONE file, index.html: the website serves it and the iPhone
app carries a copy of it. It is written as many smaller files in src/, and
this script lays them end to end, in the order src/manifest.txt lists them,
to make that one file. Joining is all it does. Nothing is rewritten,
reformatted or added, so index.html is exactly its pieces, byte for byte.

    python3 build-app.py               write index.html from src/
    python3 build-app.py --check       write nothing; fail if index.html is
                                       not what src/ makes
    python3 build-app.py --where 5210  say which source file, and which line
                                       in it, line 5210 of index.html is
    python3 build-app.py --force       write index.html even though it holds
                                       a change that is not in src/

Edit the files in src/, never index.html itself: the next build would write
over the change. index.html is still committed, because the website is
published from the committed file (build-site.py) and the tests read it.

After editing:   python3 build-app.py     then     python3 bump-build.py
"""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent
SRC = ROOT / "src"
MANIFEST = SRC / "manifest.txt"
OUT = ROOT / "index.html"
KINDS = (".html", ".css", ".js")


def listed():
    """The names in the manifest, in order. '#' starts a note."""
    names = []
    for raw in MANIFEST.read_text(encoding="utf-8").splitlines():
        name = raw.split("#", 1)[0].strip()
        if name:
            names.append(name)
    return names


def pieces():
    """The source files, in order, once the list is known to be sound.

    Three mistakes are caught here because each one would otherwise ship
    quietly: a file listed twice (its code runs twice), a file listed but
    missing, and a file sitting in src/ that the list forgot (its code never
    reaches the app).
    """
    if not MANIFEST.exists():
        sys.exit("cannot build: src/manifest.txt is missing")
    names = listed()
    problems = []
    seen = set()
    for name in names:
        if name in seen:
            problems.append(name + " is listed twice")
        seen.add(name)
        if not (SRC / name).is_file():
            problems.append(name + " is listed but is not in src/")
    on_disk = set(p.relative_to(SRC).as_posix() for p in SRC.rglob("*")
                  if p.is_file() and p.suffix in KINDS)
    for name in sorted(on_disk - seen):
        problems.append(name + " is in src/ but not in the list, so it would be left out")
    if not names:
        problems.append("the list is empty")
    if problems:
        sys.exit("cannot build, src/manifest.txt is wrong:\n  " + "\n  ".join(problems))
    return [SRC / name for name in names]


def parts():
    """Each source file with its bytes, in order."""
    out = []
    for path in pieces():
        data = path.read_bytes()
        # Without a line break at the end, the last line of one file and the
        # first line of the next become one line. If the first ends in a
        # "//" note, the next file's opening line turns into part of the note.
        if not data.endswith(b"\n"):
            sys.exit("cannot build: " + shown(path) + " does not end with a line break")
        out.append((path, data))
    return out


def shown(path):
    return path.relative_to(ROOT).as_posix()


def where(found, line):
    """The source file and the line in it that hold this line of index.html."""
    before = 0
    for path, data in found:
        count = data.count(b"\n")
        if line <= before + count:
            return shown(path) + " line " + str(line - before)
        before += count
    return None


def first_difference(a, b):
    """The first line, counted from 1, on which two files differ."""
    la, lb = a.split(b"\n"), b.split(b"\n")
    for i in range(min(len(la), len(lb))):
        if la[i] != lb[i]:
            return i + 1
    return min(len(la), len(lb)) + 1


def explain(found, want, have):
    """What to say when index.html is not what src/ makes."""
    if have is None:
        return "index.html is missing.\n  run: python3 build-app.py"
    line = first_difference(want, have)
    return ("index.html is not what src/ builds.\n"
            "  first difference: index.html line " + str(line) +
            ", which is " + (where(found, line) or "past the end of the source") + "\n"
            "  if you edited src/:                 python3 build-app.py\n"
            "  if index.html was edited by hand:   make the same change in the src/ file\n"
            "                                      named above, then python3 build-app.py")


def build(force=False):
    """Write index.html from src/. Returns a line saying what happened."""
    found = parts()
    want = b"".join(data for _, data in found)
    have = OUT.read_bytes() if OUT.exists() else None
    summary = (str(len(found)) + " files, " + str(want.count(b"\n")) + " lines")
    if have == want:
        return "index.html is already up to date (" + summary + ")"
    # index.html differs from its source. Normally that is because a source
    # file was just edited, and writing index.html is the whole point. But if
    # index.html is the NEWEST file of them all, it was changed after the
    # source was, most likely by hand, and writing over it would lose that
    # change without a word. Stop and say so.
    if have is not None and not force:
        newest = max(p.stat().st_mtime_ns for p in [MANIFEST] + [p for p, _ in found])
        if OUT.stat().st_mtime_ns > newest:
            sys.exit("not building: index.html was changed after every file in src/, "
                     "so it may hold an edit made by hand.\n" + explain(found, want, have) +
                     "\n  to throw that change away and build anyway: python3 build-app.py --force")
    OUT.write_bytes(want)
    return "index.html built from src/ (" + summary + ")"


def check():
    """None if index.html is what src/ makes, else what is wrong."""
    found = parts()
    want = b"".join(data for _, data in found)
    have = OUT.read_bytes() if OUT.exists() else None
    if have == want:
        return None
    return explain(found, want, have)


if __name__ == "__main__":
    args = sys.argv[1:]
    unknown = [a for a in args if a not in ("--check", "--where", "--force") and not a.isdigit()]
    if unknown:
        sys.exit("build-app.py does not know " + " ".join(unknown) +
                 "\n  it takes: nothing, --check, --where <line>, or --force")
    if "--check" in args:
        problem = check()
        if problem:
            sys.exit(problem)
        print("index.html matches src/ (" + str(len(pieces())) + " files)")
    elif "--where" in args:
        at = args.index("--where") + 1
        if at >= len(args) or not args[at].isdigit() or int(args[at]) < 1:
            sys.exit("usage: python3 build-app.py --where <line number in index.html>")
        spot = where(parts(), int(args[at]))
        if not spot:
            sys.exit("index.html built from src/ has fewer lines than " + args[at])
        print("index.html line " + args[at] + " is " + spot)
    else:
        print(build(force="--force" in args))
