// Tells a referrer's iPhone about their code (1.7):
//   "🎁 A friend just joined with your code" when someone enters it in Do.,
//   "🎁 Your free month is ready" when a friend's payment is 14 days old.
//
// Two ways in:
//   { t }    from the friend's app, straight after referral_use accepted a
//            code (t is the sha256 of the friend's token, as given there).
//            The database tells each friend's joining once, and only within
//            a day of it, so calling again does nothing.
//   { due }  from Supabase's clock (see the end of
//            supabase-part-10-referrals17.sql), with the service role key.
// Either way the due pass then runs (at most every 10 minutes, the database
// sees to that): friends who joined from an app older than 1.7, and months
// that have become ready.
//
// Nothing here knows who anyone is. The database hands over push addresses
// kept with a referral code and a count; this function hands Apple the
// words. On the phone, Do.'s notification extension writes them in the
// person's language (NotificationService.swift, RefWords).
//
// Secrets: the same APNS_KEY, APNS_KEY_ID and APNS_TEAM_ID as team-push.
// Deploy with Supabase's own sign-in check off (the app calls with its
// publishable key); the database decides what is news:
//   supabase functions deploy referral-push --no-verify-jwt
// Needs supabase-part-10-referrals17.sql to have been run first.

const BUNDLE_ID = "io.github.do-productivity.do";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
};
const answer = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// Apple's sign-in for push, as in team-push: a short JWT signed with the .p8
// key (ES256), made again every 40 minutes.
let made: { at: number; jwt: string } | null = null;
const b64url = (b: Uint8Array | string) =>
  btoa(typeof b === "string" ? b : String.fromCharCode(...b)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
async function apnsJwt(): Promise<string> {
  if (made && Date.now() - made.at < 40 * 60 * 1000) return made.jwt;
  const pem = Deno.env.get("APNS_KEY") || "", kid = Deno.env.get("APNS_KEY_ID") || "", iss = Deno.env.get("APNS_TEAM_ID") || "";
  if (!pem || !kid || !iss) throw new Error("push is not set up: APNS_KEY, APNS_KEY_ID and APNS_TEAM_ID are needed");
  const der = Uint8Array.from(atob(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "")), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "ES256", kid })), body = b64url(JSON.stringify({ iss, iat: now }));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(head + "." + body)));
  made = { at: Date.now(), jwt: head + "." + body + "." + b64url(sig) };
  return made.jwt;
}

async function rpc(name: string, args: unknown) {
  const url = Deno.env.get("SUPABASE_URL")!, key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const res = await fetch(url + "/rest/v1/rpc/" + name, {
    method: "POST",
    headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  if (!res.ok) throw new Error(name + " answered " + res.status);
  return res.json().catch(() => null);
}

type Target = { token: string; sandbox: boolean };
type Item = { kind: "joined" | "ready"; joined?: number; targets: Target[] };

// The English words; the extension on the phone puts them in its language.
function words(it: Item) {
  if (it.kind === "ready") {
    return { title: "🎁 Your free month is ready", body: "A friend you invited subscribed. Tap to redeem it in the App Store." };
  }
  const n = Math.max(0, Number(it.joined) || 0);
  return {
    title: "🎁 A friend just joined with your code",
    body: n > 1 ? "That makes " + n + ". When they subscribe, you both get a free month."
                : "When they subscribe, you both get a free month.",
  };
}

async function send(items: Item[]) {
  const all = items.filter((it) => it && Array.isArray(it.targets) && it.targets.length);
  if (!all.length) return 0;
  const jwt = await apnsJwt();
  let sent = 0;
  await Promise.all(all.flatMap((it) => it.targets.slice(0, 10).map(async (t) => {
    if (!t || !/^[0-9a-f]{64,200}$/.test(String(t.token || ""))) return;
    const w = words(it);
    const payload = JSON.stringify({
      aps: { alert: w, sound: "default", "mutable-content": 1, "thread-id": "do-referrals" },
      do: { r: it.kind, n: Math.max(0, Number(it.joined) || 0) },
    });
    const host = t.sandbox ? "https://api.sandbox.push.apple.com" : "https://api.push.apple.com";
    try {
      const r = await fetch(host + "/3/device/" + t.token, {
        method: "POST",
        headers: {
          authorization: "bearer " + jwt, "apns-topic": BUNDLE_ID, "apns-push-type": "alert",
          "apns-priority": "10", "apns-expiration": String(Math.floor(Date.now() / 1000) + 3 * 86400),
          "content-type": "application/json",
        },
        body: payload,
      });
      if (r.ok) { sent++; return; }
      const why = await r.json().catch(() => ({} as { reason?: string }));
      // an address Apple no longer knows (the app deleted, or a test build's address sent to the real service)
      if (r.status === 410 || why.reason === "BadDeviceToken" || why.reason === "Unregistered" || why.reason === "DeviceTokenNotForTopic") {
        await rpc("referral_push_forget", { token: t.token }).catch(() => {});
      }
    } catch (_) { /* one phone's trouble is not the others' */ }
  })));
  return sent;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return answer(405);
  let t = "", due = false;
  try {
    const b = await req.json();
    t = typeof b.t === "string" ? b.t : "";
    due = b.due === true;
  } catch (_) { return answer(400); }
  if (t && !/^[0-9a-f]{64}$/.test(t)) return answer(400);
  // the clock's call carries the service role key; nobody else has it
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (due && (req.headers.get("authorization") || "") !== "Bearer " + service) return answer(403);
  if (!t && !due) return answer(400);

  const items: Item[] = [];
  try {
    if (t) {
      const j = await rpc("referral_push_join", { t });
      if (j && Array.isArray(j.targets) && j.targets.length) items.push({ kind: "joined", joined: j.joined, targets: j.targets });
    }
    const d = await rpc("referral_push_due", {});
    if (d && Array.isArray(d.items)) items.push(...d.items);
  } catch (e) {
    return answer(502, { error: String((e as Error).message) });
  }
  let sent = 0;
  try { sent = await send(items); } catch (e) { return answer(503, { error: String((e as Error).message) }); }
  return answer(200, { sent });
});
