const CACHE='telcomfort-shell-v42';
const MEDIA_CACHE='telcomfort-media-v1';
const FILES=['./','./index.html','./manifest.webmanifest','./icon.svg'];

self.addEventListener('install',event=>{
 event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(FILES)).then(()=>self.skipWaiting()));
});

self.addEventListener('activate',event=>{
 event.waitUntil(
  caches.keys()
   .then(keys=>Promise.all(keys.filter(key=>key!==CACHE&&key!==MEDIA_CACHE).map(key=>caches.delete(key))))
   .then(()=>self.clients.claim())
 );
});

self.addEventListener('fetch',event=>{
 const request=event.request;
 if(request.method!=='GET')return;
 const url=new URL(request.url);

 // Supabase/API so‘rovlari keshga olinmaydi.
 if(url.hostname.endsWith('supabase.co')||url.hostname.endsWith('supabase.in'))return;

 // Rasmlar: avval saqlangan nusxani ko‘rsatamiz, keyin fonda yangilaymiz.
 if(request.destination==='image'&&url.origin!==location.origin){
  event.respondWith(caches.open(MEDIA_CACHE).then(async cache=>{
   const cached=await cache.match(request);
   const fresh=fetch(request).then(response=>{
    if(response.ok||response.type==='opaque')cache.put(request,response.clone());
    return response;
   }).catch(()=>cached);
   return cached||fresh;
  }));
  return;
 }

 if(url.origin!==location.origin)return;

 // Sahifa va dastur fayllari: doim tarmoqdan yangisini so‘raymiz.
 event.respondWith(
  fetch(request,{cache:'no-store'}).then(response=>{
   if(response.ok){
    const copy=response.clone();
    caches.open(CACHE).then(cache=>cache.put(request,copy));
   }
   return response;
  }).catch(()=>caches.match(request).then(cached=>cached||caches.match('./index.html')))
 );
});
