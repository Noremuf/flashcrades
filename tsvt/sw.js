/* Service worker : l'appli marche hors ligne.
   Réseau d'abord (pour recevoir tout de suite les nouvelles cartes), sinon la copie gardée en cache.
   Réseau trop lent (bus, sous-sol…) : au bout de 3 secondes, on ouvre la copie ; la nouvelle version servira la fois suivante. */
const CACHE = "revisions-v1";
const PATIENCE = 3000;
let lentJusqua = 0;   // réseau trouvé trop lent : la copie sert tout de suite pendant 30 secondes
const FICHIERS = ["./", "index.html", "style.css", "app.js", "cartes.json", "manifest.webmanifest",
                  "icon-192.png", "icon-512.png", "apple-touch-icon.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FICHIERS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((cles) => Promise.all(cles.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  let arrive = false;
  const reseau = fetch(e.request).then((rep) => {
    arrive = true;
    if (rep.ok) { const copie = rep.clone(); caches.open(CACHE).then((c) => c.put(e.request, copie)); }
    return rep;
  });
  e.waitUntil(reseau.catch(() => {}));
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((garde) => (garde
    ? Promise.race([reseau.catch(() => garde), new Promise((ok) => setTimeout(ok, Date.now() < lentJusqua ? 0 : PATIENCE))
        .then(() => { if (!arrive) lentJusqua = Date.now() + 30000; return garde.clone(); })])
    : reseau)));
});
