const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: corsHeaders });

  try {
    const { model, contact, access_code } = await req.json();
    const cleanModel = String(model ?? "").trim().slice(0, 500);
    const cleanContact = String(contact ?? "").trim().slice(0, 80);
    if (!cleanModel) return new Response(JSON.stringify({ error: "Model is required" }), {
      status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

    const token = Deno.env.get("TELEGRAM_BOT_TOKEN");
    if (!token) throw new Error("TELEGRAM_BOT_TOKEN secret is not configured");

    const message = [
      "🛍 TELCOMFORT — yangi mijoz so‘rovi",
      "",
      "📱 Kerakli telefon: " + cleanModel,
      cleanContact ? "☎️ Aloqa: " + cleanContact : "☎️ Aloqa: ko‘rsatilmagan",\n      access_code ? "🔐 So‘rov kodi: " + String(access_code).slice(0, 30) : "",
      "🌐 Manba: TELCOMFORT sayti",
    ].join("\n");

    const tg = await fetch("https://api.telegram.org/bot" + token + "/sendMessage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: "1227764924", text: message }),
    });
    const result = await tg.json();
    if (!tg.ok || !result.ok) throw new Error("Telegram xabarini yuborib bo‘lmadi");

    return new Response(JSON.stringify({ ok: true }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: error.message ?? "Server error" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
