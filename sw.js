/* =============================================================================
 *  AVTO A1 — Service Worker
 *  ---------------------------------------------------------------------------
 *  MAQSAD (ikkita, aniq):
 *    1. OFFLINE. Internet uzilsa ilova butunlay "oq ekran" bo'lib qolmasin —
 *       oxirgi ishlagan sahifa xotiradan ochiladi.
 *    2. TAKROR OCHILISH TEZLIGI. Firebase kutubxonalari (3 fayl, ~250 KB) va
 *       Google shriftlari har ochilishda qaytadan yuklanardi. Endi ular
 *       xotiradan darhol beriladi va fonda jimgina yangilanadi.
 *
 *  ⚠️ ENG MUHIM QOIDA — HTML uchun "AVVAL TARMOQ" (network-first):
 *     Do'kon egasi kunda bir necha marta deploy qiladi. Agar HTML keshdan
 *     berilsa, mijoz ESKI ilovani ko'rib qolardi — bu Service Worker'ning
 *     eng mashhur va eng og'riqli xatosi. Shuning uchun HTML har safar
 *     tarmoqdan olinadi; kesh FAQAT tarmoq ishlamaganda ishlatiladi.
 *
 *  🛟 O'CHIRISH KALITI: brauzer konsolida
 *       localStorage.avto_nosw = '1'
 *     deb yozib ilovani qayta ochsangiz, Service Worker butunlay o'chadi va
 *     keshlar tozalanadi (ro'yxatga olish kodi index.html da).
 *
 *  Versiyani o'zgartirish = barcha eski keshlarni tashlash.
 * ============================================================================= */

const SW_VERSION = 'a1-v1';
const SHELL_CACHE = SW_VERSION + '-shell';   // HTML (offline zaxira)
const ASSET_CACHE = SW_VERSION + '-assets';  // CDN: firebase, shriftlar
const BUILD_CACHE = SW_VERSION + '-build';   // deploy'da yasalgan assets/js/*.<hash>.js
const BUILD_VERSIONS_PER_FILE = 3; // Keep recent builds for older open/offline pages.

/** Faqat shu manbalar keshlanadi. Boshqasiga TEGILMAYDI. */
const OWN_CACHE_NAMES = /^a1-v\d+-(?:shell|assets|build)$/;
const ACTIVE_CACHES = new Set([SHELL_CACHE, ASSET_CACHE, BUILD_CACHE]);
const ASSET_HOSTS = [
  'www.gstatic.com',       // firebase-*-compat.js
  'fonts.googleapis.com',  // shrift CSS
  'fonts.gstatic.com',     // shrift fayllari
];

self.addEventListener('install', (event) => {
  // Yangi versiya darhol ishga tushsin (mijoz ikki marta ochishi shart emas)
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Cache Storage can be denied or fail; activation must still claim clients.
    try {
      const names = await caches.keys();
      await Promise.all(
        names.filter((n) => OWN_CACHE_NAMES.test(n) && !ACTIVE_CACHES.has(n)).map((n) => caches.delete(n))
      );
    } catch (e) {}
    await self.clients.claim();
  })());
});

/** Tashqi buyruq: keshni tozalash / o'zini o'chirish. */
self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'PURGE') {
    event.waitUntil((async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => OWN_CACHE_NAMES.test(n)).map((n) => caches.delete(n)));
    })());
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;

  // GET bo'lmagan hech narsaga tegmaymiz (Firebase yozuvlari, Telegram API,
  // Worker /upload va /stock-commit — hammasi POST).
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return;

  // 1) HTML (navigatsiya) — AVVAL TARMOQ, keshni faqat zaxira sifatida.
  const scope = new URL(self.registration.scope);
  const inScope = url.origin === scope.origin && url.pathname.startsWith(scope.pathname);
  const isDoc = req.mode === 'navigate' && inScope;
  if (isDoc) {
    respondWithCacheTasks(event, (defer) => networkFirst(req, defer));
    return;
  }

  // 2) O'zimizning ixchamlangan JS fayllar (assets/js/NN-nom.<hash>.js).
  //    Nomida hash bor -> mazmuni HECH QACHON o'zgarmaydi -> doim keshdan.
  //    Yangi deploy = yangi nom; cheklangan oldingi versiyalar saqlanadi.
  if (inScope && /\/assets\/js\/[^/]+\.[0-9a-f]{10}\.js$/.test(url.pathname)) {
    respondWithCacheTasks(event, (defer) => cacheFirstImmutable(req, url, defer));
    return;
  }

  // 3) Ruxsat berilgan CDN manbalari — keshdan darhol, fonda yangilash.
  if (ASSET_HOSTS.indexOf(url.hostname) >= 0) {
    respondWithCacheTasks(event, (defer) => staleWhileRevalidate(req, defer));
    return;
  }

  // 4) Qolgan hamma narsa (Firebase RTDB, Worker, rasm hostlari) — tegilmaydi.
  //    Ular doim jonli bo'lishi kerak.
});

// Register the lifetime extension synchronously, but never delay the response
// for best-effort cache writes. All tasks are registered before response settles.
function respondWithCacheTasks(event, handler) {
  const tasks = [];
  const response = handler((task) => tasks.push(Promise.resolve(task).catch(() => {})));
  event.respondWith(response);
  event.waitUntil(response.then(() => Promise.all(tasks), () => Promise.all(tasks)));
}

async function openCache(name) {
  try { return await caches.open(name); } catch (e) { return null; }
}
async function matchCache(cache, req, options) {
  if (!cache) return undefined;
  try { return await cache.match(req, options); } catch (e) { return undefined; }
}
async function storeResponse(name, req, copy) {
  const cache = await openCache(name);
  if (cache) await cache.put(req, copy);
}

/** Avval tarmoq; muvaffaqiyatli bo'lsa keshni yangilaydi. Aks holda kesh. */
async function networkFirst(req, defer) {
  try {
    const fresh = await fetch(req);
    if (fresh && fresh.ok) {
      // Zaxira nusxa (faqat offline holat uchun)
      try { defer(storeResponse(SHELL_CACHE, req, fresh.clone())); } catch (e) {}
    }
    // A temporary server failure must not replace the last good shell.
    // Preserve the original HTTP response if no fallback is available.
    if (fresh && fresh.status >= 500 && fresh.status <= 599) {
      const hit = await matchCache(await openCache(SHELL_CACHE), req, { ignoreSearch: true });
      if (hit) return hit;
    }
    return fresh;
  } catch (e) {
    const hit = await matchCache(await openCache(SHELL_CACHE), req, { ignoreSearch: true });
    if (hit) return hit;
    // Hech narsa yo'q — tushunarli offline sahifa qaytaramiz
    return new Response(
      '<!doctype html><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<div style="font:600 16px/1.6 -apple-system,system-ui,sans-serif;' +
      'background:#0b0b0d;color:#eee;min-height:100vh;display:flex;' +
      'align-items:center;justify-content:center;text-align:center;padding:24px">' +
      '<div><div style="font-size:44px;margin-bottom:12px">📴</div>' +
      "Internet yo'q<br><span style=\"font-weight:400;color:#999;font-size:14px\">" +
      'Aloqa tiklangach ilova o\'zi ishlaydi.</span></div></div>',
      { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
  }
}

/** Keshdan darhol beradi, parallel ravishda fonda yangilaydi. */
async function staleWhileRevalidate(req, defer) {
  const cache = await openCache(ASSET_CACHE);
  const hit = await matchCache(cache, req);

  let write = Promise.resolve();
  const update = fetch(req).then((res) => {
    // `opaque` (cors bo'lmagan) javoblarni ham saqlaymiz — shriftlar shunday keladi
    if (cache && res && (res.ok || res.type === 'opaque')) {
      try { write = Promise.resolve(cache.put(req, res.clone())).catch(() => {}); } catch (e) {}
    }
    return res;
  }).catch(() => null);
  defer(update.then(() => write));

  if (hit) return hit;
  const fresh = await update;
  if (fresh) return fresh;
  return new Response('', { status: 504, statusText: 'offline' });
}

/** Hash'li fayl: keshda bo'lsa darhol; bo'lmasa tarmoqdan olib saqlaydi.
 *  Keep the most recently inserted distinct versions of this exact file. */
async function cacheFirstImmutable(req, url, defer) {
  const cache = await openCache(BUILD_CACHE);
  const hit = await matchCache(cache, req, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (cache && res && res.ok) {
    try {
      const copy = res.clone();
      defer((async () => {
        await cache.put(req, copy);
        await pruneBuildVersions(cache, url);
      })());
    } catch (e) {}
  }
  return res;
}

// Cache.keys() is in insertion order. Compare the exact unhashed path and
// origin, not a prefix, and count versions rather than query-string aliases.
async function pruneBuildVersions(cache, url) {
  const hashSuffix = /\.[0-9a-f]{10}\.js$/;
  const base = url.pathname.replace(hashSuffix, '');
  const keys = await cache.keys();
  const retained = new Set();
  const remove = [];
  for (let i = keys.length - 1; i >= 0; i--) {
    const key = keys[i];
    const candidate = new URL(key.url);
    if (candidate.origin !== url.origin || !hashSuffix.test(candidate.pathname) ||
        candidate.pathname.replace(hashSuffix, '') !== base) continue;
    // Only one cached request per immutable hash is needed (ignoreSearch).
    if (retained.has(candidate.pathname) || retained.size >= BUILD_VERSIONS_PER_FILE) {
      remove.push(key);
    } else {
      retained.add(candidate.pathname);
    }
  }
  await Promise.all(remove.map((key) => cache.delete(key)));
}
