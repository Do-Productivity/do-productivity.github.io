  // ── A QR code, drawn here (1.3) ──────────────────────────
  // The recovery key is saved as a page with a QR code on it. The code is
  // made on the device, by this, so the key is never handed to a service
  // that draws QR codes. Byte mode, error correction M, versions 1 to 10
  // (up to 213 characters), which is all the recovery link needs.
  // qrMatrix(text) answers the grid as rows of true (dark) and false, or
  // null if the text is too long; qrSvg(text) answers it as an SVG picture.
  var qrMatrix = (function () {
    // [check codewords per block, blocks, data codewords, more blocks, data codewords] at level M
    var BLOCKS = [null, [10, 1, 16, 0, 0], [16, 1, 28, 0, 0], [26, 1, 44, 0, 0], [18, 2, 32, 0, 0], [24, 2, 43, 0, 0],
                  [16, 4, 27, 0, 0], [18, 4, 31, 0, 0], [22, 2, 38, 2, 39], [22, 3, 36, 2, 37], [26, 4, 43, 1, 44]];
    var ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
    var EXP = [], LOG = [];
    (function () { var x = 1; for (var i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; } })();
    function mul(a, b) { return a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0; }
    function checkWords(data, n) {
      var gen = [1], i, j;
      for (i = 0; i < n; i++) {
        var next = [];
        for (j = 0; j <= gen.length; j++) next[j] = (j < gen.length ? mul(gen[j], EXP[i]) : 0) ^ (j > 0 ? gen[j - 1] : 0);
        gen = next;
      }
      // gen[j] is the coefficient of x^j; the leading one (x^n) is 1
      var rem = [];
      for (i = 0; i < n; i++) rem[i] = 0;
      for (i = 0; i < data.length; i++) {
        var f = data[i] ^ rem[0];
        rem.shift(); rem.push(0);
        for (j = 0; j < n; j++) rem[j] ^= mul(gen[n - 1 - j], f);
      }
      return rem;
    }
    function dataWords(v) { var b = BLOCKS[v]; return b[1] * b[2] + b[3] * b[4]; }

    function codewords(bytes, v) {
      var bits = [], i, j;
      function put(value, n) { for (var k = n - 1; k >= 0; k--) bits.push((value >>> k) & 1); }
      put(4, 4); put(bytes.length, v < 10 ? 8 : 16);
      for (i = 0; i < bytes.length; i++) put(bytes[i], 8);
      var room = dataWords(v) * 8;
      put(0, Math.min(4, room - bits.length));
      while (bits.length % 8) bits.push(0);
      for (var pad = 0xec; bits.length < room; pad ^= 0xec ^ 0x11) put(pad, 8);
      var words = [];
      for (i = 0; i < bits.length; i += 8) { var w = 0; for (j = 0; j < 8; j++) w = (w << 1) | bits[i + j]; words.push(w); }
      // cut into blocks, give each its check words, then deal them out a word at a time
      var b = BLOCKS[v], blocks = [], checks = [], at = 0;
      for (i = 0; i < b[1] + b[3]; i++) {
        var len = i < b[1] ? b[2] : b[4], block = words.slice(at, at + len);
        at += len; blocks.push(block); checks.push(checkWords(block, b[0]));
      }
      var out = [];
      for (j = 0; j < Math.max(b[2], b[4]); j++) for (i = 0; i < blocks.length; i++) if (j < blocks[i].length) out.push(blocks[i][j]);
      for (j = 0; j < b[0]; j++) for (i = 0; i < checks.length; i++) out.push(checks[i][j]);
      return out;
    }

    function build(words, v, mask) {
      var size = 17 + 4 * v, m = [], fn = [], x, y, i, j;
      for (y = 0; y < size; y++) { m[y] = []; fn[y] = []; for (x = 0; x < size; x++) { m[y][x] = false; fn[y][x] = false; } }
      function set(x, y, dark) { m[y][x] = !!dark; fn[y][x] = true; }
      function finder(cx, cy) {
        for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) {
          var xx = cx + dx, yy = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
          if (xx >= 0 && xx < size && yy >= 0 && yy < size) set(xx, yy, d !== 2 && d !== 4);
        }
      }
      for (i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
      finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
      var al = ALIGN[v];
      for (i = 0; i < al.length; i++) for (j = 0; j < al.length; j++) {
        if ((i === 0 && j === 0) || (i === 0 && j === al.length - 1) || (i === al.length - 1 && j === 0)) continue;
        for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) set(al[i] + dx, al[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
      function format(mk) {
        var data = mk, rem = data;        // level M is 00, so the five bits are the mask alone
        for (var k = 0; k < 10; k++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
        var bits = ((data << 10) | rem) ^ 0x5412;
        function bit(n) { return ((bits >>> n) & 1) === 1; }
        for (k = 0; k <= 5; k++) set(8, k, bit(k));
        set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
        for (k = 9; k < 15; k++) set(14 - k, 8, bit(k));
        for (k = 0; k < 8; k++) set(size - 1 - k, 8, bit(k));
        for (k = 8; k < 15; k++) set(8, size - 15 + k, bit(k));
        set(8, size - 8, true);
      }
      format(0);                           // reserves the squares; the real bits go in below
      if (v >= 7) {
        var rem = v;
        for (i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
        var vbits = (v << 12) | rem;
        for (i = 0; i < 18; i++) {
          var dark = ((vbits >>> i) & 1) === 1, a = size - 11 + i % 3, b = Math.floor(i / 3);
          set(a, b, dark); set(b, a, dark);
        }
      }
      var n = 0, total = words.length * 8;
      for (var right = size - 1; right >= 1; right -= 2) {
        if (right === 6) right = 5;
        for (var vert = 0; vert < size; vert++) for (j = 0; j < 2; j++) {
          x = right - j; y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
          if (!fn[y][x] && n < total) { m[y][x] = ((words[n >>> 3] >>> (7 - (n & 7))) & 1) === 1; n++; }
        }
      }
      for (y = 0; y < size; y++) for (x = 0; x < size; x++) {
        if (fn[y][x]) continue;
        var flip = mask === 0 ? (x + y) % 2 === 0 : mask === 1 ? y % 2 === 0 : mask === 2 ? x % 3 === 0 : mask === 3 ? (x + y) % 3 === 0
                 : mask === 4 ? (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0 : mask === 5 ? (x * y) % 2 + (x * y) % 3 === 0
                 : mask === 6 ? ((x * y) % 2 + (x * y) % 3) % 2 === 0 : ((x + y) % 2 + (x * y) % 3) % 2 === 0;
        if (flip) m[y][x] = !m[y][x];
      }
      format(mask);
      return m;
    }

    // how hard a grid is to read: the standard's four counts; lower is better
    function penalty(m) {
      var size = m.length, score = 0, x, y, run, dark = 0;
      function lines(get) {
        for (var a = 0; a < size; a++) {
          run = 1;
          for (var b = 1; b < size; b++) {
            if (get(a, b) === get(a, b - 1)) { run++; if (run === 5) score += 3; else if (run > 5) score++; } else run = 1;
          }
          for (b = 0; b + 10 < size; b++) {
            var p = [];
            for (var k = 0; k < 11; k++) p.push(get(a, b + k) ? 1 : 0);
            var s = p.join("");
            if (s === "10111010000" || s === "00001011101") score += 40;
          }
        }
      }
      lines(function (a, b) { return m[a][b]; });
      lines(function (a, b) { return m[b][a]; });
      for (y = 0; y < size - 1; y++) for (x = 0; x < size - 1; x++) {
        var c = m[y][x];
        if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) score += 3;
      }
      for (y = 0; y < size; y++) for (x = 0; x < size; x++) if (m[y][x]) dark++;
      score += Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
      return score;
    }

    return function (text) {
      var bytes = [], i, enc = unescape(encodeURIComponent(String(text)));
      for (i = 0; i < enc.length; i++) bytes.push(enc.charCodeAt(i));
      var v = 0;
      for (i = 1; i <= 10; i++) if (bytes.length <= dataWords(i) - (i < 10 ? 2 : 3)) { v = i; break; }
      if (!v) return null;
      var words = codewords(bytes, v), best = null, low = Infinity;
      for (var mask = 0; mask < 8; mask++) {
        var m = build(words, v, mask), p = penalty(m);
        if (p < low) { low = p; best = m; }
      }
      return best;
    };
  })();

  // The grid as an SVG picture: one path, a quiet border four squares wide
  // (scanners need it), black on white whatever the page's colours are.
  function qrSvg(text, px) {
    var m = qrMatrix(text);
    if (!m) return "";
    var n = m.length, d = "", x, y;
    for (y = 0; y < n; y++) for (x = 0; x < n; x++) {
      if (!m[y][x]) continue;
      var w = 1;
      while (x + w < n && m[y][x + w]) w++;
      d += "M" + (x + 4) + " " + (y + 4) + "h" + w + "v1h-" + w + "z";
      x += w - 1;
    }
    var side = n + 8;
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + side + " " + side + '" width="' + (px || 220) + '" height="' + (px || 220) +
           '" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="' + side + '" height="' + side + '" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
  }
