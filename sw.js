// TELCOMFORT: kesh ishlatilmaydi. Eski service worker va keshlar tozalanadi.
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 try{
  const keys=await caches.keys();
  await Promise.all(keys.map(key=>caches.delete(key)));
 }catch(e){}
 try{await self.registration.unregister();}catch(e){}
})()));
