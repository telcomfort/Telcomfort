import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-telegram-bot-api-secret-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json" },
});
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, c =>
  ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[c]!,
);
const normalize = (s: unknown) => String(s ?? "").toLowerCase()
  .replace(/ў/g,"у").replace(/қ/g,"к").replace(/ғ/g,"г").replace(/ҳ/g,"х")
  .replace(/[^a-zа-я0-9]+/gi," ").trim();
const priceNumber = (v: unknown) => {
  const n = Number(String(v ?? "").replace(/[^0-9.]/g,""));
  return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
};
const sha256 = async (value: string) => {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes)).map(x=>x.toString(16).padStart(2,"0")).join("");
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
    if (!supabaseUrl || !anonKey || !botToken) return reply({ error: "Maxfiy sozlamalar to‘liq emas." }, 500);

    const supabase = createClient(supabaseUrl, anonKey, { auth: { persistSession:false, autoRefreshToken:false } });
    const telegram = async (method: string, payload: Record<string, unknown>) => {
      const r = await fetch("https://api.telegram.org/bot" + botToken + "/" + method, {
        method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(payload),
      });
      const data = await r.json();
      if (!r.ok || !data.ok) throw new Error(data.description || "Telegram API xatosi");
      return data;
    };

    const body = await req.json();

    if (body?.action === "setup") {
      const auth = req.headers.get("Authorization");
      if (!auth) return reply({error:"Admin sessiyasi topilmadi."},401);
      const adminClient = createClient(supabaseUrl, anonKey, {
        global:{headers:{Authorization:auth}}, auth:{persistSession:false,autoRefreshToken:false},
      });
      const {data:userData,error:userError}=await adminClient.auth.getUser();
      if (userError || !userData.user) return reply({error:"Admin sessiyasi yaroqsiz."},401);
      const {data:admin,error:adminError}=await adminClient.from("admins").select("user_id").eq("user_id",userData.user.id).maybeSingle();
      if (adminError || !admin) return reply({error:"Faqat administrator ulashi mumkin."},403);
      const secret = await sha256(botToken);
      const webhook = supabaseUrl + "/functions/v1/telegram-assistant";
      const result = await telegram("setWebhook",{url:webhook,secret_token:secret,allowed_updates:["message"]});
      return reply({ok:true,message:"Telegram yordamchi bot ulandi.",telegram:result.description || "Webhook o‘rnatildi."});
    }

    const expected = await sha256(botToken);
    if (req.headers.get("x-telegram-bot-api-secret-token") !== expected) return reply({error:"Ruxsatsiz so‘rov."},401);

    const message = body?.message;
    const chatId = message?.chat?.id;
    const rawText = String(message?.text || "").trim();
    if (!chatId || !rawText) return reply({ok:true});
    const sendMessage = (text: string, markup?: unknown) => telegram("sendMessage",{
      chat_id:chatId,text,parse_mode:"HTML",...(markup?{reply_markup:markup}:{}),disable_web_page_preview:true,
    });

    const valuationStart = rawText.match(/^\/start(?:@\w+)?\s+([A-Za-z0-9_-]{40,60})$/i);
    if (valuationStart) {
      const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
      if (serviceKey) {
        const adminDb = createClient(supabaseUrl, serviceKey, { auth:{persistSession:false,autoRefreshToken:false} });
        const {data:valuation,error:valuationError}=await adminDb.from("customer_phone_valuations")
          .select("id,model,price_min,price_max,status").eq("request_token",valuationStart[1]).maybeSingle();
        if (valuationError) throw valuationError;
        if (valuation) {
          const {error:bindError}=await adminDb.from("customer_phone_valuations")
            .update({telegram_chat_id:String(chatId),updated_at:new Date().toISOString()}).eq("id",valuation.id);
          if (bindError) throw bindError;
          const linkedMessage = valuation.price_min !== null && valuation.price_min !== undefined && valuation.price_max !== null && valuation.price_max !== undefined
            ? "✅ <b>TELCOMFORT arizangiz Telegramga ulandi!</b>\n📱 " + esc(valuation.model) + "\n💵 <b>Avval belgilangan baho: $" + esc(valuation.price_min) + " – $" + esc(valuation.price_max) + "</b>\n\nSaytda <b>Sotaman</b> yoki <b>Keyinroq</b> tugmasini tanlang."
            : "✅ <b>TELCOMFORT arizangiz Telegramga ulandi!</b>\n📱 " + esc(valuation.model) + "\n\nXodim narxni belgilagach, shu bot orqali xabar olasiz.";
          await sendMessage(linkedMessage);
          return reply({ok:true,valuation_linked:true});
        }
      }
    }

    if (/^\/(start|help)(@\w+)?/i.test(rawText)) {
      await sendMessage("Assalomu alaykum! 👋\n<b>TELCOMFORT yordamchi</b> sizga saytdagi mavjud telefonlarni topib beradi.\n\nMasalan:\n• iPhone 13 128GB\n• Batareyasi 90% dan yuqori\n• Eng arzon iPhone\n• Samsung telefonlar\n\nQaysi telefon kerak?");
      return reply({ok:true});
    }

    const {data:products,error}=await supabase.from("products")
      .select("id,name,category,storage,sim_esim,battery,box_status,color,region,price,condition,description,image_url,image_urls,created_at")
      .eq("is_active",true).order("created_at",{ascending:false}).limit(150);
    if (error) throw error;
    const all=products||[];
    const q=normalize(rawText);
    const stop=new Set(["menga","kerak","bormi","bor","telefon","tel","iltimos","salom","assalom","assalomu","alaykum","qani","korsat","chiqar","narxi","qancha","necha","dan","bilan","uchun","va","yoki","eng","arzon","arzonroq","qimmat","qimmatrog","yaxshi","yangi","olmoqchiman","olaman"]);
    const tokens=q.split(/\s+/).filter(t=>t.length>1&&!stop.has(t));
    const cheap=/arzon|cheap|past narx/i.test(rawText);
    const expensive=/qimmat|premium/i.test(rawText);
    const scored=all.map(p=>{
      const hay=normalize([p.name,p.category,p.storage,p.sim_esim,p.battery,p.box_status,p.color,p.region,p.condition,p.description].join(" "));
      let score=0;
      for(const t of tokens) if(hay.includes(t)) score+=t.match(/^\d+$/)?2:3;
      if(tokens.length===0) score=1;
      return {...p,_score:score};
    }).filter(p=>p._score>0);
    if(cheap) scored.sort((a,b)=>priceNumber(a.price)-priceNumber(b.price));
    else if(expensive) scored.sort((a,b)=>priceNumber(b.price)-priceNumber(a.price));
    else scored.sort((a,b)=>b._score-a._score || String(b.created_at||"").localeCompare(String(a.created_at||"")));
    const countMatch=rawText.match(/(\d+)\s*(?:ta|dona)\b/i);
    const requestedCount=/\b(bitta|bir dona)\b/i.test(normalize(rawText))?1:
      countMatch?Math.max(1,Math.min(5,Number(countMatch[1]))):5;
    const found=scored.slice(0,requestedCount);
    if(!found.length){
      await sendMessage("Afsuski, so‘rovingizga mos telefon hozir katalogda topilmadi. Boshqa model yoki xotirani yozib ko‘ring.\n\n🌐 <a href=\"https://telcomfort.uz\">TELCOMFORT saytini ochish</a>");
      return reply({ok:true});
    }
    await sendMessage("🔎 So‘rovingiz bo‘yicha <b>"+found.length+" ta</b> mavjud telefon topildi:");
    for(const p of found){
      const url="https://telcomfort.uz/#phone-"+encodeURIComponent(String(p.id));
      const lines=[
        "📱 <b>"+esc(p.name)+"</b>",
        p.storage?"💾 Xotira: "+esc(p.storage):"",
        p.battery?"🔋 Batareya: "+esc(p.battery):"",
        p.condition?"✨ Holati: "+esc(p.condition):"",
        p.color?"🎨 Rang: "+esc(p.color):"",
        p.price?"💵 Narxi: "+esc(p.price):"",
        '<a href="https://maps.app.goo.gl/31ezjsxRPvNcph7X9">🏬 TELCOMFORT · Namangan</a>',
        '<a href="tel:+998336902255">📞 +998 33 690 22 55</a>',
      ].filter(Boolean);
      const photo=Array.isArray(p.image_urls)&&p.image_urls.length?p.image_urls[0]:p.image_url;
      const keyboard={inline_keyboard:[[{text:"🌐 Saytda ko‘rish",url}]]};
      if(photo && /^https:\/\//i.test(photo)){
        try{await telegram("sendPhoto",{chat_id:chatId,photo,caption:lines.join("\n").slice(0,1024),parse_mode:"HTML",reply_markup:keyboard});}
        catch{await sendMessage(lines.join("\n")+"\n"+url,keyboard);}
      } else await sendMessage(lines.join("\n")+"\n"+url,keyboard);
    }
    return reply({ok:true});
  } catch (error) {
    return reply({error:error instanceof Error?error.message:"Noma’lum xato"},500);
  }
});