import { createClient } from "npm:@supabase/supabase-js@2";
const cors = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const graph="https://graph.instagram.com/v27.0";
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 try{
  const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY");
  const token=Deno.env.get("INSTAGRAM_ACCESS_TOKEN"),igUserId=Deno.env.get("INSTAGRAM_USER_ID");
  if(!url||!anon)return reply({error:"Supabase sozlamalari topilmadi."},500);
  const auth=req.headers.get("Authorization");if(!auth)return reply({error:"Admin sessiyasi topilmadi."},401);
  const sb=createClient(url,anon,{global:{headers:{Authorization:auth}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:ud,error:ue}=await sb.auth.getUser();if(ue||!ud.user)return reply({error:"Admin sessiyasi yaroqsiz."},401);
  const {data:admin,error:ae}=await sb.from("admins").select("user_id").eq("user_id",ud.user.id).maybeSingle();
  if(ae||!admin)return reply({error:"Bu amal faqat TELCOMFORT administratori uchun."},403);
  if(!token||!igUserId)return reply({error:"Instagram hali ulanmagan. Meta ruxsatlari va Instagram tokeni sozlanishi kerak."});
  const body=await req.json(),p=body?.product;if(!p?.id||!p?.name)return reply({error:"Telefon ma’lumotlari yetarli emas."},400);
  const urls=(Array.isArray(p.image_urls)&&p.image_urls.length?p.image_urls:p.image_url?[p.image_url]:[])
   .filter((u:unknown):u is string=>typeof u==="string"&&/^https:\/\//i.test(u)&&!/\.(mp4|mov|webm)(\?|$)/i.test(u)).slice(0,10);
  if(!urls.length)return reply({error:"Instagram posti uchun kamida bitta ochiq rasm kerak."});
  const caption=[
   "📱 "+String(p.name),p.storage?"💾 Xotira: "+p.storage:"",p.battery?"🔋 Batareya: "+p.battery:"",
   p.sim_esim?"📶 SIM: "+p.sim_esim:"",p.condition?"✨ Holati: "+p.condition:"",p.color?"🎨 Rang: "+p.color:"",
   p.region?"🌍 Region: "+p.region:"",p.price?"💵 Narxi: "+p.price:"",p.description?"📝 "+p.description:"",
   "","🏬 TELCOMFORT · Namangan","📍 Namangan Chorsu, Sultan Telefon Markazi, kirganda o‘ngdan 2-do‘kon",
   "📞 +998 33 690 22 55","🌐 telcomfort.uz","","#TELCOMFORT #Namangan #iPhone #Telefon"
  ].filter((x,i,arr)=>x!==""||(i>0&&arr[i-1]!=="")).join("\n").slice(0,2200);
  const api=async(path:string,fields:Record<string,string>)=>{
   const form=new URLSearchParams({...fields,access_token:token});
   const res=await fetch(graph+"/"+path,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:form});
   const data=await res.json();if(!res.ok||data.error)throw new Error(data.error?.message||"Instagram API xatosi");return data;
  };
  const waitReady=async(id:string)=>{
   for(let i=0;i<12;i++){const res=await fetch(graph+"/"+id+"?fields=status_code&access_token="+encodeURIComponent(token));const data=await res.json();
    if(data.status_code==="FINISHED")return;if(data.status_code==="ERROR")throw new Error("Instagram rasmni tayyorlay olmadi.");await new Promise(r=>setTimeout(r,1500));}
   throw new Error("Instagram rasmni tayyorlash vaqti tugadi.");
  };
  let creationId="";
  if(urls.length===1){const item=await api(igUserId+"/media",{image_url:urls[0],caption});creationId=item.id;await waitReady(creationId);}
  else{const children:string[]=[];for(const imageUrl of urls){const child=await api(igUserId+"/media",{image_url:imageUrl,is_carousel_item:"true"});await waitReady(child.id);children.push(child.id);}
   const carousel=await api(igUserId+"/media",{media_type:"CAROUSEL",children:children.join(","),caption});creationId=carousel.id;await waitReady(creationId);}
  const published=await api(igUserId+"/media_publish",{creation_id:creationId});
  return reply({ok:true,id:published.id,message:"Instagram post joylandi."});
 }catch(e){return reply({error:e instanceof Error?e.message:"Noma’lum Instagram xatosi"},500);}
});