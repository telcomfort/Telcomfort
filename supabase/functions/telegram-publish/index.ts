import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

const esc = (value: unknown) =>
  String(value ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );


const formatSimLabel = (value: unknown) => {
  const s = String(value ?? "").trim();
  if (/^1(?:\s*ta)?$/i.test(s)) return "1 ta";
  if (/^2(?:\s*ta)?$/i.test(s)) return "2 ta";
  return s;
};
const wrapText = (value: unknown, limit = 34) => {
  const paragraphs = String(value ?? "").trim().split(/\r?\n/);
  return paragraphs.map(paragraph => {
    const words=paragraph.trim().split(/\s+/).filter(Boolean), out:string[]=[]; let line="";
    for(const word of words){if(!line)line=word;else if((line+" "+word).length<=limit)line+=" "+word;else{out.push(line);line=word;}
      while(line.length>limit){out.push(line.slice(0,limit));line=line.slice(limit);}}
    if(line)out.push(line); return out.join("\n");
  }).join("\n");
};
const fieldLine=(label:string,value:unknown,emoji:string)=>{
  const full=emoji+" "+label+": "+String(value??"").trim();
  return String(value??"").trim()?wrapText(full,34).split("\n").map(esc).join("\n"):null;
};
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
    // Channel ID is not a secret; use the confirmed TELCOMFORT channel ID.
    const channelId = Deno.env.get("TELEGRAM_CHANNEL_ID") || "-1001376467767";
    if (!supabaseUrl || !anonKey || !botToken) {
      return reply({ error: "Supabase yoki Telegram maxfiy sozlamalari to‘liq kiritilmagan." }, 500);
    }

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return reply({ error: "Admin sessiyasi topilmadi." }, 401);
    const supabase = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) return reply({ error: "Admin sessiyasi yaroqsiz." }, 401);
    const { data: admin, error: adminError } = await supabase
      .from("admins").select("user_id").eq("user_id", userData.user.id).maybeSingle();
    if (adminError || !admin) return reply({ error: "Bu amal faqat TELCOMFORT administratori uchun." }, 403);

    const body = await req.json();
    const p = body?.product;
    if (!p?.id || !p?.name) return reply({ error: "Telefon ma’lumotlari yetarli emas." }, 400);

    const productUrl = "https://telcomfort.uz/#phone-" + encodeURIComponent(String(p.id));
    const price = String(p.price ?? "").trim();
    const priceText = price ? (price.startsWith("$") ? price : "$" + price) : "";
    const sellerMessage = "Assalomu alaykum! " + String(p.name) + (p.storage ? " " + String(p.storage) : "") + (priceText ? ", " + priceText : "") + " telefoni haqida ma'lumot olmoqchi edim.";
    const sellerUrl = "https://t.me/zokirjon2255?text=" + encodeURIComponent(sellerMessage);
    const lines = [
      "📱 <b>"+esc(wrapText(p.name))+"</b>","━━━━━━━━━━━━━━━━",
      fieldLine("Xotira",p.storage,"💾"),fieldLine("RAM",p.ram,"⚡"),
      fieldLine("Batareya",p.battery,"🔋"),fieldLine("SIM",formatSimLabel(p.sim_esim),"📶"),
      fieldLine("Karobka",p.box_status,"📦"),fieldLine("Region",p.region,"📍"),
      fieldLine("Holati",p.condition,"✨"),fieldLine("Rang",p.color,"🎨"),
      fieldLine("Qo‘shimcha tavsif",p.description,"📝"),"━━━━━━━━━━━━━━━━",
      priceText?"💰 Narxi: "+esc(priceText):null,"",
      '<a href="https://maps.app.goo.gl/31ezjsxRPvNcph7X9">🏬 TELCOMFORT NAMANGAN</a>',
      '<a href="tel:+998336902255">📞 +998 33 690 22 55</a>',
    ].filter(line=>line!==null);
    const caption=lines.join("\n").slice(0,1024);
    const photos=(Array.isArray(p.image_urls)?p.image_urls:[p.image_url])
      .filter((u:unknown):u is string=>typeof u==="string"&&u.startsWith("https://"))
      .filter((u:string,i:number,all:string[])=>all.indexOf(u)===i).slice(0,10);
    const valuationUrl = "https://telcomfort.uz/?open=valuation";
    const keyboard = { inline_keyboard: [
      [{ text: "🛍 Katalog", url: productUrl }, { text: "💰 Narxlash", url: valuationUrl }],
      [{ text: "💬 Sotuvchiga yozish", url: sellerUrl }],
    ] };
    const photo = Array.isArray(p.image_urls) && p.image_urls.length
      ? p.image_urls[0]
      : p.image_url;

    const send = async (method: string, payload: Record<string, unknown>) => {
      const response = await fetch("https://api.telegram.org/bot" + botToken + "/" + method, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.description || "Telegram API xatosi");
      return result;
    };

    if(photos.length>=2){
      try{
        const album = await send("sendMediaGroup",{chat_id:channelId,media:photos.map((media,i)=>({type:"photo",media,...(i===0?{caption,parse_mode:"HTML"}:{})}))});
        const firstPhoto = Array.isArray(album.result) ? album.result[0] : null;
        if (!firstPhoto?.message_id) throw new Error("Albom xabari topilmadi.");
        await send("editMessageReplyMarkup",{chat_id:channelId,message_id:firstPhoto.message_id,reply_markup:keyboard});
      }catch{await send("sendMessage",{chat_id:channelId,text:caption,parse_mode:"HTML",reply_markup:keyboard});}
    }else if(photos.length===1){
      try{await send("sendPhoto",{chat_id:channelId,photo:photos[0],caption,parse_mode:"HTML",reply_markup:keyboard});}
      catch{await send("sendMessage",{chat_id:channelId,text:caption,parse_mode:"HTML",reply_markup:keyboard});}
    }else await send("sendMessage",{chat_id:channelId,text:caption,parse_mode:"HTML",reply_markup:keyboard});
    return reply({ ok: true, message: "Telegram kanalga e’lon yuborildi." });
  } catch (error) {
    return reply({ error: error instanceof Error ? error.message : "Noma’lum xato" }, 500);
  }
});