const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status,headers:{...corsHeaders,"Content-Type":"application/json"}});
const clean = (value: unknown, max = 500) => String(value ?? "").trim().slice(0,max);
const esc = (value: unknown) => String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));

Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:corsHeaders});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 try{
  const body=await req.json(),token=Deno.env.get("TELEGRAM_BOT_TOKEN");
  if(!token)throw new Error("TELEGRAM_BOT_TOKEN secret is not configured");
  const chatId="1227764924",base="https://api.telegram.org/bot"+token+"/";
  const telegram=async(method:string,form:FormData)=>{
   const response=await fetch(base+method,{method:"POST",body:form}),result=await response.json();
   if(!response.ok||!result.ok)throw new Error(result.description||"Telegram API xatosi");
   return result;
  };
  if(body?.action==="trade-valuation"){
   const model=clean(body.model,150),storage=clean(body.storage,80),battery=clean(body.battery,80),condition=clean(body.condition,80),contact=clean(body.contact,80),note=clean(body.note,700),photos=Array.isArray(body.photos)?body.photos:[];
   if(!model)return json({error:"Telefon modeli kiritilmagan."},400);
   if(photos.length<1)return json({error:"Kamida 1 ta rasm yuboring."},400);
   if(photos.length>10)return json({error:"Eng ko‘pi bilan 10 ta rasm yuborish mumkin."},400);
   const caption=["♻️ <b>TELCOMFORT — telefonni baholash so‘rovi</b>","","📱 Model: "+esc(model),"💾 Xotira: "+esc(storage||"Ko‘rsatilmagan"),"🔋 Batareya: "+esc(battery||"Ko‘rsatilmagan"),"✨ Holati: "+esc(condition||"Ko‘rsatilmagan"),"☎️ Aloqa: "+esc(contact||"Telegram orqali"),"📝 Qo‘shimcha: "+esc(note||"Yo‘q"),"📸 Rasmlar: "+photos.length+" ta","🌐 Manba: telcomfort.uz"].join("\n").slice(0,1024);
   const decoded:{blob:Blob;filename:string}[]=[];
   for(let i=0;i<photos.length;i++){
    const match=String(photos[i]??"").match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/i);
    if(!match)return json({error:"Rasmlardan biri noto‘g‘ri formatda."},400);
    const binary=atob(match[2]);if(binary.length>360000)return json({error:"Rasm hajmi juda katta. Qayta tanlang."},413);
    const bytes=new Uint8Array(binary.length);for(let j=0;j<binary.length;j++)bytes[j]=binary.charCodeAt(j);
    const ext=match[1].toLowerCase()==="png"?"png":match[1].toLowerCase()==="webp"?"webp":"jpg";
    decoded.push({blob:new Blob([bytes],{type:ext==="jpg"?"image/jpeg":"image/"+ext}),filename:"telefon-"+(i+1)+"."+ext});
   }
   if(decoded.length===1){
    const form=new FormData();form.append("chat_id",chatId);form.append("caption",caption);form.append("parse_mode","HTML");form.append("photo",decoded[0].blob,decoded[0].filename);await telegram("sendPhoto",form);
   }else if(decoded.length>=2){
    const form=new FormData();form.append("chat_id",chatId);
    form.append("media",JSON.stringify(decoded.map((item,index)=>({type:"photo",media:"attach://photo"+index,...(index===0?{caption,parse_mode:"HTML"}:{})}))));
    decoded.forEach((item,index)=>form.append("photo"+index,item.blob,item.filename));await telegram("sendMediaGroup",form);
   }else{
    const form=new FormData();form.append("chat_id",chatId);form.append("text",caption);form.append("parse_mode","HTML");await telegram("sendMessage",form);
   }
   return json({ok:true,sent_photos:decoded.length});
  }
  const model=clean(body?.model),contact=clean(body?.contact,80);
  if(!model)return json({error:"Model is required"},400);
  const message=["🛍 TELCOMFORT — yangi mijoz so‘rovi","","📱 Kerakli telefon: "+model,contact?"☎️ Aloqa: "+contact:"☎️ Aloqa: ko‘rsatilmagan",body?.access_code?"🔐 So‘rov kodi: "+clean(body.access_code,30):"","🌐 Manba: TELCOMFORT sayti"].join("\n");
  const form=new FormData();form.append("chat_id",chatId);form.append("text",message);await telegram("sendMessage",form);
  return json({ok:true});
 }catch(error){return json({error:error instanceof Error?error.message:"Server error"},500)}
});
