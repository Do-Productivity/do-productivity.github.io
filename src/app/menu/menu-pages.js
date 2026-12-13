
  // ── The Menu's pages (1.4) ───────────────────────────────
  // The Menu opens on one short page: switches for what can be on or off,
  // and a row for everything else. A row opens its page, which has
  // "‹ Menu" at the top to come back. The pages hold the same parts the
  // long Menu had, so everything that worked there works here.
  var menuShown = "root";
  function menuGo(page) {
    var sheet = document.querySelector("#sync-modal .menu-sheet");
    if (!sheet) return;
    if (!sheet.querySelector('.menu-page[data-page="' + page + '"]')) page = "root";
    menuShown = page;
    sheet.setAttribute("data-page", page);
    sheet.scrollTop = 0;
    menuPaint();
    if (page === "inbox" && typeof inboxShown === "function") inboxShown();
    if (page === "refer" && typeof referShown === "function") referShown();   // Give & get is live while open (1.7)
    // the page's title is where a screen reader starts
    var h = sheet.querySelector('.menu-page[data-page="' + page + '"] h2');
    if (h && page !== "root") { h.setAttribute("tabindex", "-1"); try { h.focus({ preventScroll: true }); } catch (e) {} }
  }
  function menuShownOn(id) {
    var e = document.getElementById(id);
    if (!e) return false;
    for (var n = e; n && n.id !== "sync-modal"; n = n.parentElement) {
      if (n.classList && n.classList.contains("menu-page")) break;
      if (n.style && n.style.display === "none") return false;
    }
    return true;
  }
  // The main page mirrors what the pages under it hold.
  function menuPaint() {
    // only what differs is written, so painting does not wake the watcher below again
    var on = function (id, yes) { var e = document.getElementById(id), v = yes ? "" : "none"; if (e && e.style.display !== v) e.style.display = v; };
    // in the words of the app's language, so the page is not written over again and again (1.5)
    var put = function (e, t) { t = T(t); if (e && e.textContent !== t) e.textContent = t; };
    var native = NATIVE;
    var g = document.getElementById("menu-group-device");
    put(g, native ? "On this iPhone" : "On this device");
    // sync: a switch while private sync is offered; otherwise its page only
    var syncable = menuShownOn("vault-box") && typeof cloudConfigured === "function" && cloudConfigured();
    on("menu-sync-row", syncable);
    var sw = document.getElementById("menu-sync-switch"), active = typeof vaultActive === "function" && vaultActive();
    if (sw && sw.checked !== !!active) sw.checked = !!active;
    var sub = document.getElementById("menu-sync-sub");
    put(sub, active ? "On. Your lists are scrambled before they leave" : "Same lists on all your devices");
    on("menu-keycloud-row", menuShownOn("keycloud-box"));
    var dsub = document.getElementById("menu-devices-sub");
    put(dsub, active ? "Add a device, recovery key" : "Join with a code, recovery key");
    // membership, founding seats, referrals: a row only where the section is offered
    on("menu-go-member", menuShownOn("membership"));
    on("menu-go-founders", menuShownOn("member-box"));
    on("menu-go-refer", menuShownOn("referral-box"));
    var rsub = document.getElementById("menu-refer-sub"), joined = typeof refJoined === "function" ? refJoined() : 0;
    put(rsub, joined === 1 ? "1 friend joined with your code" : joined ? joined + " friends joined with your code" : "A free month for a friend, and one for you");
    var msub = document.getElementById("menu-member-sub");
    if (msub && typeof membership === "object") {
      put(msub, { lifetime: "Founding member", subscribed: /^team/.test(membership.plan || "") ? "Team plan" : "Subscribed",
                           free: "Free plan" }[membership.state] || "");
    }
    var fsub = document.getElementById("menu-founders-sub");
    if (fsub) {
      var no = document.getElementById("founder-no"), cnt = document.getElementById("founder-count");
      var seat = menuShownOn("founder-on") && no && no.textContent;
      var m = cnt && /(\d+)\s+of\s+(\d+)/.exec(cnt.textContent || "");
      put(fsub, seat ? "Seat No. " + seat : m ? m[1] + " of " + m[2] : "");
    }
    on("rate-row", NATIVE || menuShownOn("rate-row"));
    if (typeof inboxCount === "function") inboxCount();   // the number only; the page itself redraws when the notifications change
  }
  (function () {
    var modal = document.getElementById("sync-modal"), sheet = modal && modal.querySelector(".menu-sheet");
    if (!sheet) return;
    sheet.addEventListener("click", function (e) {
      var b = e.target && e.target.closest ? e.target.closest("[data-go]") : null;
      if (!b || !sheet.contains(b)) return;
      e.preventDefault();
      menuGo(b.getAttribute("data-go"));
    });
    // Escape on a page goes back to the main page first
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && modal.classList.contains("show") && menuShown !== "root") { e.stopImmediatePropagation(); menuGo("root"); }
    }, true);
    // The sync switch. On: its page, where this device starts syncing or
    // joins the others (the switch turns on once it has). Off: asked first.
    var sw = document.getElementById("menu-sync-switch");
    sw.addEventListener("change", function () {
      if (sw.checked) { sw.checked = false; menuGo("devices"); return; }
      if (!confirm("Stop syncing on this device?\n\nYour lists stay on it, and your other devices keep syncing.")) { sw.checked = true; return; }
      document.getElementById("vault-stop-btn").click();
      menuPaint();
    });
    // what the pages show changes as things load: the main page follows
    var queued = false;
    var inboxUl = document.getElementById("inbox-list");
    new MutationObserver(function (recs) {
      // the notifications list redrawing itself is not news for the main page
      if (inboxUl && recs.every(function (r) { return inboxUl.contains(r.target) || r.target.id === "inbox-empty" || r.target.id === "inbox-clear" || r.target.id === "inbox-row-count"; })) return;
      if (queued) return;
      queued = true;
      requestAnimationFrame(function () { queued = false; if (modal.classList.contains("show")) menuPaint(); });
    }).observe(sheet, { attributes: true, attributeFilter: ["style"], childList: true, subtree: true, characterData: true });
  })();
