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
self.oninstall=e=>e.waitUntil(caches.open(version).then(c=>c.addAll(${JSON.stringify(assets)})))
self.onactivate=e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('liget-')&&k!==version).map(k=>caches.delete(k)))))
self.onfetch=e=>{if(e.request.method==='GET'&&new URL(e.request.url).origin===location.origin)e.respondWith(caches.match(e.request).then(hit=>hit||fetch(e.request)))}
`,
);
