  // ── Tell us what would help (1.6) ────────────────────────
  // A short question in the Menu, for people who stopped using Do. or never
  // really started. The answer goes as an email the person sends themselves:
  // Send opens their own mail app with the words already in it, so nothing
  // leaves the phone unless they press send there. No server, no account.
  var TELLUS_TO = "hello.doproductivity@gmail.com";
  (function () {
    var picks = document.getElementById("tu-picks"), text = document.getElementById("tu-text"), send = document.getElementById("tu-send");
    if (!picks || !text || !send) return;
    function chosen() {
      return [].filter.call(picks.querySelectorAll(".tu-pick"), function (b) { return b.getAttribute("aria-pressed") === "true"; })
        .map(function (b) { return b.textContent; });
    }
    // the email is written in the words the person saw, and ends with what
    // helps to answer it: which Do., where, in which language. Nothing else.
    function mail() {
      var c = chosen(), words = text.value.replace(/\s+$/, "");
      var where = NATIVE ? "iPhone app" : "web";
      var body = (c.length ? c.join(", ") + "\n\n" : "") + (words ? words + "\n\n" : "") +
        "—\nDo. " + NEWS_VERSION + " (" + BUILD + "), " + where + ", " + LANG;
      return "mailto:" + TELLUS_TO + "?subject=" + encodeURIComponent(T("What would help")) + "&body=" + encodeURIComponent(body);
    }
    function paint() {
      var any = chosen().length || text.value.trim();
      send.setAttribute("aria-disabled", any ? "false" : "true");
      send.href = mail();
    }
    picks.addEventListener("click", function (e) {
      var b = e.target.closest(".tu-pick");
      if (!b) return;
      b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") === "true" ? "false" : "true");
      paint();
    });
    text.addEventListener("input", paint);
    send.addEventListener("click", function (e) {
      if (send.getAttribute("aria-disabled") === "true") { e.preventDefault(); return; }
      send.href = mail();
      // the words stay until the mail app has them; then the page is ready for next time
      setTimeout(function () {
        text.value = "";
        [].forEach.call(picks.querySelectorAll(".tu-pick"), function (b) { b.setAttribute("aria-pressed", "false"); });
        paint();
        flashStatus("Thank you. Your email app has your words, ready to send.");
      }, 600);
    });
    paint();
  })();
