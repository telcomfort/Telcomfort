import fs from 'node:fs';
import path from 'node:path';
const root = process.cwd();
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const match = html.match(/createClient\(['"]([^'"]+)['"],\s*['"]([^'"]+)['"]/);
if (!match) throw new Error('Supabase sozlamalari topilmadi.');
const supabaseUrl = match[1], anonKey = match[2];
const fields = 'id,name,category,storage,sim_esim,battery,box_status,color,region,price,condition,description,image_url,image_urls,created_at';
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const base = 'https://telcomfort.uz', rows = [];
for (let offset = 0; ; offset += 1000) {
  const u = new URL('/rest/v1/products', supabaseUrl);
  u.searchParams.set('select', fields); u.searchParams.set('is_active', 'eq.true');
  u.searchParams.set('sold_at', 'is.null'); u.searchParams.set('order', 'created_at.desc');
  u.searchParams.set('limit', '1000'); u.searchParams.set('offset', String(offset));
  const res = await fetch(u, {headers:{apikey:anonKey,Authorization:'Bearer '+anonKey}});
  if (!res.ok) throw new Error('Supabase HTTP '+res.status+': '+(await res.text()).slice(0,400));
  const batch = await res.json(); rows.push(...batch); if (batch.length < 1000) break;
}
const outDir = path.join(root,'telefon');
fs.rmSync(outDir,{recursive:true,force:true}); fs.mkdirSync(outDir,{recursive:true});
const urls = [];
const hubEntries = [];
for (const p of rows) {
  const id = String(p.id ?? '').replace(/[^a-zA-Z0-9_-]/g,'');
  if (!id || !p.name) continue;
  const imgs = Array.isArray(p.image_urls)&&p.image_urls.length ? p.image_urls : (p.image_url?[p.image_url]:[]);
  const title = p.name+(p.storage?' '+p.storage:'')+' — TELCOMFORT Namangan';
  const desc = [p.name,p.storage,p.battery?'Batareya '+p.battery:'',p.condition,p.color,p.price].filter(Boolean).join(' · ')+' · TELCOMFORT telefonlar katalogi.';
  const canonical = base+'/telefon/'+id+'/';
  const specs = [['Xotira',p.storage],['SIM / eSIM',p.sim_esim],['Batareya',p.battery],['Karobka',p.box_status],['Rangi',p.color],['Region',p.region],['Holati',p.condition],['Narxi',p.price]].filter(x=>x[1]);
  const gallery = imgs.map((src,i)=>'<img src="'+esc(src)+'" alt="'+esc(p.name)+' rasmi '+(i+1)+'" loading="'+(i?'lazy':'eager')+'" style="width:min(100%,520px);max-height:520px;object-fit:contain;border-radius:14px;background:#f3f7fc">').join('');
  const specHtml = specs.map(x=>'<li><b>'+esc(x[0])+':</b> '+esc(x[1])+'</li>').join('');
  const numericPrice = Number(String(p.price ?? '').replace(/[^0-9.]/g,''));
  const productSchema = {'@context':'https://schema.org','@type':'Product','name':p.name,'description':desc,'image':imgs,'url':canonical};
  if (Number.isFinite(numericPrice) && numericPrice > 0) productSchema.offers = {'@type':'Offer','price':numericPrice.toString(),'priceCurrency':'USD','availability':'https://schema.org/InStock','url':canonical};
  const schema = JSON.stringify(productSchema).replace(/</g,'\\u003c');
  const page = [
'<!doctype html><html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
'<title>'+esc(title)+'</title><meta name="description" content="'+esc(desc.slice(0,300))+'">',
'<meta name="robots" content="index,follow,max-image-preview:large"><link rel="canonical" href="'+canonical+'">',
'<meta property="og:type" content="product"><meta property="og:site_name" content="TELCOMFORT"><meta property="og:title" content="'+esc(title)+'"><meta property="og:description" content="'+esc(desc.slice(0,300))+'">'+(imgs[0]?'<meta property="og:image" content="'+esc(imgs[0])+'">':''),
'<meta name="twitter:card" content="'+(imgs[0]?'summary_large_image':'summary')+'"><meta name="twitter:title" content="'+esc(title)+'"><meta name="twitter:description" content="'+esc(desc.slice(0,300))+'">',
'<script type="application/ld+json">'+schema+'</'+'script>',
'<style>body{font-family:system-ui,sans-serif;margin:0;background:#f5f8fc;color:#1b2c43}.wrap{max-width:900px;margin:auto;padding:20px}.card{background:white;border:1px solid #e2eaf4;border-radius:18px;padding:20px}.back{display:inline-block;margin-bottom:16px;color:#246bb5;text-decoration:none;font-weight:700}.gallery{display:grid;gap:10px;justify-items:center}.price{font-size:22px;font-weight:800;color:#2673ca;margin:16px 0}.specs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px 20px;padding-left:20px}.action{display:inline-block;margin-top:14px;padding:13px 18px;border-radius:11px;background:#2475c8;color:white;text-decoration:none;font-weight:750}@media(max-width:560px){.wrap{padding:12px}.card{padding:14px}.specs{grid-template-columns:1fr}}</style></head>',
'<body><main class="wrap"><a class="back" href="'+base+'/#phone-'+encodeURIComponent(id)+'">← TELCOMFORT katalogiga qaytish</a><article class="card"><div class="gallery">'+(gallery||'📱')+'</div><h1>'+esc(p.name)+'</h1><div class="price">'+esc(p.price||'Narx so‘rov asosida')+'</div>'+(p.description?'<p>'+esc(p.description)+'</p>':'')+'<h2>Telefon xususiyatlari</h2><ul class="specs">'+(specHtml||'<li>Qo‘shimcha ma’lumotni do‘kondan oling.</li>')+'</ul><a class="action" href="'+base+'/#phone-'+encodeURIComponent(id)+'">Katalogda ko‘rish va buyurtma berish</a><p style="color:#68788d;font-size:13px;margin-top:22px">TELCOMFORT · Namangan Chorsu · +998 33 690 22 55</p></article></main></body></html>'
  ].join('');
  const dir=path.join(outDir,id); fs.mkdirSync(dir,{recursive:true}); fs.writeFileSync(path.join(dir,'index.html'),page);
  urls.push(canonical);
  hubEntries.push('<li><a href="'+canonical+'">'+esc(title)+'</a><span> — '+esc(p.price||'Narx so‘rov asosida')+'</span></li>');
}
const hubTitle = 'TELCOMFORT — sotuvdagi telefonlar katalogi';
const hubDescription = 'TELCOMFORT Namangan do‘konida mavjud telefonlar ro‘yxati. Har bir telefonning xususiyatlari va narxini ko‘ring.';
const hubCanonical = base+'/telefon/';
const hubPage = [
'<!doctype html><html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
'<title>'+esc(hubTitle)+'</title><meta name="description" content="'+esc(hubDescription)+'">',
'<meta name="robots" content="index,follow"><link rel="canonical" href="'+hubCanonical+'">',
'<style>body{font-family:system-ui,sans-serif;margin:0;background:#f5f8fc;color:#1b2c43}.wrap{max-width:900px;margin:auto;padding:20px}.card{background:#fff;border:1px solid #e2eaf4;border-radius:18px;padding:20px}a{color:#246bb5;text-decoration:none}a:hover{text-decoration:underline}li{padding:9px 0;border-bottom:1px solid #e8eef6;line-height:1.5}p{color:#68788d}</style></head>',
'<body><main class="wrap"><a href="'+base+'/">← TELCOMFORT bosh sahifasi</a><article class="card"><h1>'+esc(hubTitle)+'</h1><p>'+esc(hubDescription)+'</p><ul>'+hubEntries.join('')+'</ul><p>TELCOMFORT · Namangan Chorsu · +998 33 690 22 55</p></article></main></body></html>'
].join('');
fs.writeFileSync(path.join(outDir,'index.html'),hubPage);
const sitemap='<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+['https://telcomfort.uz/',base+'/telefon/',...urls].map(u=>'  <url><loc>'+esc(u)+'</loc></url>').join('\n')+'\n</urlset>\n';
fs.writeFileSync(path.join(root,'sitemap.xml'),sitemap);
console.log('TELCOMFORT SEO: '+urls.length+' ta faol telefon sahifasi yaratildi.');