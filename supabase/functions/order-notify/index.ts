import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://telcomfort.uz",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const escapeHtml = (value: unknown) => String(value ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
    if (!supabaseUrl || !anonKey || !serviceKey || !botToken) return json({ error: "Server sozlamalari to‘liq emas." }, 500);

    const authorization = req.headers.get("Authorization") || "";
    if (!authorization.startsWith("Bearer ")) return json({ error: "Kirish talab qilinadi." }, 401);
    const userClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: authorization } },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData.user) return json({ error: "Admin sessiyasi yaroqsiz." }, 401);

    const adminDb = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: admin, error: adminError } = await adminDb.from("admins")
      .select("user_id").eq("user_id", userData.user.id).maybeSingle();
    if (adminError) throw adminError;
    if (!admin) return json({ error: "Bu amal faqat TELCOMFORT administratoriga ruxsat etilgan." }, 403);

    const body = await req.json().catch(() => ({}));
    const orderId = String(body?.order_id || "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId)) return json({ error: "Buyurtma ID noto‘g‘ri." }, 400);

    const { data: order, error: orderError } = await adminDb.from("telcomfort_orders")
      .select("id,tracking_token,product_name,telegram_chat_id,telegram_last_notified_key,payment_confirmed,cancelled,stage")
      .eq("id", orderId).maybeSingle();
    if (orderError) throw orderError;
    if (!order) return json({ error: "Buyurtma topilmadi." }, 404);
    if (!order.telegram_chat_id) return json({ ok: true, sent: false, reason: "not_linked" });

    const statusKey = order.cancelled ? "cancelled" : "stage:" + order.stage + ":paid:" + (order.payment_confirmed ? "1" : "0");
    if (order.telegram_last_notified_key === statusKey) return json({ ok: true, sent: false, reason: "already_sent" });

    const labels = ["Buyurtma qabul qilindi","To‘lov tasdiqlandi","Buyurtma tayyorlanmoqda","BTS xizmatiga topshirildi","Yo‘lda","BTS bo‘limiga yetib keldi","Mijozga topshirildi"];
    const statusText = order.cancelled ? "Xaridingiz bekor qilindi" : labels[Math.max(1,Math.min(7,Number(order.stage)||1))-1];
    const trackingUrl = "https://telcomfort.uz/tracking.html?token=" + encodeURIComponent(order.tracking_token);
    const message = (order.cancelled ? "❌ <b>TELCOMFORT buyurtmangiz bekor qilindi</b>" : "📦 <b>TELCOMFORT buyurtmangiz holati yangilandi</b>") +
      "\n\n📱 " + escapeHtml(order.product_name) +
      "\n📍 Holati: <b>" + escapeHtml(statusText) + "</b>" +
      (order.cancelled ? "" : "\n💳 To‘lov: " + (order.payment_confirmed ? "tasdiqlandi ✓" : "tekshirilmoqda")) +
      "\n\n<a href=\"" + trackingUrl + "\">Buyurtmani kuzatish</a>";

    const response = await fetch("https://api.telegram.org/bot" + botToken + "/sendMessage", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: order.telegram_chat_id, text: message, parse_mode: "HTML", disable_web_page_preview: true }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result?.ok) throw new Error("Telegram xabari yuborilmadi: " + String(result?.description || response.status));

    const { error: markError } = await adminDb.from("telcomfort_orders").update({
      telegram_last_notified_key: statusKey, telegram_last_notified_at: new Date().toISOString(),
    }).eq("id", order.id);
    if (markError) throw markError;
    return json({ ok: true, sent: true });
  } catch (error) {
    console.error("order-notify:", error);
    return json({ error: error instanceof Error ? error.message : "Noma’lum xatolik." }, 500);
  }
});
