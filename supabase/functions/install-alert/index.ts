// A new phone opened Do. for the first time: tell the owner's iPhone (15 Dec 2026).
//
// The database calls this, never the app. When the app's counting
// (src/app/counts.js) sends a phone's first "app_opened" on a fresh install
// (n = 0, m = 1), a trigger on public.usage_events (supabase-part-10-install-
// alerts.sql) keeps the phone's random number in public.install_alerts, so each
// phone is told once, and posts here with the shared key INSTALL_ALERT_KEY.
// A reinstall on the same phone keeps its number (Keychain), so it is not news.
//
// What the alert says: the country part of the phone's language setting (a
// setting, not a place), the app's language and version. Never who: the
// server does not know.
//
// Deploy with JWT checking off (the key is the check):
//   supabase functions deploy install-alert --no-verify-jwt
// To check it reaches the phone, POST {"test": true} with the key.

import { tellOwner } from "../_shared/owner-alert.ts";

function flag(a2: string): string {
  return /^[A-Z]{2}$/.test(a2) ? String.fromCodePoint(...[...a2].map((c) => 0x1f1a5 + c.charCodeAt(0))) + " " : "";
}
function place(a2: string): string {
  if (!/^[A-Z]{2}$/.test(a2)) return "country not set";
  try { return new Intl.DisplayNames(["en"], { type: "region" }).of(a2) || a2; } catch (_) { return a2; }
}
function language(l: string): string {
  if (!/^[a-z]{2}$/.test(l)) return "";
  try { return new Intl.DisplayNames(["en"], { type: "language" }).of(l) || l; } catch (_) { return l; }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("", { status: 405 });
  const key = (Deno.env.get("INSTALL_ALERT_KEY") || "").trim();
  if (key.length < 32 || req.headers.get("x-alert-key") !== key) return new Response("", { status: 403 });
  let b: Record<string, unknown> = {};
  try { b = await req.json(); } catch (_) { return new Response("", { status: 400 }); }
  const c = String(b.country || "").toUpperCase().slice(0, 2);
  const parts = [flag(c) + place(c), language(String(b.lang || "").toLowerCase()), String(b.version || "").slice(0, 24)].filter((x) => x);
  const alert = b.test === true
    ? { title: "📲 Test: install alerts are on", body: parts.join(" · ") + " (not a real install)" }
    : { title: "📲 New install" + (Number(b.today) > 1 ? " · " + Number(b.today) + " today" : ""), body: parts.join(" · ") };
  const apple = await tellOwner(alert, "do-installs");
  return new Response(JSON.stringify({ apple }), { status: 200, headers: { "Content-Type": "application/json" } });
});
