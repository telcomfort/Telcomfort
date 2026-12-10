import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://telcomfort.uz",
  "https://www.telcomfort.uz",
  "https://telcomfort.github.io",
]);

const corsHeaders = (origin: string) => ({
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});

async function hash(value: string) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";
  if (!allowedOrigins.has(origin)) {
    return new Response("Origin ruxsat etilmagan", { status: 403 });
  }
  const headers = { ...corsHeaders(origin), "Content-Type": "application/json" };

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ ok: false, message: "Faqat POST so‘rovi mumkin." }), { status: 405, headers });
  }

  const pinSecret = Deno.env.get("TELCOMFORT_ADMIN_PIN");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!pinSecret || !supabaseUrl || !serviceKey) {
    return new Response(JSON.stringify({ ok: false, message: "Server sozlamasi to‘liq emas." }), { status: 500, headers });
  }

  let body: { pin?: unknown };
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ ok: false, message: "So‘rov noto‘g‘ri." }), { status: 400, headers });
  }
  const pin = typeof body.pin === "string" ? body.pin : "";
  if (!/^\d{4}$/.test(pin)) {
    return new Response(JSON.stringify({ ok: false, message: "4 xonali PIN kiriting." }), { status: 400, headers });
  }

  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const clientIp = req.headers.get("cf-connecting-ip") ?? forwarded ?? "unknown";
  const ipHash = await hash(clientIp);
  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const now = Date.now();
  const { data: row, error: readError } = await db
    .from("admin_pin_attempts")
    .select("attempts, window_started_at, blocked_until")
    .eq("ip_hash", ipHash)
    .maybeSingle();

  if (readError) {
    return new Response(JSON.stringify({ ok: false, message: "Tekshiruv xizmati vaqtincha ishlamayapti." }), { status: 500, headers });
  }

  if (row?.blocked_until && new Date(row.blocked_until).getTime() > now) {
    return new Response(JSON.stringify({ ok: false, message: "Urinishlar vaqtincha bloklandi. Keyinroq urinib ko‘ring." }), { status: 429, headers });
  }

  const windowExpired = !row || now - new Date(row.window_started_at).getTime() > 15 * 60 * 1000;
  const attempts = windowExpired ? 0 : Number(row.attempts ?? 0);

  if (pin === pinSecret) {
    await db.from("admin_pin_attempts").delete().eq("ip_hash", ipHash);
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
  }

  const nextAttempts = attempts + 1;
  const blockedUntil = nextAttempts >= 5 ? new Date(now + 15 * 60 * 1000).toISOString() : null;
  const { error: writeError } = await db.from("admin_pin_attempts").upsert({
    ip_hash: ipHash,
    attempts: nextAttempts,
    window_started_at: windowExpired ? new Date(now).toISOString() : row.window_started_at,
    blocked_until: blockedUntil,
  }, { onConflict: "ip_hash" });

  if (writeError) {
    return new Response(JSON.stringify({ ok: false, message: "Tekshiruv xizmati vaqtincha ishlamayapti." }), { status: 500, headers });
  }

  return new Response(JSON.stringify({
    ok: false,
    message: blockedUntil ? "5 marta xato kiritildi. 15 daqiqadan keyin urinib ko‘ring." : "PIN-kod noto‘g‘ri.",
  }), { status: blockedUntil ? 429 : 401, headers });
});
