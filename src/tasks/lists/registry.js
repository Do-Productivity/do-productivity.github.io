  // ── List registry ────────────────────────────────────────
  // Lists the user adds live here; their tasks go in dia_todo_list_<id>_v1.
  // Definitions carry id/mt/deleted so the ordinary merge handles them, which
  // is what lets a list created on the phone appear on the Mac.
  var CUSTOM_KEY = "dia_todo_customlists_v1";

  var TINTS = {
    red:    { a: "#d4694f", b: "#ab3a26", solid: "#c8553d" },
    blue:   { a: "#4d82a8", b: "#2b5472", solid: "#3d6b8c" },
    green:  { a: "#5fa675", b: "#376d46", solid: "#4a8a5c" },
    amber:  { a: "#d59a3f", b: "#935f10", solid: "#b3701f" },
    violet: { a: "#8f74b5", b: "#584080", solid: "#735a99" },
    teal:   { a: "#4fa3a0", b: "#246b69", solid: "#358a87" }
  };
  // More colours (1.4). They are kept as the colour itself, not a name, so
  // a phone still on 1.3 shows them too (it already understands a mixed
  // colour) instead of falling back to amber.
  var MORE_TINTS = ["#b8577a", "#8e4a7e", "#4b5ea8", "#3f8fc4", "#2e4a6b", "#2f6b45",
                    "#7d8a3a", "#b08d57", "#a0522d", "#e0773a", "#5d6b7a", "#3f3b38"];
  // every colour on offer, as [value, how to paint it]
  function tintChoices() {
    return Object.keys(TINTS).map(function (n) { return [n, TINTS[n].solid]; })
      .concat(MORE_TINTS.map(function (h) { return [h, h]; }));
  }

  // A list's colour is either one of the presets above or a hex the person
  // mixed themselves. Both end up as the same {a, b, solid} shape, so every
  // place that paints a card or a panel stays unaware of which it got.
  function tint(v) {
    if (typeof v === "string" && v.charAt(0) === "#" && (v.length === 7 || v.length === 4)) {
      var hex = v.length === 4
        ? "#" + v[1] + v[1] + v[2] + v[2] + v[3] + v[3]
        : v;
      return { a: shade(hex, 0.16), b: shade(hex, -0.28), solid: hex };
    }
    return TINTS[v] || TINTS.amber;
  }

  // How light a card's colour reads to the eye (0 black … 1 white), past
  // which a bookmark on it is drawn dark rather than light. Given the top
  // colour of the card, where the bookmark hangs.
  function coatIsLight(hex) {
    if (typeof hex !== "string" || !/^#[0-9a-f]{6}$/i.test(hex)) return false;
    var n = parseInt(hex.slice(1), 16);
    var lin = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(function (v) {
      v /= 255;
      return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2] > 0.3;
  }

  // amt > 0 lifts the colour towards white, < 0 sinks it towards black —
  // enough to make the same gradient the presets have.
  function shade(hex, amt) {
    var n = parseInt(hex.slice(1), 16);
    var c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(function (v) {
      var out = amt > 0 ? v + (255 - v) * amt : v * (1 + amt);
      return Math.max(0, Math.min(255, Math.round(out)));
    });
    return "#" + c.map(function (v) {
      return (v + 0x100).toString(16).slice(1);
    }).join("");
  }

