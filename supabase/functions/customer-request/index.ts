import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});
const clean = (value: unknown, max = 500) => String(value ?? "").trim().slice(0, max);
const esc = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, c =>
  ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[c]!,
);

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const body = await req.json();
    const token = Deno.env.get("TELEGRAM_BOT_TOKEN");
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) {
      return json({ error: "Server sozlamalari to‘liq emas. Supabase server kalitlari tekshirilsin." }, 500);
    }

    if (body?.action !== "trade-valuation") {
      return json({ error: "Noma’lum so‘rov turi." }, 400);
    }

    const model = clean(body.model, 150);
    const storage = clean(body.storage, 80);
    const battery = clean(body.battery, 80);
    const condition = clean(body.condition, 150);
    const boxStatus = clean(body.box_status, 20);
    const color = clean(body.color, 60);
    const simCount = clean(body.sim_count, 20);
    const creditStatus = clean(body.credit_status, 20);
    const repairRequired = body.repair_required === "yes" || body.repair_required === true;
    const repairNote = clean(body.repair_note, 500);
    const contact = clean(body.contact, 80);
    const note = clean(body.note, 700);
    const photos = Array.isArray(body.photos) ? body.photos : [];
    if (!model) return json({ error: "Telefon modeli kiritilmagan." }, 400);
    if (!storage) return json({ error: "Telefon xotirasini kiriting." }, 400);
    if (!battery) return json({ error: "Batareya holatini kiriting." }, 400);
    if (!boxStatus || !["Bor","Yo‘q"].includes(boxStatus)) return json({ error: "Karobka holatini tanlang." }, 400);
    if (!color) return json({ error: "Telefon rangini kiriting." }, 400);
    if (!["1 ta","2 ta"].includes(simCount)) return json({ error: "SIM-karta sonini tanlang." }, 400);
    if (!["Ha","Yo‘q"].includes(creditStatus)) return json({ error: "Kredit holatini tanlang." }, 400);
    if (!condition) return json({ error: "Telefon holatini tanlang." }, 400);
    if (repairRequired && !repairNote) return json({ error: "Ta’mir talab qiladigan joyini yozing." }, 400);
    if (!contact) return json({ error: "Aloqa telefon raqamini kiriting." }, 400);
    if (photos.length < 1 || photos.length > 10) return json({ error: "1–10 ta rasm yuborish kerak." }, 400);

    const adminDb = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const uploaded: string[] = [];
    for (let i = 0; i < photos.length; i++) {
      const match = String(photos[i] ?? "").match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/i);
      if (!match) return json({ error: "Rasmlardan biri noto‘g‘ri formatda." }, 400);
      const binary = atob(match[2]);
      if (binary.length > 360000) return json({ error: "Rasm hajmi juda katta. Qayta tanlang." }, 413);
      const bytes = new Uint8Array(binary.length);
      for (let j = 0; j < binary.length; j++) bytes[j] = binary.charCodeAt(j);
      const ext = match[1].toLowerCase() === "png" ? "png" : match[1].toLowerCase() === "webp" ? "webp" : "jpg";
      const path = "requests/" + crypto.randomUUID() + "-" + (i + 1) + "." + ext;
      const { error: uploadError } = await adminDb.storage.from("valuation-photos").upload(path, bytes, {
        contentType: ext === "jpg" ? "image/jpeg" : "image/" + ext,
        upsert: false,
      });
      if (uploadError) throw new Error("Rasmni saqlashda xatolik: " + uploadError.message);
      uploaded.push(path);
    }

    const tokenBytes = crypto.getRandomValues(new Uint8Array(32));
    const requestToken = btoa(String.fromCharCode(...tokenBytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
    const { data: row, error: insertError } = await adminDb.from("customer_phone_valuations").insert({
      request_token: requestToken, model, storage, battery, box_status: boxStatus, color, sim_count: simCount,
      credit_status: creditStatus, condition, repair_required: repairRequired, repair_note: repairRequired ? repairNote : null,
      contact, note, photos: uploaded, status: "new",
    }).select("id, created_at").single();
    if (insertError) throw insertError;

    const chatId = "1227764924";
    const tgText = [
      "♻️ <b>Yangi telefon baholash so‘rovi</b>",
      "🆔 Ariza: <code>" + esc(row.id) + "</code>",
      "📱 Model: " + esc(model),
      "💾 Xotira: " + esc(storage || "Ko‘rsatilmagan"),
      "🔋 Batareya: " + esc(battery || "Ko‘rsatilmagan"),
      "📦 Karobka: " + esc(boxStatus),
      "🎨 Rang: " + esc(color),
      "📶 SIM-karta: " + esc(simCount),
      "💳 Kredit: " + esc(creditStatus),
      "✨ Tashqi holati: " + esc(condition || "Ko‘rsatilmagan"),
      "🛠 Ta’mir: " + (repairRequired ? "Talab qiladi" : "Talab qilmaydi"),
      ...(repairRequired ? ["📝 Ta’mir izohi: " + esc(repairNote)] : []),
      "☎️ Aloqa: " + esc(contact),
      "📝 Qo‘shimcha ma’lumot: " + esc(note || "Yo‘q"),
      "📸 Rasmlar: " + uploaded.length + " ta",
      "📸 Rasmlar quyida yuborildi.",
      "🌐 TELCOMFORT boshqaruv: https://telcomfort.uz/admin/",
    ].join("\n");

    let telegramSent = false;
    if (token) try {
      let allPhotosSent = true;
      for (let i = 0; i < uploaded.length; i++) {
        const { data: signed, error: signedError } = await adminDb.storage.from("valuation-photos").createSignedUrl(uploaded[i], 3600);
        if (signedError || !signed?.signedUrl) { allPhotosSent = false; console.error("Telegram rasm havolasi:", signedError); continue; }
        const photoResponse = await fetch("https://api.telegram.org/bot" + token + "/sendPhoto", {
          method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({chat_id:chatId,photo:signed.signedUrl,caption:i===0?"📸 <b>"+esc(model)+"</b> — telefon rasmi ("+(i+1)+"/"+uploaded.length+")":"📸 "+esc(model)+" — rasm "+(i+1)+"/"+uploaded.length,parse_mode:"HTML"})
        });
        const photoResult = await photoResponse.json();
        if (!photoResponse.ok || !photoResult.ok) { allPhotosSent = false; console.error("Telegram rasm yuborilmadi:",photoResult.description); }
      }
      const tg = await fetch("https://api.telegram.org/bot" + token + "/sendMessage", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId, text: tgText, parse_mode: "HTML", disable_web_page_preview: true,
          reply_markup:{inline_keyboard:[[{text:"💵 Botda narx kiritish",callback_data:"tc_quote_"+row.id}]]}
        }),
      });
      const result = await tg.json();
      telegramSent = !!(tg.ok && result.ok && allPhotosSent);
      if (!tg.ok || !result.ok) console.error("Telegram xabari yuborilmadi:", result.description);
    } catch (e) {
      console.error("Telegram xabari yuborilmadi:", e);
    }

    return json({ ok: true, id: row.id, request_token: requestToken, telegram_sent: telegramSent });
  } catch (error) {
    console.error("customer-request:", error);
    const detail = error instanceof Error
      ? error.message
      : (typeof error === "string" ? error : JSON.stringify(error) || "Noma’lum server xatosi");
    return json({ error: detail }, 500);
  }
});
