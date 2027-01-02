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
const normalizeModelTokens = (value: unknown) => {
  let raw = String(value ?? "").toLowerCase()
    .replace(/(iphone|ayfon|aifon|ip)(\d+)/g, "$1 $2")
    .replace(/(pro)(max)/g, "$1 $2")
    .replace(/(\d+)(promax|pro|max|plus|ultra|mini|fe)/g, (_m, n, variant) => n + " " + variant.replace(/promax/g, "pro max"))
    .replace(/(\d+)\s*gb/g, "$1 ");
  const aliases: Record<string,string> = {
    ip:"iphone", ayfon:"iphone", aifon:"iphone", ayphone:"iphone",
    piro:"pro", pirо:"pro", poro:"pro", maks:"max", mak:"max",
    sams:"samsung", sam:"samsung", redmi:"redmi", xayomi:"xiaomi",
  };
  const stop = new Set(["menga","kerak","bormi","bor","telefon","tel","iltimos","salom","assalom","assalomu","alaykum","qani","korsat","chiqar","narxi","qancha","necha","dan","bilan","uchun","va","yoki","eng","arzon","arzonroq","qimmat","qimmatrog","yaxshi","yangi","olmoqchiman","olaman","mavjud","bormi","iltimos","ber","yubor","tashla","ko‘rsat","kursat"]);
  return normalize(raw).split(/\s+/).map(t=>aliases[t]||t).filter(t=>t.length>1&&!stop.has(t)&&t!=="gb");
};
const editDistance = (a: string, b: string) => {
  const row = Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){
    let prev=row[0]; row[0]=i;
    for(let j=1;j<=b.length;j++){
      const old=row[j];
      row[j]=Math.min(row[j]+1,row[j-1]+1,prev+(a[i-1]===b[j-1]?0:1));
      prev=old;
    }
  }
  return row[b.length];
};
const tokenMatches = (wanted: string, available: string[]) => {
  if(available.includes(wanted)) return true;
  if(/^\d+$/.test(wanted)) return false;
  return available.some(got=>got.length>=4 && Math.abs(got.length-wanted.length)<=1 && editDistance(wanted,got)<=1);
};
const priceNumber = (v: unknown) => {
  const n = Number(String(v ?? "").replace(/[^0-9.]/g,""));
  return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
};
const sha256 = async (value: string) => {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes)).map(x=>x.toString(16).padStart(2,"0")).join("");
};


// SIM qiymati bazada 1/2 bo‘lib qoladi; mijozga 1 ta/2 ta ko‘rsatiladi.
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
  let updateBody: any = null;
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
    updateBody = body;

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
      const result = await telegram("setWebhook",{url:webhook,secret_token:secret,allowed_updates:["message","callback_query"]});
      return reply({ok:true,message:"Telegram yordamchi bot ulandi.",telegram:result.description || "Webhook o‘rnatildi."});
    }

    const expected = await sha256(botToken);
    if (req.headers.get("x-telegram-bot-api-secret-token") !== expected) return reply({error:"Ruxsatsiz so‘rov."},401);

    const message = body?.message || body?.callback_query?.message;
    const chatId = message?.chat?.id;
    const rawText = String(message?.text || "").trim();
    if (!chatId || (!rawText && !body?.callback_query && !message?.photo && !message?.document && !message?.contact)) return reply({ok:true});
    const sendMessage = (text: string, markup?: unknown) => telegram("sendMessage",{
      chat_id:chatId,text,parse_mode:"HTML",...(markup?{reply_markup:markup}:{}),disable_web_page_preview:true,
    });

    const homeKeyboard = { keyboard:[
      [{text:"📱 Katalog"},{text:"🔎 Qidirish"}],
      [{text:"⚖️ Taqqoslash"},{text:"💰 Narxlatish"}],
      [{text:"📦 Buyurtmam"},{text:"📍 Manzil"}],
      [{text:"☎️ Sotuvchi"},{text:"🤖 Gemini yordamchi"}],
    ], resize_keyboard:true, one_time_keyboard:false, is_persistent:true, input_field_placeholder:"TELCOMFORT xizmatini tanlang" };
    const orderContactKeyboard = { keyboard:[
      [{text:"📲 Telegram raqamimni ulashish",request_contact:true}],
      [{text:"📦 Buyurtmam"}],
    ],resize_keyboard:true,one_time_keyboard:true };
    const getLatestCustomerOrder = async () => {
      const serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
      if(!serviceKey) throw new Error("Buyurtma xizmati sozlanmagan.");
      const adminDb=createClient(supabaseUrl,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
      const {data,error}=await adminDb.from("telcomfort_orders")
        .select("id,tracking_token,product_name,product_price,price_uzs,customer_phone,region,district,street,delivery,payment_confirmed,cancelled,stage,created_at,receipt_submitted_at")
        .eq("telegram_chat_id",String(chatId)).order("created_at",{ascending:false}).limit(1);
      if(error) throw error;
      return {db:adminDb,order:data?.[0]||null};
    };
    if(message?.contact){
      const contact=message.contact;
      if(contact.user_id && String(contact.user_id)!==String(message.from?.id)){
        await sendMessage("Xavfsizlik uchun faqat o‘zingizning Telegram raqamingizni ulashing.",orderContactKeyboard);
        return reply({ok:true,contact_accepted:false});
      }
      const phone=String(contact.phone_number||"").replace(/[^+0-9]/g,"").slice(0,24);
      const {order}=await getLatestCustomerOrder();
      if(!order){await sendMessage("Avval saytdagi buyurtmangizni Telegram botga ulang. Buyurtma sahifasidagi Telegram tugmasini bosing.",homeKeyboard);return reply({ok:true,order_found:false});}
      const customerName=[message.from?.first_name,message.from?.last_name].filter(Boolean).join(" ")||"Ko‘rsatilmagan";
      const username=message.from?.username?"@"+message.from.username:"Ko‘rsatilmagan";
      const adminText="📲 <b>Mijoz Telegram raqamini ulashdi</b>\n\n📱 "+esc(order.product_name||"Telefon buyurtmasi")+"\n☎️ Telegram raqami: <b>"+esc(phone)+"</b>\n☎️ Buyurtma raqami: "+esc(order.customer_phone||"—")+"\n👤 Ism: "+esc(customerName)+"\n🔗 Telegram: "+esc(username)+"\n📍 Manzil: "+esc([order.region,order.district,order.street].filter(Boolean).join(", ")||"—")+"\n\n<a href=\"https://telcomfort.uz/admin/\">Admin panel</a>";
      await telegram("sendMessage",{chat_id:"1227764924",text:adminText,parse_mode:"HTML",disable_web_page_preview:true});
      await sendMessage("✅ Telegram raqamingiz sotuvchiga yuborildi. To‘lov qilganingizdan keyin chek rasmini shu chatga yuboring. Admin to‘lovni qo‘lda tekshiradi.",homeKeyboard);
      return reply({ok:true,contact_forwarded:true});
    }
    if((Array.isArray(message?.photo)&&message.photo.length)||message?.document){
      const {db:orderDb,order}=await getLatestCustomerOrder();
      if(!order){await sendMessage("Chekni qabul qilishdan oldin buyurtmangizni Telegram botga ulang. Saytdagi buyurtma sahifasidan Telegram tugmasini bosing.",homeKeyboard);return reply({ok:true,order_found:false});}
      if(order.cancelled){await sendMessage("Bu buyurtma bekor qilingan. Yangi buyurtma yarating.");return reply({ok:true,order_cancelled:true});}
      if(order.payment_confirmed){await sendMessage("Bu buyurtma to‘lovi allaqachon admin tomonidan tasdiqlangan. Rahmat!",homeKeyboard);return reply({ok:true,payment_already_confirmed:true});}
      const receiptFile=message.document || message.photo[message.photo.length-1];
      const customerName=[message.from?.first_name,message.from?.last_name].filter(Boolean).join(" ")||"Ko‘rsatilmagan";
      const username=message.from?.username?"@"+message.from.username:"Ko‘rsatilmagan";
      const caption="🧾 <b>TELCOMFORT — TO‘LOV CHEKI KELDI</b>\n\n📱 "+esc(order.product_name||"Telefon buyurtmasi")+"\n💵 Summa: "+esc(order.product_price||"—")+(order.price_uzs?" · "+Number(order.price_uzs).toLocaleString("uz-UZ")+" so‘m":"")+"\n☎️ Telefon: "+esc(order.customer_phone||"—")+"\n👤 Mijoz: "+esc(customerName)+"\n🔗 Telegram: "+esc(username)+"\n📍 Manzil: "+esc([order.region,order.district,order.street].filter(Boolean).join(", ")||"—")+"\n\n⚠️ <b>To‘lovni tekshiring. Hali tasdiqlanmagan.</b>\n<a href=\"https://telcomfort.uz/admin/\">Admin panelni ochish</a>";
      await telegram(message.document?"sendDocument":"sendPhoto",{chat_id:"1227764924",[message.document?"document":"photo"]:receiptFile.file_id,caption,parse_mode:"HTML"});
      const {error:receiptUpdateError}=await orderDb.from("telcomfort_orders").update({receipt_submitted_at:new Date().toISOString(),receipt_file_type:message.document?.mime_type||"image/telegram-photo"}).eq("id",order.id);
      if(receiptUpdateError)console.error("TELCOMFORT manual receipt tracking failed:",receiptUpdateError);
      await sendMessage("✅ Chekingiz TELCOMFORT adminiga yuborildi. To‘lov tekshirilmoqda. Tasdiqlash faqat admin tomonidan amalga oshiriladi.",homeKeyboard);
      return reply({ok:true,receipt_forwarded:true});
    }

    const categoriesKeyboard = { inline_keyboard:[
      [{text:"iPhone",callback_data:"tc_cat_iphone"},{text:"Samsung",callback_data:"tc_cat_samsung"}],
      [{text:"Xiaomi",callback_data:"tc_cat_xiaomi"},{text:"Boshqa",callback_data:"tc_cat_other"}],
      [{text:"⬅️ Bosh menyu",callback_data:"tc_home"}],
    ]};
    const sendHome = async (target: string | number = chatId) => telegram("sendMessage",{
      chat_id:target,
      text:"Assalomu alaykum! 👋\n<b>TELCOMFORT yordamchi</b>ga xush kelibsiz.\nKerakli xizmatni pastdagi menyudan tanlang.",
      parse_mode:"HTML",reply_markup:homeKeyboard,disable_web_page_preview:true,
    });
    const sendRate = async (target: string | number = chatId) => {
      const r=await fetch("https://cbu.uz/uz/arkhiv-kursov-valyut/json/USD/",{headers:{"Accept":"application/json"}});
      if(!r.ok) throw new Error("Dollar kursini yuklab bo‘lmadi.");
      const rows=await r.json(),row=Array.isArray(rows)?rows[0]:rows;
      if(!row || !Number(row.Rate)) throw new Error("Rasmiy dollar kursi topilmadi.");
      const rate=new Intl.NumberFormat("uz-UZ").format(Number(row.Rate));
      await telegram("sendMessage",{chat_id:target,text:"💵 <b>TELCOMFORT — dollar kursi</b>\n\n1 USD = <b>"+rate+" so‘m</b>\nKurs sanasi: "+esc(row.Date||"—")+"\n\nManba: O‘zbekiston Respublikasi Markaziy banki.",parse_mode:"HTML",reply_markup:homeKeyboard,disable_web_page_preview:true});
    };
    const sendValuation = async (target: string | number = chatId) => telegram("sendMessage",{
      chat_id:target,
      text:"♻️ <b>Telefoningizni TELCOMFORT’da baholating</b>\n\nSayt orqali telefon modeli, xotirasi, batareya holati va 1–10 ta rasmini yuboring. Xodim odatda 5 daqiqadan 2 soatgacha javob beradi.\n\n👇 Baholash sahifasini oching:",
      parse_mode:"HTML",reply_markup:{inline_keyboard:[[{text:"📲 Telefonni narxlatish",url:"https://telcomfort.uz/?open=valuation"}]]},disable_web_page_preview:true,
    });
    const sendOneProduct = async (p: any, target: string | number = chatId) => {
      const productUrl = "https://telcomfort.uz/#phone-" + encodeURIComponent(String(p.id));
      const price = String(p.price ?? "").trim();
      const priceText = price ? (price.startsWith("$") ? price : "$" + price) : "";
      const sellerMessage = "Assalomu alaykum! " + String(p.name) + (p.storage ? " " + String(p.storage) : "") + (priceText ? ", " + priceText : "") + " telefoni haqida ma'lumot olmoqchi edim.";
      const sellerUrl = "https://t.me/zokirjon2255?text=" + encodeURIComponent(sellerMessage);
      const lines = [
        "📱 <b>" + esc(wrapText(p.name)) + "</b>", "━━━━━━━━━━━━━━━━",
        fieldLine("Xotira", p.storage, "💾"), fieldLine("RAM", p.ram, "⚡"),
        fieldLine("Batareya", p.battery, "🔋"), fieldLine("SIM", formatSimLabel(p.sim_esim), "📶"),
        fieldLine("Karobka", p.box_status, "📦"), fieldLine("Region", p.region, "📍"),
        fieldLine("Holati", p.condition, "✨"), fieldLine("Rang", p.color, "🎨"),
        fieldLine("Qo‘shimcha tavsif", p.description, "📝"), "━━━━━━━━━━━━━━━━",
        priceText ? "💰 Narxi: " + esc(priceText) : null, "",
        '<a href="https://maps.app.goo.gl/31ezjsxRPvNcph7X9">🏬 TELCOMFORT NAMANGAN</a>',
        '<a href="https://t.me/zokirjon2255">📞 +998 33 690 22 55</a>',
      ].filter(line => line !== null);
      const photos = (Array.isArray(p.image_urls) ? p.image_urls : [p.image_url])
        .filter((u: unknown): u is string => typeof u === "string" && u.startsWith("https://"))
        .filter((u: string, i: number, all: string[]) => all.indexOf(u) === i).slice(0, 10);
      const keyboard = { inline_keyboard: [
        [{ text: "🛍 Katalog", url: productUrl }, { text: "💰 Narxlash", url: "https://telcomfort.uz/?open=valuation" }],
        [{ text: "💬 Sotuvchiga yozish", url: sellerUrl }],
      ] };
      const caption = lines.join("\n").slice(0, 1024);
      let photoSent = false;
      if (photos.length >= 2) {
        try {
          await telegram("sendMediaGroup", {
            chat_id: target,
            media: photos.map((media, i) => ({
              type: "photo", media,
              ...(i === 0 ? { caption, parse_mode: "HTML" } : {}),
            })),
          });
          photoSent = true;
          await telegram("sendMessage", {
            chat_id: target, text: "━━━━━━━━━━━━━━━━", reply_markup: keyboard, disable_web_page_preview: true,
          });
        } catch (albumError) {
          console.error("Mahsulot albomini yuborishda xato:", albumError);
        }
      } else if (photos.length === 1) {
        try {
          await telegram("sendPhoto", {
            chat_id: target, photo: photos[0], caption, parse_mode: "HTML", reply_markup: keyboard,
          });
          photoSent = true;
        } catch (photoError) {
          console.error("Mahsulot rasmi yuborilmadi:", photoError);
        }
      }
      if (!photoSent) {
        await telegram("sendMessage", { chat_id: target, text: caption + "\n" + productUrl, parse_mode: "HTML", reply_markup: keyboard, disable_web_page_preview: true });
      }
    };

    const sendProducts = async (
      target: string | number = chatId,
      category = "",
      page = 0,
      pageSize = 5,
    ) => {
      const safePage = Math.max(0, Math.min(100, Math.floor(page)));
      const safeSize = Math.max(1, Math.min(5, Math.floor(pageSize)));
      const columns = "id,name,category,storage,ram,sim_esim,battery,box_status,condition,color,region,description,price,image_url,image_urls,created_at";
      let query = supabase.from("products")
        .select(columns, { count: "exact" })
        .eq("is_active", true)
        .is("sold_at", null)
        .order("created_at", { ascending: false });

      if (category === "iphone") {
        query = query.or("category.ilike.%iphone%,name.ilike.%iphone%");
      } else if (category === "samsung") {
        query = query.or("category.ilike.%samsung%,name.ilike.%samsung%");
      } else if (category === "xiaomi") {
        query = query.or("category.ilike.%xiaomi%,category.ilike.%redmi%,name.ilike.%xiaomi%,name.ilike.%redmi%");
      } else if (category === "other") {
        for (const word of ["iphone", "samsung", "xiaomi", "redmi"]) {
          query = query.not("name", "ilike", "%" + word + "%");
          query = query.not("category", "ilike", "%" + word + "%");
        }
      }

      const from = safePage * safeSize;
      const { data, error, count } = await query.range(from, from + safeSize - 1);
      if (error) throw new Error("Katalogni yuklashda xatolik: " + error.message);

      const rows = data || [];
      const labels: Record<string, string> = {
        iphone: "iPhone",
        samsung: "Samsung",
        xiaomi: "Xiaomi / Redmi",
        other: "Boshqa telefonlar",
      };
      const label = category ? (labels[category] || "Telefonlar") : "Barcha telefonlar";

      if (safePage === 0) {
        await telegram("sendMessage", {
          chat_id: target,
          text: "📱 <b>TELCOMFORT katalogi — " + esc(label) + "</b>\nMavjud telefonlardan namunalar. Bo‘limni tanlash uchun quyidagi tugmalardan foydalaning.",
          parse_mode: "HTML",
          reply_markup: {
            inline_keyboard: [
              [{ text: "iPhone", callback_data: "tc_cat_iphone_0" }, { text: "Samsung", callback_data: "tc_cat_samsung_0" }],
              [{ text: "Xiaomi", callback_data: "tc_cat_xiaomi_0" }, { text: "Boshqa", callback_data: "tc_cat_other_0" }],
            ],
          },
          disable_web_page_preview: true,
        });
      }

      if (!rows.length) {
        await telegram("sendMessage", {
          chat_id: target,
          text: safePage ? "Bu bo‘limda boshqa telefon topilmadi." : "Hozir bu bo‘limda faol telefon topilmadi. To‘liq katalogni saytdan ko‘ring.",
          reply_markup: homeKeyboard,
        });
        return;
      }

      for (const p of rows) {
        const productUrl = "https://telcomfort.uz/#phone-" + encodeURIComponent(String(p.id));
        const price = String(p.price ?? "").trim();
        const priceText = price ? (price.startsWith("$") ? price : "$" + price) : "";
        const sellerMessage = "Assalomu alaykum! " + String(p.name) + (p.storage ? " " + String(p.storage) : "") + (priceText ? ", " + priceText : "") + " telefoni haqida ma'lumot olmoqchi edim.";
        const sellerUrl = "https://t.me/zokirjon2255?text=" + encodeURIComponent(sellerMessage);
        const lines=[
        "📱 <b>"+esc(wrapText(p.name))+"</b>","━━━━━━━━━━━━━━━━",
        fieldLine("Xotira",p.storage,"💾"),fieldLine("RAM",p.ram,"⚡"),
        fieldLine("Batareya",p.battery,"🔋"),fieldLine("SIM",formatSimLabel(p.sim_esim),"📶"),
        fieldLine("Karobka",p.box_status,"📦"),fieldLine("Region",p.region,"📍"),
        fieldLine("Holati",p.condition,"✨"),fieldLine("Rang",p.color,"🎨"),
        fieldLine("Qo‘shimcha tavsif",p.description,"📝"),"━━━━━━━━━━━━━━━━",
        priceText?"💰 Narxi: "+esc(priceText):null,"",
        '<a href="https://maps.app.goo.gl/31ezjsxRPvNcph7X9">🏬 TELCOMFORT NAMANGAN</a>',
        '<a href="https://t.me/zokirjon2255">📞 +998 33 690 22 55</a>',
      ].filter(line=>line!==null);
      const photos=(Array.isArray(p.image_urls)?p.image_urls:[p.image_url])
        .filter((u:unknown):u is string=>typeof u==="string"&&u.startsWith("https://"))
        .filter((u:string,i:number,all:string[])=>all.indexOf(u)===i).slice(0,10);
      const keyboard={inline_keyboard:[
        [{text:"🛍 Katalog",url:productUrl},{text:"💰 Narxlash",url:"https://telcomfort.uz/?open=valuation"}],
        [{text:"💬 Sotuvchiga yozish",url:sellerUrl}],
      ]};
      const caption=lines.join("\n").slice(0,1024);
      let photoSent = false;
      if (photos.length >= 2) {
        try {
          await telegram("sendMediaGroup", {
            chat_id: target,
            media: photos.map((media, i) => ({
              type: "photo", media,
              ...(i === 0 ? { caption, parse_mode: "HTML" } : {}),
            })),
          });
          photoSent = true;
          await telegram("sendMessage", {
            chat_id: target, text: "━━━━━━━━━━━━━━━━", reply_markup: keyboard, disable_web_page_preview: true,
          });
        } catch (albumError) {
          console.error("Katalog albomini yuborishda xato:", albumError);
        }
      } else if (photos.length === 1) {
        try {
          await telegram("sendPhoto", {
            chat_id: target, photo: photos[0], caption, parse_mode: "HTML", reply_markup: keyboard,
          });
          photoSent = true;
        } catch (photoError) { console.error("Katalog rasmi yuborilmadi:", photoError); }
      }
      if (!photoSent) await telegram("sendMessage", { chat_id: target, text: caption + "\n" + productUrl, parse_mode: "HTML", reply_markup: keyboard, disable_web_page_preview: true });
      }
    };

    if (body?.callback_query) {
      const cb = body.callback_query;
      const action = String(cb.data || "");
      const target = cb.message?.chat?.id || cb.from?.id;
      const isCustomerChoice = action.startsWith("tc_customer_sell_") || action.startsWith("tc_customer_later_");
      if (!isCustomerChoice) {
        try {
          await telegram("answerCallbackQuery", { callback_query_id: cb.id });
        } catch (_callbackError) {
          // Eski callback javoblari Telegram tomonidan rad etilishi mumkin.
        }
      }

      if (isCustomerChoice) {
        const isSell = action.startsWith("tc_customer_sell_");
        const valuationId = action.slice(isSell ? "tc_customer_sell_".length : "tc_customer_later_".length);
        const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
        if (!serviceKey) throw new Error("Server kaliti topilmadi.");
        const adminDb = createClient(supabaseUrl,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
        const {data:valuation,error:valuationError}=await adminDb.from("customer_phone_valuations")
          .select("id,model,telegram_chat_id,status")
          .eq("id",valuationId)
          .eq("telegram_chat_id",String(target))
          .maybeSingle();
        if(valuationError) throw valuationError;
        if(!valuation || valuation.status!=="quoted") {
          try { await telegram("answerCallbackQuery",{callback_query_id:cb.id,text:"Baholash natijasi topilmadi yoki eskirgan.",show_alert:true}); } catch(_e) {}
          await telegram("sendMessage",{chat_id:target,text:"Bu baholash natijasi topilmadi yoki eskirgan. Iltimos, TELCOMFORT bilan bog‘laning."});
        } else {
          const choice=isSell?"sell":"later";
          const {error:updateError}=await adminDb.from("customer_phone_valuations")
            .update({customer_choice:choice,updated_at:new Date().toISOString()})
            .eq("id",valuation.id)
            .eq("telegram_chat_id",String(target));
          if(updateError) throw updateError;
          // Asl xabardagi uchala tugmani qayta biriktiramiz: mijoz keyin ham tanlovini o‘zgartira oladi.
          await telegram("editMessageReplyMarkup",{
            chat_id:target,
            message_id:cb.message?.message_id,
            reply_markup:{inline_keyboard:[
              [{text:"🌐 Saytda ko‘rish",url:"https://telcomfort.uz"}],
              [{text:"💰 Sotaman",callback_data:"tc_customer_sell_"+valuation.id}],
              [{text:"⏳ Keyinroq",callback_data:"tc_customer_later_"+valuation.id}]
            ]}
          });
          try {
            await telegram("answerCallbackQuery",{
              callback_query_id:cb.id,
              text:isSell?"Sotish tanlovingiz saqlandi. Tugmalar qoladi.":"Tanlovingiz saqlandi. Keyin ham “Sotaman”ni bosishingiz mumkin."
            });
          } catch(_callbackError) {}
          await telegram("sendMessage",{
            chat_id:target,
            text:isSell
              ? "✅ <b>Sotish istagingiz qabul qilindi!</b>\n📱 "+esc(valuation.model)+"\nTELCOMFORT xodimi siz bilan bog‘lanadi.\n\nIstasangiz, yuqoridagi tugmalar orqali tanlovingizni keyin ham o‘zgartirishingiz mumkin."
              : "⏳ <b>Tanlovingiz saqlandi.</b>\n📱 "+esc(valuation.model)+"\nYuqoridagi <b>💰 Sotaman</b> tugmasi qoladi — istalgan payt bosishingiz mumkin.",
            parse_mode:"HTML",
            disable_web_page_preview:true
          });
        }
      } else if (action.startsWith("tc_quote_")) {
        if (String(cb.from?.id) !== "1227764924") {
          await telegram("sendMessage",{chat_id:target,text:"Bu amal faqat TELCOMFORT administratoriga ruxsat etilgan."});
        } else {
          const valuationId = action.slice("tc_quote_".length);
          const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
          if (!serviceKey) throw new Error("Server kaliti topilmadi.");
          const adminDb = createClient(supabaseUrl,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
          const {data:valuation,error:vError}=await adminDb.from("customer_phone_valuations").select("id,model").eq("id",valuationId).maybeSingle();
          if(vError) throw vError;
          if(!valuation) await telegram("sendMessage",{chat_id:target,text:"Baholash arizasi topilmadi."});
          else {
            const {error:sError}=await adminDb.from("telegram_valuation_sessions").upsert({admin_chat_id:String(target),valuation_id:valuation.id,step:"range",price_min:null,price_max:null,updated_at:new Date().toISOString()});
            if(sError) throw sError;
            await telegram("sendMessage",{chat_id:target,text:"💵 <b>"+esc(valuation.model)+"</b> uchun narx oralig‘ini yuboring.\nMasalan: <code>230-250</code>\n\nBekor qilish uchun /bekor yozing.",parse_mode:"HTML"});
          }
        }
      } else if (action.startsWith("tc_model_")) {
        const productId=action.slice("tc_model_".length);
        const {data:selected,error:selectedError}=await supabase.from("products")
          .select("id,name,category,storage,ram,sim_esim,battery,box_status,color,region,price,condition,description,image_url,image_urls,created_at")
          .eq("id",productId).eq("is_active",true).is("sold_at",null).maybeSingle();
        if(selectedError) throw selectedError;
        if(selected) await sendOneProduct(selected,target);
        else await telegram("sendMessage",{chat_id:target,text:"Bu telefon hozir katalogda mavjud emas. Boshqa modelni tanlang."});
      } else if (action === "tc_home") {
        await sendHome(target);
      } else {
        const categoryMatch = action.match(/^tc_cat_(iphone|samsung|xiaomi|other)_(\d+)$/);
        const pageMatch = action.match(/^tc_page_(all|iphone|samsung|xiaomi|other)_(\d+)$/);
        if (categoryMatch) {
          await sendProducts(target, categoryMatch[1], Number(categoryMatch[2]));
        } else if (pageMatch) {
          await sendProducts(target, pageMatch[1] === "all" ? "" : pageMatch[1], Number(pageMatch[2]));
        }
      }
      return reply({ ok: true });
    }

    if (String(message?.from?.id) === "1227764924" && rawText) {
      const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
      if (serviceKey) {
        const adminDb = createClient(supabaseUrl,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
        if (rawText === "/bekor") {
          await adminDb.from("telegram_valuation_sessions").delete().eq("admin_chat_id",String(chatId));
          await sendMessage("Narx kiritish bekor qilindi.");
          return reply({ok:true});
        }
        const {data:session,error:sessionError}=await adminDb.from("telegram_valuation_sessions").select("*").eq("admin_chat_id",String(chatId)).maybeSingle();
        if(sessionError) { console.error("Telegram valuation session lookup failed:",sessionError); }
        if(!sessionError && session?.step==="range") {
          const match=rawText.match(/^\$?\s*(\d+(?:\.\d+)?)\s*(?:-|–|—|dan)\s*\$?\s*(\d+(?:\.\d+)?)$/i);
          if(!match) {
            await sendMessage("Narx oralig‘ini to‘g‘ri yozing. Masalan: <code>230-250</code>. Bekor qilish: /bekor",);
            return reply({ok:true});
          }
          const min=Number(match[1]),max=Number(match[2]);
          if(min<=0||max<min) { await sendMessage("Narx noto‘g‘ri. Eng yuqori narx eng past narxdan kam bo‘lmasin."); return reply({ok:true}); }
          const {error:updateSessionError}=await adminDb.from("telegram_valuation_sessions").update({step:"note",price_min:min,price_max:max,updated_at:new Date().toISOString()}).eq("admin_chat_id",String(chatId));
          if(updateSessionError) throw updateSessionError;
          await sendMessage("📝 Endi shu narx nima uchun belgilanganini qisqa yozing. Masalan: <i>Batareya 86%, korpusda mayda tirnalishlar bor.</i>\n\nIzohni yuboring. Izohsiz yuborish uchun <code>-</code> yozing.",);
          return reply({ok:true});
        }
        if(session?.step==="note") {
          const quoteNote=rawText==="-"?"":rawText.slice(0,500);
          const {data:valuation,error:readError}=await adminDb.from("customer_phone_valuations").select("id,model,telegram_chat_id").eq("id",session.valuation_id).maybeSingle();
          if(readError) throw readError;
          if(!valuation) throw new Error("Baholash arizasi topilmadi.");
          const {error:updateError}=await adminDb.from("customer_phone_valuations").update({price_min:session.price_min,price_max:session.price_max,quote_note:quoteNote,status:"quoted",customer_choice:null,updated_at:new Date().toISOString()}).eq("id",valuation.id);
          if(updateError) throw updateError;
          await adminDb.from("telegram_valuation_sessions").delete().eq("admin_chat_id",String(chatId));
          await sendMessage("✅ <b>Narx mijoz arizasiga saqlandi.</b>\n📱 "+esc(valuation.model)+"\n💵 <b>$"+session.price_min+" – $"+session.price_max+"</b>\n📝 "+esc(quoteNote||"Izoh kiritilmadi."),);
          if(botToken && valuation.telegram_chat_id) {
            const customerText="📱 <b>TELCOMFORT telefon bahosi tayyor!</b>\nModel: "+esc(valuation.model)+"\nTaxminiy narx: <b>$"+session.price_min+" – $"+session.price_max+"</b>"+(quoteNote?"\n📝 Izoh: "+esc(quoteNote):"")+"\n\nSaytda <b>Sotaman</b> yoki <b>Keyinroq</b> tugmasini tanlang.";
            try { await telegram("sendMessage",{chat_id:valuation.telegram_chat_id,text:customerText,parse_mode:"HTML",reply_markup:{inline_keyboard:[[{text:"🌐 Saytda ko‘rish",url:"https://telcomfort.uz"}],[{text:"💰 Sotaman",callback_data:"tc_customer_sell_"+valuation.id}],[{text:"⏳ Keyinroq",callback_data:"tc_customer_later_"+valuation.id}]]},disable_web_page_preview:true}); }
            catch(e) { console.error("Mijozga baho yuborilmadi:",e); }
          }
          return reply({ok:true,valuation_quoted:true});
        }
      }
    }

    const botCommands: Array<{command:string;description:string}> = [];
    if(/^\/yangila(?:@\w+)?$/i.test(rawText)){
      if(String(message?.from?.id)!=="1227764924"){await sendMessage("Bu buyruq faqat TELCOMFORT administratoriga ruxsat etilgan.");return reply({ok:true});}
      const webhookUrl=supabaseUrl+"/functions/v1/telegram-assistant";
      await telegram("setWebhook",{url:webhookUrl,secret_token:expected,allowed_updates:["message","callback_query"]});
      await telegram("setMyCommands",{commands:botCommands,scope:{type:"all_private_chats"}});
      await telegram("setChatMenuButton",{menu_button:{type:"default"}});
      await sendMessage("✅ TELCOMFORT menyusi ixcham tugmalarga yangilandi. Xizmatni pastdagi tugmalardan tanlang.",homeKeyboard);
      return reply({ok:true});
    }

    if(/^\/buyurtmam(?:@\w+)?$/i.test(rawText) || rawText==="📦 Buyurtmam"){
      const serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
      if(!serviceKey)throw new Error("Buyurtma ma’lumotlarini olish uchun server sozlamasi topilmadi.");
      const customerDb=createClient(supabaseUrl,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
      const {data:orders,error:ordersError}=await customerDb.from("telcomfort_orders")
        .select("tracking_token,product_name,stage,payment_confirmed,cancelled,created_at")
        .eq("telegram_chat_id",String(chatId)).order("created_at",{ascending:false}).limit(1);
      if(ordersError)throw new Error("Buyurtma holatini olishda xato: "+ordersError.message);
      const order=orders?.[0];
      if(!order){
        await sendMessage("📦 Sizga ulangan buyurtma topilmadi. Buyurtma sahifasidagi “Telegramda buyurtma xabarlarini olish” tugmasini bosib, botda Start ni bosing.",homeKeyboard);
        return reply({ok:true,order_found:false});
      }
      const stages=["Buyurtma qabul qilindi","To‘lov tasdiqlandi","Buyurtma tayyorlanmoqda","BTS xizmatiga topshirildi","Yo‘lda","BTS bo‘limiga yetib keldi","Mijozga topshirildi"];
      const stage=order.cancelled?"Xarid bekor qilingan":stages[Math.max(1,Math.min(7,Number(order.stage)||1))-1];
      const payment=order.cancelled?"Bekor qilingan":order.payment_confirmed?"Tasdiqlangan ✓":"Tekshirilmoqda";
      const trackingUrl="https://telcomfort.uz/tracking.html?token="+encodeURIComponent(order.tracking_token);
      await telegram("sendMessage",{chat_id:chatId,text:`📦 <b>TELCOMFORT — buyurtmangiz holati</b>\n\n📱 ${esc(order.product_name||"Telefon buyurtmasi")}\n💳 To‘lov: <b>${payment}</b>\n📍 Joriy holat: <b>${esc(stage)}</b>\n\n🔎 <a href="${trackingUrl}">Batafsil holatni ko‘rish</a>`,parse_mode:"HTML",reply_markup:homeKeyboard,disable_web_page_preview:true});
      return reply({ok:true,order_found:true});
    }
    if(rawText === "/telefon_katalogi" || rawText==="📱 Katalog"){
      await sendMessage("📱 <b>TELCOMFORT telefon katalogini ko‘rish</b>\n\n🌐 <a href=\"https://telcomfort.uz\">https://telcomfort.uz</a>",homeKeyboard);
      return reply({ok:true});
    }
    if(rawText === "/telefon_qidirish" || rawText==="🔎 Qidirish"){await sendMessage("🔎 Qidirayotgan telefoningiz modelini yozing. Masalan: iPhone 13 Pro 128GB.");return reply({ok:true});}
    if(rawText === "/taqqoslash" || rawText==="⚖️ Taqqoslash"){await sendMessage("⚖️ <b>Telefonlarni taqqoslash</b> bo‘limini oching:",{inline_keyboard:[[{text:"⚖️ Taqqoslashni ochish",url:"https://telcomfort.uz/?open=compare"}]]});return reply({ok:true});}
    if(rawText === "/narxlatish" || rawText==="💰 Narxlatish"){await sendValuation();return reply({ok:true});}
    if(rawText === "/manzil" || rawText==="📍 Manzil"){await sendMessage("📍 <b>TELCOMFORT — Namangan Chorsu</b>\nSultan Telefon Markazi, kirganda o‘ngdan 2-do‘kon.",{inline_keyboard:[[{text:"📍 Xaritada ochish",url:"https://maps.app.goo.gl/sc6cs11AmNdp8jqr6"}]]});return reply({ok:true});}
    if(rawText === "/sotuvchi_raqami" || rawText==="☎️ Sotuvchi"){await sendMessage("📞 <b>TELCOMFORT sotuvchisi</b>\n+998 33 690 22 55",{inline_keyboard:[[{text:"💬 Sotuvchiga yozish",url:"https://t.me/zokirjon2255"}]]});return reply({ok:true});}

    if(/^\/kanalmenyu(?:@\w+)?$/i.test(rawText)){
      if(String(message?.from?.id)!=="1227764924"){await sendMessage("Bu buyruq faqat TELCOMFORT administratoriga ruxsat etilgan.");return reply({ok:true});}
      const channel="@telcomfort";
      const post=await telegram("sendMessage",{
        chat_id:channel,
        text:"✨ <b>TELCOMFORT — xizmatlar menyusi</b>\n\nTelefon katalogi, telefon baholash va dollar kursini quyidagi tugmalar orqali oching.",
        parse_mode:"HTML",
        reply_markup:{inline_keyboard:[
          [{text:"📱 Telefon katalogi",url:"https://t.me/telcomfort_aibot?start=catalog"},{text:"📋 Qisqa katalog",url:"https://t.me/telcomfort_aibot?start=short"}],
          [{text:"♻️ Telefon narxlatish",url:"https://t.me/telcomfort_aibot?start=valuation"},{text:"💵 Dollar kursi",url:"https://t.me/telcomfort_aibot?start=rate"}],
          [{text:"🌐 TELCOMFORT sayti",url:"https://telcomfort.uz"},{text:"📍 Do‘kon manzili",url:"https://maps.app.goo.gl/31ezjsxRPvNcph7X9"}]
        ]}
      });
      let pinned = true;
      try { await telegram("pinChatMessage", { chat_id: channel, message_id: post.result.message_id, disable_notification: true }); }
      catch (_pinError) { pinned = false; }
      await sendMessage(pinned
        ? "✅ TELCOMFORT xizmatlar menyusi kanalga joylandi va mahkamlandi."
        : "✅ Menyu kanalga joylandi. ⚠️ Lekin postni mahkamlash amalga oshmadi. Botga postlarni mahkamlash huquqini bering.", homeKeyboard);
      return reply({ok:true});
    }

    const orderStart = rawText.match(/^\/start(?:@\w+)?\s+order_([A-Za-z0-9_-]{32,80})$/i);
    if (orderStart) {
      const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
      if (!serviceKey) throw new Error("Server sozlamasi topilmadi: service role kaliti mavjud emas.");
      const adminDb = createClient(supabaseUrl, serviceKey, { auth:{persistSession:false,autoRefreshToken:false} });
      const {data:order,error:orderError}=await adminDb.from("telcomfort_orders")
        .select("id,tracking_token,product_name,product_price,price_uzs,customer_phone,region,district,street,delivery,stage,payment_confirmed,cancelled,telegram_chat_id,receipt_submitted_at")
        .eq("tracking_token",orderStart[1]).maybeSingle();
      if(orderError) throw new Error("Buyurtma bazasidan o‘qishda xato: "+orderError.message);
      if(!order) {
        await sendMessage("⚠️ Buyurtma havolasi topilmadi yoki eskirgan. Saytdagi “Buyurtma holati” sahifasidan Telegram tugmasini qayta bosing.");
        return reply({ok:true,order_linked:false});
      }
      const wasLinked=String(order.telegram_chat_id||"")===String(chatId);
      const {error:bindError}=await adminDb.from("telcomfort_orders")
        .update({telegram_chat_id:String(chatId)}).eq("id",order.id);
      if(bindError) throw new Error("Telegram hisobini buyurtmaga ulashda xato: "+bindError.message);
      const orderStages=["Buyurtma qabul qilindi","To‘lov tasdiqlandi","Buyurtma tayyorlanmoqda","BTS xizmatiga topshirildi","Yo‘lda","BTS bo‘limiga yetib keldi","Mijozga topshirildi"];
      const current=order.cancelled?"Xarid bekor qilingan":orderStages[Math.max(1,Math.min(7,Number(order.stage)||1))-1];
      const trackingUrl="https://telcomfort.uz/tracking.html?token="+encodeURIComponent(order.tracking_token);
      await sendMessage("✅ <b>TELCOMFORT buyurtmangiz Telegramga ulandi!</b>\n\n📱 "+esc(order.product_name)+"\n📦 Hozirgi holat: <b>"+esc(current)+"</b>\n\n<a href=\""+trackingUrl+"\">Buyurtmam holatini ko‘rish</a>\n\n"+(order.receipt_submitted_at?"🧾 Chekingiz TELCOMFORT xodimiga yuborildi. To‘lov tekshirilmoqda.":"📲 Telegram raqamingizni ulashing. Chekni shu chatga yuborsangiz, xodimga yetkazamiz.")+"",orderContactKeyboard);
      if(!wasLinked){
        const adminUrl="https://telcomfort.uz/admin/";
        const adminText="🛒 <b>Yangi TELCOMFORT buyurtmasi Telegram botga ulandi</b>\n\n📱 "+esc(order.product_name)+"\n💵 Narxi: "+esc(order.product_price||"Aniqlashtiriladi")+(order.price_uzs?" · "+Number(order.price_uzs).toLocaleString("uz-UZ")+" so‘m":"")+"\n☎️ Telefon: "+esc(order.customer_phone||"—")+"\n📍 Manzil: "+esc([order.region,order.district,order.street].filter(Boolean).join(", ")||"—")+"\n🚚 Yetkazish: "+esc(order.delivery||"—")+"\n💳 To‘lov: "+(order.payment_confirmed?"tasdiqlangan":"tekshirilmoqda")+"\n📦 Holat: "+esc(current)+"\n\n<a href=\""+adminUrl+"\">Admin panel — buyurtmani boshqarish</a>";
        try { await telegram("sendMessage",{chat_id:"1227764924",text:adminText,parse_mode:"HTML",disable_web_page_preview:true}); }
        catch(adminNotifyError){console.error("TELCOMFORT admin buyurtma xabari yuborilmadi:",adminNotifyError);}
      }
      return reply({ok:true,order_linked:true});
    }

    const valuationStart = rawText.match(/^\/start(?:@\w+)?\s+([A-Za-z0-9_-]{40,60})$/i);
    if (valuationStart) {
      const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
      if (serviceKey) {
        const adminDb = createClient(supabaseUrl, serviceKey, { auth:{persistSession:false,autoRefreshToken:false} });
        const {data:valuation,error:valuationError}=await adminDb.from("customer_phone_valuations")
          .select("id,model,price_min,price_max,quote_note,status").eq("request_token",valuationStart[1]).maybeSingle();
        if (valuationError) throw valuationError;
        if (valuation) {
          const {error:bindError}=await adminDb.from("customer_phone_valuations")
            .update({telegram_chat_id:String(chatId),updated_at:new Date().toISOString()}).eq("id",valuation.id);
          if (bindError) throw bindError;
          const linkedMessage = valuation.price_min !== null && valuation.price_min !== undefined && valuation.price_max !== null && valuation.price_max !== undefined
            ? "✅ <b>TELCOMFORT arizangiz Telegramga ulandi!</b>\n📱 " + esc(valuation.model) + "\n💵 <b>Avval belgilangan baho: $"+esc(valuation.price_min)+" – $"+esc(valuation.price_max)+"</b>"+(valuation.quote_note?"\n📝 Izoh: "+esc(valuation.quote_note):"")+"\n\nSaytda <b>Sotaman</b> yoki <b>Keyinroq</b> tugmasini tanlang."
            : "✅ <b>TELCOMFORT arizangiz Telegramga ulandi!</b>\n📱 " + esc(valuation.model) + "\n\nXodim narxni belgilagach, shu bot orqali xabar olasiz.";
          if(valuation.status==="quoted" && valuation.price_min!==null && valuation.price_max!==null) {
            await telegram("sendMessage",{chat_id:chatId,text:linkedMessage,parse_mode:"HTML",reply_markup:{inline_keyboard:[[{text:"🌐 Saytda ko‘rish",url:"https://telcomfort.uz"}],[{text:"💰 Sotaman",callback_data:"tc_customer_sell_"+valuation.id}],[{text:"⏳ Keyinroq",callback_data:"tc_customer_later_"+valuation.id}]]},disable_web_page_preview:true});
            await sendHome();
          } else {
            await sendMessage(linkedMessage,homeKeyboard);
          }
          return reply({ok:true,valuation_linked:true});
        }
      }
    }


    const startPayload=(rawText.match(/^\/start(?:@\w+)?(?:\s+([A-Za-z0-9_-]+))?/i)||[])[1]||"";
    if(/^\/start(?:@\w+)?(?:\s+[A-Za-z0-9_-]+)?$/i.test(rawText)){
      if(startPayload==="catalog"){await sendHome();await sendProducts();return reply({ok:true});}
      if(startPayload==="short"){await sendHome();await sendProducts(chatId,"",0,3);return reply({ok:true});}
      if(startPayload==="rate"){await sendHome();await sendRate();return reply({ok:true});}
      if(startPayload==="valuation"){await sendHome();await sendValuation();return reply({ok:true});}
      if(!startPayload){await sendHome();return reply({ok:true});}
    }
    if(rawText==="📱 Telefon katalogi"){await sendProducts();return reply({ok:true});}
    if(rawText==="📋 Qisqa katalog"){await sendProducts(chatId,"",0,3);return reply({ok:true});}
    if(rawText==="♻️ Telefon narxlatish"){await sendValuation();return reply({ok:true});}
    if(rawText==="💵 Dollar kursi"){await sendRate();return reply({ok:true});}
    if(rawText==="🤖 Gemini yordamchi"){await sendMessage("🤖 <b>Gemini AI yordamchisi</b>\nSavollaringizga javob olish va telefon tanlashda yordam so‘rash uchun quyidagi tugmani bosing.",{inline_keyboard:[[{text:"🤖 Gemini yordamchini ochish",url:"https://telcomfort.uz/?open=gemini"}]]});return reply({ok:true});}
    if(rawText==="📍 Do‘kon manzili"){await telegram("sendMessage",{chat_id:chatId,text:"📍 TELCOMFORT — Namangan Chorsu, Sultan Telefon Markazi, kirganda o‘ngdan 2-do‘kon.",reply_markup:{inline_keyboard:[[{text:"Xaritada ochish",url:"https://maps.app.goo.gl/31ezjsxRPvNcph7X9"}]]}});return reply({ok:true});}


    if (/^\/(help)(@\w+)?/i.test(rawText)) {
      await sendHome();
      return reply({ok:true});
    }

    const {data:products,error}=await supabase.from("products")
      .select("id,name,category,storage,ram,sim_esim,battery,box_status,color,region,price,condition,description,image_url,image_urls,created_at")
      .eq("is_active",true).order("created_at",{ascending:false}).limit(150);
    if (error) throw error;
    const all=products||[];
    const queryTokens=normalizeModelTokens(rawText);
    const stopOnly = queryTokens.length===0;
    if(stopOnly){
      await sendMessage("Qidirish uchun telefon modelini yozing. Masalan: <b>iPhone 14 Pro</b> yoki <b>ip 14 pro</b>.");
      return reply({ok:true});
    }
    const scored=all.map(p=>{
      const modelTokens=normalizeModelTokens(String(p.name||"")+" "+String(p.storage||""));
      const variantWords=["pro","max","plus","ultra","mini","fe"];
      const requestedVariants=queryTokens.filter(t=>variantWords.includes(t));
      const actualVariants=modelTokens.filter(t=>variantWords.includes(t));
      const numeric=queryTokens.filter(t=>/^\d+$/.test(t));
      const brand=queryTokens.find(t=>["iphone","samsung","xiaomi","redmi","google","pixel","honor","huawei","oppo","vivo","tecno","infinix","realme"].includes(t));
      let matched=0;
      for(const token of queryTokens) if(tokenMatches(token,modelTokens)) matched++;
      const allTokensMatch=matched===queryTokens.length;
      const hasNumbers=numeric.every(n=>modelTokens.includes(n));
      const hasBrand=!brand||modelTokens.includes(brand);
      const variantConflict=actualVariants.some(v=>!requestedVariants.includes(v)&&!(v==="pro"&&requestedVariants.includes("max")));
      const exact=allTokensMatch&&hasNumbers&&hasBrand&&!variantConflict;
      let score=0;
      for(const token of queryTokens) if(tokenMatches(token,modelTokens)) score+=/^\d+$/.test(token)?8:token.length>=4?5:3;
      if(brand&&modelTokens.includes(brand)) score+=8;
      if(numeric.length&&hasNumbers) score+=10;
      if(requestedVariants.every(v=>modelTokens.includes(v))) score+=8;
      if(variantConflict) score-=12;
      return {...p,_tokens:modelTokens,_score:score,_exact:exact};
    });
    const exactMatches=scored.filter(p=>p._exact)
      .sort((a,b)=>String(b.created_at||"").localeCompare(String(a.created_at||"")));
    const numericQuery=queryTokens.filter(t=>/^\d+$/.test(t));
    const brandQuery=queryTokens.find(t=>["iphone","samsung","xiaomi","redmi","google","pixel","honor","huawei","oppo","vivo","tecno","infinix","realme"].includes(t));
    const closeMatches=scored.filter(p=>{
      const hasBrand=!brandQuery||p._tokens.includes(brandQuery);
      const sameGeneration=!numericQuery.length||numericQuery.some(n=>p._tokens.includes(n));
      return hasBrand&&sameGeneration;
    }).sort((a,b)=>b._score-a._score||String(b.created_at||"").localeCompare(String(a.created_at||"")));
    const candidates=exactMatches.length?exactMatches:closeMatches;
    if(!candidates.length){
      await sendMessage("Afsuski, <b>"+esc(rawText)+"</b> hozir katalogimizda mavjud emas. Hozircha shu modelga yaqin telefon topilmadi. Boshqa model nomini yozib ko‘ring.\n\n🌐 <a href=\'https://telcomfort.uz\'>TELCOMFORT katalogini ochish</a>");
      return reply({ok:true,not_found:true});
    }
    const queryKey=queryTokens.join(" ");
    const serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    let previousIds:string[]=[];
    const sessionDb=serviceKey?createClient(supabaseUrl,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}}):null;
    if(sessionDb){
      const {data:session,error:sessionError}=await sessionDb.from("telegram_product_suggestion_sessions")
        .select("query_key,shown_product_ids").eq("chat_id",String(chatId)).maybeSingle();
      if(sessionError) throw sessionError;
      if(session?.query_key===queryKey && Array.isArray(session.shown_product_ids)) previousIds=session.shown_product_ids.map(String);
    }
    const nextProduct=candidates.find(p=>!previousIds.includes(String(p.id)));
    if(!nextProduct){
      await sendMessage("Bu so‘rov bo‘yicha boshqa takrorlanmagan telefon qolmadi. Boshqa model yoki brend nomini yozib ko‘ring.");
      return reply({ok:true,no_more_unique:true});
    }
    const shownIds=[...previousIds,String(nextProduct.id)].slice(-100);
    if(sessionDb){
      const {error:saveError}=await sessionDb.from("telegram_product_suggestion_sessions").upsert({
        chat_id:String(chatId),query_key:queryKey,shown_product_ids:shownIds,updated_at:new Date().toISOString()
      },{onConflict:"chat_id"});
      if(saveError) throw saveError;
    }
    await sendOneProduct(nextProduct);
    return reply({ok:true,exact_match:!!nextProduct._exact,results:1});
  } catch (error) {
    const errorText = (value: unknown): string => {
      if (value instanceof Error) return value.message;
      if (value && typeof value === "object") {
        const e = value as Record<string, unknown>;
        const parts = [e.message, e.details, e.hint, e.code].filter(v => v !== null && v !== undefined && String(v).trim());
        if (parts.length) return parts.map(String).join(" | ");
        try { return JSON.stringify(value); } catch { return String(value); }
      }
      return String(value);
    };
    const diagnostic = errorText(error);
    console.error("TELCOMFORT telegram-assistant:", diagnostic, error);
    try {
      const failedMessage = updateBody?.message || updateBody?.callback_query?.message;
      const failedChatId = failedMessage?.chat?.id;
      if (failedChatId) {
        await fetch("https://api.telegram.org/bot" + (Deno.env.get("TELEGRAM_BOT_TOKEN") || "") + "/sendMessage", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: failedChatId,
            text: String(updateBody?.callback_query?.from?.id || updateBody?.message?.from?.id || failedMessage?.from?.id) === "1227764924"
            ? "⚠️ TEXNIK XATO: " + diagnostic.slice(0, 1200)
            : "Kechirasiz, so‘rovni bajarishda xatolik yuz berdi. Iltimos, birozdan keyin qayta urinib ko‘ring.",
          }),
        });
      }
    } catch (_notifyError) {
      console.error("Foydalanuvchiga xato xabari yuborilmadi.");
    }
    return reply({ ok: true, error: diagnostic || "Noma’lum xato" });
  }
});