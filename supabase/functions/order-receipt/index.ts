import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const allowedOrigins = new Set(["https://telcomfort.uz", "https://www.telcomfort.uz"]);
const headersFor = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && allowedOrigins.has(origin) ? origin : "https://telcomfort.uz",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});
const json = (body: Record<string, unknown>, status = 200, origin: string | null = null) =>
  new Response(JSON.stringify(body), { status, headers: { ...headersFor(origin), "Content-Type": "application/json" } });
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, c =>
  ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[c]!,
);

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: headersFor(origin) });
  if (req.method !== "POST") return json({ error: "Faqat POST so‘rovi qabul qilinadi." }, 405, origin);
  try {
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
    if (!serviceKey || !supabaseUrl || !botToken) return json({ error: "Chek yuborish xizmati sozlanmagan." }, 500, origin);

    const form = await req.formData();
    const token = String(form.get("tracking_token") || "");
    const file = form.get("receipt");
    if (!/^[A-Za-z0-9_-]{32,80}$/.test(token)) return json({ error: "Buyurtma kodi noto‘g‘ri." }, 400, origin);
    if (!(file instanceof File)) return json({ error: "Chek fayli tanlanmagan." }, 400, origin);
    if (file.size < 1 || file.size > 10 * 1024 * 1024) return json({ error: "Chek fayli 10 MB dan kichik bo‘lishi kerak." }, 413, origin);

    const extension = (file.name.split(".").pop() || "").toLowerCase();
    const extensionTypes: Record<string, string> = {
      jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png",
      webp: "image/webp", pdf: "application/pdf",
    };
    const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);
    const detectedType = file.type || extensionTypes[extension] || "";
    if (!allowedTypes.has(detectedType) || (file.type && file.type !== "application/octet-stream" && extensionTypes[extension] !== file.type)) {
      return json({ error: "Chek JPG, PNG, WEBP yoki PDF formatida bo‘lishi kerak." }, 415, origin);
    }

    const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: order, error: readError } = await db.from("telcomfort_orders")
      .select("id,product_name,product_price,price_uzs,customer_phone,region,district,street,delivery,payment_confirmed,cancelled")
      .eq("tracking_token", token).maybeSingle();
    if (readError) throw readError;
    if (!order) return json({ error: "Buyurtma topilmadi. Buyurtma havolasini qayta oching." }, 404, origin);
    if (order.cancelled) return json({ error: "Bekor qilingan buyurtmaga chek yuborib bo‘lmaydi." }, 409, origin);
    if (order.payment_confirmed) return json({ error: "Bu buyurtma to‘lovi allaqachon tasdiqlangan." }, 409, origin);

    const caption = [
      "🧾 <b>TELCOMFORT — TO‘LOV CHEKI</b>",
      "",
      "📱 " + esc(order.product_name || "Telefon"),
      "💵 " + esc(order.product_price || "—") + (order.price_uzs ? " · " + Number(order.price_uzs).toLocaleString("uz-UZ") + " so‘m" : ""),
      "☎️ " + esc(order.customer_phone || "—"),
      "📍 " + esc([order.region, order.district, order.street].filter(Boolean).join(", ") || "—"),
      "🚚 " + esc(order.delivery || "—"),
      "",
      "⚠️ <b>To‘lovni tekshiring. Hali tasdiqlanmagan.</b>",
      '<a href="https://telcomfort.uz/admin/">Admin panelni ochish</a>',
    ].join("\n").slice(0, 1000);

    const telegramForm = new FormData();
    telegramForm.set("chat_id", "1227764924");
    telegramForm.set("caption", caption);
    telegramForm.set("parse_mode", "HTML");
    const photo = detectedType === "image/jpeg" || detectedType === "image/png";
    telegramForm.set(photo ? "photo" : "document", file, file.name || "telcomfort-chek");

    const method = photo ? "sendPhoto" : "sendDocument";
    const sent = await fetch("https://api.telegram.org/bot" + botToken + "/" + method, {
      method: "POST",
      body: telegramForm,
    });
    const result = await sent.json().catch(() => ({}));
    if (!sent.ok || !result?.ok) throw new Error("Telegramga chek yuborilmadi: " + String(result?.description || sent.status));

    const { error: updateError } = await db.from("telcomfort_orders").update({
      receipt_submitted_at: new Date().toISOString(),
      receipt_file_type: detectedType,
    }).eq("id", order.id);
    if (updateError) throw updateError;

    return json({ ok: true, sent: true, message: "Chek TELCOMFORT xodimiga yuborildi." }, 200, origin);
  } catch (error) {
    console.error("order-receipt:", error);
    return json({ error: error instanceof Error ? error.message : "Chek yuborishda noma’lum xatolik." }, 500, origin);
  }
});
