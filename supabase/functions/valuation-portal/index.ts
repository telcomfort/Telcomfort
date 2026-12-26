import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json" },
});
const clean = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"]/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;" })[c]!);

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN") || "";
    if (!url || !anon || !service) return json({ error: "Server sozlamalari to‘liq emas." }, 500);
    const body = await req.json();
    const db = createClient(url, service, { auth: { persistSession:false, autoRefreshToken:false } });
    const token = clean(body.request_token, 100);
    if (body.action === "get-status") {
      if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return json({ error:"Ariza kaliti noto‘g‘ri." },400);
      const { data, error } = await db.from("customer_phone_valuations")
        .select("model,storage,battery,box_status,color,sim_count,credit_status,condition,repair_required,repair_note,status,price_min,price_max,quote_note,customer_choice,created_at")
        .eq("request_token", token).maybeSingle();
      if (error) throw error;
      if (!data) return json({ error:"Ariza topilmadi." },404);
      return json({ ok:true, valuation:data });
    }
    if (body.action === "customer-choice") {
      if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return json({ error:"Ariza kaliti noto‘g‘ri." },400);
      const choice = body.choice === "sell" ? "sell" : body.choice === "later" ? "later" : "";
      if (!choice) return json({ error:"Tanlov noto‘g‘ri." },400);
      const { data: row, error: readError } = await db.from("customer_phone_valuations")
        .select("id,model,contact,price_min,price_max,quote_note,telegram_chat_id")
        .eq("request_token",token).maybeSingle();
      if (readError) throw readError;
      if (!row) return json({error:"Ariza topilmadi."},404);
      const status = choice === "later" ? "later" : "quoted";
      const { error } = await db.from("customer_phone_valuations")
        .update({ customer_choice:choice, status, updated_at:new Date().toISOString() }).eq("id",row.id);
      if (error) throw error;
      if (botToken) {
        const message = "📩 <b>Mijoz baholash bo‘yicha javob berdi</b>\n📱 " + esc(row.model) +
          "\n☎️ " + esc(row.contact) + "\n💵 $" + esc(row.price_min) + " – $" + esc(row.price_max) +
          "\nJavob: <b>" + (choice === "sell" ? "Sotaman" : "Keyinroq") + "</b>";
        const r = await fetch("https://api.telegram.org/bot"+botToken+"/sendMessage",{
          method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({chat_id:"1227764924",text:message,parse_mode:"HTML",disable_web_page_preview:true})
        });
        const d=await r.json(); if(!r.ok||!d.ok) console.error("Admin Telegram:",d.description);
      }
      return json({ok:true,choice});
    }
    if (body.action === "admin-quote") {
      const auth = req.headers.get("Authorization");
      if (!auth) return json({error:"Admin sessiyasi topilmadi."},401);
      const userClient = createClient(url,anon,{global:{headers:{Authorization:auth}},auth:{persistSession:false,autoRefreshToken:false}});
      const {data:userData,error:userError}=await userClient.auth.getUser();
      if(userError||!userData.user) return json({error:"Admin sessiyasi yaroqsiz."},401);
      const {data:admin,error:adminError}=await userClient.from("admins").select("user_id").eq("user_id",userData.user.id).maybeSingle();
      if(adminError||!admin) return json({error:"Faqat administrator narx belgilashi mumkin."},403);
      const id=clean(body.id,80), min=Number(body.price_min), max=Number(body.price_max), quoteNote=clean(body.quote_note,500);
      if(!id||!Number.isFinite(min)||!Number.isFinite(max)||min<=0||max<min) return json({error:"Narx oralig‘i noto‘g‘ri."},400);
      const {data:row,error:readError}=await db.from("customer_phone_valuations")
        .select("id,model,contact,telegram_chat_id,request_token").eq("id",id).maybeSingle();
      if(readError) throw readError;
      if(!row) return json({error:"Ariza topilmadi."},404);
      const {error:updateError}=await db.from("customer_phone_valuations")
        .update({price_min:min,price_max:max,quote_note:quoteNote,status:"quoted",customer_choice:null,updated_at:new Date().toISOString()}).eq("id",id);
      if(updateError) throw updateError;
      let telegramSent=false;
      if(botToken && row.telegram_chat_id){
        const text="📱 <b>TELCOMFORT telefon bahosi tayyor!</b>\nModel: "+esc(row.model)+
          "\nTaxminiy narx: <b>$"+min+" – $"+max+"</b>"+(quoteNote?"\n📝 Izoh: "+esc(quoteNote):"")+"\n\nSaytda <b>Sotaman</b> yoki <b>Keyinroq</b> tugmasini tanlang.";
        const r=await fetch("https://api.telegram.org/bot"+botToken+"/sendMessage",{
          method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({chat_id:row.telegram_chat_id,text,parse_mode:"HTML",
            reply_markup:{inline_keyboard:[[{text:"🌐 Narxni ko‘rish",url:"https://telcomfort.uz"}]]},
            disable_web_page_preview:true})
        });
        const d=await r.json();telegramSent=!!(r.ok&&d.ok);
        if(!telegramSent) console.error("Customer Telegram:",d.description);
      }
      return json({ok:true,telegram_sent:telegramSent,telegram_linked:!!row.telegram_chat_id});
    }
    return json({error:"Noma’lum amal."},400);
  } catch(error) {
    console.error("valuation-portal:",error);
    return json({error:error instanceof Error?error.message:"Server xatosi"},500);
  }
});
