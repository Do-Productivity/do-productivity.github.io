// The owner's numbers (1.7): the counts from the iPhone app and the sales log,
// added up, for the Do. numbers page on the owner's iPhone.
//
// Only somebody holding the owner's key gets an answer. The key is a long
// random secret that lives in two places: this function's secrets and the
// Keychain of the owner's iPhone (typed in once). It is never in the app's
// code, which is public. The app's publishable key is not enough: without
// the owner's key the answer is 401 and nothing else.
//
// What comes back is totals only, never an install id or a row:
//   new phones per day, day-1 and day-7 return, the funnel from first open
//   to paying with where the most people stop, the referral funnel, and the
//   latest sales from public.sales_log with totals by kind.
//
//   GET /functions/v1/owner-numbers?days=30      (1 to 400, 30 if not given)
//   header  x-owner-key: <the key>
//
// Secret (Supabase → Edge Functions → Secrets):
//   OWNER_NUMBERS_KEY   at least 32 random characters, e.g. from
//                       `openssl rand -hex 32`
// Deploy with Supabase's own sign-in check off (the app calls with its
// publishable key, which is not a sign-in token); the owner's key is the check:
//   supabase functions deploy owner-numbers --no-verify-jwt
// Needs supabase-part-9-usage.sql to have been run first (and Parts 6 and 8,
// which it reads).

const ORIGINS = ["capacitor://localhost", "https://do-productivity.github.io"];
function cors(req: Request) {
  const o = req.headers.get("origin") || "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0],
    "Access-Control-Allow-Headers": "apikey, authorization, content-type, x-owner-key, x-client-info",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Vary": "Origin",
  };
}
function reply(req: Request, status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors(req), "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

// The key is compared in constant time: both sides are first hashed with a
// key made fresh for this copy of the function, so the comparison is always
// of two 32-byte values, whatever was sent, and no timing says how much of a
// guess was right.
const macKey = crypto.subtle.generateKey({ name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
async function mac(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.sign("HMAC", await macKey, new TextEncoder().encode(text)));
}
async function sameKey(given: string, real: string): Promise<boolean> {
  const [a, b] = await Promise.all([mac(given), mac(real)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

// The tour's pages, in the order of the numbers the app sends (counts.js has the same list).
const TOUR_PAGES = ["Welcome", "Write it down", "Give it a day", "Times that follow you", "Say it, and it is on the list",
  "One list at a time", "Every list side by side", "Share a copy", "Share a list with people", "Your day, in order",
  "Nothing missed", "Find it. Keep it with you.", "A new phone, the same lists", "Give a month, get a month",
  "Google and Outlook, step by step", "Bring in your calendar", "Keep your day in sight", "Write down three things"];
const PLANS_FROM = ["Elsewhere", "A locked list", "The scheduled-task limit", "Menu › Membership", "Sharing a list", "Refer a friend"];

type Raw = {
  days: number; from: string; to: string; new_phones: number; active: number;
  new_per_day: { d: string; n: number }[];
  day1: { of: number; back: number }; day7: { of: number; back: number };
  funnel: Record<string, number>;
  tour: { step: number; page: number; reached: number }[];
  plans_from: { from: number; count: number }[];
  referrals: { sent: number; senders: number; used: number; subscribed: number };
  sales_by_kind: { kind: string; currency: string; count: number; total: number }[];
  sales: { at: string; kind: string; plan: string | null; country: string | null; price: number | null; currency: string | null; offer_code: boolean }[];
};

const rate = (back: number, of: number) => (of > 0 ? Math.round((back / of) * 1000) / 1000 : null);

// The whole answer, worked out from the database's totals.
export function shape(r: Raw) {
  const f = r.funnel || {};
  const steps = [
    { key: "opened", label: "Opened Do.", n: +f.opened || 0 },
    { key: "tour_finished", label: "Finished the tour", n: +f.tour_finished || 0 },
    { key: "first_task", label: "Added a task", n: +f.first_task || 0 },
    { key: "day1", label: "Back next day", n: +f.day1 || 0 },
    { key: "day7", label: "Back after 7 days", n: +f.day7 || 0 },
    { key: "plans_seen", label: "Saw the plans", n: +f.plans_seen || 0 },
    { key: "subscribed", label: "Subscribed", n: +f.subscribed || 0 },
  ];
  // where the most people stop: the biggest fall from one step to the next
  let stop: { after: string; lost: number } | null = null;
  for (let i = 1; i < steps.length; i++) {
    const lost = steps[i - 1].n - steps[i].n;
    if (lost > 0 && (!stop || lost > stop.lost)) stop = { after: steps[i - 1].key, lost };
  }
  // and inside the tour: the page that loses the most people
  const tour = (r.tour || []).slice().sort((a, b) => a.step - b.step);
  let tourStop: { step: number; of: number; page: string; lost: number } | null = null;
  for (let i = 0; i + 1 < tour.length; i++) {
    const lost = tour[i].reached - tour[i + 1].reached;
    if (lost > 0 && (!tourStop || lost > tourStop.lost)) {
      tourStop = { step: tour[i].step, of: tour[tour.length - 1].step, page: TOUR_PAGES[tour[i].page - 1] || "", lost };
    }
  }
  return {
    days: r.days, from: r.from, to: r.to,
    newPhones: +r.new_phones || 0,
    active: +r.active || 0,
    newPerDay: r.new_per_day || [],
    day1: { ...r.day1, rate: rate(r.day1?.back || 0, r.day1?.of || 0) },
    day7: { ...r.day7, rate: rate(r.day7?.back || 0, r.day7?.of || 0) },
    funnel: { steps, stop, tourStop },
    plansFrom: (r.plans_from || []).map((p) => ({ from: PLANS_FROM[p.from] || PLANS_FROM[0], count: +p.count || 0 })),
    referrals: r.referrals || { sent: 0, senders: 0, used: 0, subscribed: 0 },
    salesByKind: (r.sales_by_kind || []).map((s) => ({ ...s, count: +s.count || 0, total: +s.total || 0 })),
    sales: (r.sales || []).map((s) => ({ ...s, price: s.price === null ? null : +s.price })),
  };
}

if (typeof Deno !== "undefined" && Deno.serve) Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== "GET") return reply(req, 405, { ok: false });
  const real = Deno.env.get("OWNER_NUMBERS_KEY") || "";
  // no key set, or a short one: nobody gets in, rather than everybody
  if (real.length < 32) return reply(req, 503, { ok: false, reason: "OWNER_NUMBERS_KEY is not set" });
  const given = (req.headers.get("x-owner-key") || "").slice(0, 512);
  if (!given || !(await sameKey(given, real))) return reply(req, 401, { ok: false });

  const asked = parseInt(new URL(req.url).searchParams.get("days") || "30", 10);
  const days = Number.isFinite(asked) ? Math.max(1, Math.min(400, asked)) : 30;
  const url = Deno.env.get("SUPABASE_URL")!, key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const res = await fetch(url + "/rest/v1/rpc/owner_numbers", {
    method: "POST",
    headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ days }),
  });
  if (!res.ok) return reply(req, 502, { ok: false, reason: "the database answered " + res.status });
  return reply(req, 200, { ok: true, ...shape(await res.json()) });
});
