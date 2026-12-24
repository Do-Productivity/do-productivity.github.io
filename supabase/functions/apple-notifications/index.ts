// App Store Server Notifications (version 2): Apple tells us about purchases,
// renewals and refunds.
//
// A referred friend's purchase that is refunded or revoked must never earn
// the referrer a free month, so on REFUND or REVOKE the conversion is marked
// refunded. Do. decides who has paid on the phone, from StoreKit, not from here.
//
// Since 10 Dec 2026 a purchase, renewal or refund also sends a sale alert to
// the owner's iPhone only (_shared/owner-alert.ts): plan, country, price, never
// who. Each one is also kept in public.sales_log. A missed alert or row never
// changes the answer Apple gets.
//
// Its address goes in App Store Connect → App Information → App Store Server
// Notifications → Production Server URL. Deploy with JWT checking off (Apple
// does not send one); Apple's signature is the check:
//   supabase functions deploy apple-notifications --no-verify-jwt
//
// To check the alert reaches the phone, POST {"ping": "<the OWNER_PUSH_TOKEN>"}:
// only someone who knows the owner's push address can ask, and the only thing
// it can do is send the owner a test alert (kept in sales_log with test = true).

import "npm:reflect-metadata@0.2.2";
import * as x509 from "npm:@peculiar/x509@3.1.0";
import { verifyAppleJws, BUNDLE_ID } from "../_shared/apple-core.js";
import { saleAlert, tellOwner, logSale } from "../_shared/owner-alert.ts";

const REFUNDS = ["REFUND", "REVOKE"];
// 1.9: a paid renewal. For a referred friend who began with a free month,
// the first one is what the referrer is counted on.
const RENEWALS = ["DID_RENEW"];

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("", { status: 405 });
  let note;
  try {
    const body = await req.json();
    const owner = (Deno.env.get("OWNER_PUSH_TOKEN") || "").trim().toLowerCase();
    if (typeof body.ping === "string" && owner && body.ping.trim().toLowerCase() === owner) {
      const [status, logged] = await Promise.all([
        tellOwner({ title: "🟢 Test: sale alerts are on", body: "Yearly · 🇺🇸 United States · $0.00 (not a real sale)" }),
        logSale({ kind: "Test alert", plan: "Yearly", country: "United States", price: 0, currency: "USD", offer_code: false, test: true, notice: null }),
      ]);
      return new Response(JSON.stringify({ apple: status, logged }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    note = await verifyAppleJws(String(body.signedPayload || ""), { x509 });
  } catch (_) {
    return new Response("", { status: 400 });
  }
  const data = note.data || {};
  if (note.notificationType === "TEST") { await tellOwner(saleAlert(note, {})!); return new Response("", { status: 200 }); }
  if (data.bundleId !== BUNDLE_ID || !data.signedTransactionInfo) return new Response("", { status: 200 });
  let t;
  try { t = await verifyAppleJws(String(data.signedTransactionInfo), { x509 }); }
  catch (_) { return new Response("", { status: 400 }); }

  const alert = saleAlert(note, { ...t, environment: t.environment || data.environment });
  const told = alert ? Promise.all([tellOwner(alert), logSale(alert.row)]) : Promise.resolve(null);
  const url = Deno.env.get("SUPABASE_URL")!;
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  if (RENEWALS.includes(note.notificationType)) {
    const paid = Number(t.purchaseDate);
    if (typeof t.price === "number" && t.price > 0 && Number.isFinite(paid) && paid > 0) {
      const res = await fetch(url + "/rest/v1/rpc/referral_first_paid", {
        method: "POST",
        headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" },
        body: JSON.stringify({ otx: String(t.originalTransactionId || ""), paid: Math.round(paid) }),
      }).catch(() => null);
      await told;
      // a database that is down is asked again (Apple retries); one without
      // Part 11 yet (404) is not an error worth Apple's retries
      return new Response("", { status: res && res.status >= 500 ? 500 : 200 });
    }
  }
  if (!REFUNDS.includes(note.notificationType)) { await told; return new Response("", { status: 200 }); }

  const res = await fetch(url + "/rest/v1/rpc/referral_refund", {
    method: "POST",
    headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ otx: String(t.originalTransactionId || "") }),
  });
  await told;
  // a failure is answered with an error so Apple tries again later
  return new Response("", { status: res.ok ? 200 : 500 });
});
