const V='waai-web-v2.0';
const CORE=["./", "index.html", "app.js", "style.css", "quran.json", "adhkar.json", "duas.json", "Cairo.ttf", "Amiri-Regular.ttf", "hadith-index.json", "manifest.webmanifest", "icon-180.png", "icon-192.png"];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(CORE)).then(()=>self.skipWaiting()));});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==V).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  e.respondWith(caches.match(e.request,{ignoreSearch:true}).then(r=>r||fetch(e.request).then(n=>{
    if(n&&n.ok&&new URL(e.request.url).origin===location.origin){const cp=n.clone();caches.open(V).then(c=>c.put(e.request,cp));}
    return n;})));
});
