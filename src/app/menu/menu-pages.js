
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
    // 1.8: Devices and recovery, first and plain: whether sync is on, and the two things to do there
    var syncable = menuShownOn("vault-box") && typeof cloudConfigured === "function" && cloudConfigured();
    var active = typeof vaultActive === "function" && vaultActive();
    put(document.getElementById("menu-devices-sub"), active ? "Add a device, save your recovery key" : "Same lists on all your devices");
    var tag = document.getElementById("menu-devices-tag");
    put(tag, !syncable ? "" : active ? "Sync on" : "Sync off");
    if (tag) tag.classList.toggle("on", !!active);
    on("dev-quick", syncable && active && menuShownOn("vault-on"));
    // the switches under Notifications: their heading only when one of them is there
    on("inbox-set-head", ["remind-row", "menu-go-yourday", "teampush-row", "copyoffer-row"].some(function (id) { var e = document.getElementById(id); return e && e.style.display !== "none"; }));
    // membership, founding seats, referrals: a row only where the section is offered
    var hasFounders = menuShownOn("member-box"), hasRefer = menuShownOn("referral-box");
    on("menu-go-member", menuShownOn("membership") || hasFounders || hasRefer);
    on("menu-go-founders", hasFounders);
    on("menu-go-refer", hasRefer);
    on("member-more-head", hasFounders || hasRefer);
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
    // 1.8: the two quick buttons in Devices and recovery do what the buttons further down do, and show them
    function showAt(id) { var e = document.getElementById(id); if (e && e.scrollIntoView) e.scrollIntoView({ block: "center", behavior: "smooth" }); }
    var dqAdd = document.getElementById("dq-add"), dqKey = document.getElementById("dq-key");
    // the code when it comes; if it cannot be made, the message that says why
    if (dqAdd) dqAdd.addEventListener("click", function () {
      document.getElementById("vault-pair-btn").click();
      var tries = 0, t = setInterval(function () {
        var out = document.getElementById("vault-code-out"), msg = document.getElementById("vault-on-msg");
        if (out && out.style.display !== "none") { clearInterval(t); showAt("vault-code-out"); }
        else if ((msg && msg.textContent) || ++tries > 40) { clearInterval(t); showAt("vault-on-msg"); }
      }, 100);
    });
    if (dqKey) dqKey.addEventListener("click", function () { document.getElementById("recover-save-btn").click(); setTimeout(function () { showAt("recover-save-msg"); }, 60); });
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
