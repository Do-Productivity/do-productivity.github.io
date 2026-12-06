// A notification on the other phones in a shared list when something is added (1.5).
//
// The device that added it calls this with the list's copy id and the proof
// that it holds the list's key (the same proof vault_put asks for), plus a
// short note it sealed with that key: who added what, in which list. This
// function cannot open the note. It hands it to Apple for each iPhone in the
// list that asked to be told, and on each phone Do.'s notification extension
// opens it with the list's key and writes "Lina added “Milk” to Groceries".
// If the phone cannot open it, the notification says only that something
// is new in a shared list.
//
// Secrets (Supabase → Edge Functions → Secrets), from Apple's developer site
// → Certificates, Identifiers & Profiles → Keys → a key with Apple Push
// Notifications service:
//   APNS_KEY      the whole .p8 file, BEGIN and END lines included
//   APNS_KEY_ID   the key's 10-character Key ID
//   APNS_TEAM_ID  the team id (6MCMG3FEW8)
// Deploy with Supabase's own sign-in check off (the app calls with its
// publishable key, which is not a sign-in token); the proof of the list's key
// is the check, as for vault_put:
//   supabase functions deploy team-push --no-verify-jwt
// Needs supabase-part-7-shared-list-push.sql to have been run first.

const BUNDLE_ID = "io.github.do-productivity.do";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
};
const answer = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// Apple's sign-in for push: a short JWT signed with the .p8 key (ES256).
// Apple asks that it be made again no more than every 20 minutes.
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
  return fetch(url + "/rest/v1/rpc/" + name, {
    method: "POST",
    headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return answer(405);
  let v = "", auth = "", note = "", skip: string | null = null;
  try {
    const b = await req.json();
    v = String(b.v || ""); auth = String(b.auth || ""); note = String(b.note || "");
    skip = typeof b.skip === "string" && /^[0-9a-f]{64,200}$/.test(b.skip) ? b.skip : null;
  } catch (_) { return answer(400); }
  if (!/^[0-9a-f-]{36}$/.test(v) || !/^[0-9a-f]{64}$/.test(auth) || !/^v1\.[A-Za-z0-9+/=]{20,1800}$/.test(note)) return answer(400);

  const res = await rpc("vault_push_targets", { v, auth, skip });
  if (res.status === 401 || res.status === 403) return answer(403);
  if (!res.ok) return answer(res.status === 400 ? 403 : 502);
  const targets: { token: string; sandbox: boolean }[] = (await res.json()) || [];
  if (!targets.length) return answer(200, { sent: 0 });

  let jwt: string;
  try { jwt = await apnsJwt(); } catch (e) { return answer(503, { error: String((e as Error).message) }); }
  const payload = JSON.stringify({
    aps: { alert: { title: "Do.", body: "Something new in a shared list" }, sound: "default", "mutable-content": 1, "thread-id": v },
    do: { v, n: note },
  });
  let sent = 0;
  await Promise.all(targets.slice(0, 30).map(async (t) => {
    const host = t.sandbox ? "https://api.sandbox.push.apple.com" : "https://api.push.apple.com";
    try {
      const r = await fetch(host + "/3/device/" + t.token, {
        method: "POST",
        headers: {
          authorization: "bearer " + jwt, "apns-topic": BUNDLE_ID, "apns-push-type": "alert",
          "apns-priority": "10", "apns-expiration": String(Math.floor(Date.now() / 1000) + 86400),
          "content-type": "application/json",
        },
        body: payload,
      });
      if (r.ok) { sent++; return; }
      const why = await r.json().catch(() => ({} as { reason?: string }));
      // an address Apple no longer knows (the app deleted, or a sandbox token sent to production)
      if (r.status === 410 || why.reason === "BadDeviceToken" || why.reason === "Unregistered" || why.reason === "DeviceTokenNotForTopic") {
        await rpc("vault_push_forget", { token: t.token });
      }
    } catch (_) { /* one phone's trouble is not the others' */ }
  }));
  return answer(200, { sent });
});
