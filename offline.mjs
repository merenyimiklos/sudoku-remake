import { readdirSync, writeFileSync } from "node:fs";
const assets = [
  "/",
  "/192.png",
  "/512.png",
  "/app.webmanifest",
  ...readdirSync("dist/assets").map((x) => "/assets/" + x),
];
writeFileSync(
  "dist/sw.js",
  `
const version='liget-${Date.now()}'
self.oninstall=e=>e.waitUntil(caches.open(version).then(c=>c.addAll(${JSON.stringify(assets)})).then(()=>self.skipWaiting()))
self.onactivate=e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('liget-')&&k!==version).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))
self.onfetch=e=>{
 const req=e.request,url=new URL(req.url)
 if(req.method!=='GET'||url.origin!==location.origin||url.pathname.startsWith('/auth/')||url.pathname.startsWith('/socket.io/'))return
 if(req.mode==='navigate'&&url.pathname==='/'){
  e.respondWith(fetch(req,{cache:'no-store'}).catch(()=>caches.match('/')))
  return
 }
 e.respondWith(caches.match(req).then(hit=>hit||fetch(req)))
}
`,
);
