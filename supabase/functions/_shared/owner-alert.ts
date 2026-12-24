// A sale alert on the owner's own iPhone (10 Dec 2026).
//
// Apple tells apple-notifications about every purchase, renewal and refund.
// This turns one of those notices into a push to ONE phone: the owner's,
// whose push address is kept in the secret OWNER_PUSH_TOKEN. No other phone
// can receive it. It says what was bought, where and for how much; Apple
// never says who, so the alert cannot either.
//
// The alert has no "mutable-content", so Do.'s notification extension (which
// rewrites shared-list alerts) leaves it exactly as written here. iOS does
// not let an app colour a notification, so the dot at the start of the title
// is the colour: 🟢 a sale, 🟣 a founding member, 🟠 a refund.
// Each one is also kept in public.sales_log (supabase-part-8-sales-log.sql).
//
// Secrets (Supabase → Edge Functions → Secrets):
//   OWNER_PUSH_TOKEN    the owner's iPhone push address (from public.vault_push)
//   OWNER_PUSH_SANDBOX  "true" only for a phone running a build from Xcode
//   APNS_KEY, APNS_KEY_ID, APNS_TEAM_ID   already there for team-push

const BUNDLE_ID = "io.github.do-productivity.do";

const PLANS: Record<string, string> = {
  "io.github.doproductivity.do.monthly": "Monthly",
  "io.github.doproductivity.do.yearly": "Yearly",
  "io.github.doproductivity.do.team.monthly": "Team monthly",
  "io.github.doproductivity.do.team.yearly": "Team yearly",
  "io.github.doproductivity.do.lifetime": "Founding member",
};

// Apple gives the country as three letters; names and flags need two.
const A3: Record<string, string> = {
  USA: "US", EGY: "EG", GBR: "GB", CAN: "CA", AUS: "AU", NZL: "NZ", IRL: "IE", DEU: "DE", FRA: "FR", ITA: "IT",
  ESP: "ES", PRT: "PT", NLD: "NL", BEL: "BE", CHE: "CH", AUT: "AT", SWE: "SE", NOR: "NO", DNK: "DK", FIN: "FI",
  POL: "PL", CZE: "CZ", GRC: "GR", TUR: "TR", ROU: "RO", HUN: "HU", UKR: "UA", ISR: "IL", SAU: "SA", ARE: "AE",
  QAT: "QA", KWT: "KW", BHR: "BH", OMN: "OM", JOR: "JO", LBN: "LB", MAR: "MA", TUN: "TN", DZA: "DZ", NGA: "NG",
  KEN: "KE", ZAF: "ZA", IND: "IN", PAK: "PK", BGD: "BD", LKA: "LK", CHN: "CN", HKG: "HK", TWN: "TW", JPN: "JP",
  KOR: "KR", SGP: "SG", MYS: "MY", IDN: "ID", THA: "TH", VNM: "VN", PHL: "PH", MEX: "MX", BRA: "BR", ARG: "AR",
  CHL: "CL", COL: "CO", PER: "PE",
};
function countryName(a3: string): string {
  const a2 = A3[a3];
  if (!a2) return a3 || "unknown country";
  try { return new Intl.DisplayNames(["en"], { type: "region" }).of(a2) || a2; } catch (_) { return a2; }
}
function country(a3: string): string {
  const a2 = A3[a3];
  if (!a2) return countryName(a3);
  return String.fromCodePoint(...[...a2].map((c) => 0x1f1a5 + c.charCodeAt(0))) + " " + countryName(a3);
}

function money(t: Record<string, unknown>): string {
  const milli = Number(t.price), cur = String(t.currency || "");
  if (!Number.isFinite(milli) || !cur) return "";
  if (milli === 0) return "free";
  try { return new Intl.NumberFormat("en", { style: "currency", currency: cur }).format(milli / 1000); }
  catch (_) { return (milli / 1000).toFixed(2) + " " + cur; }
}

export type SaleRow = { kind: string; plan: string; country: string; price: number | null; currency: string | null; offer_code: boolean; test: boolean; notice: string | null; family?: boolean };

// What a notice from Apple becomes, or null for the ones worth no alert.
// row is what goes in public.sales_log (none for Apple's TEST notice).
export function saleAlert(note: Record<string, unknown>, t: Record<string, unknown>): { title: string; body: string; row?: SaleRow } | null {
  const type = String(note.notificationType || ""), sub = String(note.subtype || "");
  const plan = PLANS[String(t.productId || "")] || String(t.productId || "Do.");
  let title = "";
  if (type === "TEST") return { title: "🟢 Sale alerts work", body: "Apple's test notice reached Do. and your iPhone." };
  if (type === "SUBSCRIBED") title = sub === "RESUBSCRIBE" ? "🟢 Subscriber came back" : "🟢 New subscriber";
  else if (type === "DID_RENEW") title = "🟢 Renewal";
  else if (type === "OFFER_REDEEMED") title = "🟢 Offer code used";
  else if (type === "ONE_TIME_CHARGE") title = plan === "Founding member" ? "🟣 Founding member" : "🟢 New purchase";
  else if (type === "REFUND") title = "🟠 Refund";
  else return null;
  const parts = [plan, country(String(t.storefront || "")), money(t)];
  if (Number(t.offerType) === 3) parts.push("offer code");
  if (String(t.inAppOwnershipType) === "FAMILY_SHARED") parts.push("family sharing");
  const test = String(t.environment || (note.data as Record<string, unknown> | undefined)?.environment || "") === "Sandbox";
  const milli = Number(t.price), uuid = String(note.notificationUUID || "");
  const row: SaleRow = {
    kind: title.replace(/^\S+\s/, ""), plan, country: countryName(String(t.storefront || "")),
    price: Number.isFinite(milli) ? milli / 1000 : null, currency: t.currency ? String(t.currency) : null,
    offer_code: Number(t.offerType) === 3, test, notice: /^[0-9a-f-]{36}$/i.test(uuid) ? uuid : null,
    // 21 Dec 2026: a family member given access by Family Sharing pays nothing
    family: String(t.inAppOwnershipType) === "FAMILY_SHARED",
  };
  return { title: (test ? "(test purchase) " : "") + title, body: parts.filter(Boolean).join(" · "), row };
}

// Apple's sign-in for push, as in team-push: a short ES256 JWT from the .p8 key.
let made: { at: number; jwt: string } | null = null;
const b64url = (b: Uint8Array | string) =>
  btoa(typeof b === "string" ? b : String.fromCharCode(...b)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
async function apnsJwt(): Promise<string> {
  if (made && Date.now() - made.at < 40 * 60 * 1000) return made.jwt;
  const pem = Deno.env.get("APNS_KEY") || "", kid = Deno.env.get("APNS_KEY_ID") || "", iss = Deno.env.get("APNS_TEAM_ID") || "";
  if (!pem || !kid || !iss) throw new Error("push is not set up");
  const der = Uint8Array.from(atob(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "")), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "ES256", kid })), body = b64url(JSON.stringify({ iss, iat: now }));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(head + "." + body)));
  made = { at: Date.now(), jwt: head + "." + body + "." + b64url(sig) };
  return made.jwt;
}

// Sends the alert to the owner's phone. Never throws: a missed alert must not
// change how Apple's notice is answered. Returns Apple's status, or 0.
export async function tellOwner(alert: { title: string; body: string }, thread = "do-sales"): Promise<number> {
  try {
    const token = (Deno.env.get("OWNER_PUSH_TOKEN") || "").trim().toLowerCase();
    if (!/^[0-9a-f]{64,200}$/.test(token)) return 0;
    const host = Deno.env.get("OWNER_PUSH_SANDBOX") === "true" ? "https://api.sandbox.push.apple.com" : "https://api.push.apple.com";
    const r = await fetch(host + "/3/device/" + token, {
      method: "POST",
      headers: {
        authorization: "bearer " + (await apnsJwt()), "apns-topic": BUNDLE_ID, "apns-push-type": "alert",
        "apns-priority": "10", "apns-expiration": String(Math.floor(Date.now() / 1000) + 86400),
        "content-type": "application/json",
      },
      body: JSON.stringify({ aps: { alert, sound: "default", "thread-id": thread } }),
      signal: AbortSignal.timeout(8000),
    });
    return r.status;
  } catch (_) { return 0; }
}

// Keeps the sale in public.sales_log. Never throws, like tellOwner; a notice
// Apple sends again (same notificationUUID) is kept once.
export async function logSale(row: SaleRow | undefined): Promise<boolean> {
  if (!row) return false;
  try {
    const url = Deno.env.get("SUPABASE_URL")!, key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const r = await fetch(url + "/rest/v1/sales_log?on_conflict=notice", {
      method: "POST",
      headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json", Prefer: "resolution=ignore-duplicates,return=minimal" },
      body: JSON.stringify(row),
      signal: AbortSignal.timeout(8000),
    });
    return r.ok;
  } catch (_) { return false; }
}
