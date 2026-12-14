#!/usr/bin/env python3
"""Add the share card (TodoShare) to the Capacitor Xcode project (1.7).

"Share, Do." in another app's share sheet is an app extension of its own. Like
add-widget-target.py this is the memory of how it was wired in, for the day
`npx cap add ios` makes the project again. Safe to run as often as you like.

It copies the entries of TodoPush, the other small extension, under ids of its
own, so the two sign, build and are embedded the same way, and then gives the
copy its own files. Needs nothing installed.

    python3 native/add-share-target.py
"""

import pathlib
import re
import sys

PROJ = pathlib.Path(__file__).resolve().parent / "ios" / "App" / "App.xcodeproj" / "project.pbxproj"
OLD, NEW = "B2D0C0DE5A15", "D4E0C0DE5A17"
WORDS = "C3D0C0DE5A15000000000001"       # TodoWidget/WidgetWords.swift, the words in every language
BRIDGE = ("000000000004", "00000000000E")  # PushBridge.swift belongs to the app, not to TodoPush
text = PROJ.read_text("utf-8")
if "TodoShare" in text:
    sys.exit("the project already has the share card — nothing to change")
if "/* TodoPush */ = {" not in text:
    sys.exit("TodoPush is not in the project, so there is nothing to copy from")


def mine(chunk):
    return (chunk.replace(OLD, NEW).replace("TodoPush", "TodoShare")
            .replace("NotificationService.swift", "ShareViewController.swift"))


out, lines, i = [], text.split("\n"), 0
while i < len(lines):
    line = lines[i]
    m = re.match(r"\t\t" + OLD + r"(\w{12}) (/\*.*?\*/ )?= \{", line)
    if m and m.group(1) not in BRIDGE:
        j = i                                          # a whole object, one line or many
        while not (lines[j].endswith("};") and (j == i or lines[j] == "\t\t};")):
            j += 1
        block = lines[i:j + 1]
        out += block + mine("\n".join(block)).split("\n")
        i = j + 1
        continue
    m = re.match(r"\t+" + OLD + r"(\w{12}) /\*.*\*/,$", line)
    out.append(line)
    if m and m.group(1) not in BRIDGE:                 # its place in a list somebody else keeps
        out.append(mine(line))
    i += 1
text = "\n".join(out)


def once(a, b):
    global text
    if text.count(a) != 1:
        sys.exit("the project is not laid out as expected near: " + a[:90])
    text = text.replace(a, b)


def build(n, ref, name, kind):
    return '\t\t%s%s /* %s in %s */ = {isa = PBXBuildFile; fileRef = %s /* %s */; };\n' % (NEW, n, name, kind, ref, name)


def entry(n, name, kind):
    return "\t\t\t\t%s%s /* %s in %s */,\n" % (NEW, n, name, kind)


SHARED, READER = NEW + "0000000000A1", NEW + "0000000000A2"
once("/* Begin PBXBuildFile section */\n", "/* Begin PBXBuildFile section */\n" +
     build("0000000000B1", SHARED, "TodoShare/SharedIn.swift", "Sources") +
     build("0000000000B2", SHARED, "TodoShare/SharedIn.swift", "Sources") +
     build("0000000000B3", READER, "TodoShare/reading.js", "Resources") +
     build("0000000000B4", WORDS, "TodoWidget/WidgetWords.swift", "Sources") +
     build("0000000000B5", NEW + "0000000000A3", "PasteBridge.swift", "Sources"))
once("/* Begin PBXFileReference section */\n", "/* Begin PBXFileReference section */\n" +
     '\t\t%s /* TodoShare/SharedIn.swift */ = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = TodoShare/SharedIn.swift; sourceTree = "<group>"; };\n' % SHARED +
     '\t\t%s /* TodoShare/reading.js */ = {isa = PBXFileReference; lastKnownFileType = sourcecode.javascript; path = TodoShare/reading.js; sourceTree = "<group>"; };\n' % READER +
     '\t\t%s /* PasteBridge.swift */ = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = PasteBridge.swift; sourceTree = "<group>"; };\n' % (NEW + "0000000000A3"))
src = entry("000000000001", "TodoShare/ShareViewController.swift", "Sources")
once(src, src + entry("0000000000B1", "TodoShare/SharedIn.swift", "Sources") + entry("0000000000B4", "TodoWidget/WidgetWords.swift", "Sources"))
res = entry("000000000002", "TodoShare/PrivacyInfo.xcprivacy", "Resources")
once(res, res + entry("0000000000B3", "TodoShare/reading.js", "Resources"))
push = "\t\t\t\t%s000000000004 /* PushBridge.swift in Sources */,\n" % OLD
once(push, push + entry("0000000000B2", "TodoShare/SharedIn.swift", "Sources") + entry("0000000000B5", "PasteBridge.swift", "Sources"))
ref = "\t\t\t\t%s00000000000B /* TodoShare/ShareViewController.swift */,\n" % NEW
once(ref, ref + "\t\t\t\t%s /* TodoShare/SharedIn.swift */,\n\t\t\t\t%s /* TodoShare/reading.js */,\n" % (SHARED, READER))
ref = "\t\t\t\t%s00000000000E /* PushBridge.swift */,\n" % OLD
once(ref, ref + "\t\t\t\t%s0000000000A3 /* PasteBridge.swift */,\n" % NEW)
PROJ.write_text(text, "utf-8")
print("TodoShare added to the project")
