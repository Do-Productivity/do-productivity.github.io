#!/usr/bin/env python3
"""Draw what iOS shows while Do. opens, in light and in dark (1.5).

Until 1.5 this was Capacitor's own placeholder: a 2732 px square picture,
white, with Capacitor's blue mark. A launch picture that large is more than
iOS will draw for a launch screen, and it silently shows black instead, so
in practice people saw a black screen.

Now the launch screen is the page Do. opens onto: a plain paper colour
(the colour set LaunchPaper) with a small "Do." in the middle, in Iowan Old
Style Bold (the app's --serif) and the full stop drawn as a red dot, as on
the icon. Each has a light and a dark version; iOS picks by the iPhone's
setting. The word is a small picture on a clear background, so it stays
well inside what iOS will draw.

    python3 make-splash.py
"""
import pathlib, json
from PIL import Image, ImageDraw, ImageFont

HERE = pathlib.Path(__file__).resolve().parent
ASSETS = HERE / "ios" / "App" / "App" / "Assets.xcassets"
SET = ASSETS / "Splash.imageset"
COLOR = ASSETS / "LaunchPaper.colorset"
PAPER = {"light": (0xf7, 0xf3, 0xe9), "dark": (0x1b, 0x18, 0x14)}
WORD = {"light": ((0x2b, 0x26, 0x20), (0xc8, 0x55, 0x3d)),
        "dark":  ((0xed, 0xe6, 0xd9), (0xe2, 0x76, 0x5f))}
PX = 230            # the font, in pixels at 3x: about 77 points on the phone

def bold_serif(px):
    path = "/System/Library/Fonts/Supplemental/Iowan Old Style.ttc"
    for i in range(8):
        try:
            f = ImageFont.truetype(path, px, index=i)
        except OSError:
            break
        if f.getname()[1].lower() == "bold":
            return f
    return ImageFont.truetype(path, px)

def word(ink, red):
    f = bold_serif(PX)
    probe = ImageDraw.Draw(Image.new("RGBA", (1, 1)))
    l, t, r, b = probe.textbbox((0, 0), "Do", font=f)
    dot = int((b - t) * 0.22)
    gap = int(dot * 0.35)
    pad = 12
    w, h = (r - l) + gap + dot + 2 * pad, (b - t) + 2 * pad
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.text((pad - l, pad - t), "Do", font=f, fill=ink + (255,))
    dx, base = pad + (r - l) + gap, pad + (b - t)
    d.ellipse((dx, base - dot, dx + dot, base), fill=red + (255,))
    return im

for old in SET.glob("*.png"):
    old.unlink()
for look in ("light", "dark"):
    word(*WORD[look]).save(SET / f"splash-{look}.png", optimize=True)
dark = [{"appearance": "luminosity", "value": "dark"}]
(SET / "Contents.json").write_text(json.dumps({
    "images": [
        {"idiom": "universal", "filename": "splash-light.png", "scale": "3x"},
        {"idiom": "universal", "filename": "splash-dark.png", "scale": "3x", "appearances": dark},
    ],
    "info": {"version": 1, "author": "xcode"},
}, indent=2) + "\n")

def colour(rgb):
    return {"color-space": "srgb", "components": {
        "red": "0x%02X" % rgb[0], "green": "0x%02X" % rgb[1], "blue": "0x%02X" % rgb[2], "alpha": "1.000"}}
COLOR.mkdir(exist_ok=True)
(COLOR / "Contents.json").write_text(json.dumps({
    "colors": [
        {"idiom": "universal", "color": colour(PAPER["light"])},
        {"idiom": "universal", "appearances": dark, "color": colour(PAPER["dark"])},
    ],
    "info": {"version": 1, "author": "xcode"},
}, indent=2) + "\n")
print("launch screen: word and paper colour written, light and dark")
