const CACHE='telcomfort-shell-v40';
const MEDIA_CACHE='telcomfort-media-v2';
const ASSET_CACHE='telcomfort-assets-v1';
const FILES=['./','./index.html','./manifest.webmanifest','./icon.svg'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('telcomfort-shell-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET')return;
 const u=new URL(e.request.url);
 if(u.origin!==location.origin){
  if(e.request.destination==='image'){
   e.respondWith(caches.open(MEDIA_CACHE).then(async c=>{
    const cached=await c.match(e.request);
    const fresh=fetch(e.request).then(r=>{if(r.ok||r.type==='opaque')c.put(e.request,r.clone());return r}).catch(()=>cached);
    return cached||fresh;
   }));
  }else if(['script','style','font'].includes(e.request.destination)){
   e.respondWith(caches.open(ASSET_CACHE).then(async c=>{
    const cached=await c.match(e.request);
    if(cached){fetch(e.request).then(r=>{if(r.ok||r.type==='opaque')c.put(e.request,r.clone())}).catch(()=>{});return cached}
    const r=await fetch(e.request);if(r.ok||r.type==='opaque')c.put(e.request,r.clone());return r;
   }).catch(()=>fetch(e.request)));
  }
  return;
 }
 if(e.request.mode==='navigate'){
  e.respondWith((async()=>{
   const cached=await caches.match('./index.html');
   const network=fetch(e.request).then(r=>{if(r.ok)caches.open(CACHE).then(c=>c.put('./index.html',r.clone()));return r});
   try{return await Promise.race([network,new Promise((_,reject)=>setTimeout(()=>reject(new Error('network timeout')),2600))])}
   catch(err){return cached||new Response('Internetga ulaning va qayta urinib ko‘ring.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}})}
  })());
  return;
 }
 e.respondWith(caches.match(e.request).then(cached=>cached||fetch(e.request).then(r=>{if(r.ok)caches.open(CACHE).then(c=>c.put(e.request,r.clone()));return r})));
});
