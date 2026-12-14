#!/usr/bin/env python3
"""Turn lang/<code>.json (English wording -> that language) into lang/<code>.js.

The app loads lang/<code>.js before the page is drawn (lang/pick.js picks
which). The .json files are the source; edit those and run this again.

Each pack is checked as it is written:
  - every {placeholder} in the English is in the translation, once, and no new ones
  - every HTML tag in the English is in the translation
  - nothing is empty
A key that fails is left out of the pack (the app then shows the English for
it) and is listed, so a mistake never puts broken text on screen.
"""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
LANG = ROOT / "lang"
LOCALES = {
    "ar": "ar-u-nu-latn", "es": "es-ES", "fr": "fr-FR", "de": "de-DE", "pt": "pt-BR",
    "it": "it-IT", "ja": "ja-JP", "ko": "ko-KR", "zh": "zh-CN", "tr": "tr-TR",
}
PH = re.compile(r"\{_?[A-Za-z0-9]+\}")
# bits of sentences split by the page's markup: on their own they would turn
# every "to" or "on" anywhere in the app into something else, so never in a pack
NEVER = {"(the", ", set", ", then", "Do", "Turn", "is", "on", "to", "exactly", "iPhone", "\u2705 Sync is"}
TAG = re.compile(r"<\s*(/?)\s*([a-zA-Z]+)[^>]*>")


def tags(s):
    return sorted((m.group(1) + m.group(2).lower()) for m in TAG.finditer(s))


def check(en, tr):
    if not isinstance(tr, str) or not tr.strip():
        return "empty"
    if sorted(PH.findall(en)) != sorted(PH.findall(tr)):
        return "placeholders %s -> %s" % (PH.findall(en), PH.findall(tr))
    if tags(en) != tags(tr):
        return "tags differ"
    return None


def build(code):
    src = LANG / (code + ".json")
    data = json.loads(src.read_text("utf-8"))
    keep, bad = {}, []
    for en, tr in data.items():
        if en in NEVER:
            continue
        if isinstance(tr, str):
            # the spaces at either end are the English's, whatever the translation had
            tr = en[:len(en) - len(en.lstrip())] + tr.strip() + en[len(en.rstrip()):]
        if code == "ar" and isinstance(tr, str):
            # "Do." inside right-to-left words: a left-to-right mark keeps its full stop beside the "o"
            tr = re.sub(r"Do\.(?!\u200e)", "Do.\u200e", tr)
        why = check(en, tr)
        if why:
            bad.append((en, why))
        elif tr != en:
            keep[en] = tr
    pack = {"code": code, "locale": LOCALES[code], "s": keep}
    out = LANG / (code + ".js")
    out.write_text("/* made by build-lang.py from lang/%s.json: edit that, not this */\n"
                   "window.DO_LANG_PACK = %s;\n" % (code, json.dumps(pack, ensure_ascii=False, separators=(",", ":"))), "utf-8")
    print("%s: %d strings, %d left out" % (code, len(keep), len(bad)))
    for en, why in bad[:20]:
        print("   - %r: %s" % (en[:70], why))
    return not bad


# ── the iPhone's own words: widgets and permission prompts ──
# lang/native.json: {code: {"infoplist": {NSKey: text}, "widget": {English: text}}}
NATIVE = ROOT / "native" / "ios" / "App"
APPLE = {"ar": "ar", "es": "es", "fr": "fr", "de": "de", "pt": "pt-BR", "it": "it", "ja": "ja", "ko": "ko", "zh": "zh-Hans", "tr": "tr"}
SWIFT_LOCALE = {"ar": "ar@numbers=latn", "es": "es_ES", "fr": "fr_FR", "de": "de_DE", "pt": "pt_BR", "it": "it_IT",
                "ja": "ja_JP", "ko": "ko_KR", "zh": "zh_Hans_CN", "tr": "tr_TR"}


def swift_str(s):
    return '"' + s.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n") + '"'


def build_native():
    src = LANG / "native.json"
    if not src.exists():
        return True
    data = json.loads(src.read_text("utf-8"))
    ok = True
    rows = []
    for code in sorted(data):
        words = {}
        for en, tr in sorted(data[code].get("widget", {}).items()):
            why = check(en, tr)
            if why:
                ok = False
                print("   widget %s %r: %s" % (code, en, why))
            elif tr != en:
                words[en] = tr.strip()
        rows.append("        %s: [\n%s\n        ]" % (swift_str(code), ",\n".join(
            "            %s: %s" % (swift_str(k), swift_str(v)) for k, v in words.items())))
        # the permission prompts, in the iPhone's own place for them
        d = NATIVE / "App" / (APPLE[code] + ".lproj")
        d.mkdir(exist_ok=True)
        lines = ["/* made by build-lang.py from lang/native.json */"]
        plist = dict(data[code].get("infoplist", {}))
        # the older name iOS 16 and before ask for: the same words
        if "NSCalendarsFullAccessUsageDescription" in plist:
            plist.setdefault("NSCalendarsUsageDescription", plist["NSCalendarsFullAccessUsageDescription"])
        for k, v in sorted(plist.items()):
            lines.append('"%s" = %s;' % (k, swift_str(v.strip())))
        (d / "InfoPlist.strings").write_text("\n".join(lines) + "\n", "utf-8")
        # The same words for what iOS draws itself (1.7): Edit Widget on the
        # configurable widgets reads its labels from the extension's own
        # Localizable.strings, in the iPhone's language.
        w = NATIVE / "TodoWidget" / (APPLE[code] + ".lproj")
        w.mkdir(exist_ok=True)
        (w / "Localizable.strings").write_text(
            "/* made by build-lang.py from lang/native.json */\n" +
            "".join("%s = %s;\n" % (swift_str(k), swift_str(v)) for k, v in words.items()), "utf-8")
    locs = ", ".join("%s: %s" % (swift_str(c), swift_str(SWIFT_LOCALE[c])) for c in sorted(data))
    swift = """import Foundation

// Made by build-lang.py from lang/native.json: edit that, not this.
//
// The widgets' words in the app's language (1.5). The language is the one
// picked in the app's Menu (it leaves it in the app group), else the
// iPhone's own order of languages; English when there are no words for it.
enum WL {
    static var code: String {
        var codes: [String] = []
        if let picked = UserDefaults(suiteName: "group.io.github.do-productivity.do.shared")?.string(forKey: "do.lang"),
           !picked.isEmpty { codes.append(picked) }
        codes += Locale.preferredLanguages
        for c in codes {
            let base = String(c.lowercased().prefix(2))
            if base == "en" || table[base] != nil { return base }
        }
        return "en"
    }
    static var locale: Locale { code == "en" ? Locale.current : Locale(identifier: locales[code] ?? code) }
    static func t(_ s: String) -> String { table[code]?[s] ?? s }
    static func f(_ s: String, _ vals: [String: String]) -> String {
        var out = t(s)
        for (k, v) in vals { out = out.replacingOccurrences(of: "{" + k + "}", with: v) }
        return out
    }
    static let locales: [String: String] = [%s]
    static let table: [String: [String: String]] = [
%s
    ]
}
""" % (locs, ",\n".join(rows))
    (NATIVE / "TodoWidget" / "WidgetWords.swift").write_text(swift, "utf-8")
    print("native: %d languages" % len(data))
    return ok


if __name__ == "__main__":
    codes = sys.argv[1:] or sorted(p.stem for p in LANG.glob("*.json") if p.stem in LOCALES)
    ok = all([build(c) for c in codes]) and (bool(sys.argv[1:]) or build_native())
    sys.exit(0 if ok else 1)
