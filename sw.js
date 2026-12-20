/* ============================================================================
   Service Worker — بيخلي التطبيق يفتح من غير إنترنت بعد أول زيارة
   غيّر رقم الإصدار (CACHE) كل مرة تعدّل ملفات التطبيق عشان التحديث يوصل.
   ========================================================================== */
const V = '12';
const CACHE = 'retak-inventory-v' + V;

const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/css/styles.css?v=' + V,
  './assets/js/qrcode.js?v=' + V,
  './assets/js/firebase-config.js?v=' + V,
  './assets/js/store.js?v=' + V,
  './assets/js/app.js?v=' + V,
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-512-maskable.png',
  './assets/icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // أي طلب برّه الموقع (زي فايربيز) يروح للشبكة زي ما هو
  if (url.origin !== self.location.origin) return;

  // فتح الصفحة: جرّب الشبكة الأول، ولو مفيش إنترنت افتح النسخة المحفوظة
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        return res;
      }).catch(() => caches.match('./index.html').then((r) => r || caches.match('./')))
    );
    return;
  }

  // الملفات: من الكاش الأول، وبعدين الشبكة
  event.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      });
    })
  );
});
