#!/usr/bin/env python3
"""Add install attribution (AppsFlyer, 1.7) to the Capacitor Xcode project.

`npx cap add ios` regenerates the project from Capacitor's template, and
`cap sync` rewrites CapApp-SPM/Package.swift, so neither is the place for a
package of our own. This script is the memory instead. Idempotent: run it as
often as you like.

What it does to the project:

  App target   + App/Analytics.swift in Sources
               + the AppsFlyerLib package product (AppsFlyerFramework, 6.x)

Plain text edits, no extra tools:
    python3 add-analytics.py
"""

import pathlib
import re
import sys

HERE = pathlib.Path(__file__).resolve().parent
PROJ = HERE / "ios" / "App" / "App.xcodeproj" / "project.pbxproj"

# Fixed ids, so a second run recognises its own work.
FILE_REF = "D0A1A7C5000000000000F001"
BUILD_FILE = "D0A1A7C5000000000000F002"
PKG_REF = "D0A1A7C5000000000000F003"
PROD_DEP = "D0A1A7C5000000000000F004"
PROD_BUILD = "D0A1A7C5000000000000F005"

PKG_URL = "https://github.com/AppsFlyerSDK/AppsFlyerFramework"
PKG_MIN = "6.18.1"
PRODUCT = "AppsFlyerLib"


def insert_after(text, anchor, addition):
    i = text.find(anchor)
    if i < 0:
        sys.exit("anchor not found: " + anchor[:60])
    i += len(anchor)
    return text[:i] + addition + text[i:]


def main():
    t = PROJ.read_text()
    if FILE_REF in t:
        print("already added: nothing to do")
        return

    # 1. Analytics.swift: build file, file reference, group, sources phase
    push_build = re.search(r"\t\t(\w+) /\* PushBridge\.swift in Sources \*/ = \{[^\n]*\n", t).group(0)
    t = t.replace(push_build, push_build +
        "\t\t%s /* Analytics.swift in Sources */ = {isa = PBXBuildFile; fileRef = %s /* Analytics.swift */; };\n"
        "\t\t%s /* %s in Frameworks */ = {isa = PBXBuildFile; productRef = %s /* %s */; };\n"
        % (BUILD_FILE, FILE_REF, PROD_BUILD, PRODUCT, PROD_DEP, PRODUCT), 1)

    push_ref = re.search(r"\t\t(\w+) /\* PushBridge\.swift \*/ = \{isa = PBXFileReference;[^\n]*\n", t).group(0)
    t = t.replace(push_ref, push_ref +
        "\t\t%s /* Analytics.swift */ = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = Analytics.swift; sourceTree = \"<group>\"; };\n"
        % FILE_REF, 1)

    push_id = re.search(r"\t\t(\w+) /\* PushBridge\.swift \*/ = \{isa = PBXFileReference", t).group(1)
    t = t.replace("\t\t\t\t%s /* PushBridge.swift */,\n" % push_id,
                  "\t\t\t\t%s /* PushBridge.swift */,\n\t\t\t\t%s /* Analytics.swift */,\n" % (push_id, FILE_REF), 1)

    push_build_id = re.search(r"\t\t(\w+) /\* PushBridge\.swift in Sources \*/", t).group(1)
    t = t.replace("\t\t\t\t%s /* PushBridge.swift in Sources */,\n" % push_build_id,
                  "\t\t\t\t%s /* PushBridge.swift in Sources */,\n\t\t\t\t%s /* Analytics.swift in Sources */,\n"
                  % (push_build_id, BUILD_FILE), 1)

    # 2. the package: linked into the App target's Frameworks phase
    cap_fw = re.search(r"\t\t\t\t(\w+) /\* CapApp-SPM in Frameworks \*/,\n", t).group(0)
    t = t.replace(cap_fw, cap_fw + "\t\t\t\t%s /* %s in Frameworks */,\n" % (PROD_BUILD, PRODUCT), 1)

    t = insert_after(t, "\t\t\tpackageProductDependencies = (\n\t\t\t\t4D22ABE82AF431CB00220026 /* CapApp-SPM */,\n",
                     "\t\t\t\t%s /* %s */,\n" % (PROD_DEP, PRODUCT))

    t = insert_after(t, "\t\t\tpackageReferences = (\n",
                     "\t\t\t\t%s /* XCRemoteSwiftPackageReference \"AppsFlyerFramework\" */,\n" % PKG_REF)

    remote = ("/* Begin XCRemoteSwiftPackageReference section */\n"
              "\t\t%s /* XCRemoteSwiftPackageReference \"AppsFlyerFramework\" */ = {\n"
              "\t\t\tisa = XCRemoteSwiftPackageReference;\n"
              "\t\t\trepositoryURL = \"%s\";\n"
              "\t\t\trequirement = {\n"
              "\t\t\t\tkind = upToNextMajorVersion;\n"
              "\t\t\t\tminimumVersion = %s;\n"
              "\t\t\t};\n"
              "\t\t};\n"
              "/* End XCRemoteSwiftPackageReference section */\n\n") % (PKG_REF, PKG_URL, PKG_MIN)
    t = t.replace("/* Begin XCSwiftPackageProductDependency section */",
                  remote + "/* Begin XCSwiftPackageProductDependency section */", 1)

    t = insert_after(t, "/* Begin XCSwiftPackageProductDependency section */\n",
                     "\t\t%s /* %s */ = {\n"
                     "\t\t\tisa = XCSwiftPackageProductDependency;\n"
                     "\t\t\tpackage = %s /* XCRemoteSwiftPackageReference \"AppsFlyerFramework\" */;\n"
                     "\t\t\tproductName = %s;\n"
                     "\t\t};\n" % (PROD_DEP, PRODUCT, PKG_REF, PRODUCT))

    PROJ.write_text(t)
    print("added Analytics.swift and the %s package (%s, from %s)" % (PRODUCT, PKG_URL, PKG_MIN))


if __name__ == "__main__":
    main()
