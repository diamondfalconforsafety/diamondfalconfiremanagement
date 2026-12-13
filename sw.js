const CACHE = 'dfs-public-1797150512517';
const FILES = ["./","css/app.css?v=1","fonts/DejaVuSans-Bold.ttf","fonts/DejaVuSans.ttf","fonts/Tajawal-Bold.ttf","fonts/Tajawal-Regular.ttf","img/apple-touch-icon.png","img/banner.png","img/favicon.png","img/icon-192.png","img/icon-512.png","img/icon-maskable-512.png","img/logo.png","img/name-block.png","index.html","js/admin.js?v=1","js/app.js?v=1","js/ar.js?v=1","js/cloud.js?v=1","js/editor.js?v=1","js/firebase-config.js?v=1","js/import-old.js?v=1","js/local.js?v=1","js/merge.js","js/render.js?v=1","js/service.js?v=1","js/supervisor.js?v=1","js/templates-data.js","manifest.webmanifest","vendor/firebase-app-compat.js","vendor/firebase-auth-compat.js","vendor/firebase-firestore-compat.js","vendor/html5-qrcode.min.js","vendor/jspdf.plugin.autotable.min.js","vendor/jspdf.umd.min.js","vendor/pdf.min.js","vendor/pdf.worker.min.js","vendor/qrcode.js"];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  if (e.request.mode === 'navigate') { e.respondWith(fetch(e.request).catch(() => caches.match('./'))); return; }
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
});