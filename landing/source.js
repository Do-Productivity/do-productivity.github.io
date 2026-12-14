// Tells Apple which ad brought a visitor, so App Store Connect → Campaigns can
// count downloads (and sales) per ad source without any tracking in the app.
//
// An ad link such as /?utm_source=youtube&utm_content=student-gulf turns every
// App Store button on the page from ct=website into ct=youtube-student-gulf.
// Nothing is stored about the person and nothing is sent anywhere: only the
// App Store link changes. The tag is kept for this browser tab only, so it
// survives a visit to the tutorial and back.
(function () {
  var KEY = "do-ct";
  var clean = function (s) {
    return String(s || "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  };
  var ct = "";
  try {
    var q = new URLSearchParams(location.search);
    var src = clean(q.get("utm_source"));
    if (src) {
      var extra = clean(q.get("utm_content"));
      ct = (extra ? src + "-" + extra : src).slice(0, 40); // Apple allows 40 characters
      sessionStorage.setItem(KEY, ct);
    } else {
      ct = sessionStorage.getItem(KEY) || "";
    }
  } catch (e) { /* private mode or an old browser: keep ct=website */ }
  if (!ct) return;

  var apply = function () {
    var links = document.querySelectorAll('a[href*="apps.apple.com/app/apple-store/"]');
    for (var i = 0; i < links.length; i++) {
      try {
        var u = new URL(links[i].href);
        u.searchParams.set("ct", ct);
        links[i].href = u.toString();
      } catch (e) {}
    }
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", apply);
  else apply();
})();
