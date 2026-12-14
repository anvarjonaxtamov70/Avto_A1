// =============================================================
//  AVTO A1 — Cloudflare Worker  (paste-safe versiya)
//  1) "/"         — Telegram xabar yuboruvchi PROXY (sendMessage)
//                   ⛔ ENDI OCHIQ EMAS: initData HMAC bilan tekshiriladi,
//                      chat_id cheklanadi (oddiy mijoz faqat o'ziga yoki
//                      adminga; admin esa har kimga yubora oladi).
//  2) "/auth"     — Telegram initData HMAC bilan tekshiriladi,
//                   Firebase CUSTOM TOKEN qaytaradi (uid = Telegram id)
//  5) "/order-commit" — buyurtmani yozadi; "/order-status" — holatni
//                   o'zgartiradi (admin, bot yoki mijozning o'zi bekor qilishi).
//                   Ikkalasi ham Telegram xabarlarini SERVERDA yuboradi:
//                   BARCHA adminlarga tugmali kartochka (holat o'zgarsa
//                   tahrirlanadi), mijozga o'z tilida xabar.
//  6) "/order-notify" — bot watchdog: yetkazilmay qolgan bildirishnomani
//                   qayta yuborish (faqat bot HMAC imzosi bilan).
//  7) "/order-deliver" — yangi ilova buyurtma/holat javobini olgach xabarni
//                   ALOHIDA so'rovda turtadi (notifyMode:"split"): bepul
//                   rejadagi 50 subrequest limiti xabarlarga yetishi uchun.
//  8) 🪪 YAGONA HISOB (fayl oxirida batafsil):
//       "/login-phone"  — ilova/sayt: raqam -> Telegram'ga 3 ta raqamli tugma;
//       "/tg-login-poll" — tasdiqlansa Telegram ID uchun custom token;
//       "/phone-verify" — Mini App requestContact (Telegram imzosi) -> raqam indeksi;
//       "/merge-legacy" — eski (anonim/parolli) hisobni Telegram hisobiga ko'chirish;
//       "/session"      — birlashtirilgan eski sessiya -> Telegram hisobi tokeni.
// 10) "/account-delete" — mijoz o'z hisobini o'chiradi (shaxsiy ma'lumotlar
//                   o'chadi, buyurtmalar anonim holda saqlanadi).
// 11) "/admin-reset" — admin «Botni tozalash» (alohida parol bilan): buyurtma,
//                   keshbek, statistika va xabarlar o'chadi; tovar/narx va
//                   ismi+raqami bor mijozlar qoladi (fayl oxirida batafsil).
//  9) "/story-reply" — mijozning storis javobi (server yozadi, adminlarga
//                   «✍️ Javob yozish» tugmali kartochka); "/story-answer" —
//                   admin javobi mijozga (ilovada + Telegram'da).
//  4) "/stock-commit" — Ombor zaxirasini SERVERDA kamaytiradi: mahsulot
//                   `id` bo'yicha topiladi (indeks bo'yicha emas), `stock >= qty`
//                   tekshiriladi va atomik `increment` bilan yoziladi.
//                   Bu oversell (yo'q tovarni sotish) va "noto'g'ri tovar
//                   stoki kamaydi" muammolarini yopadi.
//
//  Secret'lar (Worker > Settings > Variables):
//     BOT_TOKEN, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY
//  Ixtiyoriy:
//     ADMIN_IDS        (vergul bilan, mas: "5105291033,483425630")
//     ADMIN_ALERT_CHAT_ID (yangi mijoz xabari boradigan bitta Telegram chat)
//     CUSTOMER_REGISTRATION_RATE_LIMIT (anonymous IP uchun soatlik limit, standart 20)
//     FIREBASE_DB_URL  (mas: "https://avtoa1shop-default-rtdb.firebaseio.com")
//     SHOP_PHONE       (mijozga "bekor qilindi" xabaridagi telefon, standart "+998 88 289 30 30")
//     ADMIN_RESET_PASSWORD («Botni tozalash» parolini almashtirish; bo'lmasa standart parol)
//
//  ESLATMA: bu faylda atayin backslash-n belgisi ishlatilmagan
//  (ba'zi nusxalash vositalari uni buzadi). Newline kerak joyda
//  String.fromCharCode(10) ishlatilgan.
// =============================================================

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  // X-Init-Data — /upload stream rejimida auth shu header orqali keladi
  // (body'ga tegmasdan tekshirish uchun). Preflight ruxsati SHART.
  // Authorization — ilova/sayt (Telegram'siz) admini: Firebase idToken.
  "Access-Control-Allow-Headers": "Content-Type, Range, X-Init-Data, Authorization",
  "Access-Control-Max-Age": "86400",
};

// ⚠️ Mini app'dagi ADMIN_IDS bilan BIR XIL bo'lishi shart (index.html).
//    Ilgari 5302078 yo'q edi — o'sha admin video yuklaganda 403 olardi.
const DEFAULT_ADMIN_IDS = ["5105291033", "483425630", "5302078"];
const DEFAULT_DB_URL = "https://avtoa1shop-default-rtdb.firebaseio.com";
const DEFAULT_FIREBASE_PROJECT_ID = "avtoa1shop";
const TELEGRAM_INIT_MAX_AGE = 60 * 60;
const CLOCK_SKEW_SECONDS = 300;
const MAX_JSON_BYTES = 64 * 1024;
const ORDER_STATUSES = ["kutilmoqda", "qabul", "yolda", "yetkazildi", "bekor_qilingan"];
// yetkazildi -> bekor_qilingan = QAYTARISH (mijoz tovarni qaytardi). Stok
// tiklanadi, berilgan cashback qaytarib olinadi, ishlatilgani qaytariladi
// (applyStatusLoyalty / restockOrderOnce buni allaqachon to'g'ri qiladi).
// Mijozning o'zi faqat "kutilmoqda" buyurtmani bekor qila oladi (pastda).
const ORDER_TRANSITIONS = {
  kutilmoqda: ["qabul", "bekor_qilingan"],
  qabul: ["yolda", "bekor_qilingan"],
  yolda: ["yetkazildi", "bekor_qilingan"],
  yetkazildi: ["bekor_qilingan"],
  bekor_qilingan: [],
};
// Bot (Python) Worker'ga BOT_TOKEN dan hosil qilingan HMAC imzo bilan
// murojaat qiladi — alohida maxfiy kalit sozlash shart emas.
const BOT_AUTH_MAX_SKEW_SECONDS = 300;
const ORDER_NOTIFY_LEASE_MS = 60 * 1000;
// Yetkazilmagan bildirishnoma: birinchi qayta urinish 90 s dan keyin, keyin
// eksponensial (2, 4, 8 ... daqiqa, ko'pi bilan 30 daq). 8 urinishdan keyin
// to'xtaydi (`retryAt` o'chiriladi — watchdog indeksidan chiqadi).
const ORDER_RETRY_FIRST_MS = 90 * 1000;
const ORDER_RETRY_MAX_ATTEMPTS = 8;
const ATTEMPT_LEASE_MS = 45 * 1000;
const STATUS_LEASE_MS = 45 * 1000;
// ⏱ CLOUDFLARE SUBREQUEST BYUDJETI. Bepul rejada BITTA so'rov (fon vazifasi
//    — waitUntil — bilan birga) atigi 50 ta tashqi fetch qila oladi. Har bir
//    ETag yozuvi = 2 ta (GET + PUT). Ilgari lease HAR qadamda yangilanardi:
//    1 tovarli buyurtma ~54, 4 tovarli ~62 subrequest ishlatardi. Natija:
//      • xabarlar limitga urilib yuborilmasdi — admin va mijoz ularni faqat
//        bot watchdog'idan (1.5-2.5 daqiqa) keyin olardi;
//      • chegarada mijoz xabari ketib, yakuniy yozuv ketmasdi — watchdog
//        uni QAYTA yuborardi ("qabul qilindi" ikki marta);
//      • 4+ tovarli buyurtma "qisman bajarildi" (503) bilan yiqilardi.
//    Endi lease faqat oxirgi yangilanishdan 15 s o'tgandagina yangilanadi.
//    Lease 45 s — demak bu oraliqda boshqa egasi uni ola olmaydi va egalik
//    (fencing) kafolati avvalgidek saqlanadi.
const LEASE_RENEW_AFTER_MS = 15 * 1000;
// Eski mijoz/bot (notifyMode yo'q) uchun xabar shu so'rovning o'zida
// yuboriladi. Tovar soni ko'p bo'lsa byudjet yetmasligi mumkin — unda
// xabar bot watchdog'iga qoldiriladi (kechikadi, lekin yo'qolmaydi).
const INLINE_NOTIFY_MAX_ITEMS = 4;
const JWKS_REFRESH_COOLDOWN_MS = 5 * 1000;
const JWKS_NEGATIVE_TTL_MS = 60 * 1000;
const firebaseCertCache = {
  keys: null,
  expiresAt: 0,
  refreshPromise: null,
  nextForcedRefreshAt: 0,
  negativeKids: new Map(),
};
const googleTokenCache = { token: "", expiresAt: 0 };
const messageRateLimits = new Map();

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

function getAdminIds(env) {
  if (env && env.ADMIN_IDS) {
    return String(env.ADMIN_IDS)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return DEFAULT_ADMIN_IDS;
}

// ===================== file_path KESHI (video qotishiga qarshi) =====================
// ⚠️ MUAMMO (video o'ynaganda tutilib qolardi):
//    Video <video> elementi faylni BIR BUTUN olmaydi — u ko'plab "Range"
//    so'rovlari yuboradi (har bir bo'lak uchun bittasi; 20 MB video = o'nlab
//    so'rov). Ilgari HAR BIR so'rovda Telegram'ga `getFile` chaqirilardi:
//        so'rov -> getFile (~200-500ms) -> CDN'dan bo'lak (~200-500ms)
//    Ya'ni har bo'lakka QO'SHIMCHA yarim sekund. Natijada video har necha
//    sekundda tutilib turardi, orqaga/oldinga surish esa deyarli ishlamasdi.
//
// ENDI: file_id -> file_path juftligi xotirada saqlanadi. Telegram file_path
//    ~1 soat yashaydi, shuning uchun 45 daqiqa keshlaymiz — xavfsiz zapas bor.
//    Kesh eskirsa yoki CDN 404 qaytarsa, avtomat qayta so'raladi (pastda).
//    Natija: birinchi bo'lakdan keyin getFile UMUMAN chaqirilmaydi -> silliq.
const FILE_PATH_TTL = 45 * 60 * 1000;   // 45 daqiqa
const FILE_PATH_MAX = 400;              // xotira cheklovi
const filePathCache = new Map();        // file_id -> { path, exp }

function cacheGetPath(fileId) {
  const hit = filePathCache.get(fileId);
  if (!hit) return null;
  if (Date.now() > hit.exp) { filePathCache.delete(fileId); return null; }
  return hit.path;
}

function cacheSetPath(fileId, filePath) {
  // Eng eski yozuvlarni tashlaymiz (Map kiritish tartibini saqlaydi)
  // Updating an existing key must not evict another file.
  filePathCache.delete(fileId);
  if (filePathCache.size >= FILE_PATH_MAX) {
    const oldest = filePathCache.keys().next();
    if (!oldest.done) filePathCache.delete(oldest.value);
  }
  filePathCache.set(fileId, { path: filePath, exp: Date.now() + FILE_PATH_TTL });
}

// file_id -> file_path (keshdan yoki Telegram'dan). `force` bilan kesh chetlanadi.
async function resolveFilePath(fileId, env, force) {
  if (!force) {
    const cached = cacheGetPath(fileId);
    if (cached) return cached;
  }
  const gfRes = await fetch(
    `https://api.telegram.org/bot${env.BOT_TOKEN}/getFile?file_id=${encodeURIComponent(fileId)}`
  );
  const gf = await gfRes.json();
  if (!gf || !gf.ok || !gf.result || !gf.result.file_path) return null;
  cacheSetPath(fileId, gf.result.file_path);
  return gf.result.file_path;
}

// ===================== /media : Telegram fayl PROXY =====================
// file_id -> getFile -> file_path -> faylni stream qiladi.
// file_path keshlanadi (yuqoriga qara), eskirsa avtomat yangilanadi =>
// link HECH QACHON eskirmaydi, lekin har bo'lakka ortiqcha kutish YO'Q.
// BOT_TOKEN faqat shu serverda qoladi (Firebase'ga yozilmaydi => sirqib chiqmaydi).
// Range (qisman yuklash) qo'llab-quvvatlanadi => video oldinga/orqaga suriladi.
async function handleMedia(request, env) {
  const mediaCors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Range, Content-Type",
  };

  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Faqat GET", { status: 405, headers: mediaCors });
  }
  if (!env.BOT_TOKEN) {
    return new Response("BOT_TOKEN sozlanmagan", { status: 500, headers: mediaCors });
  }

  const reqUrl = new URL(request.url);
  const fileId = reqUrl.searchParams.get("id");
  if (!fileId) {
    return new Response("file_id yo'q (?id=...)", { status: 400, headers: mediaCors });
  }
  // Ilova ishorasi: t=v — video, t=i — rasm (kengaytmasiz file_path uchun).
  const kindHint = reqUrl.searchParams.get("t");

  try {
    // 1) file_id -> file_path (keshdan; yo'q bo'lsa Telegram'dan)
    let filePath = await resolveFilePath(fileId, env, false);
    if (!filePath) {
      return new Response("Fayl topilmadi (file_id noto'g'ri yoki >20MB)", {
        status: 404,
        headers: mediaCors,
      });
    }

    // 2) haqiqiy faylni Telegram CDN'dan olamiz (Range bo'lsa uzatamiz)
    const range = request.headers.get("Range");
    const fetchPart = (p) =>
      fetch(`https://api.telegram.org/file/bot${env.BOT_TOKEN}/${p}`, {
        method: request.method,
        headers: range ? { Range: range } : {},
      });

    let upstream = await fetchPart(filePath);

    // 🔁 Keshdagi file_path eskirgan bo'lsa (Telegram 401/404 qaytaradi) —
    //    bir marta MAJBURAN yangilab qayta urinamiz. Shuning uchun keshlash
    //    "link eskirmaydi" kafolatini BUZMAYDI.
    if (upstream.status === 404 || upstream.status === 401 || upstream.status === 403) {
      filePathCache.delete(fileId);
      const fresh = await resolveFilePath(fileId, env, true);
      if (fresh) {
        // The discarded response is not streamed to the client.
        if (upstream.body) {
          try { void upstream.body.cancel().catch(() => {}); } catch (_) {}
        }
        upstream = await fetchPart(fresh);
      }
    }

    // 3) javobni mijozga uzatamiz (to'g'ri Content-Type + kesh + Range)
    const headers = new Headers();
    headers.set("Access-Control-Allow-Origin", "*");
    headers.set("Accept-Ranges", "bytes");
    // file_id ning mazmuni HECH QACHON o'zgarmaydi — brauzer uni bir yil
    // saqlaydi va qayta ko'rishda (storisni yana ochganda) tarmoqqa bormaydi.
    // Xato javoblar keshlanmaydi (aks holda vaqtinchalik xato "yopishib" qolardi).
    headers.set("Cache-Control", upstream.ok ? "public, max-age=31536000, immutable" : "no-store");
    // ⚠️ Telegram fayl serveri doim `application/octet-stream` qaytaradi va
    //    file_path ko'pincha kengaytmasiz bo'ladi. iOS Safari bunday videoni
    //    ba'zan umuman o'ynatmaydi (yoki butun faylni kutadi). Endi: kengaytma
    //    -> ilova ishorasi (t=v/i) -> fayl boshidagi "sehrli" baytlar.
    const ct = upstream.headers.get("Content-Type");
    let mime = ct && ct !== "application/octet-stream" ? ct : guessMime(filePath);
    let body = upstream.body;
    if (mime === "application/octet-stream" && upstream.ok) {
      if (kindHint === "v") mime = "video/mp4";
      else if (kindHint === "i") mime = "image/jpeg";
      else if (mediaMimeCache.has(fileId)) mime = mediaMimeCache.get(fileId);
      else if (body && (!range || /^bytes=0-/.test(range))) {
        const [peek, pass] = body.tee();
        body = pass;
        const sniffed = await sniffMime(peek);
        if (sniffed) mime = sniffed;
      }
      if (mime !== "application/octet-stream") {
        mediaMimeCache.delete(fileId);
        if (mediaMimeCache.size >= 500) {
          const oldest = mediaMimeCache.keys().next();
          if (!oldest.done) mediaMimeCache.delete(oldest.value);
        }
        mediaMimeCache.set(fileId, mime);
      }
    }
    headers.set("Content-Type", mime);
    const cl = upstream.headers.get("Content-Length");
    if (cl) headers.set("Content-Length", cl);
    const cr = upstream.headers.get("Content-Range");
    if (cr) headers.set("Content-Range", cr);

    return new Response(body, { status: upstream.status, headers });
  } catch (e) {
    return new Response("Media xatosi: " + String(e), { status: 500, headers: mediaCors });
  }
}

// file_id -> aniqlangan MIME (keyingi Range so'rovlari fayl o'rtasidan boshlanadi —
// u yerda "sehrli" baytlar yo'q, shuning uchun birinchi javobdagi natija eslab qolinadi).
const mediaMimeCache = new Map();

// Fayl boshidagi baytlardan turini aniqlaydi (faqat birinchi bo'lak o'qiladi).
async function sniffMime(stream) {
  const reader = stream.getReader();
  try {
    // Only the first 16 bytes are needed. A network chunk may be much
    // larger; do not allocate or copy the rest of it on the peek branch.
    const prefix = new Uint8Array(16);
    let length = 0;
    while (length < prefix.length) {
      const part = await reader.read();
      if (part.done || !part.value) break;
      const chunk = part.value.subarray(0, prefix.length - length);
      prefix.set(chunk, length);
      length += chunk.length;
    }
    const b = prefix.subarray(0, length);
    const s = (i, n) => String.fromCharCode.apply(null, Array.from(b.subarray(i, i + n)));
    if (b.length >= 12 && s(4, 4) === "ftyp") return "video/mp4";          // MP4 / MOV (H.264)
    if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
    if (b.length >= 8 && b[0] === 0x89 && s(1, 3) === "PNG") return "image/png";
    if (b.length >= 12 && s(0, 4) === "RIFF" && s(8, 4) === "WEBP") return "image/webp";
    if (b.length >= 4 && s(0, 4) === "GIF8") return "image/gif";
    if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "video/webm";
    return null;
  } catch (_) {
    return null;
  } finally {
    // A tee's cancellation can wait for the pass-through branch. Never
    // await it here, and handle asynchronous cancellation rejection.
    try { void reader.cancel().catch(() => {}); } catch (_) {}
    try { reader.releaseLock(); } catch (_) {}
  }
}

// ===================== /img : ImgBB rasm PROXY (tekshiruvli) =====================
// MUAMMO: i.ibb.co ishlamay qolganda (yoki fayl topilmasa) xato bilan birga
// O'Z RASMINI ("imgbb.com service unavailable") yuboradi. Brauzer uni oddiy
// rasm deb chizadi — tovar rasmi o'rnida ImgBB yozuvi chiqib qoladi.
// YECHIM: ilova i.ibb.co ni to'g'ridan-to'g'ri ochmaydi, shu route orqali oladi.
// Bu yerda javob faqat quyidagi shartda o'tkaziladi:
//   • upstream 200 qaytargan, Content-Type — rasm;
//   • baytlar haqiqatan JPEG/PNG/WEBP/GIF (magic bytes) va hajmi chegarada.
// Aks holda 502 (no-store) — <img> da onerror ishlaydi, ilova brend
// placeholder qo'yadi. Muvaffaqiyatli javob Cloudflare keshida saqlanadi
// (ImgBB keyin yiqilsa ham rasm keshdan beriladi).
// Faqat ImgBB hostlari ruxsat etilgan — ochiq proxy emas.
const IMG_PROXY_HOSTS = ["i.ibb.co", "image.ibb.co"];
const IMG_PROXY_MAX_BYTES = 15 * 1024 * 1024;
const IMG_PROXY_TIMEOUT_MS = 25 * 1000;
const IMG_PROXY_CACHE_SECONDS = 365 * 24 * 60 * 60;

function imgProxyFail(status, reason) {
  return new Response(reason, {
    status,
    headers: { ...cors, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function imageMimeFromBytes(b) {
  if (!b || b.length < 12) return null;
  const s = (i, n) => String.fromCharCode.apply(null, Array.from(b.subarray(i, i + n)));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && s(1, 3) === "PNG") return "image/png";
  if (s(0, 4) === "RIFF" && s(8, 4) === "WEBP") return "image/webp";
  if (s(0, 4) === "GIF8") return "image/gif";
  return null;
}

// Enforce the byte limit on the decoded stream, not just a possibly absent
// or incorrect Content-Length header. Never buffer an oversized response.
async function readBoundedImageBody(body, maxBytes) {
  if (!body) return null;
  const reader = body.getReader();
  const chunks = [];
  let total = 0, complete = false;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) { complete = true; break; }
      if (!value || !value.byteLength) continue;
      if (value.byteLength > maxBytes - total) return null;
      chunks.push(value);
      total += value.byteLength;
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return bytes;
  } finally {
    if (!complete) { try { void reader.cancel().catch(() => {}); } catch (_) {} }
    try { reader.releaseLock(); } catch (_) {}
  }
}

function validImageProxyTarget(url) {
  return url.protocol === "https:" && IMG_PROXY_HOSTS.includes(url.hostname) &&
    !url.port && !url.username && !url.password;
}

async function fetchImageProxyTarget(target, signal) {
  let next = target;
  for (let hop = 0; hop <= 3; hop++) {
    const upstream = await fetch(next.toString(), {
      signal,
      redirect: "manual",
      headers: { Accept: "image/webp,image/jpeg,image/png,image/gif;q=0.9,*/*;q=0.1" },
      // Cache only after validation; do not store unvalidated upstream HTTP 200.
      cache: "no-store",
    });
    if (![301, 302, 303, 307, 308].includes(upstream.status)) return upstream;
    const location = upstream.headers.get("Location");
    if (upstream.body) { try { void upstream.body.cancel().catch(() => {}); } catch (_) {} }
    if (!location || hop === 3) return null;
    try { next = new URL(location, next); } catch (_) { return null; }
    if (!validImageProxyTarget(next)) return null;
  }
  return null;
}

async function handleImageProxy(request, execCtx) {
  if (request.method !== "GET" && request.method !== "HEAD") return imgProxyFail(405, "Faqat GET");
  const raw = new URL(request.url).searchParams.get("u") || "";
  let target;
  try { target = new URL(raw); } catch (_) { return imgProxyFail(400, "u noto'g'ri"); }
  if (target.protocol !== "https:" && target.protocol !== "http:") return imgProxyFail(400, "u noto'g'ri");
  if (!IMG_PROXY_HOSTS.includes(target.hostname) || target.port || target.username || target.password) {
    return imgProxyFail(400, "ruxsat etilmagan manzil");
  }
  target.protocol = "https:";
  target.hash = "";
  if (target.href.length > 4096) return imgProxyFail(400, "rasm manzili juda uzun");

  // Preserve source query and isolate old cache entries.
  const cacheKey = new Request("https://img-proxy.avto-a1.internal/v2/" + target.hostname + target.pathname + target.search);
  const cache = (typeof caches !== "undefined" && caches.default) ? caches.default : null;
  if (cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) return request.method === "HEAD" ? new Response(null, { status: hit.status, headers: hit.headers }) : hit;
    } catch (_) {}
  }

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), IMG_PROXY_TIMEOUT_MS);
  let upstream, bytes;
  try {
    upstream = await fetchImageProxyTarget(target, ac.signal);
    if (!upstream) return imgProxyFail(502, "rasm manzili ruxsat etilmagan");
    let finalHost = "";
    try { finalHost = new URL(upstream.url || target.toString()).hostname; } catch (_) {}
    if (upstream.status !== 200 || !IMG_PROXY_HOSTS.includes(finalHost)) {
      try { await upstream.body?.cancel(); } catch (_) {}
      return imgProxyFail(502, "rasm manbasi xato: " + upstream.status);
    }
    const ct = String(upstream.headers.get("Content-Type") || "").toLowerCase();
    const len = parseInt(upstream.headers.get("Content-Length") || "0", 10) || 0;
    if (!ct.startsWith("image/") || len > IMG_PROXY_MAX_BYTES) {
      try { await upstream.body?.cancel(); } catch (_) {}
      return imgProxyFail(502, "rasm emas yoki juda katta");
    }
    bytes = await readBoundedImageBody(upstream.body, IMG_PROXY_MAX_BYTES);
    if (!bytes) return imgProxyFail(502, "rasm juda katta yoki bo'sh");
  } catch (_) {
    return imgProxyFail(504, "rasm manbasi javob bermadi");
  } finally {
    clearTimeout(timer);
  }

  if (!bytes.length || bytes.length > IMG_PROXY_MAX_BYTES) return imgProxyFail(502, "rasm hajmi noto'g'ri");
  const mime = imageMimeFromBytes(bytes);
  if (!mime) return imgProxyFail(502, "rasm baytlari noto'g'ri");

  const res = new Response(bytes, {
    status: 200,
    headers: {
      ...cors,
      "Content-Type": mime,
      "Content-Length": String(bytes.length),
      "Cache-Control": "public, max-age=" + IMG_PROXY_CACHE_SECONDS + ", immutable",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "cross-origin",
    },
  });
  if (cache) {
    const put = cache.put(cacheKey, res.clone()).catch(() => {});
    if (execCtx && typeof execCtx.waitUntil === "function") execCtx.waitUntil(put);
  }
  if (request.method === "HEAD") return new Response(null, { status: 200, headers: res.headers });
  return res;
}

// Fayl kengaytmasidan MIME turini taxminlaymiz (video to'g'ri o'ynashi uchun muhim)
function guessMime(p) {
  const ext = (p.split(".").pop() || "").toLowerCase();
  const map = {
    mp4: "video/mp4",
    mov: "video/quicktime",
    webm: "video/webm",
    m4v: "video/x-m4v",
    "3gp": "video/3gpp",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    gif: "image/gif",
  };
  return map[ext] || "application/octet-stream";
}

// ===================== /upload uchun umumiy yordamchilar =====================

// Telegram javobidan (sendVideo/sendPhoto natijasi) mijozga kerakli
// maydonlarni ajratib oladi. Stream rejimi ham, legacy rejimi ham shu
// funksiyani ishlatadi — javob SHAKLI bir xil bo'lishi uchun.
function buildUploadResult(tg, isVideo, origin, size) {
  const r = tg.result;
  let fileId = "";
  let thumbId = "";
  let duration = 0;
  let width = 0;
  let height = 0;

  if (isVideo && r.video) {
    fileId = r.video.file_id;
    duration = r.video.duration || 0;
    width = r.video.width || 0;
    height = r.video.height || 0;
    const th = r.video.thumbnail || r.video.thumb;
    if (th) thumbId = th.file_id;
  } else if (r.photo && r.photo.length) {
    const best = r.photo[r.photo.length - 1];
    fileId = best.file_id;
    width = best.width || 0;
    height = best.height || 0;
  } else if (r.document) {
    // Telegram ba'zan videoni "document" deb qabul qiladi (masalan .mov)
    fileId = r.document.file_id;
    const th = r.document.thumbnail || r.document.thumb;
    if (th) thumbId = th.file_id;
  } else if (r.animation) {
    fileId = r.animation.file_id;
    duration = r.animation.duration || 0;
    const th = r.animation.thumbnail || r.animation.thumb;
    if (th) thumbId = th.file_id;
  }

  if (!fileId) return null;

  const mediaUrl = (id) => `${origin}/media?id=${encodeURIComponent(id)}`;
  return {
    ok: true,
    file_id: fileId,
    url: mediaUrl(fileId),
    thumb_id: thumbId || null,
    thumb_url: thumbId ? mediaUrl(thumbId) : null,
    type: isVideo ? "video" : "image",
    duration,
    width,
    height,
    size: size || 0,
  };
}

/* ===========================================================================
 * /upload — STREAM REJIMI (asosiy yo'l)
 * ---------------------------------------------------------------------------
 * ⚠️ NEGA KERAK BO'LDI (video yuklash "qotib qolardi"):
 *    Legacy yo'lda Worker `await request.formData()` chaqirardi — bu 20 MB
 *    multipart'ni BUTUNLAY xotiraga o'qib, parse qilib, so'ng Telegram uchun
 *    YANGI FormData yasab qayta serializatsiya qilardi. Cloudflare Worker'da
 *    bepul rejada CPU vaqti QATTIQ cheklangan (~10ms). 20 MB parse + qayta
 *    yasash bu chegaradan oshib ketadi -> Worker "resource limits" bilan
 *    o'ldiriladi. Mijozda esa hech qanday aniq xato ko'rinmasdi: progress
 *    95% da turib qolardi va 3 daqiqa timeout kutilardi. Aynan shu
 *    "video tanlayapman va o'sha joyda qotib qolyapti" holati.
 *
 * ENDI: body'ga UMUMAN tegmaymiz — uni to'g'ridan-to'g'ri Telegram'ga
 *    STREAM qilamiz (bayt-baytga o'zgarmasdan o'tadi).
 *      • auth  -> `X-Init-Data` HEADER'idan (body o'qilmaydi)
 *      • chat_id / caption / supports_streaming -> Telegram URL'ining
 *        query qismida (ya'ni MIJOZ chat_id ni boshqara olmaydi — spam yo'q)
 *      • multipart'ni Telegram o'zi parse qiladi
 *    CPU deyarli nolga tushadi, yuklash esa tezlashadi: baytlar mijozdan
 *    kelishi bilan darhol Telegram'ga ketadi (avval to'liq kutilardi).
 * =========================================================================== */
async function handleUploadStream(request, env, initData, idToken) {
  try {
    if (!env.BOT_TOKEN) return json({ ok: false, error: "BOT_TOKEN sozlanmagan" }, 500);

    // Telegram ichida — initData; ilova/saytdagi admin — Firebase idToken
    // (Telegram orqali kirgan admin hisobining uid'i = Telegram ID).
    let uid;
    if (initData) {
      const verified = await verifyTelegramInitData(initData, env.BOT_TOKEN);
      if (!verified.ok) return json({ ok: false, error: verified.error }, 401);
      uid = requireSafeUid(verified.user.id, 401);
    } else {
      let claims;
      try {
        claims = await verifyFirebaseIdToken(idToken, env);
      } catch (err) {
        return json({ ok: false, error: String((err && err.message) || "token noto'g'ri") }, Number(err && err.status) || 401);
      }
      uid = requireSafeUid(claims.sub, 401);
    }
    if (getAdminIds(env).indexOf(uid) === -1) {
      return json({ ok: false, error: "ruxsat yoq" }, 403);
    }

    const url = new URL(request.url);
    const isVideo = url.searchParams.get("kind") !== "photo";

    // Body multipart bo'lishi shart (Telegram faqat multipart qabul qiladi)
    const ctype = request.headers.get("Content-Type") || "";
    if (ctype.toLowerCase().indexOf("multipart/form-data") !== 0) {
      return json({ ok: false, error: "multipart kerak" }, 400);
    }

    // Hajmni Content-Length bo'yicha tekshiramiz (body o'qilmaydi).
    // +64KB — multipart sarlavhalari uchun zapas.
    const MAX = 20 * 1024 * 1024;
    const clen = parseInt(request.headers.get("Content-Length") || "0", 10) || 0;
    if (clen > MAX + 65536) {
      return json({ ok: false, error: "juda katta", size: clen, max: MAX }, 413);
    }

    const chatId = env.MEDIA_CHAT_ID || uid;
    const method = isVideo ? "sendVideo" : "sendPhoto";

    // Barcha parametrlar QUERY'da — shuning uchun body'ni ochish kerak emas
    // va mijoz chat_id ni o'zgartira olmaydi.
    const qs = new URLSearchParams();
    qs.set("chat_id", String(chatId));
    qs.set("disable_notification", "true");
    qs.set("caption", isVideo ? "🎬 Mini app: storis videosi" : "🖼 Mini app: storis rasmi");
    if (isVideo) qs.set("supports_streaming", "true");

    const tgRes = await fetch(
      `https://api.telegram.org/bot${env.BOT_TOKEN}/${method}?${qs.toString()}`,
      {
        method: "POST",
        headers: { "Content-Type": ctype },   // boundary AYNAN saqlanadi
        body: request.body,                   // 🚀 stream — nusxa olinmaydi
      }
    );

    const tg = await tgRes.json();
    if (!tg || !tg.ok || !tg.result) {
      return json({ ok: false, error: (tg && tg.description) || "Telegram rad etdi" }, 502);
    }

    const out = buildUploadResult(tg, isVideo, url.origin, clen);
    if (!out) return json({ ok: false, error: "file_id qaytmadi" }, 502);
    return json(out);
  } catch (_) {
    return json({ ok: false, error: "upload xatosi" }, 500);
  }
}

// Stage 1: authenticated ImgBB image upload. Existing clients are not switched
// until the owner has provisioned a NEW Worker secret and verified staging.
const IMGBB_UPLOAD_MAX = 8 * 1024 * 1024;
const IMGBB_UPLOAD_TYPES = new Map([
  ["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"], ["image/gif", "gif"],
]);

function imgbbUploadReply(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

async function readBoundedUpload(stream, max, expected) {
  if (!stream) throw httpError(400, "fayl yoq");
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > max) throw httpError(413, "juda katta");
      chunks.push(value);
    }
    if (!total || (expected !== null && expected !== total)) throw httpError(400, "fayl hajmi noto'g'ri");
    return new Blob(chunks);
  } catch (err) {
    try { await reader.cancel(); } catch (_) {}
    throw err;
  } finally {
    reader.releaseLock();
  }
}

function validImgbbImageHeader(bytes, mime) {
  const at = (offset, str) => [...str].every((c, i) => bytes[offset + i] === c.charCodeAt(0));
  if (mime === "image/jpeg") return bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (mime === "image/png") return bytes.length >= 8 && [137,80,78,71,13,10,26,10].every((b, i) => bytes[i] === b);
  if (mime === "image/webp") return bytes.length >= 12 && at(0, "RIFF") && at(8, "WEBP");
  if (mime === "image/gif") return bytes.length >= 6 && (at(0, "GIF87a") || at(0, "GIF89a"));
  return false;
}

// Encode in multiples of three bytes so only the final chunk has padding.
// Avoid spreading a complete 8 MiB image into a function call.
async function encodeImgbbBase64(blob) {
  const pieces = [];
  const chunkSize = 24 * 1024;
  for (let offset = 0; offset < blob.size; offset += chunkSize) {
    const bytes = new Uint8Array(await blob.slice(offset, offset + chunkSize).arrayBuffer());
    pieces.push(btoa(String.fromCharCode(...bytes)));
  }
  return pieces.join("");
}

async function handleImgbbUpload(request, env) {
  try {
    const initData = request.headers.get("X-Init-Data") || "";
    const authorization = request.headers.get("Authorization") || "";
    if (!!initData === !!authorization) return imgbbUploadReply({ok:false,error:"auth kerak"},401);
    let uid;
    if (initData) {
      if (initData.length > 8192) return imgbbUploadReply({ok:false,error:"auth noto'g'ri"},401);
      const verified = await verifyTelegramInitData(initData, env.BOT_TOKEN);
      if (!verified.ok) return imgbbUploadReply({ok:false,error:"auth noto'g'ri"},401);
      uid = requireSafeUid(verified.user.id,401);
    } else {
      const match = authorization.match(/^Bearer (\S{20,4096})$/);
      if (!match) return imgbbUploadReply({ok:false,error:"auth noto'g'ri"},401);
      const claims = await verifyFirebaseIdToken(match[1],env);
      uid = requireSafeUid(claims.sub,401);
    }
    if (!getAdminIds(env).includes(uid)) return imgbbUploadReply({ok:false,error:"ruxsat yoq"},403);
    // Opt-in remains off until the operator has provisioned a rotated secret.
    if (env.IMGBB_UPLOAD_ENABLED !== "true" || typeof env.IMGBB_API_KEY !== "string" || !env.IMGBB_API_KEY.trim()) {
      return imgbbUploadReply({ok:false,error:"rasm serveri tayyor emas"},503);
    }
    const key = env.IMGBB_API_KEY;
    if (key !== key.trim() || /[\s\x00-\x1f\x7f]/.test(key)) {
      return imgbbUploadReply({ok:false,error:"rasm serveri tayyor emas"},503);
    }
    const mime = (request.headers.get("Content-Type") || "").trim().toLowerCase();
    const extension = IMGBB_UPLOAD_TYPES.get(mime);
    if (!extension) return imgbbUploadReply({ok:false,error:"rasm formati noto'g'ri"},415);
    const rawLength = request.headers.get("Content-Length");
    let expected = null;
    if (rawLength !== null) {
      if (!/^\d+$/.test(rawLength) || !Number.isSafeInteger(Number(rawLength))) return imgbbUploadReply({ok:false,error:"fayl hajmi noto'g'ri"},400);
      expected = Number(rawLength);
      if (expected > IMGBB_UPLOAD_MAX) return imgbbUploadReply({ok:false,error:"juda katta"},413);
    }
    const blob = await readBoundedUpload(request.body, IMGBB_UPLOAD_MAX, expected);
    const header = new Uint8Array(await blob.slice(0,12).arrayBuffer());
    if (!validImgbbImageHeader(header,mime)) return imgbbUploadReply({ok:false,error:"rasm formati noto'g'ri"},415);
    const form = new FormData();
    form.append("key",key);
    // The live staging smoke test accepted bare Base64 multipart text fields.
    // The client still sends raw bytes; the Worker owns the conversion.
    form.append("image",await encodeImgbbBase64(blob));
    const upstream = await fetch("https://api.imgbb.com/1/upload", {
      method:"POST",body:form,redirect:"manual",signal:AbortSignal.timeout(20000),
    });
    // Never follow redirects: the provider credential must stay on the fixed host.
    if (!upstream.ok) {
      try { await upstream.body?.cancel(); } catch (_) {}
      return imgbbUploadReply({ok:false,error:"rasm serveri xatosi"},502);
    }
    const data = JSON.parse(await (await readBoundedUpload(upstream.body,65536,null)).text());
    if (data.success !== true || typeof data.data?.url !== "string") return imgbbUploadReply({ok:false,error:"rasm serveri xatosi"},502);
    const resultUrl = new URL(data.data.url);
    if (resultUrl.protocol !== "https:" || resultUrl.port || resultUrl.username || resultUrl.password ||
        !IMG_PROXY_HOSTS.includes(resultUrl.hostname) || resultUrl.search || resultUrl.hash) {
      return imgbbUploadReply({ok:false,error:"rasm serveri xatosi"},502);
    }
    return imgbbUploadReply({ok:true,url:resultUrl.href});
  } catch (err) {
    // Never relay provider response, key, delete URL, or exception text.
    const status = [400,401,403,413,415].includes(err?.status) ? err.status : 502;
    return imgbbUploadReply({ok:false,error:"rasm yuklash xatosi"},status);
  }
}

export default {
  // execCtx — Cloudflare ExecutionContext (waitUntil). Telegram xabarlari
  // javobdan KEYIN ham yuborilishi uchun kerak (mijoz ilovani yopsa ham).
  async fetch(request, env, execCtx) {
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: cors });
    }

    const path = new URL(request.url).pathname;

    // ---------- /media : Telegram fayl PROXY (DOIMIY, token yashirin) ----------
    // Storis rasm/videolari shu yerdan o'qiladi. file_id har safar yangidan
    // file_path'ga aylantirilgani uchun link HECH QACHON eskirmaydi (eski
    // "1 soatdan keyin video o'chib ketardi" muammosi shu bilan hal bo'ladi).
    if (path === "/media" || path === "/file") {
      return handleMedia(request, env);
    }

    // ---------- /img : ImgBB rasmini TEKSHIRIB beruvchi proxy ----------
    // ImgBB xato bo'lsa o'z "service unavailable" rasmini qaytaradi; bu yerdan
    // faqat haqiqiy rasm o'tadi, aks holda xato (ilova brend placeholder qo'yadi).
    if (path === "/img") {
      return handleImageProxy(request, execCtx);
    }

    if (path === "/public-catalog") return handlePublicCatalog(request, env);

    if (request.method !== "POST") {
      return new Response("Faqat POST", { status: 405, headers: cors });
    }

    if (path === "/imgbb-upload") return handleImgbbUpload(request, env);

    // ---------- /auth : initData -> Firebase custom token ----------
    if (path === "/auth") {
      try {
        const body = await readJsonBody(request);
        const initData = body.initData;
        if (!initData || typeof initData !== "string") {
          return json({ ok: false, error: "initData yoq" }, 400);
        }
        const verified = await verifyTelegramInitData(initData, env.BOT_TOKEN);
        if (!verified.ok) {
          return json({ ok: false, error: verified.error }, 401);
        }
        const uid = requireSafeUid(verified.user.id, 401);
        const token = await createFirebaseCustomToken(uid, env);
        return json({ ok: true, token, uid });
      } catch (e) {
        return errorResponse(e);
      }
    }

    // ---------- /upload : galereyadan VIDEO/RASM yuklash (faqat admin) ----------
    // NEGA BU KERAK: ilgari mini app'dan storisga video QO'SHIB BO'LMASDI —
    // admin faqat tashqi havola yozishi mumkin edi (ImgBB video qabul qilmaydi,
    // bot tokeni esa mijozda yo'q, ataylab). Endi fayl shu endpoint orqali
    // Telegram'ga yuklanadi va MUDDATSIZ `file_id` qaytadi; /media proxy uni
    // Range (qism-qism) bilan uzatadi -> video darhol o'ynay boshlaydi.
    //
    // ⚠️ TELEGRAM CHEGARASI: bot `getFile` bilan faqat 20 MB gacha faylni
    //    o'qiy oladi. Ya'ni 20 MB dan katta video YUKLANSA HAM keyin
    //    ko'rsatib bo'lmaydi. Shuning uchun chegara aynan shu yerda qo'yiladi
    //    (mijoz keyin "video ishlamaydi" muammosiga tushmasligi uchun).
    if (path === "/upload") {
      // 🚀 ASOSIY YO'L: auth header'da bo'lsa — body'ni Telegram'ga stream qilamiz
      //    (CPU cheklovi muammosi shu bilan hal bo'ladi, yuqoridagi izohga qara).
      const hdrInit = request.headers.get("X-Init-Data");
      if (hdrInit) return handleUploadStream(request, env, hdrInit, null);
      // 📱 Ilova/sayt admini (Telegram'siz): "Authorization: Bearer <idToken>"
      const authz = String(request.headers.get("Authorization") || "");
      const bearer = authz.match(/^Bearer\s+(\S{20,4096})$/);
      if (bearer) return handleUploadStream(request, env, "", bearer[1]);

      // 🛟 ZAXIRA YO'L (legacy): eski mijoz initData'ni body ichida yuboradi.
      //    Bu yo'l 20 MB ni xotirada parse qiladi va CPU cheklovига urilishi
      //    mumkin — shuning uchun faqat moslik uchun saqlanadi.
      try {
        const form = await request.formData();
        const initData = String(form.get("initData") || "");
        const file = form.get("file");

        if (!initData) return json({ ok: false, error: "initData yoq" }, 400);
        const verified = await verifyTelegramInitData(initData, env.BOT_TOKEN);
        if (!verified.ok) return json({ ok: false, error: verified.error }, 401);

        // Faqat admin yuklashi mumkin
        const uid = requireSafeUid(verified.user.id, 401);
        const admins = (env.ADMIN_IDS ? String(env.ADMIN_IDS).split(",") : DEFAULT_ADMIN_IDS)
          .map((x) => String(x).trim());
        if (admins.indexOf(uid) === -1) {
          return json({ ok: false, error: "ruxsat yoq" }, 403);
        }

        if (!file || typeof file === "string") return json({ ok: false, error: "fayl yoq" }, 400);

        const MAX = 20 * 1024 * 1024; // Telegram getFile chegarasi
        if (file.size > MAX) {
          return json({
            ok: false,
            error: "juda katta",
            size: file.size,
            max: MAX,
          }, 413);
        }

        const mime = String(file.type || "");
        const isVideo = mime.indexOf("video") === 0;
        const method = isVideo ? "sendVideo" : "sendPhoto";
        const field = isVideo ? "video" : "photo";

        // Fayl saqlanadigan chat: alohida MEDIA_CHAT_ID bo'lmasa — yuklovchining o'zi
        const chatId = env.MEDIA_CHAT_ID || uid;

        const tgForm = new FormData();
        tgForm.append("chat_id", String(chatId));
        tgForm.append("disable_notification", "true");
        tgForm.append("caption", isVideo ? "🎬 Mini app: storis videosi" : "🖼 Mini app: storis rasmi");
        tgForm.append(field, file, file.name || (isVideo ? "story.mp4" : "story.jpg"));
        if (isVideo) tgForm.append("supports_streaming", "true");

        const tgRes = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
          method: "POST",
          body: tgForm,
        });
        const tg = await tgRes.json();
        if (!tg || !tg.ok || !tg.result) {
          return json({ ok: false, error: (tg && tg.description) || "Telegram rad etdi" }, 502);
        }

        const out = buildUploadResult(tg, isVideo, new URL(request.url).origin, file.size);
        if (!out) return json({ ok: false, error: "file_id qaytmadi" }, 502);
        return json(out);
      } catch (_) {
        return json({ ok: false, error: "upload xatosi" }, 500);
      }
    }

    // All protected JSON APIs use the same verified identity. Named routes are
    // dispatched explicitly so an unknown path can never fall through to Telegram.
    if (path === "/order-commit") return handleOrderCommit(request, env, execCtx);
    if (path === "/order-status") return handleOrderStatus(request, env, execCtx);
    if (path === "/order-notify") return handleOrderNotify(request, env);
    if (path === "/order-deliver") return handleOrderDeliver(request, env, execCtx);
    if (path === "/customer-register") return handleCustomerRegister(request, env);
    if (path === "/tg-login-poll") return handleTgLoginPoll(request, env);
    // 🪪 Yagona hisob (Telegram ID = asosiy hisob) va storis javoblari
    if (path === "/session") return handleSession(request, env);
    if (path === "/login-phone") return handleLoginPhone(request, env);
    if (path === "/phone-verify") return handlePhoneVerify(request, env);
    if (path === "/merge-legacy") return handleMergeLegacy(request, env);
    if (path === "/story-reply") return handleStoryReply(request, env, execCtx);
    if (path === "/story-answer") return handleStoryAnswer(request, env);
    // 🗑 Hisobni o'chirish (Google Play talabi): ilova, sayt yoki Telegram /delete
    if (path === "/account-delete") return handleAccountDelete(request, env);
    // 🧹 Botni tozalash (faqat admin + alohida parol)
    if (path === "/admin-reset") return handleAdminReset(request, env);
    if (path === "/stock-commit") return handleDeprecatedStockCommit(request, env);
    if (path === "/") return handleSendMessageSecure(request, env);
    return json({ ok: false, error: "topilmadi" }, 404);

  },
};

// ===================== Telegram initData tekshiruvi =====================
async function verifyTelegramInitData(initData, botToken) {
  if (!botToken) return { ok: false, error: "BOT_TOKEN sozlanmagan" };

  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return { ok: false, error: "hash yoq" };
  params.delete("hash");

  const NL = String.fromCharCode(10);
  const pairs = [];
  for (const [k, v] of params) pairs.push(`${k}=${v}`);
  pairs.sort();
  const dataCheckString = pairs.join(NL);

  const enc = new TextEncoder();
  const secretKey = await hmacSha256(enc.encode("WebAppData"), enc.encode(botToken));
  const computed = await hmacSha256(secretKey, enc.encode(dataCheckString));
  const computedHex = toHex(computed);

  // ⏱ Constant-time taqqoslash (timing-attack'ni kamaytirish uchun)
  if (!constantTimeEqual(computedHex, hash)) {
    return { ok: false, error: "imzo mos kelmadi" };
  }

  const authDate = parseInt(params.get("auth_date") || "0", 10);
  const now = Math.floor(Date.now() / 1000);
  if (!authDate) return { ok: false, error: "auth_date yoq" };
  if (authDate > now + CLOCK_SKEW_SECONDS) {
    return { ok: false, error: "initData kelajakdan" };
  }
  if (now - authDate > TELEGRAM_INIT_MAX_AGE) {
    return { ok: false, error: "initData eskirgan" };
  }

  let user;
  try {
    user = JSON.parse(params.get("user") || "null");
  } catch {
    user = null;
  }
  if (!user || !user.id) return { ok: false, error: "user yoq" };

  return { ok: true, user };
}

function constantTimeEqual(a, b) {
  a = String(a);
  b = String(b);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function httpError(status, message, extra) {
  // Object.assign: natija o'sha-o'sha (Error + status/extra), lekin Cloudflare
  // muharriridagi TypeScript tekshiruvi "status Error'da yo'q" deb qizil chizmaydi.
  return Object.assign(new Error(message), { status, extra: extra || null });
}

function errorResponse(err) {
  const status = err && Number.isInteger(err.status) ? err.status : 500;
  const body = { ok: false, error: status === 500 ? "server xatosi" : String(err.message || "xato") };
  if (err && err.extra && typeof err.extra === "object") Object.assign(body, err.extra);
  return json(body, status);
}

async function readJsonBody(request) {
  const rawType = request.headers.get("Content-Type") || "";
  const mediaType = rawType.split(";", 1)[0].trim().toLowerCase();
  if (mediaType !== "application/json") throw httpError(415, "application/json kerak");

  const rawLength = request.headers.get("Content-Length");
  if (rawLength != null) {
    if (!/^\d+$/.test(rawLength.trim())) throw httpError(400, "Content-Length noto'g'ri");
    const declared = Number(rawLength);
    if (!Number.isSafeInteger(declared) || declared > MAX_JSON_BYTES) {
      throw httpError(413, "so'rov juda katta");
    }
  }

  const reader = request.body && request.body.getReader ? request.body.getReader() : null;
  const chunks = [];
  let total = 0;
  if (reader) {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > MAX_JSON_BYTES) {
        try { await reader.cancel(); } catch (_) {}
        throw httpError(413, "so'rov juda katta");
      }
      chunks.push(part.value);
    }
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let body;
  try {
    body = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes));
  } catch (_) {
    throw httpError(400, "JSON noto'g'ri");
  }
  if (!body || Array.isArray(body) || typeof body !== "object") throw httpError(400, "JSON obyekt kerak");
  return body;
}

function requireSafeUid(value, status) {
  const uid = String(value == null ? "" : value);
  if (!uid || uid.length > 128 || /[.#$\[\]/\u0000-\u001F\u007F]/.test(uid)) {
    throw httpError(status || 400, "uid noto'g'ri");
  }
  return uid;
}

function randomOwnerToken() {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return base64url(bytes);
}

async function authenticateBody(body, env) {
  let identity;
  if (typeof body.initData === "string" && body.initData) {
    const verified = await verifyTelegramInitData(body.initData, env.BOT_TOKEN);
    if (!verified.ok) throw httpError(401, verified.error);
    identity = { uid: requireSafeUid(verified.user.id, 401), source: "telegram", claims: verified.user };
  } else if (typeof body.idToken === "string" && body.idToken) {
    const claims = await verifyFirebaseIdToken(body.idToken, env);
    identity = { uid: requireSafeUid(claims.sub, 401), source: "firebase", claims };
  } else {
    throw httpError(401, "initData yoki idToken kerak");
  }
  await assertNotBlocked(identity.uid, env);
  // Eski (Telegram'siz) hisob Telegram hisobiga birlashtirilgan bo'lsa — uning
  // nomidan yangi buyurtma/yozuv bo'lmasin (yetim qoladi). Ilova 409 + redirect
  // ni ko'rib /session orqali Telegram hisobiga o'tadi.
  if (identity.source === "firebase" && !isTgUid(identity.uid)) await assertNotRedirected(identity.uid, env);
  return identity;
}

// ===================== ⛔ Bloklangan foydalanuvchilar =====================
// Admin mini app'da mijozni bloklasa `blocked_users/{uid}` yoziladi. Shu yerda
// har bir himoyalangan so'rov (buyurtma, xabar, ro'yxatdan o'tish...) rad etiladi.
// 30 soniyalik kesh — har so'rovda bazaga bormaslik uchun.
// Database errors fail closed; legacy Firebase UIDs are checked too.
const blockedCache = new Map();
async function assertNotBlocked(uid, env) {
  const key = String(uid || "");
  if (getAdminIds(env).includes(key)) return;
  const now = Date.now();
  const hit = blockedCache.get(key);
  let blocked;
  if (hit && hit.exp > now) {
    blocked = hit.v;
  } else {
    try {
      const ctx = getDbContext(env);
      const token = await getAccessToken(env);
      blocked = !!(await rtdbGet(ctx.dbUrl, "blocked_users/" + key, token));
    } catch (_) {
      throw httpError(503, "blok holatini tekshirib bo'lmadi", { retryable: true });
    }
    if (blockedCache.size > 5000) blockedCache.clear();
    blockedCache.set(key, { v: blocked, exp: now + 30 * 1000 });
  }
  if (blocked) throw httpError(403, "foydalanuvchi bloklangan", { blocked: true });
}

function decodeJwtPart(part) {
  try {
    return JSON.parse(new TextDecoder().decode(base64UrlToBytes(part)));
  } catch (_) {
    throw httpError(401, "ID token formati noto'g'ri");
  }
}

function parseMaxAge(value) {
  const match = String(value || "").match(/(?:^|,)\s*max-age=(\d+)/i);
  return match ? Math.max(60, parseInt(match[1], 10) || 300) : 300;
}

async function getFirebasePublicKeys(force) {
  const now = Date.now();
  if (!force && firebaseCertCache.keys && now < firebaseCertCache.expiresAt) {
    return firebaseCertCache.keys;
  }
  if (force && firebaseCertCache.keys && now < firebaseCertCache.nextForcedRefreshAt) {
    return firebaseCertCache.keys;
  }
  if (firebaseCertCache.refreshPromise) return await firebaseCertCache.refreshPromise;

  firebaseCertCache.refreshPromise = (async () => {
    const response = await fetch(
      "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com",
      { headers: { Accept: "application/json" } }
    );
    if (!response.ok) throw httpError(503, "Firebase sertifikatlari olinmadi");
    let jwks;
    try { jwks = await response.json(); } catch (_) { throw httpError(503, "Firebase sertifikatlari noto'g'ri"); }
    const imported = new Map();
    for (const jwk of (jwks && Array.isArray(jwks.keys) ? jwks.keys : [])) {
      if (!jwk || !jwk.kid || jwk.kty !== "RSA" || (jwk.alg && jwk.alg !== "RS256")) continue;
      const key = await crypto.subtle.importKey(
        "jwk",
        jwk,
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["verify"]
      );
      imported.set(String(jwk.kid), key);
    }
    if (!imported.size) throw httpError(503, "Firebase sertifikatlari bo'sh");
    firebaseCertCache.keys = imported;
    firebaseCertCache.expiresAt = Date.now() + parseMaxAge(response.headers.get("Cache-Control")) * 1000;
    firebaseCertCache.nextForcedRefreshAt = Date.now() + JWKS_REFRESH_COOLDOWN_MS;
    for (const kid of imported.keys()) firebaseCertCache.negativeKids.delete(kid);
    return imported;
  })();
  try {
    return await firebaseCertCache.refreshPromise;
  } finally {
    firebaseCertCache.refreshPromise = null;
  }
}

async function verifyFirebaseIdToken(token, env) {
  const parts = String(token).split(".");
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw httpError(401, "ID token formati noto'g'ri");
  }
  const header = decodeJwtPart(parts[0]);
  const claims = decodeJwtPart(parts[1]);
  if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid || header.kid.length > 200) {
    throw httpError(401, "ID token algoritmi noto'g'ri");
  }

  const negativeNow = Date.now();
  for (const [kid, expiresAt] of firebaseCertCache.negativeKids) {
    if (expiresAt <= negativeNow) firebaseCertCache.negativeKids.delete(kid);
  }
  let keys = await getFirebasePublicKeys(false);
  let key = keys.get(header.kid);
  if (!key) {
    const negativeUntil = firebaseCertCache.negativeKids.get(header.kid) || 0;
    if (negativeUntil > Date.now()) throw httpError(401, "ID token kaliti topilmadi");
    const cooldownUntil = firebaseCertCache.nextForcedRefreshAt;
    const refreshWasCoolingDown = !!firebaseCertCache.keys && Date.now() < cooldownUntil;
    keys = await getFirebasePublicKeys(true);
    key = keys.get(header.kid);
    if (!key) {
      if (firebaseCertCache.negativeKids.size >= 64) {
        const oldest = firebaseCertCache.negativeKids.keys().next();
        if (!oldest.done) firebaseCertCache.negativeKids.delete(oldest.value);
      }
      const expiresAt = refreshWasCoolingDown
        ? Math.max(Date.now() + 1000, cooldownUntil)
        : Date.now() + JWKS_NEGATIVE_TTL_MS;
      firebaseCertCache.negativeKids.set(header.kid, expiresAt);
    }
  }
  if (!key) throw httpError(401, "ID token kaliti topilmadi");

  const signed = new TextEncoder().encode(parts[0] + "." + parts[1]);
  const signature = base64UrlToBytes(parts[2]);
  const valid = await crypto.subtle.verify(
    { name: "RSASSA-PKCS1-v1_5" },
    key,
    signature,
    signed
  );
  if (!valid) throw httpError(401, "ID token imzosi noto'g'ri");

  const projectId = String(env.FIREBASE_PROJECT_ID || DEFAULT_FIREBASE_PROJECT_ID);
  const now = Math.floor(Date.now() / 1000);
  const iat = Number(claims.iat);
  const exp = Number(claims.exp);
  if (claims.aud !== projectId || claims.iss !== "https://securetoken.google.com/" + projectId) {
    throw httpError(401, "ID token loyiha ma'lumoti noto'g'ri");
  }
  if (typeof claims.sub !== "string" || !claims.sub || claims.sub.length > 128) {
    throw httpError(401, "ID token sub noto'g'ri");
  }
  if (!Number.isFinite(iat) || !Number.isFinite(exp) || exp <= iat) {
    throw httpError(401, "ID token vaqti noto'g'ri");
  }
  if (iat > now + CLOCK_SKEW_SECONDS || exp < now - CLOCK_SKEW_SECONDS) {
    throw httpError(401, "ID token eskirgan yoki kelajakdan");
  }
  if (claims.nbf != null && Number(claims.nbf) > now + CLOCK_SKEW_SECONDS) {
    throw httpError(401, "ID token hali amal qilmaydi");
  }
  if (claims.auth_time != null) {
    const authTime = Number(claims.auth_time);
    if (!Number.isFinite(authTime) || authTime > now + CLOCK_SKEW_SECONDS) {
      throw httpError(401, "ID token auth_time noto'g'ri");
    }
  }
  requireSafeUid(claims.sub, 401);
  return claims;
}

function base64UrlToBytes(value) {
  let b64 = String(value).replace(/-/g, "+").replace(/_/g, "/");
  while (b64.length % 4) b64 += "=";
  let bin;
  try {
    bin = atob(b64);
  } catch (_) {
    throw httpError(401, "base64url noto'g'ri");
  }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function hmacSha256(keyBytes, messageBytes) {
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return crypto.subtle.sign("HMAC", key, messageBytes);
}

function toHex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ===================== Firebase custom token (/auth uchun) =====================
async function createFirebaseCustomToken(uid, env) {
  const clientEmail = env.FIREBASE_CLIENT_EMAIL;
  const privateKeyPem = env.FIREBASE_PRIVATE_KEY;
  if (!clientEmail || !privateKeyPem) {
    throw new Error("FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY sozlanmagan");
  }

  const now = Math.floor(Date.now() / 1000);
  const aud =
    "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit";

  const header = { alg: "RS256", typ: "JWT" };
  const payload = {
    iss: clientEmail,
    sub: clientEmail,
    aud,
    iat: now,
    exp: now + 3600,
    uid,
  };

  const enc = new TextEncoder();
  const headerB64 = base64url(enc.encode(JSON.stringify(header)));
  const payloadB64 = base64url(enc.encode(JSON.stringify(payload)));
  const signingInput = `${headerB64}.${payloadB64}`;

  const key = await importPrivateKey(privateKeyPem);
  const sig = await crypto.subtle.sign(
    { name: "RSASSA-PKCS1-v1_5" },
    key,
    enc.encode(signingInput)
  );
  const sigB64 = base64url(new Uint8Array(sig));

  return `${signingInput}.${sigB64}`;
}

// ===================== Google OAuth access token =====================
// Service account JWT -> OAuth2 access_token (firebase.database scope).
// Bu token bilan RTDB REST API'ga ADMIN huquqi bilan yoziladi.
async function getAccessToken(env) {
  if (googleTokenCache.token && Date.now() < googleTokenCache.expiresAt) {
    return googleTokenCache.token;
  }
  const clientEmail = env.FIREBASE_CLIENT_EMAIL;
  const privateKeyPem = env.FIREBASE_PRIVATE_KEY;
  if (!clientEmail || !privateKeyPem) {
    throw new Error("FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY sozlanmagan");
  }
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const claims = {
    iss: clientEmail,
    scope:
      "https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  };

  const enc = new TextEncoder();
  const headerB64 = base64url(enc.encode(JSON.stringify(header)));
  const claimsB64 = base64url(enc.encode(JSON.stringify(claims)));
  const signingInput = `${headerB64}.${claimsB64}`;

  const key = await importPrivateKey(privateKeyPem);
  const sig = await crypto.subtle.sign(
    { name: "RSASSA-PKCS1-v1_5" },
    key,
    enc.encode(signingInput)
  );
  const jwt = `${signingInput}.${base64url(new Uint8Array(sig))}`;

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body:
      "grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=" +
      encodeURIComponent(jwt),
  });
  const j = await res.json();
  if (!res.ok || !j || !j.access_token) {
    throw new Error("access_token olinmadi: " + JSON.stringify(j));
  }
  const ttl = Math.max(60, parseInt(j.expires_in || "3600", 10) - 60);
  googleTokenCache.token = String(j.access_token);
  googleTokenCache.expiresAt = Date.now() + ttl * 1000;
  return googleTokenCache.token;
}

// ===================== RTDB REST yordamchilari =====================
// RTDB ketma-ket raqamli kalitlarni MASSIV, "teshikli" bo'lsa OBYEKT qilib
// qaytaradi. Ikki shaklni bitta {key, val} ro'yxatiga keltiramiz — shunda
// yozish manzili (`products/<key>/stock`) har ikki holatda ham to'g'ri bo'ladi.
function toEntries(raw) {
  const out = [];
  if (!raw) return out;
  if (Array.isArray(raw)) {
    for (let i = 0; i < raw.length; i++) {
      if (raw[i] && typeof raw[i] === "object") out.push({ key: String(i), val: raw[i] });
    }
    return out;
  }
  if (typeof raw === "object") {
    for (const k of Object.keys(raw)) {
      if (raw[k] && typeof raw[k] === "object") out.push({ key: k, val: raw[k] });
    }
  }
  return out;
}

function rtdbUrl(dbUrl, path) {
  const cleanPath = String(path || "").replace(/^\/+|\/+$/g, "");
  return dbUrl.replace(/\/$/, "") + "/" + (cleanPath ? cleanPath : "") + ".json";
}

async function rtdbRequest(dbUrl, path, token, options) {
  const opts = options || {};
  const headers = new Headers(opts.headers || {});
  headers.set("Authorization", "Bearer " + token);
  if (opts.body != null && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const method = String(opts.method || "GET").toUpperCase();
  // RTDB rejects print=silent combined with conditional If-Match /
  // If-None-Match. Preserve ETag safety; only unconditional writes are silent.
  const silent = (method === "PUT" || method === "PATCH") &&
    !headers.has("If-Match") && !headers.has("If-None-Match");
  const url = rtdbUrl(dbUrl, path) + (silent ? "?print=silent" : "");
  try {
    return await fetch(url, { ...opts, headers });
  } catch (_) {
    const ambiguous = method !== "GET" && method !== "HEAD";
    throw httpError(503, ambiguous ? "RTDB yozuvi noaniq" : "RTDB tarmoq xatosi", {
      retryable: true,
      ambiguous,
    });
  }
}

async function rtdbGet(dbUrl, path, token) {
  const response = await rtdbRequest(dbUrl, path, token, { method: "GET" });
  if (!response.ok) throw httpError(502, "RTDB o'qish xatosi", { dbStatus: response.status });
  return await response.json();
}

async function rtdbGetEtag(dbUrl, path, token) {
  const response = await rtdbRequest(dbUrl, path, token, {
    method: "GET",
    headers: { "X-Firebase-ETag": "true" },
  });
  if (!response.ok) throw httpError(502, "RTDB ETag o'qish xatosi", { dbStatus: response.status });
  const etag = response.headers.get("ETag");
  if (!etag) throw httpError(502, "RTDB ETag qaytarmadi");
  return { value: await response.json(), etag };
}

async function rtdbPut(dbUrl, path, val, token, etag) {
  const headers = {};
  if (etag) headers["If-Match"] = etag;
  return await rtdbRequest(dbUrl, path, token, {
    method: "PUT",
    headers,
    body: JSON.stringify(val),
  });
}

async function rtdbPatch(dbUrl, path, val, token) {
  const response = await rtdbRequest(dbUrl, path, token, {
    method: "PATCH",
    body: JSON.stringify(val),
  });
  if (!response.ok) throw httpError(502, "RTDB yozish xatosi", { dbStatus: response.status });
  return response;
}

async function rtdbPost(dbUrl, path, val, token) {
  const response = await rtdbRequest(dbUrl, path, token, {
    method: "POST",
    body: JSON.stringify(val),
  });
  if (!response.ok) throw httpError(502, "RTDB yozish xatosi", { dbStatus: response.status });
  return response;
}

async function rtdbCreateIfNull(dbUrl, path, val, token, matches) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const current = await rtdbGetEtag(dbUrl, path, token);
    if (current.value != null) {
      if (matches && !matches(current.value)) throw httpError(409, "mavjud yozuv mos emas");
      return { created: false, value: current.value };
    }
    let response;
    try {
      response = await rtdbPut(dbUrl, path, val, token, current.etag);
    } catch (err) {
      const after = await rtdbGet(dbUrl, path, token);
      if (after != null && (!matches || matches(after))) return { created: false, value: after };
      throw err;
    }
    if (response.status === 412) continue;
    if (!response.ok) throw httpError(502, "RTDB shartli yaratish xatosi", { dbStatus: response.status });
    return { created: true, value: val };
  }
  throw httpError(409, "parallel o'zgarish, qayta urinib ko'ring");
}

async function rtdbEtagMutate(dbUrl, path, token, mutate, maxRetries) {
  const tries = maxRetries || 8;
  for (let attempt = 0; attempt < tries; attempt++) {
    const current = await rtdbGetEtag(dbUrl, path, token);
    const decision = await mutate(current.value);
    if (decision && decision.abort) return { committed: false, value: current.value, result: decision.result };
    const nextValue = decision && Object.prototype.hasOwnProperty.call(decision, "value")
      ? decision.value
      : decision;
    const response = await rtdbPut(dbUrl, path, nextValue, token, current.etag);
    if (response.status === 412) continue;
    if (!response.ok) throw httpError(502, "RTDB shartli yozish xatosi", { dbStatus: response.status });
    return { committed: true, value: nextValue, result: decision && decision.result };
  }
  throw httpError(409, "parallel o'zgarish, qayta urinib ko'ring");
}

// ===================== RSA private key import =====================
async function importPrivateKey(pem) {
  const NL = String.fromCharCode(10);
  const BSL_N = String.fromCharCode(92) + "n";
  let clean = pem.split(BSL_N).join(NL);
  clean = clean.split("-----BEGIN PRIVATE KEY-----").join("");
  clean = clean.split("-----END PRIVATE KEY-----").join("");
  clean = clean.replace(/\s+/g, "");
  const der = base64ToBytes(clean);
  return crypto.subtle.importKey(
    "pkcs8",
    der,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
}

function base64url(bytes) {
  let bin = "";
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}


// ===================== Secure JSON API helpers =====================
function getDbContext(env) {
  return {
    dbUrl: String(env.FIREBASE_DB_URL || DEFAULT_DB_URL).replace(/\/$/, ""),
    env,
  };
}

function cloneJson(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function cleanText(value, maxLength, required) {
  let text = value == null ? "" : String(value);
  text = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
  if (required && !text) throw httpError(400, "majburiy matn maydoni bo'sh");
  if (text.length > maxLength) throw httpError(400, "matn maydoni juda uzun");
  return text;
}

function safeInteger(value, name, min, max) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < min || number > max) {
    throw httpError(400, name + " noto'g'ri");
  }
  return number;
}

function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
  return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + stableStringify(value[key])).join(",") + "}";
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(value)));
  return toHex(digest);
}

function normalizeOrderIntent(body) {
  const attemptId = cleanText(body.attemptId, 128, true);
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(attemptId)) {
    throw httpError(400, "attemptId 8-128 ta harf, raqam, _ yoki - bo'lishi kerak");
  }
  if (!Array.isArray(body.items) || !body.items.length || body.items.length > 60) {
    throw httpError(400, "items 1-60 qator bo'lishi kerak");
  }

  const aggregated = new Map();
  for (const raw of body.items) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw httpError(400, "item noto'g'ri");
    const id = cleanText(raw.id, 80, true);
    if (/[.#$\[\]/]/.test(id)) throw httpError(400, "mahsulot id noto'g'ri");
    const size = cleanText(raw.size == null ? "" : raw.size, 40, false);
    const qty = safeInteger(raw.qty, "qty", 1, 100);
    const key = id + "\u0000" + size;
    const previous = aggregated.get(key);
    const totalQty = (previous ? previous.qty : 0) + qty;
    if (totalQty > 100) throw httpError(400, "bir mahsulot miqdori juda ko'p");
    aggregated.set(key, { id, size, qty: totalQty });
  }
  const items = Array.from(aggregated.values()).sort((a, b) =>
    (a.id + "\u0000" + a.size).localeCompare(b.id + "\u0000" + b.size)
  );

  const customerRaw = body.customer && typeof body.customer === "object" ? body.customer : {};
  const deliveryRaw = body.delivery && typeof body.delivery === "object" ? body.delivery : {};
  const paymentRaw = body.payment && typeof body.payment === "object" ? body.payment : {};
  const customer = {
    name: cleanText(customerRaw.name, 100, false),
    phone: cleanText(customerRaw.phone, 40, false),
    address: cleanText(customerRaw.address, 300, false),
    username: cleanText(customerRaw.username, 64, false).replace(/^@+/, ""),
  };
  if (customer.phone && !/^[+0-9()\-\s]{5,40}$/.test(customer.phone)) {
    throw httpError(400, "telefon formati noto'g'ri");
  }
  const delivery = {
    method: cleanText(deliveryRaw.method || body.deliveryMethod || "delivery", 40, true),
    address: cleanText(deliveryRaw.address || customer.address, 300, false),
    mapLink: cleanText(deliveryRaw.mapLink || body.deliveryMapLink, 500, false),
    note: cleanText(deliveryRaw.note, 500, false),
  };
  if (delivery.mapLink) {
    let parsed;
    try { parsed = new URL(delivery.mapLink); } catch (_) { throw httpError(400, "mapLink noto'g'ri"); }
    if (parsed.protocol !== "https:") throw httpError(400, "mapLink faqat https bo'lishi kerak");
  }
  const payment = {
    method: cleanText(paymentRaw.method || body.paymentMethod || "cash", 32, true),
    note: cleanText(paymentRaw.note, 200, false),
  };
  // payment.method — inson o'qiydigan yorliq bo'lishi mumkin (masalan
  //  "Karta orqali o'tkazma", "Payme/Click ilova", "Naqd pul (yetkazilganda)").
  //  U faqat SAQLANADI/KO'RSATILADI, RTDB yo'lida ISHLATILMAYDI. cleanText
  //  boshqaruv belgilarini olib tashlagan va uzunlikni cheklagan (<=32);
  //  qo'shimcha qat'iy regex buyurtmani BLOKLAB qo'yardi — shuning uchun
  //  faqat bo'sh emasligini talab qilamiz.
  if (!payment.method) throw httpError(400, "payment.method bo'sh");
  // delivery.method — mashina kodi (delivery/courier/bts). Yo'lda ishlatilmaydi.
  if (!/^[A-Za-z0-9_ .-]{1,40}$/.test(delivery.method)) throw httpError(400, "delivery.method noto'g'ri");

  const cashbackRequested = body.cashbackRequested == null
    ? 0
    : safeInteger(body.cashbackRequested, "cashbackRequested", 0, 1000000000);
  return { attemptId, items, cashbackRequested, customer, delivery, payment };
}

function loyaltyAvailable(account) {
  return Math.max(0,
    (Number(account.earned) || 0) +
    (Number(account.refunded) || 0) -
    (Number(account.spent) || 0) -
    (Number(account.reversed) || 0)
  );
}

// Legacy clients stored a remaining balance before cashbackSpent existed.
// Preserve that balance when reconstructing the ledger; an explicit spent
// value (including zero) always takes precedence over the cached balance.
function legacyLoyaltyTotals(phase2) {
  const data = phase2 && typeof phase2 === "object" ? phase2 : {};
  const earned = Math.max(0, Number(data.cashbackTotal) || 0);
  const refunded = Math.max(0, Number(data.cashbackRefunded) || 0);
  let spent = Math.max(0, Number(data.cashbackSpent) || 0);
  if (data.cashbackSpent == null &&
      typeof data.cashbackTotal === "number" && Number.isFinite(data.cashbackTotal) &&
      typeof data.cashback === "number" && Number.isFinite(data.cashback) && data.cashback >= 0) {
    spent = Math.max(0, earned + refunded - data.cashback);
  }
  return { earned, spent, refunded, reversed: 0 };
}

// Yangi cashback hisobi — eski `users/{uid}/phase2` qiymatlaridan (bootstrap).
// phase2 FAQAT hisob hali yo'q bo'lganda o'qiladi: ilgari HAR chaqiruvda
// o'qilardi (har amalga +1 ketma-ket so'rov va +1 subrequest).
async function newLoyaltyAccount(ctx, token, uid) {
  const phase2 = await rtdbGet(ctx.dbUrl, "users/" + uid + "/phase2", token);
  return {
    version: 0,
    ...legacyLoyaltyTotals(phase2),
    ops: {},
    bootstrappedAt: Date.now(),
  };
}

async function ensureLoyaltyAccount(ctx, token, uid) {
  uid = requireSafeUid(uid, 400);
  const path = "loyalty_accounts/" + uid;
  let fresh = null;
  const result = await rtdbEtagMutate(ctx.dbUrl, path, token, async (current) => {
    if (current && typeof current === "object") return { abort: true, result: current };
    if (!fresh) fresh = await newLoyaltyAccount(ctx, token, uid);
    const value = cloneJson(fresh);
    return { value, result: value };
  });
  return result.result || result.value;
}

function loyaltyProjection(account) {
  const earned = Math.max(0, Math.round(Number(account.earned) || 0));
  const refunded = Math.max(0, Math.round(Number(account.refunded) || 0));
  const reversed = Math.max(0, Math.round(Number(account.reversed) || 0));
  // ⚠️ Proyeksiya mijoz (index.html Phase2) balans formulasiga AYNAN mos:
  //    balans = cashbackTotal + cashbackRefunded - cashbackSpent.
  //    Shuning uchun cashbackTotal = "umr bo'yi yig'ilgan" (earned) minus
  //    reversed; refunded ALOHIDA cashbackRefunded'da beriladi (ikki marta
  //    hisoblanmasligi uchun cashbackTotal'ga QO'SHILMAYDI).
  return {
    version: Math.max(0, Math.round(Number(account.version) || 0)),
    cashbackTotal: Math.max(0, earned - reversed),
    cashbackSpent: Math.max(0, Math.round(Number(account.spent) || 0)),
    cashbackRefunded: refunded,
    balanceFormula: "cashbackTotal+cashbackRefunded-cashbackSpent",
  };
}

async function writeLoyaltyProjection(ctx, token, uid, account) {
  const projection = loyaltyProjection(account);
  const result = await rtdbEtagMutate(ctx.dbUrl, "users/" + requireSafeUid(uid, 400) + "/phase2", token, (current) => {
    const phase2 = current && typeof current === "object" ? cloneJson(current) : {};
    const existing = phase2.loyaltyProjection && typeof phase2.loyaltyProjection === "object"
      ? phase2.loyaltyProjection
      : null;
    if (existing && Number(existing.version) > projection.version) {
      return { abort: true, result: existing };
    }
    phase2.loyaltyProjection = projection;
    phase2.cashbackTotal = projection.cashbackTotal;
    phase2.cashbackSpent = projection.cashbackSpent;
    phase2.cashbackRefunded = projection.cashbackRefunded;
    return { value: phase2, result: projection };
  });
  return result.result || projection;
}

async function mutateLoyalty(ctx, token, uid, operationKey, apply) {
  uid = requireSafeUid(uid, 400);
  // Hisob yaratish (bootstrap) va amal — BITTA ETag yozuvida: ilgari avval
  // ensureLoyaltyAccount (o'qish+yozish), keyin alohida amal edi (2-3 ta
  // ortiqcha ketma-ket so'rov). Hisob yo'q bo'lsa xuddi o'sha bootstrap
  // qiymatlari bilan yaratiladi; parallel yaratilsa ETag (412) qayta o'qitadi.
  let fresh = null;
  const result = await rtdbEtagMutate(ctx.dbUrl, "loyalty_accounts/" + uid, token, async (current) => {
    let account = current && typeof current === "object" ? cloneJson(current) : null;
    if (!account) {
      if (!fresh) fresh = await newLoyaltyAccount(ctx, token, uid);
      account = cloneJson(fresh);
    }
    // These operation claims intentionally remain on the account: balance mutation and
    // idempotency must share one ETag write. Removing a claim before an equally atomic,
    // durable replacement exists could double-credit an old retry.
    account.ops = account.ops && typeof account.ops === "object" ? account.ops : {};
    if (account.ops[operationKey]) {
      return { abort: true, result: { account, operation: account.ops[operationKey], duplicate: true } };
    }
    const operation = apply(account);
    account.version = Math.max(0, Number(account.version) || 0) + 1;
    account.ops[operationKey] = { ...operation, version: account.version, at: Date.now() };
    account.updatedAt = Date.now();
    return { value: account, result: { account, operation: account.ops[operationKey], duplicate: false } };
  });
  return result.result;
}

async function buildOrderQuote(ctx, token, uid, intent, payloadHash) {
  const [productsRaw, ordersRaw, profileRaw] = await Promise.all([
    rtdbGet(ctx.dbUrl, "products", token),
    rtdbGet(ctx.dbUrl, "users/" + uid + "/orders", token),
    rtdbGet(ctx.dbUrl, "users/" + uid + "/profile", token),
  ]);
  // `profile/vip/manual` — `profile` ning ichida: alohida so'rov (subrequest) shart emas.
  const manualVip = profileRaw && typeof profileRaw === "object" && profileRaw.vip && typeof profileRaw.vip === "object"
    ? profileRaw.vip.manual
    : null;
  const products = toEntries(productsRaw);
  if (!products.length) throw httpError(503, "mahsulotlar mavjud emas");
  // Index once; never silently select the first of duplicate product IDs.
  const productIndex = new Map();
  const requestedIds = new Set(intent.items.map(item => item.id));
  for (const entry of products) {
    const id = String(entry.val.id);
    if (requestedIds.has(id)) productIndex.set(id, productIndex.has(id) ? null : entry);
  }
  const sizesByKey = new Map();
  const quotedItems = [];
  let total = 0;

  for (let index = 0; index < intent.items.length; index++) {
    const requested = intent.items[index];
    const hit = productIndex.get(requested.id);
    if (hit === null) throw httpError(409, "mahsulot ID takrorlangan", { productId: requested.id });
    if (!hit || hit.val.is_draft === true) {
      throw httpError(409, "mahsulot mavjud emas", {
        shortages: [{ id: requested.id, name: requested.id, size: requested.size || undefined, available: 0, requested: requested.qty }],
      });
    }
    const product = hit.val;
    const price = Number(product.price);
    if (!Number.isSafeInteger(price) || price < 0 || price > 1000000000) {
      throw httpError(409, "mahsulot narxi noto'g'ri", { productId: requested.id });
    }
    if (!sizesByKey.has(hit.key)) {
      const entries = toEntries(product.sizes);
      const bySize = new Map();
      for (const entry of entries) {
        const label = String(entry.val.size);
        bySize.set(label, bySize.has(label) ? null : entry);
      }
      sizesByKey.set(hit.key, { count: entries.length, bySize });
    }
    const sizeIndex = sizesByKey.get(hit.key);
    const isSized = product.product_type === "razmerli" || sizeIndex.count > 0;
    let size = "Universal";
    let sizeKey = null;
    let carModel = "";
    let available = Number(product.stock) || 0;
    if (isSized) {
      if (!requested.size || requested.size === "Universal") {
        throw httpError(400, "razmer tanlanmagan", { productId: requested.id });
      }
      const sizeHit = sizeIndex.bySize.get(requested.size);
      if (sizeHit === null) throw httpError(409, "mahsulot razmeri takrorlangan", { productId: requested.id, size: requested.size });
      if (!sizeHit) throw httpError(400, "razmer topilmadi", { productId: requested.id, size: requested.size });
      size = requested.size;
      sizeKey = sizeHit.key;
      available = Math.max(0, Number(sizeHit.val.stock) || 0);
    } else if (requested.size && requested.size !== "Universal") {
      // ⚠️ ILGARI: bu yerda 400 "bu mahsulotda razmer yo'q" qaytarilardi va
      //    BUTUN buyurtma rad etilardi. Lekin Mini App razmersiz tovar uchun
      //    "Qaysi mashina uchun?" tanlovini aynan shu maydonda yuboradi
      //    (`id||Gazel Biznes`). Natijada mashina tanlovi bor har qanday oddiy
      //    tovarni sotib olib bo'lmasdi — mijoz faqat "Xatolik!" ko'rardi.
      //    Endi bu MASHINA MODELI sifatida saqlanadi (adminga ko'rinadi), stok
      //    esa tovarning umumiy qoldig'idan olinadi.
      carModel = cleanText(requested.size, 40, false);
    }
    const lineTotal = price * requested.qty;
    if (!Number.isSafeInteger(lineTotal) || !Number.isSafeInteger(total + lineTotal)) {
      throw httpError(400, "buyurtma summasi juda katta");
    }
    total += lineTotal;
    quotedItems.push({
      lineKey: "i" + index,
      id: requested.id,
      name: cleanText(product.name || requested.id, 160, true),
      size,
      carModel: carModel || undefined,
      qty: requested.qty,
      unitPrice: price,
      lineTotal,
      productKey: hit.key,
      sizeKey,
      available,
    });
  }

  const deliveredSpend = toEntries(ordersRaw).reduce((sum, entry) =>
    entry.val && entry.val.status === "yetkazildi"
      ? sum + Math.max(0, Number(entry.val.total) || 0) : sum, 0);
  const cbRate = deliveredSpend >= 3000000 || manualVip === "vip" ? 0.01 : 0.008;
  const now = Date.now();
  const profile = profileRaw && typeof profileRaw === "object" ? profileRaw : {};
  const customer = {
    name: intent.customer.name || cleanText(profile.name || profile.firstName, 100, false),
    phone: intent.customer.phone || cleanText(profile.phone, 40, false),
    address: intent.customer.address || cleanText(profile.address, 300, false),
    username: intent.customer.username || cleanText(profile.username, 64, false).replace(/^@+/, ""),
  };
  // Ism SHART. Telefon esa ixtiyoriy: eski oqimda ham telefonsiz buyurtma
  // o'tardi ("Raqam yozilmagan"). Telefonni majburiy qilish checkoutni butunlay
  // bloklab qo'yardi — shuning uchun faqat ismni talab qilamiz.
  if (!customer.name) throw httpError(400, "customer.name kerak");
  const orderId = String(now) + "-" + payloadHash.slice(0, 12);
  return {
    payloadHash,
    orderId,
    orderKey: uid + "_" + orderId,
    code: "A1-" + payloadHash.slice(0, 8).toUpperCase(),
    createdAt: now,
    items: quotedItems,
    total,
    cbRate,
    deliveredSpend,
    customer,
    delivery: intent.delivery,
    payment: intent.payment,
    cashbackRequested: intent.cashbackRequested,
  };
}

async function renewAttemptLease(ctx, token, attemptPath, owner, ownerGeneration) {
  const result = await rtdbEtagMutate(ctx.dbUrl, attemptPath, token, (current) => {
    if (!current || current.state !== "processing" || current.owner !== owner ||
        Number(current.ownerGeneration) !== Number(ownerGeneration)) {
      throw httpError(409, "attempt lease egasi o'zgargan", { retryable: true });
    }
    const next = { ...current, leaseUntil: Date.now() + ATTEMPT_LEASE_MS, updatedAt: Date.now() };
    return { value: next, result: next };
  });
  return result.result || result.value;
}

// Lease qachon berilgani (yoki oxirgi marta yangilangani). `leaseUntil` dan
// hisoblanadi — u PUT'dan OLDIN olingan vaqt, ya'ni ehtiyotkor baho.
function leaseClock(leaseUntil, leaseMs) {
  const at = Number(leaseUntil) - leaseMs;
  return { at: Number.isFinite(at) && at > 0 ? Math.min(at, Date.now()) : 0 };
}

function leaseDue(clock) {
  return !clock || Date.now() - clock.at >= LEASE_RENEW_AFTER_MS;
}

async function renewAttemptLeaseIfDue(ctx, token, attemptPath, owner, ownerGeneration, clock) {
  if (!leaseDue(clock)) return;
  const next = await renewAttemptLease(ctx, token, attemptPath, owner, ownerGeneration);
  if (clock) clock.at = leaseClock(next && next.leaseUntil, ATTEMPT_LEASE_MS).at || Date.now();
}

async function reservationMarkerKey(quote) {
  return "r_" + (await sha256Hex("reservation|" + quote.orderKey + "|" + quote.payloadHash)).slice(0, 40);
}

async function reserveQuoteItems(ctx, token, uid, attemptId, quote, attemptPath, owner, ownerGeneration, clock) {
  const markerKey = await reservationMarkerKey(quote);
  const reserved = [];
  for (const item of quote.items) {
    await renewAttemptLeaseIfDue(ctx, token, attemptPath, owner, ownerGeneration, clock);
    const result = await rtdbEtagMutate(ctx.dbUrl, "products/" + item.productKey, token, async (current) => {
      // The ETag GET or a conflict retry may have outlasted our lease.
      // Recheck on each mutation decision, not just before the first GET.
      await renewAttemptLeaseIfDue(ctx, token, attemptPath, owner, ownerGeneration, clock);
      if (!current || String(current.id) !== item.id) {
        return { abort: true, result: { shortage: { id: item.id, name: item.name, size: item.size, available: 0, requested: item.qty } } };
      }
      const product = cloneJson(current);
      product._orderReservations = product._orderReservations && typeof product._orderReservations === "object"
        ? product._orderReservations
        : {};
      const bucket = product._orderReservations[markerKey] && typeof product._orderReservations[markerKey] === "object"
        ? product._orderReservations[markerKey]
        : { items: {} };
      bucket.items = bucket.items && typeof bucket.items === "object" ? bucket.items : {};
      const existing = bucket.items[item.lineKey];
      if (existing && existing.state === "reserved") {
        if (existing.qty !== item.qty) throw httpError(409, "rezervatsiya miqdori mos emas", { retryable: true, productId: item.id });
        return { abort: true, result: { reserved: true, duplicate: true } };
      }
      if (existing && existing.state === "released") {
        return { abort: true, result: { shortage: { id: item.id, name: item.name, size: item.size, available: 0, requested: item.qty } } };
      }

      // A quote can become stale if an admin hides the product before reservation.
      // Existing reservations above remain idempotent during recovery.
      if (product.is_draft === true) {
        return { abort: true, result: { shortage: { id: item.id, name: item.name, size: item.size, available: 0, requested: item.qty } } };
      }

      let available;
      // RTDB deletes null children. A persisted universal quote therefore has
      // an omitted sizeKey; both null and undefined denote universal stock.
      if (item.sizeKey != null) {
        if (!product.sizes || !product.sizes[item.sizeKey] || String(product.sizes[item.sizeKey].size) !== item.size) {
          return { abort: true, result: { shortage: { id: item.id, name: item.name, size: item.size, available: 0, requested: item.qty } } };
        }
        available = Math.max(0, Number(product.sizes[item.sizeKey].stock) || 0);
        if (available < item.qty) return { abort: true, result: { shortage: { id: item.id, name: item.name, size: item.size, available, requested: item.qty } } };
        product.sizes[item.sizeKey].stock = available - item.qty;
        if (product.stock != null) product.stock = Math.max(0, (Number(product.stock) || 0) - item.qty);
      } else {
        if (product.product_type === "razmerli" || (product.sizes && Object.values(product.sizes).some(Boolean))) {
          return { abort: true, result: { shortage: { id: item.id, name: item.name, size: item.size, available: 0, requested: item.qty } } };
        }
        available = Math.max(0, Number(product.stock) || 0);
        if (available < item.qty) return { abort: true, result: { shortage: { id: item.id, name: item.name, available, requested: item.qty } } };
        product.stock = available - item.qty;
      }
      bucket.items[item.lineKey] = { state: "reserved", qty: item.qty };
      product._orderReservations[markerKey] = bucket;
      return { value: product, result: { reserved: true } };
    });
    if (result.result && result.result.shortage) {
      await releaseQuoteItems(ctx, token, uid, attemptId, quote, attemptPath, owner, ownerGeneration, clock);
      return { ok: false, shortages: [result.result.shortage] };
    }
    if (!result.result || result.result.reserved !== true) {
      throw httpError(503, "rezervatsiya tasdiqlanmadi", { retryable: true });
    }
    reserved.push(item.lineKey);
  }
  return { ok: true, markerKey, reserved };
}

async function releaseQuoteItems(ctx, token, uid, attemptId, quote, attemptPath, owner, ownerGeneration, clock) {
  const markerKey = await reservationMarkerKey(quote);
  for (const item of quote.items) {
    if (attemptPath) await renewAttemptLeaseIfDue(ctx, token, attemptPath, owner, ownerGeneration, clock);
    await rtdbEtagMutate(ctx.dbUrl, "products/" + item.productKey, token, async (current) => {
      if (attemptPath) await renewAttemptLeaseIfDue(ctx, token, attemptPath, owner, ownerGeneration, clock);
      if (!current || !current._orderReservations || !current._orderReservations[markerKey]) {
        return { abort: true, result: { released: false } };
      }
      const product = cloneJson(current);
      const bucket = product._orderReservations[markerKey];
      const marker = bucket.items && bucket.items[item.lineKey];
      if (!marker || marker.state !== "reserved") return { abort: true, result: { released: false } };
      // Never restore a reservation into a different product or variant.
      // Keep the marker on conflict so recovery can retry after catalog repair.
      if (String(product.id) !== String(item.id) ||
          !Number.isSafeInteger(marker.qty) || marker.qty <= 0 || marker.qty !== item.qty) {
        throw httpError(409, "rezervatsiya mahsuloti yoki miqdori o'zgargan", { retryable: true, productId: item.id });
      }
      if (item.sizeKey != null) {
        if (!product.sizes || !product.sizes[item.sizeKey] ||
            String(product.sizes[item.sizeKey].size) !== item.size) {
          throw httpError(409, "rezervatsiya razmeri o'zgargan", { retryable: true, productId: item.id, size: item.size });
        }
        product.sizes[item.sizeKey].stock = Math.max(0, Number(product.sizes[item.sizeKey].stock) || 0) + item.qty;
        if (product.stock != null) product.stock = Math.max(0, Number(product.stock) || 0) + item.qty;
      } else {
        if (product.product_type === "razmerli" || toEntries(product.sizes).length) {
          throw httpError(409, "rezervatsiya razmer turi o'zgargan", { retryable: true, productId: item.id });
        }
        product.stock = Math.max(0, Number(product.stock) || 0) + item.qty;
      }
      marker.state = "released";
      return { value: product, result: { released: true } };
    });
  }
  // Keep released markers until rejection is durable.
}

async function cleanReservationMarkers(ctx, token, quote) {
  const markerKey = await reservationMarkerKey(quote);
  const productKeys = new Set();
  for (const item of quote.items) {
    if (item && item.productKey != null && item.productKey !== "") productKeys.add(String(item.productKey));
  }
  for (const productKey of productKeys) {
    await rtdbEtagMutate(ctx.dbUrl, "products/" + productKey, token, (current) => {
      if (!current || !current._orderReservations || !current._orderReservations[markerKey]) {
        return { abort: true, result: { cleaned: true } };
      }
      const product = cloneJson(current);
      delete product._orderReservations[markerKey];
      if (!Object.keys(product._orderReservations).length) delete product._orderReservations;
      return { value: product, result: { cleaned: true } };
    });
  }
}

function canonicalMatchesAttempt(order, uid, quote, payloadHash) {
  return !!order && String(order.uid) === uid && String(order.id) === String(quote.orderId) && order.payloadHash === payloadHash;
}

async function buildCanonicalOrder(identity, intent, quote, payloadHash, cashbackUsed) {
  const orderItems = {};
  for (const item of quote.items) {
    // Bir tovar ikki xil mashina uchun olinsa qatorlar ustma-ust tushmasin.
    const encodedKey = "l_" + (await sha256Hex(item.id + "\u0000" + item.size +
      (item.carModel ? "\u0000" + item.carModel : ""))).slice(0, 40);
    orderItems[encodedKey] = (orderItems[encodedKey] || 0) + item.qty;
  }
  return {
    id: quote.orderId,
    code: quote.code,
    uid: identity.uid,
    status: "kutilmoqda",
    createdAt: quote.createdAt,
    date: new Date(quote.createdAt).toLocaleDateString("uz-UZ"),
    time: new Date(quote.createdAt).toLocaleTimeString("uz-UZ"),
    items: orderItems,
    itemDetails: quote.items,
    total: quote.total,
    cashbackUsed,
    payable: quote.total - cashbackUsed,
    cbRate: quote.cbRate,
    customerName: quote.customer.name,
    customerPhone: quote.customer.phone,
    customerAddress: quote.delivery.address || quote.customer.address,
    customerUsername: quote.customer.username,
    customer: quote.customer,
    delivery: quote.delivery,
    payment: quote.payment,
    deliveryMethod: quote.delivery.method,
    deliveryMapLink: quote.delivery.mapLink,
    attemptId: intent.attemptId,
    payloadHash,
  };
}

async function claimOrderAttempt(ctx, token, attemptPath, uid, attemptId, payloadHash, quote, owner) {
  const claim = await rtdbEtagMutate(ctx.dbUrl, attemptPath, token, (current) => {
    // ETag conflicts and slow reads can delay this callback. Grant the lease
    // from the actual mutation attempt, not the start of the HTTP request.
    const now = Date.now();
    if (current) {
      if (current.payloadHash !== payloadHash) throw httpError(409, "attemptId boshqa payload bilan ishlatilgan");
      if (current.state === "committed" || current.state === "rejected") {
        return { abort: true, result: current };
      }
      if (current.state !== "processing") throw httpError(409, "attempt holati noto'g'ri");
      if (Number(current.leaseUntil) > now) {
        return { abort: true, result: { ...current, busy: true } };
      }
      const value = {
        ...current,
        owner,
        ownerGeneration: Math.max(0, Number(current.ownerGeneration) || 0) + 1,
        leaseUntil: now + ATTEMPT_LEASE_MS,
        updatedAt: now,
      };
      return { value, result: value };
    }
    const value = {
      state: "processing",
      uid,
      attemptId,
      payloadHash,
      quote,
      owner,
      ownerGeneration: 1,
      leaseUntil: now + ATTEMPT_LEASE_MS,
      createdAt: now,
    };
    return { value, result: value };
  });
  return claim.result || claim.value;
}

async function finalizeOrderAttempt(ctx, token, attemptPath, uid, attemptId, payloadHash, canonicalOrder) {
  const resultBody = { ok: true, committed: true, attemptId, order: canonicalOrder };
  const finalized = await rtdbEtagMutate(ctx.dbUrl, attemptPath, token, (current) => {
    if (!current || current.payloadHash !== payloadHash) throw httpError(409, "attempt yakuni mos emas");
    if (current.state === "committed") return { abort: true, result: current };
    if (current.state === "rejected") throw httpError(409, "rad etilgan attempt yakunlanmaydi");
    const value = {
      state: "committed",
      uid,
      attemptId,
      payloadHash,
      orderKey: uid + "_" + canonicalOrder.id,
      result: resultBody,
      committedAt: Date.now(),
    };
    return { value, result: value };
  });
  // A concurrent reconciler may already have persisted a response. Replay
  // that exact response instead of returning our potentially stale snapshot.
  return finalized.result.result;
}

async function reconcileUserOrderProjection(ctx, token, identity, quote, payloadHash, canonicalOrder) {
  await rtdbEtagMutate(ctx.dbUrl, "users/" + identity.uid + "/orders/" + quote.orderId, token, (current) => {
    if (current == null) return { value: canonicalOrder, result: canonicalOrder };
    if (!current || current.payloadHash !== payloadHash || String(current.uid) !== identity.uid ||
        String(current.id) !== String(quote.orderId) || Number(current.total) !== Number(canonicalOrder.total) ||
        Number(current.cashbackUsed) !== Number(canonicalOrder.cashbackUsed) ||
        Number(current.payable) !== Number(canonicalOrder.payable)) {
      throw httpError(409, "user buyurtma proyeksiyasi mos emas");
    }
    // A delayed commit reconciliation must not overwrite a newer admin status.
    if (Number(current.statusUpdatedAt || 0) > Number(canonicalOrder.statusUpdatedAt || 0)) {
      return { abort: true, result: current };
    }
    if (String(current.status) === String(canonicalOrder.status) &&
        Number(current.statusUpdatedAt || 0) === Number(canonicalOrder.statusUpdatedAt || 0)) {
      return { abort: true, result: current };
    }
    const next = cloneJson(current);
    next.status = canonicalOrder.status;
    if (canonicalOrder.statusUpdatedAt != null) next.statusUpdatedAt = canonicalOrder.statusUpdatedAt;
    return { value: next, result: next };
  });
}

function orderStateMatchesCommit(value, canonicalStatus) {
  if (!value || !Number.isFinite(Number(value.version))) return false;
  const stateRank = ORDER_STATUSES.indexOf(String(value.current));
  const snapshotRank = ORDER_STATUSES.indexOf(String(canonicalStatus));
  if (stateRank < 0 || snapshotRank < 0) return false;
  // A concurrent admin can advance the state after our canonical read.
  // Accept a valid newer state without rewriting it.
  if (stateRank >= snapshotRank) return true;
  return !!value.pending && value.pending.target === canonicalStatus &&
    value.pending.from === value.current &&
    (ORDER_TRANSITIONS[value.current] || []).includes(canonicalStatus) &&
    Number.isFinite(Number(value.pending.transitionVersion));
}

async function reconcileCommittedOrder(ctx, token, identity, intent, payloadHash, quote, canonicalOrder, attemptPath) {
  if (!canonicalMatchesAttempt(canonicalOrder, identity.uid, quote, payloadHash)) {
    throw httpError(409, "canonical buyurtma boshqa payloadga tegishli");
  }
  const orderKey = quote.orderKey;
  // ⚡ Quyidagi yozuvlar bir-biriga bog'liq emas (har biri O'Z yo'lida ETag
  //    bilan) — PARALLEL. Ilgari ketma-ket edi: har biri javobni ~0.3 s
  //    kechiktirardi. Hammasi tugagach `finalizeOrderAttempt` (oxirgi qadam):
  //    biror yozuv yiqilsa attempt yakunlanmaydi va ayni so'rov qayta uradi.
  await Promise.all([
    reconcileUserOrderProjection(ctx, token, identity, quote, payloadHash, canonicalOrder),
    rtdbCreateIfNull(
      ctx.dbUrl,
      "order_state/" + orderKey,
      { current: String(canonicalOrder.status || "kutilmoqda"), pending: null, version: 0, updatedAt: Date.now() },
      token,
      (value) => orderStateMatchesCommit(value, canonicalOrder.status || "kutilmoqda")
    ),
    rtdbCreateIfNull(
      ctx.dbUrl,
      "notification_outbox/" + orderKey,
      {
        type: "order_created", uid: identity.uid, orderKey, orderId: quote.orderId,
        createdAt: Date.now(), delivered: false,
        // Bot watchdog FAQAT `retryAt` bor hodisalarni ko'radi (indekslangan).
        // Worker darhol yuboradi; ulgurmasa 90 s dan keyin bot qayta uradi.
        retryAt: Date.now() + ORDER_RETRY_FIRST_MS,
      },
      token,
      (value) => !!value && value.type === "order_created" && value.uid === identity.uid &&
        value.orderKey === orderKey && String(value.orderId) === String(quote.orderId)
    ),
    // A requested spend can be zero when another order exhausted the balance.
    // The ledger was still touched; repair any stale projection in that case.
    // Requests which never asked for cashback still avoid these subrequests.
    (Number(quote.cashbackRequested) > 0 || Number(canonicalOrder.cashbackUsed) > 0)
      ? ensureLoyaltyAccount(ctx, token, identity.uid)
        .then((account) => writeLoyaltyProjection(ctx, token, identity.uid, account))
      : null,
    // Band qilish belgilari (`_orderReservations`) endi xabar bilan birga FONDA
    // tozalanadi (deliverOrderOutbox) — buyurtma javobini kechiktirmaydi va
    // byudjetni yemaydi. Bot sozlanmagan bo'lsa fon yo'q — shu yerda.
    ctx.env && ctx.env.BOT_TOKEN ? null : cleanReservationMarkers(ctx, token, quote),
  ]);
  return await finalizeOrderAttempt(
    ctx, token, attemptPath, identity.uid, intent.attemptId, payloadHash, canonicalOrder
  );
}

async function handleOrderCommit(request, env, execCtx) {
  let claimed = false;
  try {
    const body = await readJsonBody(request);
    // notifyMode:"split" — yangi ilova: xabarlarni shu javobdan keyin O'ZI
    // /order-deliver orqali alohida so'rovda turtadi (to'liq subrequest
    // byudjeti bilan). Maydon yo'q — eski ilova: xabar shu so'rovda ketadi.
    const notifyMode = body.notifyMode === "split" ? "split" : "inline";
    const identity = await authenticateBody(body, env);
    const intent = normalizeOrderIntent(body);
    const payloadHash = await sha256Hex(stableStringify(intent));
    const ctx = getDbContext(env);
    const token = await getAccessToken(env);
    const attemptPath = "order_attempts/" + identity.uid + "/" + intent.attemptId;

    let existing = await rtdbGet(ctx.dbUrl, attemptPath, token);
    if (existing) {
      if (existing.payloadHash !== payloadHash) throw httpError(409, "attemptId boshqa payload bilan ishlatilgan");
      if (existing.state === "committed" && existing.result) {
        return await committedOrderResponse(execCtx, env, existing.orderKey, existing.result, 200, notifyMode);
      }
      if (existing.state === "rejected") throw httpError(409, existing.error || "buyurtma rad etilgan", { shortages: existing.shortages || [] });
      if (existing.quote) {
        const canonical = await rtdbGet(ctx.dbUrl, "orders/" + existing.quote.orderKey, token);
        if (canonical) {
          const reconciled = await reconcileCommittedOrder(
            ctx, token, identity, intent, payloadHash, existing.quote, canonical, attemptPath
          );
          return await committedOrderResponse(execCtx, env, existing.quote.orderKey, reconciled, 200, notifyMode);
        }
      }
    }

    let quote = existing && existing.quote;
    if (!quote) quote = await buildOrderQuote(ctx, token, identity.uid, intent, payloadHash);
    const owner = randomOwnerToken();
    existing = await claimOrderAttempt(
      ctx, token, attemptPath, identity.uid, intent.attemptId, payloadHash, quote, owner
    );
    if (existing.state === "committed" && existing.result) {
      return await committedOrderResponse(execCtx, env, existing.orderKey, existing.result, 200, notifyMode);
    }
    if (existing.state === "rejected") throw httpError(409, existing.error || "buyurtma rad etilgan", { shortages: existing.shortages || [] });
    if (existing.busy || existing.owner !== owner) {
      throw httpError(503, "attempt bajarilmoqda; ayni attemptId bilan qayta urinib ko'ring", { retryable: true });
    }
    claimed = true;
    quote = existing.quote;
    const attemptClock = leaseClock(existing.leaseUntil, ATTEMPT_LEASE_MS);

    const canonicalBeforeReserve = await rtdbGet(ctx.dbUrl, "orders/" + quote.orderKey, token);
    if (canonicalBeforeReserve) {
      const reconciled = await reconcileCommittedOrder(
        ctx, token, identity, intent, payloadHash, quote, canonicalBeforeReserve, attemptPath
      );
      return await committedOrderResponse(execCtx, env, quote.orderKey, reconciled, 200, notifyMode);
    }

    const stock = await reserveQuoteItems(
      ctx, token, identity.uid, intent.attemptId, quote, attemptPath, owner, existing.ownerGeneration, attemptClock
    );
    if (!stock.ok) {
      const rejection = await rtdbEtagMutate(ctx.dbUrl, attemptPath, token, (current) => {
        if (current && current.payloadHash === payloadHash && current.state === "processing" &&
            current.owner === owner && Number(current.ownerGeneration) === Number(existing.ownerGeneration)) {
          const next = {
            state: "rejected", uid: identity.uid, attemptId: intent.attemptId, payloadHash,
            error: "stock", shortages: stock.shortages, rejectedAt: Date.now(),
          };
          return { value: next, result: next };
        }
        return { abort: true, result: current };
      });
      if (!rejection.result || rejection.result.state !== "rejected" || rejection.result.payloadHash !== payloadHash) {
        throw httpError(503, "attempt rad etilishi tasdiqlanmadi", { retryable: true });
      }
      try { await cleanReservationMarkers(ctx, token, quote); }
      catch (error) { console.warn("Rejected reservation cleanup failed", quote.orderKey, String(error && error.message || error)); }
      throw httpError(409, "stock", { shortages: stock.shortages });
    }

    // Cashback so'ralmagan bo'lsa (ko'p buyurtmalar) hisobga tegmaymiz: nol
    // summali "spend" amali hech narsani o'zgartirmas, lekin 4-5 subrequest
    // yerdi. So'ralgan summa attempt payload'ining qismi (payloadHash) —
    // ya'ni bu qaror ayni attempt uchun har doim bir xil.
    let cashbackUsed = 0;
    if (Number(quote.cashbackRequested) > 0) {
      await renewAttemptLeaseIfDue(ctx, token, attemptPath, owner, existing.ownerGeneration, attemptClock);
      const spendKey = "spend_" + (await sha256Hex(quote.orderKey)).slice(0, 40);
      const spend = await mutateLoyalty(ctx, token, identity.uid, spendKey, (account) => {
        const amount = Math.min(quote.cashbackRequested, quote.total, loyaltyAvailable(account));
        account.spent = Math.max(0, Number(account.spent) || 0) + amount;
        return { type: "spend", amount, orderKey: quote.orderKey };
      });
      cashbackUsed = Math.max(0, Number(spend.operation.amount) || 0);
    }
    await renewAttemptLeaseIfDue(ctx, token, attemptPath, owner, existing.ownerGeneration, attemptClock);
    const proposedOrder = await buildCanonicalOrder(identity, intent, quote, payloadHash, cashbackUsed);
    const canonicalCommit = await rtdbCreateIfNull(
      ctx.dbUrl,
      "orders/" + quote.orderKey,
      proposedOrder,
      token,
      (value) => canonicalMatchesAttempt(value, identity.uid, quote, payloadHash)
    );
    const canonicalOrder = canonicalCommit.value;
    const resultBody = await reconcileCommittedOrder(
      ctx, token, identity, intent, payloadHash, quote, canonicalOrder, attemptPath
    );
    const heavy = quote.items.length > INLINE_NOTIFY_MAX_ITEMS;
    return await committedOrderResponse(
      execCtx, env, quote.orderKey, resultBody, canonicalCommit.created ? 201 : 200,
      notifyMode === "inline" && heavy ? "defer" : notifyMode
    );
  } catch (err) {
    const definitiveStockRejection = claimed && err && err.status === 409 &&
      err.extra && Array.isArray(err.extra.shortages);
    if (claimed && !definitiveStockRejection) {
      return errorResponse(httpError(503, "buyurtma qisman bajarildi; ayni attemptId bilan qayta urinib ko'ring", { retryable: true }));
    }
    return errorResponse(err);
  }
}


async function claimOrderStatus(ctx, token, orderKey, currentStatus, targetStatus, owner) {
  const path = "order_state/" + orderKey;
  const result = await rtdbEtagMutate(ctx.dbUrl, path, token, (raw) => {
    const now = Date.now();
    const state = raw && typeof raw === "object"
      ? cloneJson(raw)
      : { current: currentStatus, pending: null, version: 0 };
    if (state.pending) {
      if (Number(state.pending.leaseUntil) > now) {
        throw httpError(409, "status o'zgarishi bajarilmoqda", { retryable: true });
      }
      if (state.pending.target !== targetStatus) {
        throw httpError(409, "avvalgi status o'zgarishini shu target bilan davom ettiring", {
          pendingStatus: state.pending.target,
        });
      }
      state.pending.owner = owner;
      state.pending.ownerGeneration = Math.max(0, Number(state.pending.ownerGeneration) || 0) + 1;
      state.pending.leaseUntil = now + STATUS_LEASE_MS;
      state.updatedAt = now;
      return { value: state, result: { state, claimed: true, takeover: true } };
    }
    if (state.current === targetStatus) {
      if (currentStatus !== targetStatus) {
        throw httpError(409, "order_state va canonical status mos emas", { canonicalStatus: currentStatus });
      }
      return { abort: true, result: { state, already: true } };
    }
    if (currentStatus === targetStatus) {
      state.current = targetStatus;
      state.pending = null;
      state.updatedAt = now;
      return { value: state, result: { state, already: true, reconciled: true } };
    }
    if (state.current !== currentStatus) {
      throw httpError(409, "canonical status va transition holati mos emas");
    }
    const allowed = ORDER_TRANSITIONS[state.current] || [];
    if (!allowed.includes(targetStatus)) {
      throw httpError(409, "status o'tishi mumkin emas", { from: state.current, to: targetStatus });
    }
    const transitionVersion = (Number(state.version) || 0) + 1;
    state.pending = {
      target: targetStatus,
      from: state.current,
      owner,
      ownerGeneration: 1,
      transitionVersion,
      leaseUntil: now + STATUS_LEASE_MS,
    };
    state.version = transitionVersion;
    state.updatedAt = now;
    return { value: state, result: { state, claimed: true } };
  });
  return result.result;
}

function retryableInventoryConflict(message, extra) {
  throw httpError(409, message, { retryable: true, ...(extra || {}) });
}

async function resolveOrderStockItems(ctx, token, order) {
  let sourceItems;
  if (Array.isArray(order.itemDetails) && order.itemDetails.length) {
    sourceItems = order.itemDetails;
  } else {
    const rawItems = order.items && typeof order.items === "object" ? order.items : {};
    sourceItems = Object.keys(rawItems).map((key, index) => {
      // Eski savat kalitlari: "id" (addToCart(id) — razmersiz), "id||razmer"
      // yoki "id||<mashina modeli>". Eski Mini App razmerdagi nuqtani "_dot_"
      // qilib saqlagan ("92_dot_5").
      const separator = key.indexOf("||");
      const id = separator > 0 ? key.slice(0, separator) : key;
      if (!id) retryableInventoryConflict("buyurtma mahsulotlarini tiklab bo'lmaydi", { itemKey: key });
      let legacySize = separator > 0 ? key.slice(separator + 2).split("_dot_").join(".") : "";
      if (!legacySize || legacySize === "undefined") legacySize = "Universal";
      return {
        lineKey: "legacy_" + index,
        id,
        size: legacySize,
        qty: Number(rawItems[key]),
        legacy: true,
      };
    });
  }
  if (!sourceItems.length) retryableInventoryConflict("buyurtmada tiklanadigan mahsulot yo'q");

  // Only index identities needed by this order, keeping duplicate detection
  // and the original stored-key preference without rescanning per line.
  const wantedIds = new Set(sourceItems.filter(item => item && typeof item === "object").map(item => String(item.id || "")));
  const wantedKeys = new Set(sourceItems.filter(item => item && item.productKey != null).map(item => String(item.productKey)));
  const byId = new Map();
  const byKey = new Map();
  for (const entry of toEntries(await rtdbGet(ctx.dbUrl, "products", token))) {
    const id = String(entry.val.id);
    if (wantedIds.has(id)) byId.set(id, byId.has(id) ? null : entry);
    if (wantedKeys.has(entry.key)) byKey.set(entry.key, entry);
  }
  const sizesByKey = new Map();

  // ⚠️ Tiklab bo'lmaydigan qator (mahsulot o'chirilgan, razmer olib tashlangan)
  //    ilgari BEKOR QILISHNI butunlay bloklardi: har urinishda 409 qaytardi va
  //    buyurtma abadiy "ochiq" qolardi. Endi bunday qator O'TKAZIB yuboriladi
  //    (o'chirilgan tovarni omborga qaytarib bo'lmaydi) va `skipped` ro'yxatida
  //    adminga ko'rsatiladi. Noaniq holat (bir id — bir nechta tovar) ham
  //    xavfli taxmin o'rniga o'tkazib yuboriladi.
  // Massiv + qo'shimcha `skipped` maydoni (JSDoc: muharrir tekshiruvi uchun)
  /** @type {any} */
  const out = [];
  out.skipped = [];
  const lineKeys = new Set();
  for (let index = 0; index < sourceItems.length; index++) {
    const item = sourceItems[index];
    if (!item || typeof item !== "object") retryableInventoryConflict("buyurtma mahsuloti noto'g'ri", { index });
    const id = String(item.id || "");
    const qty = Number(item.qty);
    const lineKey = String(item.lineKey || ("i" + index));
    const size = String(item.size || "Universal");
    if (!id || id.length > 200 || !Number.isSafeInteger(qty) || qty <= 0 ||
        !/^[A-Za-z0-9_-]{1,80}$/.test(lineKey) || lineKeys.has(lineKey)) {
      retryableInventoryConflict("buyurtma mahsuloti yoki miqdori noto'g'ri", { index, id });
    }
    lineKeys.add(lineKey);

    const skip = (reason) => out.skipped.push({ id, size, qty, name: String(item.name || id), reason });
    const idMatch = byId.get(id);
    const storedProduct = item.productKey != null ? byKey.get(String(item.productKey)) : null;
    const storedOk = !!storedProduct && String(storedProduct.val.id) === id;
    if (!storedOk && !idMatch) {
      skip(idMatch === null ? "noaniq mahsulot" : "mahsulot o'chirilgan");
      continue;
    }
    const productHit = storedOk ? storedProduct : idMatch;
    if (!sizesByKey.has(productHit.key)) {
      const entries = toEntries(productHit.val.sizes);
      const bySize = new Map();
      for (const entry of entries) {
        const label = String(entry.val.size);
        bySize.set(label, bySize.has(label) ? null : entry);
      }
      sizesByKey.set(productHit.key, { count: entries.length, bySize });
    }
    const sizeIndex = sizesByKey.get(productHit.key);
    const isSized = productHit.val.product_type === "razmerli" || sizeIndex.count > 0;
    let sizeKey = null;
    let effectiveSize = size;
    if (item.legacy === true && !isSized && size !== "Universal") {
      // Eski kalitdagi "razmer" aslida mashina modeli (razmersiz tovar) —
      // umumiy stokka qaytariladi.
      effectiveSize = "Universal";
    } else if (size !== "Universal") {
      const sizeHit = sizeIndex.bySize.get(size);
      if (!sizeHit) {
        skip("razmer topilmadi");
        continue;
      }
      sizeKey = sizeHit.key;
    } else if (isSized) {
      skip("razmer ko'rsatilmagan");
      continue;
    }
    out.push({
      lineKey,
      id,
      name: String(productHit.val.name || item.name || id),
      size: effectiveSize,
      qty,
      productKey: productHit.key,
      sizeKey,
    });
  }
  return out;
}

async function restockOperationKey(orderKey) {
  return "r_" + (await sha256Hex("restock|" + orderKey)).slice(0, 36);
}

async function restockOrderOnce(ctx, token, orderKey, items, owner, pending, clock) {
  const opKey = await restockOperationKey(orderKey);
  const results = [];
  for (const item of items) {
    if (!Number.isSafeInteger(item.qty) || item.qty <= 0) {
      retryableInventoryConflict("tiklash miqdori noto'g'ri", { productId: item.id });
    }
    await renewStatusLeaseIfDue(ctx, token, orderKey, owner, pending, clock);
    const mutation = await rtdbEtagMutate(ctx.dbUrl, "products/" + item.productKey, token, async (current) => {
      // A delayed read or ETag retry can cross the ownership boundary.
      await renewStatusLeaseIfDue(ctx, token, orderKey, owner, pending, clock);
      if (!current || String(current.id) !== String(item.id)) {
        retryableInventoryConflict("mahsulot joyi o'zgargan", { productId: item.id });
      }
      const product = cloneJson(current);
      product._orderOperations = product._orderOperations && typeof product._orderOperations === "object"
        ? product._orderOperations
        : {};
      const marker = product._orderOperations[opKey] && typeof product._orderOperations[opKey] === "object"
        ? product._orderOperations[opKey]
        : { items: {} };
      marker.items = marker.items && typeof marker.items === "object" ? marker.items : {};
      if (marker.items[item.lineKey] && marker.items[item.lineKey].done === true) {
        if (marker.items[item.lineKey].qty !== item.qty) {
          retryableInventoryConflict("tiklash miqdori mos emas", { productId: item.id, lineKey: item.lineKey });
        }
        return { abort: true, result: { duplicate: true, productKey: item.productKey, lineKey: item.lineKey } };
      }
      if (item.sizeKey != null) {
        if (!product.sizes || !product.sizes[item.sizeKey] ||
            String(product.sizes[item.sizeKey].size) !== item.size) {
          retryableInventoryConflict("mahsulot razmeri o'zgargan", { productId: item.id, size: item.size });
        }
        product.sizes[item.sizeKey].stock = Math.max(0, Number(product.sizes[item.sizeKey].stock) || 0) + item.qty;
        if (product.stock != null) product.stock = Math.max(0, Number(product.stock) || 0) + item.qty;
      } else {
        const sizeEntries = toEntries(product.sizes);
        if (item.size !== "Universal" || product.product_type === "razmerli" || sizeEntries.length) {
          retryableInventoryConflict("mahsulot razmer turi o'zgargan", { productId: item.id });
        }
        product.stock = Math.max(0, Number(product.stock) || 0) + item.qty;
      }
      marker.items[item.lineKey] = { done: true, qty: item.qty };
      product._orderOperations[opKey] = marker;
      return { value: product, result: { restocked: true, productKey: item.productKey, lineKey: item.lineKey } };
    });
    const lineResult = mutation.result;
    if (!lineResult || (!lineResult.restocked && !lineResult.duplicate)) {
      retryableInventoryConflict("mahsulot stoki tiklanmadi", { productId: item.id });
    }
    results.push(lineResult);
  }
  if (results.length !== items.length) retryableInventoryConflict("barcha mahsulot stoki tiklanmadi");
  return { opKey, results };
}

async function cleanRestockMarkers(ctx, token, orderKey, touchedItems) {
  const opKey = await restockOperationKey(orderKey);
  const products = toEntries(await rtdbGet(ctx.dbUrl, "products", token));
  const productKeys = new Set((touchedItems || []).map((item) => String(item.productKey)));
  for (const entry of products) {
    if (entry.val._orderOperations && entry.val._orderOperations[opKey]) productKeys.add(entry.key);
  }
  for (const productKey of productKeys) {
    await rtdbEtagMutate(ctx.dbUrl, "products/" + productKey, token, (current) => {
      if (!current || !current._orderOperations || !current._orderOperations[opKey]) {
        return { abort: true, result: { cleaned: true } };
      }
      const product = cloneJson(current);
      delete product._orderOperations[opKey];
      if (!Object.keys(product._orderOperations).length) delete product._orderOperations;
      return { value: product, result: { cleaned: true } };
    });
  }
}

async function applyStatusLoyalty(ctx, token, uid, order, targetStatus) {
  const orderKeyHash = (await sha256Hex(String(order.uid) + "_" + String(order.id))).slice(0, 36);
  if (targetStatus === "yetkazildi") {
    const amount = Math.max(0, Math.round((Number(order.payable) || 0) * (Number(order.cbRate) || 0)));
    return await mutateLoyalty(ctx, token, uid, "earn_" + orderKeyHash, (account) => {
      // Cancellation is terminal. If a delayed delivery operation arrives
      // after its cancel claim, do not credit cashback to a cancelled order.
      if (account.ops && account.ops["cancel_" + orderKeyHash]) {
        return { type: "earn", amount: 0, cancelled: true, orderId: String(order.id) };
      }
      account.earned = Math.max(0, Number(account.earned) || 0) + amount;
      return { type: "earn", amount, orderId: String(order.id) };
    });
  }
  if (targetStatus === "bekor_qilingan") {
    return await mutateLoyalty(ctx, token, uid, "cancel_" + orderKeyHash, (account) => {
      const cashbackRefund = Math.max(0, Number(order.cashbackUsed) || 0);
      const earnOp = account.ops && account.ops["earn_" + orderKeyHash];
      const earnedReversal = earnOp ? Math.max(0, Number(earnOp.amount) || 0) : 0;
      account.refunded = Math.max(0, Number(account.refunded) || 0) + cashbackRefund;
      account.reversed = Math.max(0, Number(account.reversed) || 0) + earnedReversal;
      return { type: "cancel", cashbackRefund, earnedReversal, orderId: String(order.id) };
    });
  }
  // qabul / yo'lda — cashback o'zgarmaydi: bazaga umuman bormaymiz. Ilgari
  // shu yerda hisob o'qilar va proyeksiya qayta yozilardi (har bosishda
  // ~4-6 ta ortiqcha ketma-ket so'rov — admin tugmasi shuning uchun sekin edi).
  return { account: null, operation: { type: "status", amount: 0 }, duplicate: true };
}

async function renewStatusLease(ctx, token, orderKey, owner, pending) {
  const result = await rtdbEtagMutate(ctx.dbUrl, "order_state/" + orderKey, token, (current) => {
    if (!current || !current.pending || current.pending.owner !== owner ||
        Number(current.pending.transitionVersion) !== Number(pending.transitionVersion) ||
        Number(current.pending.ownerGeneration) !== Number(pending.ownerGeneration)) {
      throw httpError(409, "status lease egasi o'zgargan", { retryable: true });
    }
    const next = cloneJson(current);
    next.pending.leaseUntil = Date.now() + STATUS_LEASE_MS;
    next.updatedAt = Date.now();
    return { value: next, result: next };
  });
  return result.result || result.value;
}

async function renewStatusLeaseIfDue(ctx, token, orderKey, owner, pending, clock) {
  if (!leaseDue(clock)) return;
  const next = await renewStatusLease(ctx, token, orderKey, owner, pending);
  if (clock) clock.at = leaseClock(next && next.pending && next.pending.leaseUntil, STATUS_LEASE_MS).at || Date.now();
}

async function commitCanonicalStatus(ctx, token, orderPath, uid, orderId, fromStatus, targetStatus) {
  const result = await rtdbEtagMutate(ctx.dbUrl, orderPath, token, (current) => {
    if (!current || String(current.uid) !== uid || String(current.id) !== orderId) {
      throw httpError(404, "buyurtma topilmadi");
    }
    const currentStatus = String(current.status || "kutilmoqda");
    if (currentStatus === targetStatus) return { abort: true, result: { order: current, duplicate: true } };
    if (currentStatus !== fromStatus) {
      throw httpError(409, "canonical status boshqa holatga o'tgan", { currentStatus });
    }
    const next = cloneJson(current);
    next.status = targetStatus;
    next.statusUpdatedAt = Date.now();
    return { value: next, result: { order: next, duplicate: false } };
  });
  return result.result;
}

async function completeStatusTransition(ctx, token, orderKey, owner, pending, targetStatus) {
  const result = await rtdbEtagMutate(ctx.dbUrl, "order_state/" + orderKey, token, (current) => {
    if (current && current.current === targetStatus && !current.pending) {
      return { abort: true, result: { state: current, duplicate: true } };
    }
    if (!current || !current.pending || current.pending.owner !== owner ||
        Number(current.pending.transitionVersion) !== Number(pending.transitionVersion) ||
        Number(current.pending.ownerGeneration) !== Number(pending.ownerGeneration) ||
        current.pending.target !== targetStatus) {
      throw httpError(409, "status yakunlovchisi eskirgan", { retryable: true });
    }
    const next = {
      current: targetStatus,
      pending: null,
      version: Number(current.version) || Number(pending.transitionVersion),
      lastTransition: {
        from: pending.from,
        target: targetStatus,
        transitionVersion: Number(pending.transitionVersion),
      },
      updatedAt: Date.now(),
    };
    return { value: next, result: { state: next, duplicate: false } };
  });
  return result.result;
}

async function reconcileUserOrderStatus(ctx, token, uid, orderId, fromStatus, targetStatus, userKey) {
  const mutateAt = async (key) => {
    const res = await rtdbEtagMutate(ctx.dbUrl, "users/" + uid + "/orders/" + key, token, (current) => {
      // Kalit boshqa buyurtmaga tegishli bo'lsa (eski MASSIV indekslari) — tegmaymiz.
      if (!current || typeof current !== "object" || String(current.id) !== String(orderId)) {
        return { abort: true, result: { found: false } };
      }
      const status = String(current.status || "kutilmoqda");
      if (status === targetStatus) return { abort: true, result: { found: true } };
      // The canonical state machine only moves forward; cancellation is terminal.
      // Projection publication can fail or arrive out of order AFTER a transition
      // completes. Catch up from any earlier known status, never regress a newer one.
      const currentRank = ORDER_STATUSES.indexOf(status);
      const targetRank = ORDER_STATUSES.indexOf(targetStatus);
      if (currentRank < 0 || targetRank <= currentRank) {
        return { abort: true, result: { found: true } };
      }
      const next = cloneJson(current);
      next.status = targetStatus;
      next.statusUpdatedAt = Date.now();
      return { value: next, result: { found: true } };
    });
    return !!(res.result && res.result.found);
  };
  if (await mutateAt(orderId)) return;
  // Eski (legacy) buyurtma: `users/{uid}/orders` massiv bo'lgan, kalit = indeks.
  if (userKey != null && String(userKey) !== String(orderId) && await mutateAt(String(userKey))) return;
  const all = toEntries(await rtdbGet(ctx.dbUrl, "users/" + uid + "/orders", token));
  const hit = all.find((entry) => String(entry.val.id) === String(orderId));
  if (hit && hit.key !== String(orderId) && hit.key !== String(userKey)) await mutateAt(hit.key);
}

// Eski (server-authoritative davridan OLDINGI) buyurtma faqat
// `users/{uid}/orders` da bo'ladi — markaziy `orders/` yozuvi yo'q. Ilgari
// bunday buyurtmaning holatini o'zgartirib bo'lmasdi (doim 404). Endi u bir
// marta markaziy yozuvga "ko'chiriladi" va keyin odatdagi holat mashinasi,
// stok qaytarish va cashback bilan ishlaydi.
async function adoptLegacyOrder(ctx, token, uid, orderId) {
  const all = toEntries(await rtdbGet(ctx.dbUrl, "users/" + uid + "/orders", token));
  const hit = all.find((entry) => String(entry.val.id) === String(orderId));
  if (!hit) return null;
  const legacy = cloneJson(hit.val);
  // Yangi (Worker yozgan) buyurtmaning markaziy yozuvi yo'qolgan bo'lsa —
  // bu ko'chirish emas, ma'lumot buzilishi. Taxmin qilmaymiz.
  if (legacy.payloadHash) return null;
  delete legacy.messages;
  const status = ORDER_STATUSES.includes(String(legacy.status)) ? String(legacy.status) : "kutilmoqda";
  const total = Math.max(0, Math.round(Number(legacy.total) || 0));
  const cashbackUsed = Math.min(total, Math.max(0, Math.round(Number(legacy.cashbackUsed) || 0)));
  const payable = legacy.payable != null && Number.isFinite(Number(legacy.payable))
    ? Math.max(0, Math.round(Number(legacy.payable)))
    : total - cashbackUsed;
  const cbRate = Number(legacy.cbRate) > 0 && Number(legacy.cbRate) < 1 ? Number(legacy.cbRate) : 0.008;
  const adopted = {
    ...legacy,
    id: String(orderId),
    uid,
    code: String(legacy.code || orderId),
    status,
    total,
    cashbackUsed,
    payable,
    cbRate,
    legacyAdopted: true,
    // Ko'chirish paytidagi holat. Bu holatgacha bo'lgan cashback/ombor amallarini
    // ESKI mijoz kodi bajargan — server ularni qayta bajarmasligi SHART.
    legacyStatus: status,
    legacyUserKey: hit.key,
    adoptedAt: Date.now(),
  };
  delete adopted.statusUpdatedAt;
  const created = await rtdbCreateIfNull(
    ctx.dbUrl,
    "orders/" + uid + "_" + orderId,
    adopted,
    token,
    (value) => value && String(value.uid) === uid && String(value.id) === String(orderId)
  );
  return created.value;
}

// `loyaltyResult` — asosiy oqim cashbackni ALLAQACHON qo'llagan bo'lsa, o'sha
// natija (ilgari shu yerda applyStatusLoyalty IKKINCHI marta chaqirilardi —
// amal idempotent, lekin 3-4 ta ortiqcha ketma-ket so'rov edi).
async function publishStatusProjections(ctx, token, uid, orderId, orderKey, order, fromStatus, targetStatus, transitionVersion, actor, loyaltyResult) {
  const loyalty = loyaltyResult || await applyStatusLoyalty(ctx, token, uid, order, targetStatus);
  const processed = {
    st: targetStatus,
    cb: targetStatus === "yetkazildi" ? Math.max(0, Number(loyalty.operation.amount) || 0) : 0,
    ur: targetStatus === "bekor_qilingan" ? Math.max(0, Number(loyalty.operation.cashbackRefund) || 0) : 0,
    rv: targetStatus === "bekor_qilingan" ? Math.max(0, Number(loyalty.operation.earnedReversal) || 0) : 0,
  };
  const outboxKey = orderKey + "_status_" + transitionVersion;
  // ⚡ Uch mustaqil yo'l PARALLEL (ilgari 4 ta ketma-ket ETag yozuvi edi).
  //    `users/{uid}/phase2` ichidagi ikki yozuv esa KETMA-KET: ular bitta ota
  //    tugunda — parallel bo'lsa ETag to'qnashib, behuda qayta urinardi.
  await Promise.all([
    reconcileUserOrderStatus(ctx, token, uid, orderId, fromStatus, targetStatus, order.legacyUserKey),
    (async () => {
      if (loyalty.account) await writeLoyaltyProjection(ctx, token, uid, loyalty.account);
      await rtdbCreateIfNull(
        ctx.dbUrl,
        "users/" + uid + "/phase2/processedOrders/" + orderId + "_v" + transitionVersion,
        processed,
        token,
        (value) => value && value.st === targetStatus
      );
    })(),
    rtdbCreateIfNull(
      ctx.dbUrl,
      "notification_outbox/" + outboxKey,
      {
        type: "order_status", uid, orderKey, orderId, from: fromStatus, status: targetStatus,
        createdAt: Date.now(), delivered: false, transitionVersion,
        retryAt: Date.now() + ORDER_RETRY_FIRST_MS,
        by: (actor && actor.role) || "admin",
        byUid: (actor && actor.uid) || null,
        byName: (actor && actor.name) || null,
      },
      token,
      (value) => value && value.status === targetStatus && Number(value.transitionVersion) === Number(transitionVersion)
    ),
  ]);
  return { ...processed, outboxKey };
}

async function handleOrderStatus(request, env, execCtx) {
  let claimed = false;
  try {
    const body = await readJsonBody(request);
    const uid = requireSafeUid(cleanText(body.uid, 128, true), 400);
    const orderId = cleanText(body.orderId, 80, true);
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(orderId)) throw httpError(400, "uid yoki orderId noto'g'ri");
    const status = cleanText(body.status, 32, true);
    if (!ORDER_STATUSES.includes(status)) throw httpError(400, "status noto'g'ri");
    // expectedFrom (ixtiyoriy): "faqat hozirgi holat shu bo'lsa o'zgartir".
    // AI agenti tasdiq kartochkasidagi holat eskirgan bo'lsa yozmasligi uchun.
    const expectedFrom = body.expectedFrom == null || body.expectedFrom === ""
      ? ""
      : cleanText(body.expectedFrom, 32, true);
    if (expectedFrom && !ORDER_STATUSES.includes(expectedFrom)) throw httpError(400, "expectedFrom noto'g'ri");

    // notifyMode:"split" — chaqiruvchi (yangi ilova / bot) xabarni javobdan
    // keyin alohida so'rovda turtadi (/order-deliver yoki /order-notify).
    const notifyMode = body.notifyMode === "split" ? "split" : "inline";
    const identity = body.botAuth != null
      ? await verifyBotAuth(body, env, "order-status", [uid, orderId, status, expectedFrom])
      : await authenticateBody(body, env);
    const isAdmin = getAdminIds(env).includes(identity.uid);
    // 👤 Mijoz FAQAT o'zining, hali qabul qilinmagan buyurtmasini bekor qila oladi.
    if (!isAdmin) {
      if (identity.uid !== uid) throw httpError(403, "faqat admin");
      if (status !== "bekor_qilingan") throw httpError(403, "mijoz faqat bekor qila oladi");
    }
    const actor = {
      role: isAdmin ? "admin" : "customer",
      uid: identity.uid,
      name: identity.claims && typeof identity.claims === "object"
        ? cleanText(String(identity.claims.first_name || identity.claims.name || ""), 64, false) || null
        : null,
      via: identity.source,
    };

    const ctx = getDbContext(env);
    const token = await getAccessToken(env);
    const orderKey = uid + "_" + orderId;
    const orderPath = "orders/" + orderKey;
    let order = await rtdbGet(ctx.dbUrl, orderPath, token);
    if (!order) order = await adoptLegacyOrder(ctx, token, uid, orderId);
    if (!order || String(order.uid) !== uid || String(order.id) !== orderId) throw httpError(404, "buyurtma topilmadi");

    const canonicalStatus = String(order.status || "kutilmoqda");
    // Hech qaysi holatdan "kutilmoqda" ga o'tib bo'lmaydi.
    if (status === "kutilmoqda") {
      throw httpError(409, "status o'tishi mumkin emas", { from: canonicalStatus, to: status });
    }
    // 🧓 ESKI (ko'chirilgan) buyurtma: uning holati, cashback va ombor amallari
    //    eski mijoz kodida bajarilgan va server ularni ko'rmagan. Shu sababli:
    //    • mijoz uni o'zi bekor qila olmaydi (holat yolg'on "kutilmoqda" bo'lishi
    //      mumkin — tovar aslida berilgan);
    //    • eski oqimda yetkazilgan buyurtmani "qaytarish" bloklanadi (berilgan
    //      cashbackni server bilmaydi — qaytarib ololmaydi, faqat ishlatilganini
    //      yana qaytarib yuborardi);
    //    • server hali tegmagan eski buyurtmaga takroriy so'rov hech qanday
    //      cashback/xabar amalini bajarmaydi (pastda).
    const legacyUntouched = order.legacyAdopted === true && order.statusUpdatedAt == null;
    if (!isAdmin && order.legacyAdopted === true) {
      throw httpError(403, "eski buyurtmani bekor qilish uchun do'kon bilan bog'laning");
    }
    if (legacyUntouched && canonicalStatus === "yetkazildi" && status === "bekor_qilingan") {
      throw httpError(409, "eski (yangilanishdan oldingi) yetkazilgan buyurtmani qaytarib bo'lmaydi — ombor va cashbackni qo'lda to'g'rilang", {
        currentStatus: canonicalStatus,
      });
    }
    if (expectedFrom && canonicalStatus !== expectedFrom && canonicalStatus !== status) {
      throw httpError(409, "holat allaqachon o'zgargan", { currentStatus: canonicalStatus });
    }
    if (!isAdmin && canonicalStatus !== "kutilmoqda" && canonicalStatus !== status) {
      throw httpError(409, "buyurtma allaqachon qabul qilingan — bekor qilish uchun do'kon bilan bog'laning", {
        currentStatus: canonicalStatus,
      });
    }

    const owner = randomOwnerToken();
    const claim = await claimOrderStatus(
      ctx, token, orderKey, String(order.status || "kutilmoqda"), status, owner
    );
    if (claim.already) {
      if (legacyUntouched) {
        // Eski oqimda allaqachon shu holatga o'tgan — cashback/xabar QAYTA
        // bajarilmaydi (aks holda ishlatilgan cashback ikkinchi marta qaytardi).
        return json({ ok: true, duplicate: true, orderKey, status, notify: "server" });
      }
      const last = claim.state.lastTransition && claim.state.lastTransition.target === status
        ? claim.state.lastTransition
        : { from: status, transitionVersion: Number(claim.state.version) || 0 };
      if (status === "bekor_qilingan") {
        try {
          await cleanRestockMarkers(ctx, token, orderKey, []);
        } catch (_) {
          // Cancellation is already complete; a later duplicate request retries cleanup.
        }
      }
      const processed = await publishStatusProjections(
        ctx, token, uid, orderId, orderKey, order, last.from, status, last.transitionVersion, actor
      );
      if (notifyMode === "inline") {
        const dupNotify = scheduleOrderOutbox(execCtx, env, processed.outboxKey);
        if (dupNotify) await dupNotify;
      }
      return json({
        ok: true, duplicate: true, orderKey, status, sideEffects: processed, notify: "server",
        deliver: notifyMode === "split" ? processed.outboxKey : undefined,
      });
    }
    claimed = true;
    const state = claim.state;
    const pending = state.pending;
    const originalStatus = pending.from;
    // Lease faqat 15 s o'tgandagina yangilanadi (LEASE_RENEW_AFTER_MS). Odatiy
    // qabul/yo'lda o'tishida bu 3 ta ketma-ket GET+PUT ni (≈1-1.5 s) tejaydi.
    const statusClock = leaseClock(pending.leaseUntil, STATUS_LEASE_MS);
    /** @type {any} */
    let stockItems = [];
    if (status === "bekor_qilingan") {
      stockItems = await resolveOrderStockItems(ctx, token, order);
      await restockOrderOnce(ctx, token, orderKey, stockItems, owner, pending, statusClock);
    }
    await renewStatusLeaseIfDue(ctx, token, orderKey, owner, pending, statusClock);
    await commitCanonicalStatus(ctx, token, orderPath, uid, orderId, originalStatus, status);
    await renewStatusLeaseIfDue(ctx, token, orderKey, owner, pending, statusClock);
    const loyalty = await applyStatusLoyalty(ctx, token, uid, order, status);
    await renewStatusLeaseIfDue(ctx, token, orderKey, owner, pending, statusClock);
    await completeStatusTransition(ctx, token, orderKey, owner, pending, status);
    // Tiklash belgilari (`_orderOperations`) endi xabar bilan birga FONDA
    // tozalanadi (deliverOrderOutbox): o'tish yakunlangan — ular faqat axlat.
    // Bot sozlanmagan bo'lsa fon yo'q — shu yerda (avvalgidek).
    if (status === "bekor_qilingan" && !env.BOT_TOKEN) {
      try {
        await cleanRestockMarkers(ctx, token, orderKey, stockItems);
      } catch (_) {
        // State and stock are correct; a duplicate request can reconcile marker cleanup.
      }
    }
    const processed = await publishStatusProjections(
      ctx, token, uid, orderId, orderKey, order, originalStatus, status, pending.transitionVersion, actor, loyalty
    );
    // Ko'p tovarli bekor qilish byudjetni ko'p yeydi — eski chaqiruvchi uchun
    // xabar watchdog'ga qoldiriladi (yarim yo'lda uzilib, dublikat bermasin).
    const heavy = status === "bekor_qilingan" && stockItems.length > INLINE_NOTIFY_MAX_ITEMS;
    if (notifyMode === "inline" && !heavy) {
      const notifyTask = scheduleOrderOutbox(execCtx, env, processed.outboxKey);
      if (notifyTask) await notifyTask;
    }
    const restockSkipped = (stockItems && stockItems.skipped) || [];
    return json({
      ok: true, orderKey, from: originalStatus, status, sideEffects: processed,
      notify: "server",
      deliver: notifyMode === "split" ? processed.outboxKey : undefined,
      restockSkipped: restockSkipped.length ? restockSkipped : undefined,
    });
  } catch (err) {
    if (claimed && (!err || !Number.isInteger(err.status) || err.status >= 500)) {
      return errorResponse(httpError(503, "status qisman bajarildi; ayni so'rovni qayta yuboring", { retryable: true }));
    }
    return errorResponse(err);
  }
}

// =====================================================================
//  🔐 BOT -> WORKER IMZOSI (HMAC)
//  Bot (bot/bot.py) admin tugmalarini va AI agentini shu yo'l bilan
//  bajaradi. Kalit BOT_TOKEN dan hosil qilinadi (ikkalasida ham bor),
//  ya'ni yangi maxfiy sozlama kerak emas. Imzo: marshrut, vaqt, admin
//  (actor) va BARCHA muhim maydonlarni qamraydi — birini o'zgartirsa
//  imzo buziladi. Vaqt oynasi 5 daqiqa; oyna ichidagi takror ham xavfsiz,
//  chunki holat o'zgarishi va xabar yuborish idempotent.
// =====================================================================
async function botAuthKey(env) {
  if (!env.BOT_TOKEN) throw httpError(500, "BOT_TOKEN sozlanmagan");
  return new Uint8Array(await crypto.subtle.digest(
    "SHA-256", new TextEncoder().encode("avto-a1-bot-auth|" + env.BOT_TOKEN)
  ));
}

function botAuthMessage(route, ts, actor, fields) {
  return ["a1bot", route, String(ts), String(actor)].concat((fields || []).map((f) => String(f == null ? "" : f))).join("|");
}

async function signBotAuth(env, route, ts, actor, fields) {
  const key = await botAuthKey(env);
  return toHex(await hmacSha256(key, new TextEncoder().encode(botAuthMessage(route, ts, actor, fields))));
}

// Imzoni tekshiradi va `actor` (Telegram ID) ni qaytaradi. Faqat bot imzolay oladi
// (kalit BOT_TOKEN dan). Admin tekshiruvi — verifyBotAuth da.
async function checkBotSignature(body, env, route, fields) {
  const auth = body.botAuth;
  if (!auth || typeof auth !== "object" || Array.isArray(auth)) throw httpError(401, "botAuth noto'g'ri");
  const ts = Number(auth.ts);
  const actor = String(auth.actor == null ? "" : auth.actor);
  const sig = String(auth.sig || "");
  if (!Number.isSafeInteger(ts) || !/^[1-9]\d{0,19}$/.test(actor) || !/^[0-9a-f]{64}$/.test(sig)) {
    throw httpError(401, "botAuth noto'g'ri");
  }
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - ts) > BOT_AUTH_MAX_SKEW_SECONDS) throw httpError(401, "botAuth eskirgan");
  const expected = await signBotAuth(env, route, ts, actor, fields);
  if (!constantTimeEqual(expected, sig)) throw httpError(401, "botAuth imzosi mos kelmadi");
  return actor;
}

async function verifyBotAuth(body, env, route, fields) {
  const actor = await checkBotSignature(body, env, route, fields);
  if (!getAdminIds(env).includes(actor)) throw httpError(403, "faqat admin");
  return { uid: actor, source: "bot", claims: null };
}

// =====================================================================
//  📨 BUYURTMA BILDIRISHNOMALARI — SERVERDA (ishonchli)
//  Ilgari adminga xabarni MIJOZNING brauzeri yuborardi: natija
//  tekshirilmasdi, ilova 6 soniyada yopilardi va internet sekin bo'lsa
//  buyurtma bazada bor-u, admin bexabar qolardi. Faqat ADMIN_IDS[0]
//  olardi, tugmalar yo'q edi.
//
//  Endi: Worker buyurtmani yozgach `notification_outbox/<kalit>` ni
//  shu yerda yetkazadi —
//    • BARCHA adminlarga tugmali kartochka (✅ Qabul / 🚚 / 🏁 / ❌);
//    • mijozga o'z tilida tasdiq;
//    • holat o'zgarsa — har bir adminning kartochkasi YANGILANADI
//      (holat + keyingi tugmalar), mijozga xabar boradi;
//    • har bir qabul qiluvchi alohida belgilanadi (`done`), shuning uchun
//      qayta urinish faqat yetmaganlarga yuboradi (dublikat yo'q);
//    • yetkazilmagan hodisani bot (`order_outbox_watchdog`) /order-notify
//      orqali qayta uradi.
// =====================================================================
const ORDER_STATUS_LABELS = {
  kutilmoqda: "⏳ Kutilmoqda",
  qabul: "✅ Qabul qilindi",
  yolda: "🚚 Yo'lda",
  yetkazildi: "🏁 Yetkazildi",
  bekor_qilingan: "❌ Bekor qilingan",
};
// callback_data 64 baytdan oshmasligi uchun holat 1 harf bilan kodlanadi.
const ORDER_STATUS_CODES = { qabul: "q", yolda: "y", yetkazildi: "d", bekor_qilingan: "x" };

function fmtSomW(value) {
  const n = Math.round(Number(value) || 0);
  const neg = n < 0;
  const digits = String(Math.abs(n));
  let out = "";
  for (let i = 0; i < digits.length; i++) {
    if (i && (digits.length - i) % 3 === 0) out += " ";
    out += digits[i];
  }
  return (neg ? "-" : "") + out;
}

function isTelegramChatId(value) {
  return /^-?[1-9]\d{0,19}$/.test(String(value == null ? "" : value));
}

async function orderShortKey(orderKey) {
  return (await sha256Hex("order-tg|" + orderKey)).slice(0, 20);
}

// Admin kartochkasidagi tugmalar — holatga qarab FAQAT ruxsat etilgan o'tishlar.
// ⚠️ bot/bot.py dagi `order_admin_keyboard` bilan AYNAN bir xil bo'lishi shart
//    (sinovlar ikkalasini ham bitta kutilgan natija bilan tekshiradi).
function orderAdminKeyboard(status, short) {
  const rows = [];
  if (status === "kutilmoqda") rows.push([{ text: "✅ Qabul qilish", callback_data: "ord:q:" + short }]);
  if (status === "qabul") rows.push([{ text: "🚚 Yo'lga chiqdi", callback_data: "ord:y:" + short }]);
  if (status === "yolda") rows.push([{ text: "🏁 Yetkazildi", callback_data: "ord:d:" + short }]);
  if (status === "kutilmoqda" || status === "qabul" || status === "yolda") {
    rows.push([{ text: "❌ Bekor qilish", callback_data: "ordc:x:" + short }]);
  }
  if (status === "yetkazildi") rows.push([{ text: "↩️ Qaytarildi (bekor)", callback_data: "ordc:x:" + short }]);
  return { inline_keyboard: rows };
}

function orderDeliveryLabel(method) {
  const m = String(method || "").toLowerCase();
  if (m === "courier") return "Kuryer";
  if (m === "bts") return "BTS pochta";
  if (m === "pickup") return "Olib ketish";
  return "Yetkazib berish";
}

function orderItemLines(order) {
  const NL = String.fromCharCode(10);
  const items = Array.isArray(order.itemDetails) ? order.itemDetails : [];
  const lines = [];
  for (const it of items) {
    if (!it || typeof it !== "object") continue;
    const opt = it.size && it.size !== "Universal" ? it.size : (it.carModel || "");
    const size = opt ? " (" + escapeTelegramHtml(opt) + ")" : "";
    const qty = Number(it.qty) || 0;
    const unit = Number(it.unitPrice) || 0;
    const line = it.lineTotal != null ? Number(it.lineTotal) || 0 : unit * qty;
    lines.push("▪️ " + escapeTelegramHtml(it.name || it.id || "Mahsulot") + size + " — " + qty + " x " +
      fmtSomW(unit) + " = " + fmtSomW(line) + " so'm");
  }
  if (!lines.length && order.items && typeof order.items === "object") {
    // Eski buyurtma: faqat {"id||razmer": soni} xaritasi bor.
    for (const key of Object.keys(order.items)) {
      if (key.indexOf("l_") === 0) continue;
      const sep = key.indexOf("||");
      const id = sep > 0 ? key.slice(0, sep) : key;
      const size = sep > 0 ? key.slice(sep + 2).split("_dot_").join(".") : "";
      const sizeTxt = size && size !== "Universal" && size !== "undefined" ? " (" + escapeTelegramHtml(size) + ")" : "";
      lines.push("▪️ ID " + escapeTelegramHtml(id) + sizeTxt + " — " + (Number(order.items[key]) || 0) + " ta");
    }
  }
  return lines.join(NL);
}

function orderAdminCardText(order, event) {
  const NL = String.fromCharCode(10);
  const status = String(order.status || "kutilmoqda");
  const code = escapeTelegramHtml(order.code || order.id || "");
  const head = status === "kutilmoqda"
    ? "🆕 <b>YANGI BUYURTMA: #" + code + "</b>"
    : "🧾 <b>BUYURTMA: #" + code + "</b>";
  const delivery = order.delivery && typeof order.delivery === "object" ? order.delivery : {};
  const lines = [head, "📌 <b>Holat:</b> " + (ORDER_STATUS_LABELS[status] || escapeTelegramHtml(status)), ""];
  lines.push("👤 <b>Ism:</b> " + escapeTelegramHtml(order.customerName || "Ismsiz mijoz"));
  lines.push("📞 <b>Telefon:</b> " + (order.customerPhone
    ? "<code>" + escapeTelegramHtml(order.customerPhone) + "</code>"
    : "<i>kiritilmagan</i>"));
  if (order.customerUsername) lines.push("💬 <b>Telegram:</b> @" + escapeTelegramHtml(order.customerUsername));
  lines.push("📍 <b>Manzil:</b> " + escapeTelegramHtml(order.customerAddress || delivery.address || "kiritilmagan"));
  if (order.deliveryMapLink || delivery.mapLink) {
    const link = String(order.deliveryMapLink || delivery.mapLink);
    if (/^https:\/\//.test(link)) {
      lines.push("🗺 <a href=\"" + escapeTelegramHtml(link).split("\"").join("&quot;") + "\">Xaritada ochish</a>");
    }
  }
  lines.push("🚚 <b>Yetkazish:</b> " + orderDeliveryLabel(order.deliveryMethod || delivery.method));
  if (delivery.note) lines.push("📝 <b>Izoh:</b> " + escapeTelegramHtml(delivery.note));
  const pay = order.payment && typeof order.payment === "object" ? order.payment.method : order.paymentMethod;
  if (pay) lines.push("💳 <b>To'lov:</b> " + escapeTelegramHtml(pay));
  lines.push("🆔 <b>Mijoz ID:</b> <code>" + escapeTelegramHtml(order.uid || "") + "</code>");
  if (order.date || order.time) lines.push("🕒 " + escapeTelegramHtml([order.date, order.time].filter(Boolean).join(" ")));
  lines.push("");
  lines.push("🛒 <b>Mahsulotlar:</b>");
  let items = orderItemLines(order);
  if (items.length > 2600) {
    items = items.slice(0, 2600);
    items = items.slice(0, items.lastIndexOf(NL) > 0 ? items.lastIndexOf(NL) : items.length) + NL + "… (ro'yxat qisqartirildi)";
  }
  lines.push(items || "<i>tafsilot yo'q</i>");
  lines.push("");
  lines.push("💰 <b>Jami:</b> " + fmtSomW(order.total) + " so'm");
  const cb = Number(order.cashbackUsed) || 0;
  if (cb > 0) {
    lines.push("🎁 <b>Cashback:</b> −" + fmtSomW(cb) + " so'm");
    lines.push("💵 <b>TO'LANADI:</b> " + fmtSomW(order.payable != null ? order.payable : (Number(order.total) || 0) - cb) + " so'm");
  }
  if (event && event.type === "order_status") {
    const who = event.by === "customer"
      ? "mijozning o'zi"
      : "admin" + (event.byName ? " (" + escapeTelegramHtml(event.byName) + ")" : "");
    const verb = event.from === "yetkazildi" && event.status === "bekor_qilingan" ? "qaytarildi" : "o'zgartirildi";
    lines.push("");
    lines.push("🔄 <i>Oxirgi o'zgarish: " + escapeTelegramHtml(ORDER_STATUS_LABELS[event.status] || event.status) +
      " — " + verb + ", " + who + "</i>");
  }
  // ⚠️ Bu yerda kesilmaydi: HTML ni o'rtasidan kesish teg/entity'ni buzadi va
  //    Telegram butun xabarni rad etadi. Uzun bo'lsa `adminCardSend` oddiy
  //    matnga o'tadi.
  return lines.join(NL);
}

function htmlToPlain(text) {
  return String(text || "")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&amp;/g, "&");
}

// Kartochkani yuboradi/tahrirlaydi. HTML rad etilsa (parse xatosi, juda uzun)
// — OLDDIY MATN bilan qayta uradi. Yangi buyurtma xabari hech qachon shu
// sabab bilan yo'qolmasligi kerak.
async function adminCardSend(env, method, base, card, keyboard) {
  const tooLong = card.length > 4096;
  if (!tooLong) {
    const res = await telegramCall(env, method, {
      ...base, text: card, parse_mode: "HTML", disable_web_page_preview: true, reply_markup: keyboard,
    });
    if (res.ok || !res.permanent || !/parse|entit|too long|tag/i.test(res.error)) return res;
  }
  let plain = htmlToPlain(card);
  if (plain.length > 4000) plain = plain.slice(0, 3990) + "…";
  return await telegramCall(env, method, {
    ...base, text: plain, disable_web_page_preview: true, reply_markup: keyboard,
  });
}

const CUSTOMER_ORDER_TEXTS = {
  uz: {
    // ⚠️ "created" ATAYLAB "qabul qilindi" demaydi: do'kon hali qabul qilmagan.
    //    Ilgari ikkala xabar ham "✅ ... qabul qilindi" bilan boshlanardi va
    //    admin «Qabul» bosganda mijozga go'yo AYNAN SHU xabar ikkinchi marta
    //    kelgandek tuyulardi.
    created: "🧾 Buyurtmangiz do'konga yuborildi!{NL}🆔 Kod: #{code}{detail}{NL}{NL}⏳ Do'kon tez orada ko'rib chiqib tasdiqlaydi — holat o'zgarganda shu yerda xabar beramiz.",
    qabul: "✅ #{code} raqamli buyurtmangiz qabul qilindi va tayyorlanmoqda!{detail}{NL}{NL}🙏 Tez orada keyingi bosqich haqida xabar beramiz.",
    yolda: "🚚 #{code} raqamli buyurtmangiz yo'lga chiqdi!{detail}{NL}{NL}📦 Tez orada manzilingizga yetkazib beramiz, telefoningiz yoningizda bo'lsin.",
    yetkazildi: "🏁 #{code} raqamli buyurtmangiz yetkazib berildi.{detail}{NL}{NL}🙏 Xaridingiz uchun rahmat! Yana kutamiz.",
    bekor_qilingan: "❌ #{code} raqamli buyurtmangiz bekor qilindi.{NL}{NL}Savollaringiz bo'lsa biz bilan bog'laning: {phone}",
    returned: "↩️ #{code} raqamli buyurtmangiz qaytarildi deb belgilandi.{NL}{NL}Savollaringiz bo'lsa biz bilan bog'laning: {phone}",
    self_cancel: "❌ #{code} raqamli buyurtmangizni bekor qildingiz.{NL}{NL}Fikringiz o'zgarsa — do'konda qaytadan buyurtma bering.",
    total: "💰 Jami: {sum} so'm",
    payable: "💵 To'lanadi: {sum} so'm",
    cashback: "🎁 Cashback: −{sum} so'm",
  },
  ru: {
    created: "🧾 Ваш заказ отправлен в магазин!{NL}🆔 Код: #{code}{detail}{NL}{NL}⏳ Магазин скоро проверит и подтвердит — сообщим здесь, когда статус изменится.",
    qabul: "✅ Ваш заказ #{code} принят и готовится!{detail}{NL}{NL}🙏 Скоро сообщим о следующем этапе.",
    yolda: "🚚 Ваш заказ #{code} в пути!{detail}{NL}{NL}📦 Скоро доставим по адресу, держите телефон под рукой.",
    yetkazildi: "🏁 Ваш заказ #{code} доставлен.{detail}{NL}{NL}🙏 Спасибо за покупку! Ждём вас снова.",
    bekor_qilingan: "❌ Ваш заказ #{code} отменён.{NL}{NL}По вопросам свяжитесь с нами: {phone}",
    returned: "↩️ Ваш заказ #{code} отмечен как возвращённый.{NL}{NL}По вопросам свяжитесь с нами: {phone}",
    self_cancel: "❌ Вы отменили заказ #{code}.{NL}{NL}Передумаете — оформите заказ в магазине заново.",
    total: "💰 Итого: {sum} сум",
    payable: "💵 К оплате: {sum} сум",
    cashback: "🎁 Кэшбэк: −{sum} сум",
  },
};

function customerOrderText(lang, key, order, env, withItems) {
  const NL = String.fromCharCode(10);
  const t = CUSTOMER_ORDER_TEXTS[lang === "ru" ? "ru" : "uz"];
  const fill = (tpl, vars) => String(tpl).replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m));
  let detail = "";
  if (withItems) {
    const items = orderItemLines(order).replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&amp;/g, "&");
    if (items) detail += NL + NL + "🛒" + NL + items.slice(0, 2500);
  }
  if (Number(order.total) > 0) {
    detail += NL + NL + fill(t.total, { sum: fmtSomW(order.total) });
    const cb = Number(order.cashbackUsed) || 0;
    if (cb > 0) {
      detail += NL + fill(t.cashback, { sum: fmtSomW(cb) });
      detail += NL + fill(t.payable, { sum: fmtSomW(order.payable != null ? order.payable : Number(order.total) - cb) });
    }
  }
  return fill(t[key], {
    NL,
    code: String(order.code || order.id || ""),
    detail,
    phone: String((env && env.SHOP_PHONE) || "+998 88 289 30 30"),
  });
}

async function telegramCall(env, method, payload) {
  try {
    const response = await fetch("https://api.telegram.org/bot" + env.BOT_TOKEN + "/" + method, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    let data = null;
    try { data = await response.json(); } catch (_) {}
    if (response.ok && data && data.ok === true) return { ok: true, result: data.result };
    const error = data && data.description ? String(data.description).slice(0, 200) : "HTTP " + response.status;
    // 400/403 — qayta urinish yordam bermaydi (chat yo'q, bot bloklangan, xabar
    // o'chirilgan). 429/5xx — vaqtinchalik, keyinroq qayta uriladi.
    return { ok: false, permanent: response.status === 400 || response.status === 403, error };
  } catch (err) {
    const error = String((err && err.message) || "tarmoq xatosi").slice(0, 200);
    // fetch o'zi xato tashladi: so'rov Telegram'ga yetib bordimi — NOMA'LUM
    // (`uncertain`). Istisno — subrequest limiti: u so'rovni umuman jo'natmaydi.
    return { ok: false, permanent: false, uncertain: !/too many subrequests/i.test(error), error };
  }
}

async function customerLang(ctx, token, uid) {
  try {
    const lang = await rtdbGet(ctx.dbUrl, "users/" + uid + "/profile/lang", token);
    return lang === "ru" ? "ru" : "uz";
  } catch (_) {
    return "uz";
  }
}

async function deliverOrderOutbox(ctx, token, env, outboxKey) {
  if (!env.BOT_TOKEN) return { state: "unconfigured" };
  if (!/^[A-Za-z0-9_-]{1,260}$/.test(String(outboxKey || ""))) throw httpError(400, "outboxKey noto'g'ri");
  const path = "notification_outbox/" + outboxKey;
  const lease = randomOwnerToken();
  const now = Date.now();
  const claim = await rtdbEtagMutate(ctx.dbUrl, path, token, (cur) => {
    if (!cur || (cur.type !== "order_created" && cur.type !== "order_status")) return { abort: true, result: { state: "missing" } };
    if (cur.delivered === true) {
      if (cur.retryAt != null) {
        const fixed = cloneJson(cur);
        delete fixed.retryAt;
        return { value: fixed, result: { state: "delivered" } };
      }
      return { abort: true, result: { state: "delivered" } };
    }
    if (Number(cur.leaseUntil) > now) return { abort: true, result: { state: "busy" } };
    // Voz kechish qarori FAQAT shu yerda (bot o'zi filtrlamaydi): urinishlar
    // tugagan yoki hodisa juda eski bo'lsa — retryAt o'chiriladi va hodisa
    // watchdog indeksidan butunlay chiqadi (oynani abadiy band qilmaydi).
    if ((Number(cur.attempts) || 0) >= ORDER_RETRY_MAX_ATTEMPTS ||
        (Number(cur.createdAt) > 0 && now - Number(cur.createdAt) > 7 * 24 * 3600 * 1000)) {
      const dead = cloneJson(cur);
      dead.state = "gave_up";
      delete dead.retryAt;
      dead.leaseUntil = 0;
      return { value: dead, result: { state: "gave_up" } };
    }
    const next = cloneJson(cur);
    next.lease = lease;
    next.leaseUntil = now + ORDER_NOTIFY_LEASE_MS;
    next.attempts = (Number(cur.attempts) || 0) + 1;
    next.state = "sending";
    return { value: next, result: { state: "claimed", event: next } };
  });
  if (!claim.result || claim.result.state !== "claimed") return claim.result || { state: "unknown" };
  const event = claim.result.event;
  const done = event.done && typeof event.done === "object" ? cloneJson(event.done) : {};
  const errors = [];
  let retry = false;
  const record = (key, res) => {
    if (res.ok) done[key] = true;
    else if (res.permanent) done[key] = "err: " + res.error;
    else { retry = true; errors.push(key + ": " + res.error); }
  };
  // 🔒 MIJOZ XABARI — KO'PI BILAN BIR MARTA. Ilgari "yuborildi" belgisi faqat
  //    oxirgi (yakuniy) yozuvda saqlanardi. Yakuniy yozuv yo'qolsa (subrequest
  //    limiti, fon vazifasining vaqt chegarasi, tarmoq) watchdog 1.5-2.5
  //    daqiqadan keyin xabarni QAYTA yuborardi — mijozga bir xil xabar ikki
  //    marta kelardi. Endi yuborishdan OLDIN bazaga "sending" yoziladi va
  //    keyingi urinishlar uni ko'rib qayta yubormaydi. Belgi yozilmasa — bu
  //    safar yubormaymiz (keyingi urinish yuboradi).
  // Claim one bounded wave of recipients with a single conditional write.
  // Dispatch the entire claimed wave immediately (no serial awaits before send).
  // This preserves at-most-once markers without exhausting the Worker budget.
  const claimNoticeWave = async (keys) => {
    if (!keys.length) return [];
    try {
      const marked = await rtdbEtagMutate(ctx.dbUrl, path, token, (cur) => {
        if (!cur || cur.lease !== lease || Number(cur.leaseUntil) <= Date.now())
          return { abort: true, result: { state: "lease_lost" } };
        const next = cloneJson(cur);
        next.done = { ...(next.done || {}) };
        const claimedKeys = [], existing = {};
        for (const key of keys) {
          if (next.done[key]) existing[key] = next.done[key];
          else { next.done[key] = "sending"; claimedKeys.push(key); }
        }
        const result = { state: "marked", claimedKeys, existing };
        return claimedKeys.length ? { value: next, result } : { abort: true, result };
      });
      if (marked.result && marked.result.state === "marked") {
        Object.assign(done, marked.result.existing);
        for (const key of marked.result.claimedKeys) done[key] = "sending";
        return marked.result.claimedKeys;
      }
      retry = true;
      errors.push("notice wave: lease yo'qotildi");
    } catch (_) {
      retry = true;
      errors.push("notice wave: belgi yozilmadi");
    }
    return [];
  };
  const performClaimedNotice = async (key, send, onSent) => {
    const res = await send();
    if (res.ok) {
      if (onSent) {
        try {
          await onSent(res);
        } catch (_) {
          // Telegram already accepted the message. Never repeat a send just
          // because storing its ID failed. Keep explicit reconciliation state.
          done[key] = "uncertain: message ID projection failed";
          errors.push(key + ": message ID projection failed");
          return;
        }
      }
      done[key] = true;
    }
    else if (res.permanent) done[key] = "err: " + res.error;
    else if (res.uncertain) done[key] = "uncertain: " + res.error;
    else {
      // A known rejection may retry. If final persistence fails, the durable
      // sending marker remains ambiguous and requires reconciliation.
      delete done[key];
      retry = true;
      errors.push(key + ": " + res.error);
    }
  };
  const sendNoticeOnce = async (key, send) => {
    const claimed = await claimNoticeWave([key]);
    if (claimed.includes(key)) await performClaimedNotice(key, send);
  };
  const sendCustomerOnce = (payload) => sendNoticeOnce("customer", () => telegramCall(env, "sendMessage", payload));
  let cleanupOrder = null;

  try {
    const order = await rtdbGet(ctx.dbUrl, "orders/" + event.orderKey, token);
    if (order && typeof order === "object") cleanupOrder = order;
    if (!order || typeof order !== "object") {
      done.order = "err: buyurtma topilmadi";
    } else {
      const short = await orderShortKey(event.orderKey);
      await rtdbCreateIfNull(
        ctx.dbUrl, "order_tg_index/" + short,
        { orderKey: event.orderKey, uid: String(order.uid), orderId: String(order.id) },
        token,
        (v) => v && v.orderKey === event.orderKey
      );
      const tgState = (await rtdbGet(ctx.dbUrl, "order_tg/" + event.orderKey, token)) || {};
      const msgs = tgState.msgs && typeof tgState.msgs === "object" ? { ...tgState.msgs } : {};
      const status = String(order.status || "kutilmoqda");
      const card = orderAdminCardText(order, event);
      const keyboard = orderAdminKeyboard(status, short);
      const admins = getAdminIds(env).filter(isTelegramChatId);
      const uid = String(order.uid || event.uid || "");

      const superseded = event.type === "order_status" && String(event.status || "") !== status;
      if (superseded) {
        // A later canonical state already exists. Don't send an old status
        // or re-edit current cards using stale event actor information.
        // Keep the record terminal and explicitly distinguish it from delivery.
        for (const adminId of admins) {
          const key = "card_" + adminId;
          if (!done[key]) done[key] = "skip: superseded";
        }
        if (!done.customer) done.customer = "skip: superseded";
      } else if (event.type === "order_created") {
        const pendingAdmins = [];
        for (const adminId of admins) {
          const key = "admin_" + adminId;
          if (msgs[adminId]) { done[key] = true; continue; }
          if (!done[key]) pendingAdmins.push(adminId);
        }
        // Keep the wave bounded. Each recipient still gets its own durable
        // marker and immediate message ID projection.
        for (let offset = 0; offset < pendingAdmins.length; offset += 3) {
          const wave = pendingAdmins.slice(offset, offset + 3);
          const claimed = new Set(await claimNoticeWave(wave.map(id => "admin_" + id)));
          await Promise.all(wave.filter(id => claimed.has("admin_" + id)).map(adminId =>
            performClaimedNotice("admin_" + adminId,
              () => adminCardSend(env, "sendMessage", { chat_id: adminId }, card, keyboard),
              async (res) => {
                if (!res.result || res.result.message_id == null) throw new Error("missing message ID");
                await rtdbPatch(ctx.dbUrl, "order_tg/" + event.orderKey + "/msgs", { [adminId]: res.result.message_id }, token);
                msgs[adminId] = res.result.message_id;
              })));
        }
        if (!done.customer) {
          if (status !== "kutilmoqda") done.customer = "skip: superseded";
          else if (!isTelegramChatId(uid)) done.customer = "skip";
          else {
            const lang = await customerLang(ctx, token, uid);
            await sendCustomerOnce({ chat_id: uid, text: customerOrderText(lang, "created", order, env, true) });
          }
        }
      } else {
        // Holat o'zgardi: har bir admin kartochkasini yangilaymiz (joriy holat +
        // keyingi tugmalar). Tahrir ovozsiz — admin chatida tartib saqlanadi.
        for (const adminId of admins) {
          const key = "card_" + adminId;
          if (done[key]) continue;
          let res;
          if (msgs[adminId]) {
            res = await adminCardSend(env, "editMessageText",
              { chat_id: adminId, message_id: msgs[adminId] }, card, keyboard);
            if (!res.ok && /not modified/i.test(res.error)) res = { ok: true };
          } else {
            // Kartochkasi yo'q (eski buyurtma) — tahrirlanadigan narsa yo'q.
            res = { ok: true };
          }
          record(key, res);
        }
        if (event.by === "customer") {
          // Mijoz o'zi bekor qildi — kartochka tahriri ovozsiz, shuning uchun
          // har bir adminga alohida (ovozli) xabar.
          const NL = String.fromCharCode(10);
          const alert = "⚠️ <b>Mijoz buyurtmani bekor qildi</b>" + NL + NL +
            "🧾 #" + escapeTelegramHtml(order.code || order.id) + NL +
            "👤 " + escapeTelegramHtml(order.customerName || "Mijoz") +
            (order.customerPhone ? NL + "📞 <code>" + escapeTelegramHtml(order.customerPhone) + "</code>" : "") + NL +
            "💰 " + fmtSomW(order.total) + " so'm" + NL + NL + "<i>Tovarlar omborga qaytarildi.</i>";
          const pendingAlerts = admins.filter(id => !done["alert_" + id]);
          for (let offset = 0; offset < pendingAlerts.length; offset += 3) {
            const wave = pendingAlerts.slice(offset, offset + 3);
            const claimed = new Set(await claimNoticeWave(wave.map(id => "alert_" + id)));
            await Promise.all(wave.filter(id => claimed.has("alert_" + id)).map(adminId => {
              const payload = { chat_id: adminId, text: alert, parse_mode: "HTML" };
              if (msgs[adminId]) payload.reply_parameters = { message_id: msgs[adminId], allow_sending_without_reply: true };
              return performClaimedNotice("alert_" + adminId, () => telegramCall(env, "sendMessage", payload));
            }));
          }
        }
        if (!done.customer) {
          const target = String(event.status || "");
          let key = target;
          if (target === "bekor_qilingan" && event.by === "customer") key = "self_cancel";
          else if (target === "bekor_qilingan" && event.from === "yetkazildi") key = "returned";
          if (!isTelegramChatId(uid) || !CUSTOMER_ORDER_TEXTS.uz[key] || target === "kutilmoqda") done.customer = "skip";
          else {
            const lang = await customerLang(ctx, token, uid);
            await sendCustomerOnce({ chat_id: uid, text: customerOrderText(lang, key, order, env, target === "qabul") });
          }
        }
      }
    }
  } catch (err) {
    retry = true;
    errors.push(String((err && err.message) || "xato").slice(0, 200));
  }

  const finishedAt = Date.now();
  const finalized = await rtdbEtagMutate(ctx.dbUrl, path, token, (cur) => {
    if (!cur || cur.lease !== lease) return { abort: true, result: null };
    const next = cloneJson(cur);
    next.done = done;
    next.delivered = !retry;
    // delivered means the queue is terminal, not proof that Telegram received
    // every message. Explicitly expose ambiguous and permanently failed sends.
    next.deliveryUncertain = Object.keys(done).filter(k => done[k] === "sending" || String(done[k]).startsWith("uncertain:"));
    next.deliveryFailed = Object.keys(done).filter(k => String(done[k]).startsWith("err:"));
    next.leaseUntil = 0;
    const attempts = Number(next.attempts) || 0;
    if (!retry) {
      next.state = "sent";
      delete next.retryAt;
    } else if (attempts >= ORDER_RETRY_MAX_ATTEMPTS) {
      next.state = "gave_up";
      delete next.retryAt;
    } else {
      next.state = "retry";
      next.retryAt = finishedAt + Math.min(30 * 60 * 1000, 60 * 1000 * Math.pow(2, attempts));
    }
    next.lastError = errors.length ? errors.join("; ").slice(0, 500) : null;
    next.finishedAt = finishedAt;
    return { value: next, result: null };
  });
  if (!finalized.committed) return { state: "lease_lost", errors };
  // 🧹 Xabarlardan KEYIN (eng past ustuvorlik): buyurtma/bekor qilish paytida
  //    mahsulotlarga qo'yilgan vaqtinchalik belgilarni tozalaymiz. Ular endi
  //    kerak emas (o'tish yakunlangan), lekin o'chirilmasa `products` tugunida
  //    yig'ilib, har bir mijozga yuklanardi. Byudjet tugasa — keyingi urinish
  //    yoki takroriy so'rov tozalaydi; xabarlarga ta'sir qilmaydi.
  try {
    await cleanupAfterDelivery(ctx, token, event, cleanupOrder);
  } catch (err) {
    console.error("outbox cleanup", outboxKey, String((err && err.message) || err).slice(0, 200));
  }
  return { state: retry ? "retry" : "sent", errors };
}

async function cleanupAfterDelivery(ctx, token, event, order) {
  if (!event || !order) return;
  if (event.type === "order_created") {
    if (!order.payloadHash || !Array.isArray(order.itemDetails) || !order.itemDetails.length) return;
    await cleanReservationMarkers(ctx, token, {
      orderKey: String(event.orderKey),
      payloadHash: String(order.payloadHash),
      items: order.itemDetails,
    });
  } else if (event.type === "order_status" && event.status === "bekor_qilingan") {
    await cleanRestockMarkers(ctx, token, String(event.orderKey), []);
  }
}

// Javobni kutdirmaslik uchun xabarlar `waitUntil` bilan fonda yuboriladi
// (mijoz ilovani darhol yopsa ham Worker ishni oxiriga yetkazadi).
// execCtx bo'lmasa (sinov muhiti) — promise qaytariladi va chaqiruvchi kutadi.
function scheduleOrderOutbox(execCtx, env, outboxKey) {
  if (!outboxKey) return null;
  const task = (async () => {
    try {
      const ctx = getDbContext(env);
      const token = await getAccessToken(env);
      await deliverOrderOutbox(ctx, token, env, outboxKey);
    } catch (err) {
      // Bot watchdog yetkazilmagan hodisani keyinroq qayta uradi. Jim yutmaymiz:
      // Cloudflare loglarida sababi ko'rinsin.
      console.error("order outbox", outboxKey, String((err && err.message) || err).slice(0, 200));
    }
  })();
  if (execCtx && typeof execCtx.waitUntil === "function") {
    execCtx.waitUntil(task);
    return null;
  }
  return task;
}

// notify: "inline" — xabar shu so'rovda (fonda) yuboriladi (eski ilova);
//         "split"  — javobda `deliver` kaliti qaytadi, ilova /order-deliver
//                    ni alohida chaqiradi (yangi ilova);
//         "defer"  — byudjet yetmasligi mumkin: bot watchdog yuboradi.
async function committedOrderResponse(execCtx, env, orderKey, resultBody, status, notify) {
  const order = resultBody && resultBody.order;
  const key = orderKey || (order && order.uid != null && order.id != null ? String(order.uid) + "_" + String(order.id) : "");
  const mode = notify === "split" || notify === "defer" ? notify : "inline";
  if (mode === "inline") {
    const task = scheduleOrderOutbox(execCtx, env, key);
    if (task) await task;
  }
  // notify:"server" — Mini App'ga "adminga xabarni MEN yubordim" signali
  // (eski Worker bilan moslik: bu maydon bo'lmasa ilova o'zi yuboradi).
  return json({ ...resultBody, notify: "server", deliver: mode === "split" && key ? key : undefined }, status);
}

// 📨 /order-deliver — bildirishnomani ALOHIDA so'rovda yuborish.
//    Nega: Cloudflare bepul rejasida bitta so'rovga 50 ta tashqi subrequest.
//    Buyurtma yozish (stok, cashback, proyeksiyalar) shu limitning katta
//    qismini oladi; xabarlar uchun joy qolmasa ular watchdog'gacha
//    kechikardi yoki chegarada ikki marta ketardi. Yangi ilova javobni olgach
//    shu yerni chaqiradi — yetkazish o'zining TO'LIQ byudjeti bilan ishlaydi.
//    Xavfsiz: yetkazish idempotent (yetganini qayta yubormaydi). Mijoz faqat
//    O'Z buyurtmasining hodisasini turta oladi, admin — istalganini.
async function handleOrderDeliver(request, env, execCtx) {
  try {
    const body = await readJsonBody(request);
    const outboxKey = cleanText(body.outboxKey, 260, true);
    if (!/^[A-Za-z0-9_-]{1,260}$/.test(outboxKey)) throw httpError(400, "outboxKey noto'g'ri");
    const identity = await authenticateBody(body, env);
    const isAdmin = getAdminIds(env).includes(identity.uid);
    if (!isAdmin && outboxKey.indexOf(identity.uid + "_") !== 0) throw httpError(403, "ruxsat yo'q");
    const task = scheduleOrderOutbox(execCtx, env, outboxKey);
    if (task) await task;
    return json({ ok: true, queued: true });
  } catch (err) {
    return errorResponse(err);
  }
}

// Bot watchdog: yetkazilmay qolgan buyurtma hodisasini qayta yuborish.
async function handleOrderNotify(request, env) {
  try {
    const body = await readJsonBody(request);
    const outboxKey = cleanText(body.outboxKey, 260, true);
    if (!/^[A-Za-z0-9_-]{1,260}$/.test(outboxKey)) throw httpError(400, "outboxKey noto'g'ri");
    await verifyBotAuth(body, env, "order-notify", [outboxKey]);
    const ctx = getDbContext(env);
    const token = await getAccessToken(env);
    const result = await deliverOrderOutbox(ctx, token, env, outboxKey);
    return json({ ok: true, ...result });
  } catch (err) {
    return errorResponse(err);
  }
}


function escapeTelegramHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function normalizeCustomerRegistration(body, identity) {
  const supplied = body.profile && typeof body.profile === "object" && !Array.isArray(body.profile)
    ? body.profile
    : {};
  const telegram = identity.source === "telegram";
  const claims = identity.claims && typeof identity.claims === "object" ? identity.claims : {};
  const firstName = cleanText(telegram ? claims.first_name : supplied.firstName, 80, false);
  const lastName = cleanText(telegram ? claims.last_name : supplied.lastName, 80, false);
  const suppliedName = cleanText(supplied.name, 100, false);
  const name = cleanText(
    telegram ? ([firstName, lastName].filter(Boolean).join(" ") || suppliedName || "Mijoz") : suppliedName,
    100,
    !telegram
  );
  const username = cleanText(telegram ? claims.username : supplied.username, 64, false).replace(/^@+/, "");
  const phone = cleanText(supplied.phone, 40, false);
  if (!telegram) {
    if (!phone || !/^[+0-9()\-\s]{5,40}$/.test(phone)) {
      throw httpError(400, "telefon formati noto'g'ri");
    }
  } else if (phone && !/^[+0-9()\-\s]{5,40}$/.test(phone)) {
    throw httpError(400, "telefon formati noto'g'ri");
  }
  return {
    uid: identity.uid,
    source: telegram ? "telegram" : "anonymous",
    registeredAt: Date.now(),
    name,
    firstName,
    lastName,
    username,
    phone,
    notify: true,
  };
}

function newCustomerTelegramText(registration) {
  const NL = String.fromCharCode(10);
  const lines = [
    "🆕 <b>Yangi mijoz ro'yxatdan o'tdi</b>",
    "",
    "Ism: <b>" + escapeTelegramHtml(registration.name || "Mijoz") + "</b>",
  ];
  if (registration.username) lines.push("Username: @" + escapeTelegramHtml(registration.username));
  if (registration.phone) lines.push("Telefon: <code>" + escapeTelegramHtml(registration.phone) + "</code>");
  lines.push("Manba: " + (registration.source === "telegram" ? "Telegram" : "Mini App"));
  lines.push("UID: <code>" + escapeTelegramHtml(registration.uid) + "</code>");
  return lines.join(NL);
}

async function projectNewCustomerNotification(ctx, token, registration) {
  const eventId = "new_customer_" + registration.uid;
  const event = {
    id: eventId,
    type: "new_customer",
    uid: registration.uid,
    source: registration.source,
    title: "Yangi mijoz ro'yxatdan o'tdi",
    text: registration.name + (registration.username ? " (@" + registration.username + ")" : "") +
      " — " + (registration.source === "telegram" ? "Telegram" : "Mini App"),
    createdAt: Number(registration.registeredAt) || Date.now(),
  };
  await rtdbCreateIfNull(
    ctx.dbUrl,
    "admin_notifications/" + eventId,
    event,
    token,
    (value) => value && value.id === eventId && value.uid === registration.uid && value.type === "new_customer"
  );
  return event;
}

async function sendNewCustomerTelegramOnce(ctx, token, registration, env) {
  const destination = String(env.ADMIN_ALERT_CHAT_ID || getAdminIds(env)[0] || "").trim();
  if (!env.BOT_TOKEN || !/^-?[1-9]\d{0,19}$/.test(destination)) {
    return { state: "unconfigured" };
  }
  const eventId = "new_customer_" + registration.uid;
  const claimPath = "notification_outbox/" + eventId;
  const claim = await rtdbCreateIfNull(
    ctx.dbUrl,
    claimPath,
    {
      type: "new_customer",
      uid: registration.uid,
      destination,
      state: "sending",
      claimedAt: Date.now(),
    },
    token,
    (value) => value && value.type === "new_customer" && value.uid === registration.uid
  );
  if (!claim.created) return { state: String(claim.value.state || "claimed"), duplicate: true };

  let state = "ambiguous";
  let messageId = null;
  let telegramError = "";
  try {
    const response = await fetch("https://api.telegram.org/bot" + env.BOT_TOKEN + "/sendMessage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: destination,
        text: newCustomerTelegramText(registration),
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
    });
    let data = null;
    try { data = await response.json(); } catch (_) {}
    if (response.ok && data && data.ok === true && data.result) {
      state = "sent";
      messageId = data.result.message_id == null ? null : data.result.message_id;
    } else {
      state = "failed";
      telegramError = data && data.description ? String(data.description).slice(0, 300) : "Telegram rad etdi";
    }
  } catch (err) {
    // Telegram so'rovni olgan-olmaganini bilib bo'lmaydi. Qayta yuborish
    // dublikat berishi mumkin, shuning uchun claim saqlanadi va retry qilinmaydi.
    state = "ambiguous";
    telegramError = String(err && err.message || "tarmoq xatosi").slice(0, 300);
  }

  try {
    await rtdbPatch(ctx.dbUrl, claimPath, {
      state,
      finishedAt: Date.now(),
      messageId,
      error: telegramError || null,
    }, token);
  } catch (_) {
    // Claim send'dan OLDIN yozilgan. Status proyeksiyasi ishlamasa ham qayta
    // yubormaymiz — aynan shu tartib Telegram dublikatini to'sadi.
  }
  return { state, messageId };
}

async function consumeCustomerRegistrationRate(request, identity, env, ctx, token) {
  if (identity.source === "telegram") return;
  const forwarded = String(request.headers.get("CF-Connecting-IP") || "").trim();
  const ipHash = (await sha256Hex(forwarded || "unknown")).slice(0, 40);
  const now = Date.now();
  const windowMs = 60 * 60 * 1000;
  const configured = Number(env.CUSTOMER_REGISTRATION_RATE_LIMIT || 20);
  const limit = Number.isFinite(configured) ? Math.max(1, Math.min(100, Math.floor(configured))) : 20;
  await rtdbEtagMutate(ctx.dbUrl, "registration_rate_limits/" + ipHash, token, (current) => {
    const sameWindow = current && Number(current.windowStart) > 0 &&
      now - Number(current.windowStart) < windowMs;
    const windowStart = sameWindow ? Number(current.windowStart) : now;
    const count = sameWindow ? Math.max(0, Number(current.count) || 0) : 0;
    if (count >= limit) {
      throw httpError(429, "yangi mijoz so'rovlari chegarasi tugadi", {
        retryAfter: Math.max(1, Math.ceil((windowStart + windowMs - now) / 1000)),
      });
    }
    return {
      value: { windowStart, count: count + 1, updatedAt: now },
      result: { remaining: limit - count - 1 },
    };
  });
}

function isLanguageOnlyTelegramProfile(profile) {
  if (!profile || typeof profile !== "object" || !profile.lang) return false;
  return !(profile.uid || profile.phone || profile.name || profile.firstName || profile.username ||
    Number(profile.registrationCompletedAt) > 0);
}

function isLegacyTelegramProfile(profile) {
  if (!profile || typeof profile !== "object") return false;
  // Yangi botning to'liq registration oqimi shu timestampni yozadi. Worker
  // u bilan parallel kelsa bu rollout legacy emas, haqiqiy yangi mijoz.
  if (Number(profile.registrationCompletedAt) > 0) return false;
  return !!(profile.uid || profile.phone || profile.name || profile.firstName || profile.username);
}

async function handleCustomerRegister(request, env) {
  try {
    const body = await readJsonBody(request);
    const identity = await authenticateBody(body, env);
    const proposed = normalizeCustomerRegistration(body, identity);
    const ctx = getDbContext(env);
    const token = await getAccessToken(env);
    const markerPath = "customer_registrations/" + identity.uid;
    let existingMarker = await rtdbGet(ctx.dbUrl, markerPath, token);
    let marker;
    let pendingRegistration = null;

    if (!existingMarker && identity.source !== "telegram") {
      const storedProfile = await rtdbGet(ctx.dbUrl, "users/" + identity.uid + "/profile", token);
      const storedName = cleanText(storedProfile && storedProfile.name, 100, false);
      const storedPhone = cleanText(storedProfile && storedProfile.phone, 40, false);
      if (!storedProfile || storedName !== proposed.name || storedPhone !== proposed.phone) {
        throw httpError(409, "profil serverda tasdiqlanmadi");
      }
    }

    // Rollout himoyasi: eski Mini App har ochilishda profilni update qilgan,
    // ammo marker bu relizgacha mavjud emas edi. Telegram profilini Worker
    // chaqiruvidan OLDIN tekshirib, avvaldan mavjud mijozga jim marker qo'yamiz.
    if (!existingMarker && identity.source === "telegram") {
      const existingProfile = await rtdbGet(ctx.dbUrl, "users/" + identity.uid + "/profile", token);
      const pendingPath = "customer_registration_pending/" + identity.uid;
      pendingRegistration = await rtdbGet(ctx.dbUrl, pendingPath, token);
      if (pendingRegistration && !(Number(existingProfile && existingProfile.registrationCompletedAt) > 0)) {
        return json({
          ok: true,
          suppressedIncomplete: true,
          telegram: { state: "suppressed" },
        });
      }
      if (isLanguageOnlyTelegramProfile(existingProfile)) {
        // Til tanlash browse-first oqimi hali registration emas. Alohida pending
        // marker Mini App profilni identity maydonlari bilan boyitgandan keyin ham
        // shu holatni saqlaydi; haqiqiy bot registration normal marker yarata oladi.
        const pending = await rtdbCreateIfNull(
          ctx.dbUrl,
          pendingPath,
          { uid: identity.uid, state: "incomplete", createdAt: Date.now() },
          token,
          (value) => value && value.uid === identity.uid && value.state === "incomplete"
        );
        pendingRegistration = pending.value;
        return json({
          ok: true,
          suppressedIncomplete: true,
          telegram: { state: "suppressed" },
        });
      }
      if (isLegacyTelegramProfile(existingProfile)) {
        const silent = { ...proposed, notify: false, reason: "preexisting_profile" };
        marker = await rtdbCreateIfNull(
          ctx.dbUrl,
          markerPath,
          silent,
          token,
          (value) => value && value.uid === identity.uid && value.registeredAt
        );
      }
    }

    if (!marker) {
      if (existingMarker) {
        if (!existingMarker.uid || existingMarker.uid !== identity.uid || !existingMarker.registeredAt) {
          throw httpError(409, "mijoz marker yozuvi mos emas");
        }
        marker = { created: false, value: existingMarker };
      } else {
        await consumeCustomerRegistrationRate(request, identity, env, ctx, token);
        marker = await rtdbCreateIfNull(
          ctx.dbUrl,
          markerPath,
          proposed,
          token,
          (value) => value && value.uid === identity.uid && value.registeredAt
        );
      }
    }

    const registration = marker.value;
    if (registration.notify === false) {
      return json({
        ok: true,
        duplicate: !marker.created,
        suppressedLegacy: true,
        telegram: { state: "suppressed" },
      });
    }
    if (pendingRegistration) {
      try {
        await rtdbPut(ctx.dbUrl, "customer_registration_pending/" + identity.uid, null, token);
      } catch (_) {
        // Normal registration marker authoritative; stale pending key harmless.
      }
    }
    const notification = await projectNewCustomerNotification(ctx, token, registration);
    const telegram = await sendNewCustomerTelegramOnce(ctx, token, registration, env);
    return json({
      ok: true,
      duplicate: !marker.created,
      eventId: notification.id,
      telegram,
      telegramDelivered: telegram.state === "sent",
    });
  } catch (err) {
    const response = errorResponse(err);
    if (response.status === 429) response.headers.set("Retry-After", String(err.extra && err.extra.retryAfter || 3600));
    return response;
  }
}

function consumeMessageRate(identity, isAdmin) {
  const now = Date.now();
  const windowMs = 60 * 1000;
  const limit = isAdmin ? 600 : 10; // admin: ommaviy xabar uchun (Telegram ~30/s ruxsat beradi)
  const current = messageRateLimits.get(identity);
  const bucket = !current || now - current.startedAt >= windowMs
    ? { startedAt: now, count: 0 }
    : current;
  bucket.count += 1;
  messageRateLimits.set(identity, bucket);
  if (messageRateLimits.size > 1000) {
    for (const [key, value] of messageRateLimits) {
      if (now - value.startedAt >= windowMs) messageRateLimits.delete(key);
      if (messageRateLimits.size <= 800) break;
    }
  }
  if (bucket.count > limit) {
    throw httpError(429, "juda ko'p xabar", { retryAfter: Math.max(1, Math.ceil((bucket.startedAt + windowMs - now) / 1000)) });
  }
}

async function handleDeprecatedStockCommit(request, env) {
  try {
    const body = await readJsonBody(request);
    await authenticateBody(body, env);
    return json({
      ok: false,
      stockCommit: true,
      error: "stock-commit bekor qilingan; /order-commit dan foydalaning",
    }, 410);
  } catch (err) {
    const response = errorResponse(err);
    const original = await response.json();
    return json({ ...original, stockCommit: true }, response.status);
  }
}

async function handleSendMessageSecure(request, env) {
  try {
    const body = await readJsonBody(request);
    const identity = await authenticateBody(body, env);
    const allowedFields = new Set([
      "initData", "idToken", "chat_id", "text", "parse_mode",
      "disable_web_page_preview", "disable_notification",
    ]);
    for (const key of Object.keys(body)) {
      if (!allowedFields.has(key)) throw httpError(400, "ruxsat etilmagan maydon: " + key);
    }
    const chatId = cleanText(body.chat_id, 24, true);
    if (!/^-?[1-9]\d{0,19}$/.test(chatId)) throw httpError(400, "chat_id noto'g'ri");
    const text = body.text == null ? "" : String(body.text);
    if (!text.trim() || text.length > 4096 || /[\u0000\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(text)) {
      throw httpError(400, "text noto'g'ri");
    }
    const adminIds = getAdminIds(env);
    const isAdmin = adminIds.includes(identity.uid);
    if (!isAdmin && chatId !== identity.uid && !adminIds.includes(chatId)) {
      throw httpError(403, "chat_id ga ruxsat yoq");
    }
    consumeMessageRate(identity.uid, isAdmin);
    const payload = { chat_id: chatId, text };
    if (body.parse_mode != null) {
      if (body.parse_mode !== "HTML" && body.parse_mode !== "MarkdownV2") throw httpError(400, "parse_mode noto'g'ri");
      payload.parse_mode = body.parse_mode;
    }
    if (typeof body.disable_web_page_preview === "boolean") payload.disable_web_page_preview = body.disable_web_page_preview;
    if (typeof body.disable_notification === "boolean") payload.disable_notification = body.disable_notification;
    if (!env.BOT_TOKEN) throw httpError(500, "BOT_TOKEN sozlanmagan");
    const telegram = await fetch("https://api.telegram.org/bot" + env.BOT_TOKEN + "/sendMessage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    let data;
    try { data = await telegram.json(); } catch (_) { data = null; }
    if (!telegram.ok || !data || data.ok !== true) {
      throw httpError(502, "Telegram xabarni qabul qilmadi", {
        telegramStatus: telegram.status,
        telegramError: data && data.description ? String(data.description).slice(0, 300) : undefined,
      });
    }
    return json(data);
  } catch (err) {
    const response = errorResponse(err);
    if (response.status === 429) response.headers.set("Retry-After", String(err.extra && err.extra.retryAfter || 60));
    return response;
  }
}

// ===================== 📱 Ilovaga Telegram orqali kirish =====================
// Ilova tasodifiy `nonce` (32 hex) yaratib t.me/<bot>?start=login_<nonce> ni
// ochadi. Bot mijoz «✅ Ha, kirish» ni bosganda `tg_login/<nonce>` ga
// { uid: TelegramID, name, at } yozadi. Ilova shu endpoint'ni so'rab turadi:
// yozuv paydo bo'lsa u BIR MARTA o'qiladi (o'chiriladi) va Telegram ID uchun
// Firebase custom token qaytariladi — ilova mini app bilan AYNAN bir hisobga
// kiradi (profil rasmi, buyurtmalar, keshbek umumiy bo'ladi).
// Xavfsizlik: nonce 128-bit tasodifiy, faqat ilovada bo'ladi; bot tasdiq
// tugmasi va ilovadagi 4 xonali kodni ko'rsatadi; yozuv 10 daqiqada eskiradi;
// `tg_login` mijozlar uchun o'qib/yozib bo'lmaydi (database.rules.json).
const TG_LOGIN_TTL_MS = 10 * 60 * 1000;
async function handleTgLoginPoll(request, env) {
  try {
    const body = await readJsonBody(request);
    const nonce = String(body.nonce || "");
    if (!/^[0-9a-f]{32}$/.test(nonce)) return json({ ok: false, error: "nonce noto'g'ri" }, 400);
    const ctx = getDbContext(env);
    const token = await getAccessToken(env);
    const path = "tg_login/" + nonce;
    const got = await rtdbGetEtag(ctx.dbUrl, path, token);
    const rec = got && got.value;
    if (!rec || typeof rec !== "object") {
      // 🔢 Raqam bo'yicha kirish (/login-phone): mijoz Telegram'da «Men emasman»
      //    ni bosgan yoki noto'g'ri raqamni tanlagan bo'lsa — ilova kutib
      //    qolmasin, darhol sababini ko'rsatsin.
      if (body.match === true) {
        const req = await rtdbGet(ctx.dbUrl, "tg_login_req/" + nonce, token);
        if (req && typeof req === "object") {
          const st = String(req.state || "");
          if (st === "no" || st === "bad" || st === "unreachable") {
            return json({ ok: false, denied: true, reason: st }, 403);
          }
          if (!(Number(req.at) > Date.now() - LOGIN_REQ_TTL_MS)) return json({ ok: false, error: "eskirgan" }, 410);
        }
      }
      return json({ ok: true, pending: true });
    }
    // Bir martalik: avval o'chiramiz (ETag bilan — ikki so'rov bir yozuvni ishlata olmaydi)
    const del = await rtdbPut(ctx.dbUrl, path, null, token, got.etag);
    if (!del.ok) return json({ ok: true, pending: true });   // boshqa so'rov allaqachon ishlatdi
    if (!(Number(rec.at) > Date.now() - TG_LOGIN_TTL_MS)) return json({ ok: false, error: "eskirgan" }, 410);
    const uid = requireSafeUid(rec.uid, 400);
    if (!/^\d{3,20}$/.test(uid)) return json({ ok: false, error: "uid noto'g'ri" }, 400);
    await assertNotBlocked(uid, env);
    const customToken = await createFirebaseCustomToken(uid, env);
    if (body.match === true) {
      try { await rtdbPut(ctx.dbUrl, "tg_login_req/" + nonce, null, token); } catch (_) {}
    }
    return json({
      ok: true, token: customToken, uid, name: String(rec.name || "").slice(0, 80),
      // Bot raqami tasdiqlanganini biladi — ilova keyingi qadamni shunga qarab ko'rsatadi.
      phoneVerified: rec.phoneVerified === true,
    });
  } catch (e) {
    return errorResponse(e);
  }
}

// =====================================================================
//  🪪 YAGONA HISOB — Telegram ID = mijozning ASOSIY hisobi
// ---------------------------------------------------------------------
//  Muammo: mijoz Telegram'da (uid = Telegram ID), ilova/saytda esa anonim
//  yoki telefon+parol (uid = Firebase tasodifiy ID) bilan kirardi —
//  buyurtma, keshbek, savat va storis javoblari 2-3 hisobga bo'linardi,
//  admin ilovadan yozgan mijozga javob bera olmasdi.
//
//  Yechim (barcha bot/Worker/qoidalar allaqachon Telegram ID'ga tayanadi):
//    • /phone-verify — Mini App `requestContact` javobi Telegram imzosi
//      bilan tekshiriladi: `phone_index/<raqam>` = Telegram ID. (Bot ham
//      kontakt xabarini `user_id == from.id` bo'lsa xuddi shunday yozadi.)
//    • /login-phone — ilova/sayt: raqam kiritiladi. Raqam Telegram'ga
//      bog'langan bo'lsa bot o'sha Telegram hisobiga 3 ta 2 xonali tugma
//      yuboradi; ekrandagi raqam tanlansa bot `tg_login/<nonce>` yozadi va
//      /tg-login-poll AYNAN Telegram hisobi uchun custom token beradi.
//      Noto'g'ri raqam yoki «Men emasman» — so'rov darhol yopiladi.
//    • /merge-legacy — eski hisobni Telegram hisobiga KO'CHIRADI. Ikkala
//      hisob ham isbotlanishi SHART: Telegram (initData yoki Telegram
//      uid'li idToken) + eski hisobning o'z idToken'i. Yoki admin.
//    • /session — eski sessiya birlashtirilgan bo'lsa Telegram hisobi
//      tokenini beradi: mijozning boshqa qurilmalari o'zi ko'chadi.
//  Xavfsizlik: indeks, so'rov, redirect va limit tugunlari faqat serverga
//  ochiq (database.rules.json). Raqamning o'zi hisobga kirish huquqini
//  BERMAYDI — har doim Telegram'dagi tasdiq kerak.
// =====================================================================
const LOGIN_REQ_TTL_MS = 10 * 60 * 1000;
const PUSH_CHARS = "-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz";
const redirectCache = new Map();

function isTgUid(value) {
  return /^[1-9]\d{2,19}$/.test(String(value == null ? "" : value));
}

// "+998 90 123-45-67", "901234567", "998901234567" -> "998901234567".
// Bot (account_ops.phone_digits) va ilova (digitsOf) bilan bir xil.
function phoneDigits(value) {
  const d = String(value == null ? "" : value).replace(/[^0-9]/g, "");
  if (d.length === 9) return "998" + d;
  if (d.length >= 10 && d.length <= 15) return d;
  return "";
}

function maskPhone(digits) {
  const d = String(digits || "");
  if (d.length === 12 && d.indexOf("998") === 0) return "+998 " + d.slice(3, 5) + " *** ** " + d.slice(10);
  if (d.length < 7) return "+" + d;
  return "+" + d.slice(0, d.length - 6) + " *** " + d.slice(-2);
}

function plainObj(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

// RTDB raqamli kalitli tugunni (masalan savat: mahsulot id -> soni) MASSIV
// qilib qaytarishi mumkin. Ikkala shaklni ham {kalit: qiymat} ga keltiramiz.
function asMap(value) {
  if (Array.isArray(value)) {
    const out = {};
    value.forEach((v, i) => { if (v != null) out[String(i)] = v; });
    return out;
  }
  return plainObj(value);
}

function numOf(value) {
  return Math.max(0, Number(value) || 0);
}

// Firebase push() kalitiga o'xshash: vaqt bo'yicha tartiblanadi (8 belgi vaqt
// + 12 belgi tasodif). Kalitni oldindan bilish bir nechta yo'lni BITTA atomik
// PATCH bilan yozishga imkon beradi (subrequest tejaladi).
function pushId() {
  let now = Date.now();
  let time = "";
  for (let i = 0; i < 8; i++) {
    time = PUSH_CHARS.charAt(now % 64) + time;
    now = Math.floor(now / 64);
  }
  const rnd = new Uint8Array(12);
  crypto.getRandomValues(rnd);
  let tail = "";
  for (let i = 0; i < 12; i++) tail += PUSH_CHARS.charAt(rnd[i] % 64);
  return time + tail;
}

async function rtdbQuery(dbUrl, path, params, token) {
  const qs = Object.keys(params).map((k) => encodeURIComponent(k) + "=" + encodeURIComponent(params[k])).join("&");
  let response;
  try {
    response = await fetch(rtdbUrl(dbUrl, path) + "?" + qs, { headers: { Authorization: "Bearer " + token } });
  } catch (_) {
    throw httpError(503, "RTDB tarmoq xatosi", { retryable: true });
  }
  if (!response.ok) throw httpError(502, "RTDB so'rov xatosi", { dbStatus: response.status });
  return await response.json();
}

function keyRange(prefix) {
  return { orderBy: '"$key"', startAt: JSON.stringify(prefix), endAt: JSON.stringify(prefix + "\uf8ff") };
}

async function clientIpHash(request) {
  const ip = String(request.headers.get("CF-Connecting-IP") || "").trim();
  return (await sha256Hex("login-ip|" + (ip || "unknown"))).slice(0, 32);
}

// Kirish urinishlari chegarasi (barcha isolate'lar uchun umumiy, ETag-CAS).
async function consumeLoginRate(ctx, token, key, limit, windowMs) {
  const now = Date.now();
  await rtdbEtagMutate(ctx.dbUrl, "login_rate/" + key, token, (current) => {
    const same = current && Number(current.windowStart) > 0 && now - Number(current.windowStart) < windowMs;
    const windowStart = same ? Number(current.windowStart) : now;
    const count = same ? Math.max(0, Number(current.count) || 0) : 0;
    if (count >= limit) {
      throw httpError(429, "juda ko'p urinish — birozdan keyin qayta urinib ko'ring", {
        retryAfter: Math.max(1, Math.ceil((windowStart + windowMs - now) / 1000)),
      });
    }
    return { value: { windowStart, count: count + 1, updatedAt: now }, result: null };
  });
}

// Mini App `requestContact` javobi — initData bilan bir xil HMAC
// (secret = HMAC("WebAppData", BOT_TOKEN)). Ichida `contact` JSON bo'ladi.
async function verifyTelegramContact(raw, botToken) {
  if (!botToken) return { ok: false, error: "BOT_TOKEN sozlanmagan" };
  if (typeof raw !== "string" || !raw || raw.length > 4096) return { ok: false, error: "contact yoq" };
  const params = new URLSearchParams(raw);
  const hash = String(params.get("hash") || "");
  if (!/^[0-9a-f]{64}$/.test(hash)) return { ok: false, error: "hash yoq" };
  params.delete("hash");
  const NL = String.fromCharCode(10);
  const pairs = [];
  for (const [k, v] of params) pairs.push(k + "=" + v);
  pairs.sort();
  const enc = new TextEncoder();
  const secretKey = await hmacSha256(enc.encode("WebAppData"), enc.encode(botToken));
  const computed = toHex(await hmacSha256(secretKey, enc.encode(pairs.join(NL))));
  if (!constantTimeEqual(computed, hash)) return { ok: false, error: "imzo mos kelmadi" };
  const authDate = parseInt(params.get("auth_date") || "0", 10);
  const now = Math.floor(Date.now() / 1000);
  if (!authDate || authDate > now + CLOCK_SKEW_SECONDS || now - authDate > TELEGRAM_INIT_MAX_AGE) {
    return { ok: false, error: "contact eskirgan" };
  }
  let contact = null;
  try { contact = JSON.parse(params.get("contact") || "null"); } catch (_) { contact = null; }
  if (!contact || typeof contact !== "object" || !contact.phone_number || contact.user_id == null) {
    return { ok: false, error: "contact noto'g'ri" };
  }
  return { ok: true, contact };
}

async function readRedirect(uid, env) {
  const key = String(uid || "");
  const now = Date.now();
  const hit = redirectCache.get(key);
  if (hit && hit.v && hit.exp > now) return hit.v;
  let rec, merge;
  try {
    const ctx = getDbContext(env);
    const token = await getAccessToken(env);
    [rec, merge] = await Promise.all([
      rtdbGet(ctx.dbUrl, "uid_redirect/" + key, token),
      rtdbGet(ctx.dbUrl, "account_merges/" + key, token),
    ]);
  } catch (_) {
    throw httpError(503, "hisob holatini tekshirib bo'lmadi", { retryable: true });
  }
  if (rec && (!rec.to || !isTgUid(rec.to))) {
    throw httpError(503, "hisob yo'naltirishi noto'g'ri", { retryable: true });
  }
  const to = rec ? String(rec.to) : "";
  if (!to && merge && merge.state === "processing") {
    throw httpError(409, "hisob birlashtirilmoqda", { retryable: true });
  }
  // Never cache a negative lookup: another isolate can start a merge at any time.
  if (to) {
    if (redirectCache.size > 5000) redirectCache.clear();
    redirectCache.set(key, { v: to, exp: now + 30 * 1000 });
  }
  return to;
}

async function assertNotRedirected(uid, env) {
  if (isTgUid(uid)) return;
  const to = await readRedirect(uid, env);
  if (to) throw httpError(409, "hisob Telegram hisobiga birlashtirilgan — ilovani qayta oching", { redirect: true });
}

// Tasdiqlangan raqamni Telegram hisobiga bog'laydi (bitta atomik PATCH).
async function linkVerifiedPhone(ctx, token, uid, digits, src) {
  const [profile, pw] = await Promise.all([
    rtdbGet(ctx.dbUrl, "users/" + uid + "/profile", token),
    rtdbGet(ctx.dbUrl, "phone_pw/" + digits, token),
  ]);
  const now = Date.now();
  const updates = {};
  updates["phone_index/" + digits] = { uid, at: now, src };
  updates["users/" + uid + "/verify"] = { phone: "+" + digits, at: now, src };
  // Profil raqami bo'sh bo'lsa to'ldiramiz. Profil umuman bo'lmasa tegmaymiz
  // (aks holda yangi mijoz «eski» deb hisoblanib, admin xabari jim qolardi).
  if (profile && typeof profile === "object" && !profile.phone) {
    updates["users/" + uid + "/profile/phone"] = "+" + digits;
  }
  await rtdbPatch(ctx.dbUrl, "", updates, token);
  let legacy = null;
  const pwUid = pw && typeof pw === "object" && typeof pw.uid === "string" ? pw.uid : "";
  if (pwUid && !isTgUid(pwUid) && pwUid !== uid) {
    const redirect = await rtdbGet(ctx.dbUrl, "uid_redirect/" + pwUid, token);
    if (!redirect) legacy = { method: "password", phone: "+" + digits };
  }
  return { legacy };
}

// ---------- /session : eski sessiya -> (birlashtirilgan bo'lsa) Telegram hisobi ----------
async function handleSession(request, env) {
  try {
    const body = await readJsonBody(request);
    if (typeof body.idToken !== "string" || !body.idToken) throw httpError(401, "idToken kerak");
    const claims = await verifyFirebaseIdToken(body.idToken, env);
    const uid = requireSafeUid(claims.sub, 401);
    if (isTgUid(uid)) {
      await assertNotBlocked(uid, env);
      return json({ ok: true, uid, kind: "telegram" });
    }
    const ctx = getDbContext(env);
    const token = await getAccessToken(env);
    const email = String(claims.email || "").toLowerCase();
    const m = email.match(/^(\d{9,15})@tel\.avtoa1\.app$/);
    const digits = m ? phoneDigits(m[1]) : "";
    const [to, pw] = await Promise.all([
      readRedirect(uid, env),
      digits ? rtdbGet(ctx.dbUrl, "phone_pw/" + digits, token) : Promise.resolve(null),
    ]);
    if (!to) await assertNotBlocked(uid, env);
    // Parolli hisob indeksi: Telegram'dagi mijoz raqamini tasdiqlaganda
    // «ilovada ham hisobingiz bor — birlashtiraymi?» deyish uchun.
    if (digits && !to && !(pw && pw.uid === uid)) {
      try { await rtdbPut(ctx.dbUrl, "phone_pw/" + digits, { uid, at: Date.now() }, token); } catch (_) {}
    }
    if (to) {
      await assertNotBlocked(to, env);
      const customToken = await createFirebaseCustomToken(to, env);
      return json({ ok: true, uid, kind: "legacy", redirect: { uid: to, token: customToken } });
    }
    return json({ ok: true, uid, kind: "legacy", phone: digits ? "+" + digits : "" });
  } catch (e) {
    return errorResponse(e);
  }
}

// ---------- /login-phone : raqam -> Telegram'da raqamni tanlash ----------
async function handleLoginPhone(request, env) {
  try {
    const body = await readJsonBody(request);
    const nonce = String(body.nonce || "");
    if (!/^[0-9a-f]{32}$/.test(nonce)) throw httpError(400, "nonce noto'g'ri");
    const digits = phoneDigits(body.phone);
    if (!digits) throw httpError(400, "telefon formati noto'g'ri");
    const ctx = getDbContext(env);
    const token = await getAccessToken(env);
    await consumeLoginRate(ctx, token, "ip_" + (await clientIpHash(request)), 20, 60 * 60 * 1000);
    const [index, pw] = await Promise.all([
      rtdbGet(ctx.dbUrl, "phone_index/" + digits, token),
      rtdbGet(ctx.dbUrl, "phone_pw/" + digits, token),
    ]);
    const target = index && typeof index === "object" && isTgUid(index.uid) ? String(index.uid) : "";
    const hasPw = !!(pw && typeof pw === "object" && pw.uid);
    if (!target) {
      // Raqam Telegram'ga bog'lanmagan: parolli hisob bo'lsa — parol bilan,
      // aks holda «Telegram orqali kirish» (bot keyin raqamni so'raydi).
      return json({ ok: true, method: hasPw ? "password" : "telegram", phone: "+" + digits });
    }
    // Bitta raqamga 15 daqiqada 5 ta so'rov — begona odam mijozni
    // Telegram xabarlari bilan ko'mib tashlay olmaydi.
    await consumeLoginRate(ctx, token, "ph_" + digits, 5, 15 * 60 * 1000);
    await assertNotBlocked(target, env);

    const codes = [];
    const rnd = new Uint8Array(24);
    crypto.getRandomValues(rnd);
    for (let i = 0; i < rnd.length && codes.length < 3; i++) {
      const c = String(10 + (rnd[i] % 90));
      if (codes.indexOf(c) === -1) codes.push(c);
    }
    for (let n = 10; codes.length < 3; n++) if (codes.indexOf(String(n)) === -1) codes.push(String(n));
    const code = codes[rnd[23] % 3];
    const now = Date.now();
    await rtdbCreateIfNull(ctx.dbUrl, "tg_login_req/" + nonce,
      { uid: target, code, codes, state: "sent", at: now, phone: digits },
      token, () => false);

    const NL = String.fromCharCode(10);
    const text = "🔐 <b>Avto A1 ga kirish</b>" + NL + NL +
      "<b>" + escapeTelegramHtml(maskPhone(digits)) + "</b> raqami bilan ilova yoki saytga kirilmoqda." + NL + NL +
      "Bu siz bo'lsangiz — <b>ekrandagi raqamni</b> tanlang 👇" + NL +
      "Siz bo'lmasangiz — «❌ Men emasman» ni bosing va hech kimga raqam aytmang.";
    const keyboard = {
      inline_keyboard: [
        codes.map((c) => ({ text: c, callback_data: "tgl:p:" + nonce + ":" + c })),
        [{ text: "❌ Men emasman", callback_data: "tgl:no:" + nonce }],
      ],
    };
    const sent = await telegramCall(env, "sendMessage", {
      chat_id: target, text, parse_mode: "HTML", reply_markup: keyboard, disable_web_page_preview: true,
    });
    if (!sent.ok) {
      try { await rtdbPatch(ctx.dbUrl, "tg_login_req/" + nonce, { state: "unreachable" }, token); } catch (_) {}
      // 403 — mijoz botni bloklagan/o'chirgan: Telegram havolasi orqali kirsin.
      if (sent.permanent) return json({ ok: true, method: "telegram", reason: "unreachable", phone: "+" + digits });
      throw httpError(503, "Telegram'ga yuborilmadi — qayta urinib ko'ring", { retryable: true });
    }
    return json({ ok: true, method: "match", code, ttl: LOGIN_REQ_TTL_MS, phone: maskPhone(digits) });
  } catch (e) {
    const response = errorResponse(e);
    if (response.status === 429) response.headers.set("Retry-After", String(e.extra && e.extra.retryAfter || 900));
    return response;
  }
}

// ---------- /phone-verify : Mini App requestContact -> raqam indeksi ----------
async function handlePhoneVerify(request, env) {
  try {
    const body = await readJsonBody(request);
    const identity = await authenticateBody(body, env);
    if (!isTgUid(identity.uid)) throw httpError(403, "faqat Telegram hisobi");
    const verified = await verifyTelegramContact(body.contact, env.BOT_TOKEN);
    if (!verified.ok) throw httpError(401, verified.error);
    if (String(verified.contact.user_id) !== identity.uid) throw httpError(403, "bu sizning raqamingiz emas");
    const digits = phoneDigits(verified.contact.phone_number);
    if (!digits) throw httpError(400, "telefon formati noto'g'ri");
    const ctx = getDbContext(env);
    const token = await getAccessToken(env);
    const result = await linkVerifiedPhone(ctx, token, identity.uid, digits, "webapp");
    return json({ ok: true, phone: "+" + digits, legacy: result.legacy });
  } catch (e) {
    return errorResponse(e);
  }
}

// ---------- /merge-legacy : eski hisob -> Telegram hisobi ----------
async function handleMergeLegacy(request, env) {
  try {
    const body = await readJsonBody(request);
    let fromUid;
    let toUid;
    let by;
    if (body.from != null || body.to != null) {
      // 👔 Admin rejimi: admin mijoz bilan gaplashib, ikkala hisobni ko'rsatadi.
      const from = requireSafeUid(cleanText(body.from, 128, true), 400);
      const to = requireSafeUid(cleanText(body.to, 128, true), 400);
      const identity = body.botAuth != null
        ? await verifyBotAuth(body, env, "merge-legacy", [from, to])
        : await authenticateBody(body, env);
      if (!getAdminIds(env).includes(identity.uid)) throw httpError(403, "faqat admin");
      fromUid = from;
      toUid = to;
      by = { role: "admin", uid: identity.uid };
    } else {
      // 👤 Mijozning o'zi: Telegram hisobi + eski hisobning o'z tokeni.
      const identity = await authenticateBody(body, env);
      if (!isTgUid(identity.uid)) throw httpError(403, "avval Telegram hisobi bilan kiring");
      if (typeof body.legacyIdToken !== "string" || !body.legacyIdToken) throw httpError(400, "legacyIdToken kerak");
      const legacy = await verifyFirebaseIdToken(body.legacyIdToken, env);
      fromUid = requireSafeUid(legacy.sub, 401);
      toUid = identity.uid;
      by = { role: "owner", uid: identity.uid };
    }
    if (isTgUid(fromUid)) throw httpError(400, "faqat eski (Telegram'siz) hisob birlashtiriladi");
    if (!isTgUid(toUid)) throw httpError(400, "maqsad Telegram hisobi bo'lishi kerak");
    const ctx = getDbContext(env);
    const token = await getAccessToken(env);
    const result = await mergeAccounts(ctx, token, env, fromUid, toUid, by);
    return json({ ok: true, ...result });
  } catch (e) {
    return errorResponse(e);
  }
}

// Ikki qiymatni (massiv/obyekt) takrorsiz BITTA massivga birlashtiradi.
function unionList(first, second, limit) {
  const out = [];
  const seen = new Set();
  const add = (list) => {
    const values = Array.isArray(list) ? list : Object.keys(plainObj(list)).map((k) => list[k]);
    for (const v of values) {
      if (v == null) continue;
      const sig = JSON.stringify(v);
      if (seen.has(sig)) continue;
      seen.add(sig);
      out.push(v);
    }
  };
  add(first);
  add(second);
  return limit && out.length > limit ? out.slice(0, limit) : out;
}

function safeChildKey(value) {
  const s = String(value == null ? "" : value);
  return /^[A-Za-z0-9_-]{1,80}$/.test(s) ? s : "";
}

/* ---------------------------------------------------------------------
   mergeAccounts(from -> to)
   Bepul rejadagi 50 subrequest chegarasiga sig'ishi uchun:
     ~11 ta parallel o'qish (indeksli so'rovlar bilan) + loyalty ETag (2)
     + BITTA atomik ko'p yo'lli PATCH + proyeksiya (2) + Telegram (1).
   Tartib (qayta urinishga chidamli):
     1) keshbek: `to` hisobiga `merge_<from>` amali bilan qo'shiladi
        (idempotent — qayta urinishda ikki marta qo'shilmaydi);
     2) buyurtmalar (markaziy yozuv, holat mashinasi, admin kartochkalari,
        tugma indeksi, yetkazilmagan xabarlar, chat), profil, savat ... va
        `uid_redirect` BITTA PATCH bilan yoziladi; eski tugunlar o'chadi.
   Holat o'zgarishi yoki buyurtma yozish ayni paytda bajarilayotgan bo'lsa
   — 409 (qisman ko'chirish xavfi bo'lmasin).
   --------------------------------------------------------------------- */
async function mergeAccounts(ctx, token, env, from, to, by) {
  const now = Date.now();
  const [fromUser, toUser, ordersRaw, statesRaw, tgRaw, outboxRaw, chatsRaw, attemptsRaw, fromLoyalty, blocked, prior] =
    await Promise.all([
      rtdbGet(ctx.dbUrl, "users/" + from, token),
      rtdbGet(ctx.dbUrl, "users/" + to, token),
      rtdbQuery(ctx.dbUrl, "orders", { orderBy: '"uid"', equalTo: JSON.stringify(from) }, token),
      rtdbQuery(ctx.dbUrl, "order_state", keyRange(from + "_"), token),
      rtdbQuery(ctx.dbUrl, "order_tg", keyRange(from + "_"), token),
      rtdbQuery(ctx.dbUrl, "notification_outbox", keyRange(from + "_"), token),
      rtdbGet(ctx.dbUrl, "order_chats/" + from, token),
      rtdbGet(ctx.dbUrl, "order_attempts/" + from, token),
      rtdbGet(ctx.dbUrl, "loyalty_accounts/" + from, token),
      rtdbGet(ctx.dbUrl, "blocked_users/" + from, token),
      rtdbGet(ctx.dbUrl, "account_merges/" + from, token),
    ]);
  if (prior && typeof prior === "object") {
    if (String(prior.to) !== to) throw httpError(409, "bu hisob allaqachon boshqa hisobga birlashtirilgan");
    if (prior.state !== "processing") {
      return { duplicate: true, uid: to, orders: numOf(prior.orders), cashback: numOf(prior.cashback) };
    }
    if (Number(prior.leaseUntil) > now) throw httpError(409, "hisob birlashtirilmoqda", { retryable: true });
  }

  // 1) Markaziy buyurtmalar (indeks so'rovi; natija kodda ham filtrlanadi)
  const moved = [];
  for (const entry of toEntries(ordersRaw)) {
    const order = entry.val;
    if (String(order.uid) !== from || entry.key !== from + "_" + String(order.id)) continue;
    moved.push({ oldKey: entry.key, orderId: String(order.id), order, newKey: to + "_" + String(order.id) });
  }
  const byOldKey = new Map(moved.map((m) => [m.oldKey, m]));
  const byOrderId = new Map(moved.map((m) => [m.orderId, m]));

  // 2) Ayni paytda bajarilayotgan ish bo'lsa — keyinroq
  const states = new Map();
  for (const entry of toEntries(statesRaw)) {
    if (!byOldKey.has(entry.key)) continue;
    if (entry.val.pending) {
      throw httpError(409, "buyurtma holati o'zgarmoqda — bir daqiqadan keyin qayta urinib ko'ring", { retryable: true });
    }
    states.set(entry.key, entry.val);
  }
  const outbox = [];
  for (const entry of toEntries(outboxRaw)) {
    const ev = entry.val;
    if (entry.key.indexOf(from + "_") !== 0 || !byOldKey.has(String(ev.orderKey))) continue;
    if (Number(ev.leaseUntil) > now) {
      throw httpError(409, "buyurtma xabari yuborilmoqda — bir daqiqadan keyin qayta urinib ko'ring", { retryable: true });
    }
    if (ev.delivered !== true) outbox.push({ key: entry.key, ev });
  }
  for (const entry of toEntries(attemptsRaw)) {
    const a = entry.val;
    // Expiry is not evidence that stock or cashback was rolled back.
    // An old partial attempt must be reconciled before deleting its ledger.
    if (a.state === "processing") {
      throw httpError(409, "buyurtma hali yozilmoqda — bir daqiqadan keyin qayta urinib ko'ring", { retryable: true });
    }
  }

  // 3) Keshbek amallari kaliti buyurtma kalitidan hosil bo'ladi — yangi
  //    kalitga o'tkazamiz, aks holda yetkazilgan buyurtmaga keyingi takroriy
  //    «yetkazildi» keshbekni IKKINCHI marta berardi, bekor qilish esa
  //    berilganini qaytarib ololmasdi.
  const rekey = {};
  const rekeyOrderKey = {};
  for (const m of moved) {
    const [hOld, hNew] = await Promise.all([sha256Hex(m.oldKey), sha256Hex(m.newKey)]);
    rekey["earn_" + hOld.slice(0, 36)] = "earn_" + hNew.slice(0, 36);
    rekey["cancel_" + hOld.slice(0, 36)] = "cancel_" + hNew.slice(0, 36);
    rekey["spend_" + hOld.slice(0, 40)] = "spend_" + hNew.slice(0, 40);
    rekeyOrderKey[m.oldKey] = m.newKey;
  }
  const fromPhase2 = plainObj(fromUser && fromUser.phase2);
  const toPhase2 = plainObj(toUser && toUser.phase2);
  const fromAcc = fromLoyalty && typeof fromLoyalty === "object" ? fromLoyalty : {
    ...legacyLoyaltyTotals(fromPhase2),
    ops: {},
  };
  const add = {
    earned: numOf(fromAcc.earned), spent: numOf(fromAcc.spent),
    refunded: numOf(fromAcc.refunded), reversed: numOf(fromAcc.reversed),
  };
  // Persist the chosen destination before the first financial side effect.
  // A lost response or expired lease may resume ONLY to that destination.
  const mergePath = "account_merges/" + from;
  const mergeOwner = randomOwnerToken();
  const mergeClaim = await rtdbEtagMutate(ctx.dbUrl, mergePath, token, (current) => {
    const at = Date.now();
    if (current) {
      if (String(current.to) !== to) throw httpError(409, "bu hisob boshqa hisobga birlashtirilmoqda");
      if (current.state !== "processing") return { abort: true, result: { completed: current } };
      if (Number(current.leaseUntil) > at) throw httpError(409, "hisob birlashtirilmoqda", { retryable: true });
    }
    const value = { to, state: "processing", owner: mergeOwner, leaseUntil: at + 120000, at: current && current.at || at };
    return { value, result: { claimed: true } };
  });
  if (mergeClaim.result.completed) {
    const done = mergeClaim.result.completed;
    return { duplicate: true, uid: to, orders: numOf(done.orders), cashback: numOf(done.cashback) };
  }
  const mergeOp = "merge_" + from;
  const loyalty = await rtdbEtagMutate(ctx.dbUrl, "loyalty_accounts/" + to, token, (current) => {
    const account = current && typeof current === "object" ? cloneJson(current) : {
      version: 0,
      ...legacyLoyaltyTotals(toPhase2),
      ops: {},
      bootstrappedAt: now,
    };
    account.ops = account.ops && typeof account.ops === "object" ? account.ops : {};
    if (account.ops[mergeOp]) return { abort: true, result: { account, duplicate: true } };
    account.earned = numOf(account.earned) + add.earned;
    account.spent = numOf(account.spent) + add.spent;
    account.refunded = numOf(account.refunded) + add.refunded;
    account.reversed = numOf(account.reversed) + add.reversed;
    const fromOps = plainObj(fromAcc.ops);
    for (const k of Object.keys(fromOps)) {
      const nk = rekey[k] || k;
      if (account.ops[nk]) continue;
      const op = cloneJson(fromOps[k]);
      if (op && typeof op === "object" && op.orderKey && rekeyOrderKey[op.orderKey]) op.orderKey = rekeyOrderKey[op.orderKey];
      account.ops[nk] = op;
    }
    account.version = numOf(account.version) + 1;
    account.ops[mergeOp] = { type: "merge", from, ...add, version: account.version, at: now };
    account.updatedAt = now;
    return { value: account, result: { account, duplicate: false } };
  });
  const account = (loyalty.result && loyalty.result.account) || loyalty.value;

  // 4) Hammasi BITTA atomik PATCH
  const u = {};
  const toOrders = plainObj(toUser && toUser.orders);
  const toOrdersArr = Array.isArray(toUser && toUser.orders) ? toUser.orders : null;
  const usedKeys = new Set(toOrdersArr ? toOrdersArr.map((_, i) => String(i)) : Object.keys(toOrders));
  const fromOrdersRaw = fromUser && fromUser.orders;
  const fromProjections = Array.isArray(fromOrdersRaw)
    ? fromOrdersRaw.map((v, i) => ({ key: String(i), val: v })).filter((e) => e.val && typeof e.val === "object")
    : toEntries(fromOrdersRaw);
  const projectionKeyOf = new Map();
  let legacyOnly = 0;
  for (const entry of fromProjections) {
    const o = entry.val;
    const id = String(o.id == null ? "" : o.id);
    let key = entry.key === id && safeChildKey(id) && !usedKeys.has(id) ? id : "";
    if (!key) {
      const safe = safeChildKey(id);
      key = safe && !usedKeys.has(safe) ? safe : "m" + entry.key + "_" + from.slice(0, 6);
    }
    usedKeys.add(key);
    const next = cloneJson(o);
    if (next.uid != null) next.uid = to;
    next.mergedFrom = from;
    u["users/" + to + "/orders/" + key] = next;
    if (byOrderId.has(id)) projectionKeyOf.set(id, key);
    else legacyOnly++;
  }
  for (const m of moved) {
    const order = cloneJson(m.order);
    order.uid = to;
    order.mergedFrom = from;
    order.mergedAt = now;
    if (order.legacyUserKey != null && projectionKeyOf.has(m.orderId)) order.legacyUserKey = projectionKeyOf.get(m.orderId);
    u["orders/" + m.newKey] = order;
    u["orders/" + m.oldKey] = null;
    if (states.has(m.oldKey)) {
      u["order_state/" + m.newKey] = states.get(m.oldKey);
      u["order_state/" + m.oldKey] = null;
    }
    const idx = { orderKey: m.newKey, uid: to, orderId: m.orderId };
    const [oldShort, newShort] = await Promise.all([orderShortKey(m.oldKey), orderShortKey(m.newKey)]);
    u["order_tg_index/" + oldShort] = idx;   // eski kartochka tugmalari ham ishlayversin
    u["order_tg_index/" + newShort] = idx;
  }
  for (const entry of toEntries(tgRaw)) {
    if (!byOldKey.has(entry.key)) continue;
    u["order_tg/" + byOldKey.get(entry.key).newKey] = entry.val;
    u["order_tg/" + entry.key] = null;
  }
  for (const item of outbox) {
    const ev = cloneJson(item.ev);
    ev.uid = to;
    ev.orderKey = rekeyOrderKey[String(ev.orderKey)];
    u["notification_outbox/" + to + item.key.slice(from.length)] = ev;
    u["notification_outbox/" + item.key] = null;
  }
  const chats = asMap(chatsRaw);
  for (const oid of Object.keys(chats)) u["order_chats/" + to + "/" + oid] = chats[oid];
  if (Object.keys(chats).length) u["order_chats/" + from] = null;

  // Profil: Telegram hisobidagi qiymat ustun; bo'sh joylar eski hisobdan.
  const fp = plainObj(fromUser && fromUser.profile);
  const tp = plainObj(toUser && toUser.profile);
  for (const f of ["name", "firstName", "lastName", "phone", "address", "lang", "avatar", "region"]) {
    const cur = tp[f];
    const empty = cur == null || cur === "" || (f === "name" && cur === "Mijoz");
    if (empty && fp[f] != null && fp[f] !== "") u["users/" + to + "/profile/" + f] = fp[f];
  }
  const fromVip = plainObj(fp.vip);
  if (fromVip.manual && !plainObj(tp.vip).manual) u["users/" + to + "/profile/vip/manual"] = fromVip.manual;

  const fu = plainObj(fromUser);
  const tu = plainObj(toUser);
  const fromCart = asMap(fu.cart);
  const toCart = asMap(tu.cart);
  for (const k of Object.keys(fromCart)) if (toCart[k] == null) u["users/" + to + "/cart/" + k] = fromCart[k];
  if (fu.wishlist != null) u["users/" + to + "/wishlist"] = unionList(tu.wishlist, fu.wishlist, 500);
  if (fu.addresses != null) u["users/" + to + "/addresses"] = unionList(tu.addresses, fu.addresses, 30);
  if (typeof fu.my_car === "string" && fu.my_car && !tu.my_car) u["users/" + to + "/my_car"] = fu.my_car;
  const fromSeen = asMap(fu.story_seen);
  const toSeen = asMap(tu.story_seen);
  for (const k of Object.keys(fromSeen)) {
    if (typeof fromSeen[k] === "number" && !(Number(toSeen[k]) >= fromSeen[k])) u["users/" + to + "/story_seen/" + k] = fromSeen[k];
  }
  const fromProcessed = asMap(fromPhase2.processedOrders);
  const toProcessed = asMap(toPhase2.processedOrders);
  for (const k of Object.keys(fromProcessed)) {
    if (toProcessed[k] == null) u["users/" + to + "/phase2/processedOrders/" + k] = fromProcessed[k];
  }
  if (fromPhase2.cashbackHistory != null) {
    const hist = unionList(toPhase2.cashbackHistory, fromPhase2.cashbackHistory, 0)
      .sort((a, b) => (Number(b && b.date) || 0) - (Number(a && a.date) || 0));
    u["users/" + to + "/phase2/cashbackHistory"] = hist.slice(0, 80);
  }
  const ordersCount = moved.length + legacyOnly;
  const cashback = loyaltyAvailable(add);
  u["users/" + to + "/phase2/notifications/merge_" + from] = {
    id: "merge_" + from,
    icon: "🔗",
    title: "Hisoblar birlashtirildi",
    text: (ordersCount ? ordersCount + " ta buyurtma" : "Ma'lumotlar") +
      (cashback ? " va " + fmtSomW(cashback) + " so'm keshbek" : "") + " Telegram hisobingizga o'tkazildi.",
    date: now,
    read: false,
  };
  if (blocked && !getAdminIds(env).includes(to)) u["blocked_users/" + to] = blocked;
  u["account_merges/" + from] = {
    to, at: now, by: by.role, byUid: by.uid, orders: ordersCount, cashback,
  };
  u["uid_redirect/" + from] = { to, at: now };
  u["users/" + from] = null;
  u["loyalty_accounts/" + from] = null;
  const activeMerge = await rtdbGet(ctx.dbUrl, mergePath, token);
  if (!activeMerge || activeMerge.state !== "processing" || activeMerge.owner !== mergeOwner ||
      String(activeMerge.to) !== to || Number(activeMerge.leaseUntil) <= Date.now()) {
    throw httpError(409, "birlashtirish lease egasi o'zgargan", { retryable: true });
  }
  await rtdbPatch(ctx.dbUrl, "", u, token);
  redirectCache.set(from, { v: to, exp: now + 30 * 1000 });

  try {
    await writeLoyaltyProjection(ctx, token, to, account);
  } catch (_) {
    // Hisob (loyalty_accounts) haqiqiy manba; proyeksiya keyingi amalda tiklanadi.
  }
  if (env.BOT_TOKEN) {
    const NL = String.fromCharCode(10);
    await telegramCall(env, "sendMessage", {
      chat_id: to,
      parse_mode: "HTML",
      text: "🔗 <b>Hisoblaringiz birlashtirildi</b>" + NL + NL +
        "Ilova/saytdagi " + (ordersCount ? "<b>" + ordersCount + " ta buyurtma</b>" : "ma'lumotlar") +
        (cashback ? " va <b>" + fmtSomW(cashback) + " so'm keshbek</b>" : "") +
        " shu Telegram hisobingizga o'tkazildi. Endi Telegram, ilova va saytda bitta hisob.",
    });
  }
  return { merged: true, uid: to, orders: ordersCount, cashback };
}

// =====================================================================
//  💬 STORIS JAVOBLARI — admin HAR BIR mijoz bilan bog'lana oladi
// ---------------------------------------------------------------------
//  Ilgari mijoz (ayniqsa ilova/saytdan) storisga yozsa adminga faqat ism
//  borardi: Telegram'i yo'q mijozga javob berishning iloji yo'q edi.
//  Endi javob SERVERDA yoziladi (ism, tasdiqlangan raqam, username bilan) va
//  adminlarga «✍️ Javob yozish» tugmali kartochka boradi. Admin javobi
//  (bot yoki ilova orqali) mijozga ilovada (storis + 🔔) va Telegram'da
//  yetadi — qayerdan yozganidan qat'i nazar.
// =====================================================================
const STORY_SID_RE = /^[^.#$\[\]\/\u0000-\u001F\u007F]{1,140}$/;

function miniAppUrl(env) {
  const url = String((env && env.MINI_APP_URL) || "https://anvarjonaxtamov70.github.io/Avto_A1/");
  return /^https:\/\//.test(url) ? url : "https://anvarjonaxtamov70.github.io/Avto_A1/";
}

function storyReplyCardText(r) {
  const NL = String.fromCharCode(10);
  const name = escapeTelegramHtml(r.name || "Mijoz");
  const who = isTgUid(r.uid) ? '<a href="tg://user?id=' + r.uid + '">' + name + "</a>" : "<b>" + name + "</b>";
  const lines = [
    (r.x ? "💬 <b>Storisga javob</b>" : "✨ <b>Storisga reaksiya</b>"),
    "",
    "👤 " + who + (r.username ? " · @" + escapeTelegramHtml(r.username) : ""),
  ];
  if (r.phone) lines.push("📞 <code>" + escapeTelegramHtml(r.phone) + "</code>" + (r.phoneVerified ? " ✅" : ""));
  lines.push("📱 " + escapeTelegramHtml(r.via));
  if (r.cap) lines.push("🎬 " + escapeTelegramHtml(r.cap));
  lines.push("");
  if (r.x) lines.push("✍️ <i>«" + escapeTelegramHtml(r.x) + "»</i>");
  else lines.push("✨ Reaksiya: " + escapeTelegramHtml(r.e) + (r.e === "❓" ? " <i>(narx / ma'lumot so'rayapti)</i>" : ""));
  lines.push("");
  lines.push("<i>«✍️ Javob yozish» — javobingiz mijozga ilovada va Telegram'da boradi.</i>");
  return lines.join(NL);
}

async function handleStoryReply(request, env, execCtx) {
  try {
    const body = await readJsonBody(request);
    const identity = await authenticateBody(body, env);
    const sid = cleanText(body.sid, 140, true);
    if (!STORY_SID_RE.test(sid)) throw httpError(400, "sid noto'g'ri");
    const x = cleanText(body.x, 500, false);
    const e = x ? "" : cleanText(body.e, 16, false);
    if (!x && !e) throw httpError(400, "javob bo'sh");
    const requestId = body.requestId == null ? "" : String(body.requestId);
    if (body.requestId != null && (typeof body.requestId !== "string" || !/^[A-Za-z0-9_-]{16,80}$/.test(requestId))) {
      throw httpError(400, "requestId noto'g'ri");
    }
    const isAdmin = getAdminIds(env).includes(identity.uid);
    consumeMessageRate("story|" + identity.uid, isAdmin);
    const ctx = getDbContext(env);
    const token = await getAccessToken(env);
    const [profileRaw, verifyRaw] = await Promise.all([
      rtdbGet(ctx.dbUrl, "users/" + identity.uid + "/profile", token),
      rtdbGet(ctx.dbUrl, "users/" + identity.uid + "/verify", token),
    ]);
    const profile = plainObj(profileRaw);
    const verify = plainObj(verifyRaw);
    const claims = identity.source === "telegram" ? plainObj(identity.claims) : {};
    const tgName = [claims.first_name, claims.last_name].filter(Boolean).join(" ");
    const profName = profile.name && profile.name !== "Mijoz" ? profile.name : "";
    const name = cleanText(String(profName || tgName || body.n || "Mijoz").slice(0, 80), 80, false) || "Mijoz";
    let username = String(claims.username || profile.username || "").replace(/^@+/, "");
    if (!/^[A-Za-z0-9_]{3,64}$/.test(username)) username = "";
    const vPhone = typeof verify.phone === "string" ? verify.phone : "";
    const phone = cleanText(String(vPhone || profile.phone || "").slice(0, 40), 40, false);
    const avatarRaw = String(profile.avatar || body.a || "");
    const avatar = /^https:\/\//.test(avatarRaw) && avatarRaw.length <= 500 ? avatarRaw : "";
    const viaHint = String(body.via || "");
    const via = identity.source === "telegram" ? "Telegram mini app"
      : (viaHint === "app" ? "Ilova" : "Sayt") + (isTgUid(identity.uid) ? " (Telegram hisobi)" : "");
    const cap = cleanText(String(body.cap || "").slice(0, 120), 120, false);

    const rid = requestId ? "sr_" + (await sha256Hex(JSON.stringify([identity.uid, sid, requestId]))).slice(0, 40) : pushId();
    let rec = { t: Date.now(), n: name };
    if (x) rec.x = x; else rec.e = e;
    if (username) rec.u = username;
    if (avatar) rec.a = avatar;
    if (phone) rec.ph = phone;
    if (vPhone) rec.pv = 1;
    const short = (await sha256Hex("sr|" + sid + "|" + identity.uid + "|" + rid)).slice(0, 20);
    const replyPath = "story_replies/" + sid + "/" + identity.uid + "/" + rid;
    const indexPath = "story_reply_index/" + short;
    if (requestId) {
      const claim = await rtdbCreateIfNull(ctx.dbUrl, replyPath, rec, token, value =>
        value && !value.s && String(value.x || "") === x && String(value.e || "") === e);
      rec = claim.value;
      // Replays repair the index without repeating an external notification.
      await rtdbCreateIfNull(ctx.dbUrl, indexPath, { sid, uid: identity.uid, rid, at: rec.t, n: rec.n }, token,
        value => value && value.sid === sid && value.uid === identity.uid && value.rid === rid);
      if (!claim.created) return json({ ok: true, rid, at: rec.t, duplicate: true, notified: 0 });
    } else {
      const updates = {};
      updates[replyPath] = rec;
      updates[indexPath] = { sid, uid: identity.uid, rid, at: rec.t, n: name };
      await rtdbPatch(ctx.dbUrl, "", updates, token);
    }

    const admins = getAdminIds(env).filter(isTelegramChatId).filter((id) => id !== identity.uid);
    const text = storyReplyCardText({ uid: identity.uid, name, username, phone, phoneVerified: !!vPhone, via, cap, x, e });
    // Tugmalar har xil (callback_data yoki url) — JSDoc: muharrir tekshiruvi uchun
    /** @type {Array<Record<string, string>>} */
    const row = [{ text: "✍️ Javob yozish", callback_data: "sra:" + short }];
    if (username) row.push({ text: "💬 Telegram", url: "https://t.me/" + username });
    const keyboard = { inline_keyboard: [row] };
    const results = env.BOT_TOKEN
      ? await Promise.all(admins.map((chatId) => telegramCall(env, "sendMessage", {
        chat_id: chatId, text, parse_mode: "HTML", reply_markup: keyboard, disable_web_page_preview: true,
      })))
      : [];
    return json({ ok: true, rid, at: rec.t, notified: results.filter((r) => r.ok).length });
  } catch (err) {
    const response = errorResponse(err);
    if (response.status === 429) response.headers.set("Retry-After", String(err.extra && err.extra.retryAfter || 60));
    return response;
  }
}

async function handleStoryAnswer(request, env) {
  try {
    const body = await readJsonBody(request);
    const short = body.short == null ? "" : cleanText(body.short, 40, false);
    const rawText = typeof body.text === "string" ? body.text : "";
    // Imzo bot yuborgan AYNAN matn bo'yicha tekshiriladi, keyin tozalanadi.
    const identity = body.botAuth != null
      ? await verifyBotAuth(body, env, "story-answer",
        [short || String(body.sid || "") + "|" + String(body.uid || ""), rawText])
      : await authenticateBody(body, env);
    const text = cleanText(rawText, 1000, true);
    if (!getAdminIds(env).includes(identity.uid)) throw httpError(403, "faqat admin");
    const ctx = getDbContext(env);
    const token = await getAccessToken(env);
    let sid;
    let uid;
    if (short) {
      if (!/^[0-9a-f]{20}$/.test(short)) throw httpError(400, "short noto'g'ri");
      const idx = await rtdbGet(ctx.dbUrl, "story_reply_index/" + short, token);
      if (!idx || typeof idx !== "object") throw httpError(404, "javob topilmadi");
      sid = String(idx.sid || "");
      uid = String(idx.uid || "");
    } else {
      sid = cleanText(body.sid, 140, true);
      uid = cleanText(body.uid, 128, true);
    }
    if (!STORY_SID_RE.test(sid)) throw httpError(400, "sid noto'g'ri");
    uid = requireSafeUid(uid, 400);
    // Mijoz eski hisobini Telegram hisobiga birlashtirgan bo'lsa — javob yangisiga
    let target = uid;
    if (!isTgUid(uid)) {
      const r = await rtdbGet(ctx.dbUrl, "uid_redirect/" + uid, token);
      if (r && typeof r === "object" && isTgUid(r.to)) target = String(r.to);
    }
    const aid = pushId();
    const now = Date.now();
    const updates = {};
    updates["story_replies/" + sid + "/" + target + "/" + aid] = { t: now, x: text, s: 1, n: "Avto A1", by: identity.uid };
    updates["users/" + target + "/phase2/notifications/sa_" + aid] = {
      id: "sa_" + aid, icon: "💬", title: "Avto A1 javob berdi", text: text.slice(0, 300),
      date: now, read: false, kind: "story_answer", sid,
    };
    if (short) updates["story_reply_index/" + short + "/answeredAt"] = now;
    await rtdbPatch(ctx.dbUrl, "", updates, token);
    let telegram = "skip";
    if (isTgUid(target) && env.BOT_TOKEN) {
      const NL = String.fromCharCode(10);
      const payload = {
        chat_id: target,
        parse_mode: "HTML",
        text: "💬 <b>Avto A1</b> storisdagi xabaringizga javob berdi:" + NL + NL + "<i>" + escapeTelegramHtml(text) + "</i>",
        reply_markup: { inline_keyboard: [[{ text: "🛍 Do'konni ochish", web_app: { url: miniAppUrl(env) } }]] },
      };
      let res = await telegramCall(env, "sendMessage", payload);
      if (!res.ok && res.permanent && /button|web_app|BUTTON/i.test(res.error)) {
        delete payload.reply_markup;
        res = await telegramCall(env, "sendMessage", payload);
      }
      telegram = res.ok ? "sent" : "err";
    }
    return json({ ok: true, uid: target, sid, id: aid, telegram });
  } catch (err) {
    return errorResponse(err);
  }
}

// =====================================================================
//  🗑 HISOBNI O'CHIRISH — Google Play talabi (ilova ichida + veb sahifa)
// ---------------------------------------------------------------------
//  Mijoz o'z hisobini o'zi o'chiradi: ilova/sayt/mini app (Profil → Hisob)
//  yoki Telegram'da /delete (bot mijozning O'Z nomidan imzolaydi).
//  O'CHADI: profil, tasdiqlangan raqam va uning indekslari, manzillar, savat,
//    sevimlilar, mashina, bildirishnomalar, keshbek hisobi, buyurtma chati,
//    storis ko'rish/javoblari, sharhlar, «kelganda xabar ber» so'rovlari,
//    AI suhbatlari, ro'yxatdan o'tish yozuvlari, birlashtirish yo'naltirishlari
//    va Firebase Authentication foydalanuvchisi.
//  SAQLANADI (anonim): buyurtmalar — hisob-kitob va kafolat uchun; ism,
//    raqam, manzil, xarita havolasi va izoh olib tashlanadi.
//  Faol (yetkazilmagan) buyurtma bo'lsa — 409: avval yakunlansin.
// =====================================================================
const ACTIVE_ORDER_STATUSES = ["kutilmoqda", "qabul", "yolda"];
const DELETED_NAME = "O'chirilgan mijoz";
const authAdminTokenCache = { token: "", expiresAt: 0 };

// Firebase Authentication foydalanuvchisini o'chirish uchun alohida OAuth token
// (Identity Toolkit admin API — RTDB tokenidan boshqa scope).
async function getAuthAdminToken(env) {
  if (authAdminTokenCache.token && Date.now() < authAdminTokenCache.expiresAt) return authAdminTokenCache.token;
  const clientEmail = env.FIREBASE_CLIENT_EMAIL;
  const privateKeyPem = env.FIREBASE_PRIVATE_KEY;
  if (!clientEmail || !privateKeyPem) throw new Error("service account sozlanmagan");
  const now = Math.floor(Date.now() / 1000);
  const enc = new TextEncoder();
  const headerB64 = base64url(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claimsB64 = base64url(enc.encode(JSON.stringify({
    iss: clientEmail,
    scope: "https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/identitytoolkit",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  })));
  const signingInput = headerB64 + "." + claimsB64;
  const key = await importPrivateKey(privateKeyPem);
  const sig = await crypto.subtle.sign({ name: "RSASSA-PKCS1-v1_5" }, key, enc.encode(signingInput));
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=" +
      encodeURIComponent(signingInput + "." + base64url(new Uint8Array(sig))),
  });
  const j = await res.json();
  if (!res.ok || !j || !j.access_token) throw new Error("auth admin token olinmadi");
  authAdminTokenCache.token = String(j.access_token);
  authAdminTokenCache.expiresAt = Date.now() + Math.max(60, parseInt(j.expires_in || "3600", 10) - 60) * 1000;
  return authAdminTokenCache.token;
}

async function deleteAuthUser(env, uid) {
  try {
    const token = await getAuthAdminToken(env);
    const projectId = String(env.FIREBASE_PROJECT_ID || DEFAULT_FIREBASE_PROJECT_ID);
    const res = await fetch("https://identitytoolkit.googleapis.com/v1/projects/" + encodeURIComponent(projectId) + "/accounts:delete", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ localId: uid }),
    });
    if (res.ok) return "deleted";
    let data = null;
    try { data = await res.json(); } catch (_) {}
    const msg = data && data.error && data.error.message ? String(data.error.message) : "HTTP " + res.status;
    return /USER_NOT_FOUND/.test(msg) ? "none" : "kept: " + msg.slice(0, 80);
  } catch (err) {
    return "kept: " + String((err && err.message) || err).slice(0, 80);
  }
}

// Ixtiyoriy indeksli so'rov: indeks hali joylanmagan bo'lsa o'chirish to'xtamasin.
async function optionalQuery(ctx, token, path, params) {
  try { return await rtdbQuery(ctx.dbUrl, path, params, token); } catch (_) { return null; }
}

async function deleteAccountData(ctx, token, env, uid, emailDigits) {
  const now = Date.now();
  const [userRaw, ordersRaw, viewsShallow, repliesShallow, reviewsShallow, notifyShallow, redirectsRaw, replyIdxRaw, attemptsRaw, statesRaw, merge] =
    await Promise.all([
      rtdbGet(ctx.dbUrl, "users/" + uid, token),
      rtdbQuery(ctx.dbUrl, "orders", { orderBy: '"uid"', equalTo: JSON.stringify(uid) }, token),
      rtdbQuery(ctx.dbUrl, "story_views", { shallow: "true" }, token),
      rtdbQuery(ctx.dbUrl, "story_replies", { shallow: "true" }, token),
      rtdbQuery(ctx.dbUrl, "reviews", { shallow: "true" }, token),
      rtdbQuery(ctx.dbUrl, "notify_requests", { shallow: "true" }, token),
      optionalQuery(ctx, token, "uid_redirect", { orderBy: '"to"', equalTo: JSON.stringify(uid) }),
      optionalQuery(ctx, token, "story_reply_index", { orderBy: '"uid"', equalTo: JSON.stringify(uid) }),
      rtdbGet(ctx.dbUrl, "order_attempts/" + uid, token),
      rtdbQuery(ctx.dbUrl, "order_state", keyRange(uid + "_"), token),
      rtdbGet(ctx.dbUrl, "account_merges/" + uid, token),
    ]);
  // A terminal canonical status can precede completion of financial side effects.
  // Do not delete a ledger while a partial order or migration still needs it.
  if ((merge && merge.state === "processing") ||
      toEntries(attemptsRaw).some(e => e.val.state === "processing") ||
      toEntries(statesRaw).some(e => e.key.startsWith(uid + "_") && e.val.pending)) {
    throw httpError(409, "yakunlanmagan operatsiya bor — qayta urinib ko'ring", { retryable: true });
  }
  const orders = toEntries(ordersRaw).filter((e) => String(e.val.uid) === uid && e.key === uid + "_" + String(e.val.id));
  const active = orders.filter((e) => ACTIVE_ORDER_STATUSES.includes(String(e.val.status || "kutilmoqda")));
  if (active.length) {
    throw httpError(409, "faol buyurtmangiz bor — yetkazilgach yoki bekor qilingach hisobni o'chira olasiz", {
      activeOrders: active.length,
    });
  }
  const user = plainObj(userRaw);
  const verifyDigits = phoneDigits(plainObj(user.verify).phone);
  const digitsList = [verifyDigits, emailDigits].filter(Boolean);
  const indexReads = await Promise.all(digitsList.map((d) => Promise.all([
    rtdbGet(ctx.dbUrl, "phone_index/" + d, token),
    rtdbGet(ctx.dbUrl, "phone_pw/" + d, token),
  ])));

  const u = {};
  // Buyurtmalar — anonim holda qoladi (hisob-kitob, kafolat, ombor tarixi)
  for (const e of orders) {
    const base = "orders/" + e.key;
    u[base + "/customerName"] = DELETED_NAME;
    u[base + "/customerPhone"] = null;
    u[base + "/customerAddress"] = null;
    u[base + "/customerUsername"] = null;
    u[base + "/customer"] = { name: DELETED_NAME };
    u[base + "/deliveryMapLink"] = null;
    u[base + "/delivery/address"] = null;
    u[base + "/delivery/mapLink"] = null;
    u[base + "/delivery/note"] = null;
    u[base + "/userDeletedAt"] = now;
  }
  for (const sid of Object.keys(asMap(viewsShallow))) u["story_views/" + sid + "/" + uid] = null;
  for (const sid of Object.keys(asMap(repliesShallow))) u["story_replies/" + sid + "/" + uid] = null;
  for (const pid of Object.keys(asMap(reviewsShallow))) u["reviews/" + pid + "/" + uid] = null;
  for (const pid of Object.keys(asMap(notifyShallow))) u["notify_requests/" + pid + "/" + uid] = null;
  for (const e of toEntries(replyIdxRaw)) if (String(e.val.uid) === uid) u["story_reply_index/" + e.key] = null;
  // Birlashtirilgan eski hisoblar shu uid'ga yo'naltirilgan bo'lsa — eski sessiya
  // o'chirilgan hisobni qayta tiriltirmasin.
  for (const e of toEntries(redirectsRaw)) if (String(e.val.to) === uid) u["uid_redirect/" + e.key] = null;
  digitsList.forEach((d, i) => {
    const [idx, pw] = indexReads[i];
    if (idx && String(idx.uid) === uid) u["phone_index/" + d] = null;
    if (pw && String(pw.uid) === uid) u["phone_pw/" + d] = null;
    u["login_rate/ph_" + d] = null;
  });
  // Eski (o'chirilgan) referral tizimidan qolgan shaxsiy ma'lumotlar ham tozalanadi.
  const refCode = safeChildKey(plainObj(user.phase2).referralCode);
  if (refCode) u["refcodes/" + refCode] = null;
  u["users/" + uid] = null;
  u["loyalty_accounts/" + uid] = null;
  u["order_chats/" + uid] = null;
  u["ai_requests/" + uid] = null;
  u["referrals/" + uid] = null;
  u["customer_registrations/" + uid] = null;
  u["customer_registration_pending/" + uid] = null;
  u["admin_notifications/new_customer_" + uid] = null;
  // Shaxsiy ma'lumotsiz iz: admin «mijoz hisobini o'chirdi» ni ko'radi
  u["deleted_accounts/" + uid] = { at: now, orders: orders.length };
  await rtdbPatch(ctx.dbUrl, "", u, token);
  redirectCache.delete(uid);
  return { orders: orders.length };
}

async function handleAccountDelete(request, env) {
  try {
    const body = await readJsonBody(request);
    if (body.confirm !== "DELETE") throw httpError(400, "tasdiq kerak (confirm: DELETE)");
    let uid;
    let emailDigits = "";
    if (body.botAuth != null) {
      // 🤖 Telegram'da /delete: bot mijozning O'Z ID'si bilan imzolaydi
      const target = requireSafeUid(cleanText(body.uid, 128, true), 400);
      const actor = await checkBotSignature(body, env, "account-delete", [target]);
      if (actor !== target) throw httpError(403, "faqat o'z hisobingizni o'chira olasiz");
      uid = target;
    } else if (typeof body.initData === "string" && body.initData) {
      const verified = await verifyTelegramInitData(body.initData, env.BOT_TOKEN);
      if (!verified.ok) throw httpError(401, verified.error);
      uid = requireSafeUid(verified.user.id, 401);
    } else if (typeof body.idToken === "string" && body.idToken) {
      // Bloklangan mijoz ham o'z ma'lumotini o'chira oladi (blok belgisi qoladi)
      const claims = await verifyFirebaseIdToken(body.idToken, env);
      uid = requireSafeUid(claims.sub, 401);
      const m = String(claims.email || "").toLowerCase().match(/^(\d{9,15})@tel\.avtoa1\.app$/);
      emailDigits = m ? phoneDigits(m[1]) : "";
    } else {
      throw httpError(401, "initData yoki idToken kerak");
    }
    if (getAdminIds(env).includes(uid)) throw httpError(403, "admin hisobini bu yerdan o'chirib bo'lmaydi");
    const ctx = getDbContext(env);
    const token = await getAccessToken(env);
    const result = await deleteAccountData(ctx, token, env, uid, emailDigits);
    const authUser = await deleteAuthUser(env, uid);
    return json({ ok: true, deleted: true, uid, orders: result.orders, auth: authUser });
  } catch (e) {
    return errorResponse(e);
  }
}

// =====================================================================
//  🧹 /admin-reset — BOTNI «YANGI»DEK QILISH (faqat admin + alohida parol)
// ---------------------------------------------------------------------
//  mode "full" (admin paneli → «Botni tozalash»):
//    O'CHADI: barcha buyurtmalar (markaziy va har mijozdagi nusxa), buyurtma
//      chatlari, holat mashinasi, checkout urinishlari, admin Telegram
//      kartochkalari indeksi, keshbek hisoblari va tarixi, bildirishnomalar
//      (mijozniki va admin inbox), AI suhbatlari, storis javoblari va
//      ko'rishlar statistikasi, sharhlar, ommaviy xabarlar tarixi; ismi
//      yoki raqami yo'q mijozlar (to'liq, izlari bilan).
//    QOLADI: tovarlar, narxlar va ombor qoldig'i, katalog, bannerlar,
//      storislar, sozlamalar; ismi VA raqami bor mijozlar — profil,
//      tasdiqlangan raqam, manzillar, mashina, savat, sevimlilar, mavzu/til
//      va ro'yxatdan o'tganlik belgisi (bot ham, ilova ham qayta so'ramaydi).
//  mode "incomplete" (Mijozlar oynasi): faqat ismi yoki raqami yo'q
//    mijozlarni o'chiradi. Buyurtmasi bori qoladi (tarix buzilmasin).
//
//  «Mijoz» qoidasi ilova bilan BITTA (index.html → a1-customer-rule-js):
//    ism = profile.name yoki profile.firstName (zaxira yorliqlar emas),
//    raqam = profile.phone yoki tasdiqlangan verify.phone (phoneDigits).
//  Adminlar hech qachon o'chirilmaydi.
//
//  Parol — admin bo'lishning ustiga ALOHIDA tekshiruv. Repo OCHIQ, shuning
//  uchun parol faqat Worker secret ADMIN_RESET_PASSWORD orqali beriladi.
//  Secret yo'q bo'lsa reset o'chirilgan. Noto'g'ri parol —
//  15 daqiqada ko'pi bilan 5 marta (login_rate, barcha isolate'lar uchun).
//
//  Bepul reja: CPU ~10 ms va 50 subrequest. Shuning uchun mijozlar 50
//  tadan sahifalab ishlanadi: ilova `cursor` bilan qayta chaqiradi, toki
//  `done: true`. Har qadam idempotent — uzilsa, qaytadan bosish xavfsiz.
// =====================================================================
const ADMIN_RESET_CONFIRM = "TOZALASH";
const ADMIN_RESET_PAGE = 50;
const ADMIN_RESET_SALT = "avto-a1-admin-reset|";
const ADMIN_RESET_FAIL_LIMIT = 5;
const ADMIN_RESET_FAIL_WINDOW_MS = 15 * 60 * 1000;
// "full" rejimda butunlay o'chadigan tugunlar. `notification_outbox` alohida
// (yangi mijoz claim'lari qoladi). Eski referral tizimi qoldiqlari ham ketadi.
const ADMIN_RESET_WIPE_NODES = [
  "orders", "order_chats", "order_attempts", "order_state", "order_tg", "order_tg_index",
  "loyalty_accounts", "admin_notifications", "admin_notification_reads",
  "ai_requests", "story_replies", "story_reply_index", "story_views", "reviews",
  "broadcasts", "referrals", "refcodes",
];
// Mijoz phase2'sidan faqat ko'rinish sozlamalari qoladi; keshbek, uning
// tarixi, bildirishnomalar, yutuqlar, kafolatlar va h.k. — o'chadi.
const ADMIN_RESET_KEEP_PHASE2 = ["theme", "themeSwitched", "lang", "wishlistCount"];
// Ilova/bot zaxira yorliqlari — haqiqiy ism emas.
const CUSTOMER_NAME_PLACEHOLDERS = [
  "nomsiz mijoz", "ismsiz mijoz", "nomsiz", "ismsiz", "mijoz", "noma'lum", "yo'q",
  "kiritilmagan", "null", "undefined", "-", "\u2014",
];

function customerText(value) {
  return typeof value === "string" || typeof value === "number"
    ? String(value).replace(/\s+/g, " ").trim()
    : "";
}

function customerRealName(value) {
  const text = customerText(value);
  if (!text) return "";
  const key = text.toLowerCase().replace(/[\u02BB\u02BC\u2018\u2019`\u00B4]/g, "'");
  return CUSTOMER_NAME_PLACEHOLDERS.includes(key) ? "" : text;
}

// ⚠️ index.html dagi window._a1CustomerInfo bilan AYNAN bir xil bo'lishi shart
//    (oyna nimani yashirsa, server aynan o'shani o'chiradi).
function customerIdentity(user) {
  const u = plainObj(user);
  const profile = plainObj(u.profile);
  const verify = plainObj(u.verify);
  const name = customerRealName(profile.name) || customerRealName(profile.firstName);
  const phone = phoneDigits(customerText(profile.phone)) || phoneDigits(customerText(verify.phone));
  return { name, phone, complete: !!(name && phone) };
}

// RTDB `orderBy="$key"` tartibi (Firebase SDK nameCompare bilan bir xil):
// 32-bitli butun son kalitlar oldin (son bo'yicha), qolganlari satr bo'yicha.
// REST javobidagi kalitlar tartibi kafolatlanmagani uchun kursorni o'zimiz topamiz.
function rtdbKeyInt(key) {
  if (!/^-?(0*)[0-9]{1,10}$/.test(key)) return null;
  const n = Number(key);
  return n >= -2147483648 && n <= 2147483647 ? n : null;
}

function rtdbKeyCompare(a, b) {
  if (a === b) return 0;
  const ai = rtdbKeyInt(a);
  const bi = rtdbKeyInt(b);
  if (ai !== null && bi !== null) return ai - bi === 0 ? a.length - b.length : ai - bi;
  if (ai !== null) return -1;
  if (bi !== null) return 1;
  return a < b ? -1 : 1;
}

async function readAdminResetPage(ctx, token, cursor) {
  const params = { orderBy: '"$key"', limitToFirst: String(cursor ? ADMIN_RESET_PAGE + 1 : ADMIN_RESET_PAGE) };
  if (cursor) params.startAt = JSON.stringify(cursor);
  const users = asMap(await rtdbQuery(ctx.dbUrl, "users", params, token));
  const keys = Object.keys(users)
    .filter((k) => !cursor || rtdbKeyCompare(k, cursor) > 0)
    .sort(rtdbKeyCompare)
    .slice(0, ADMIN_RESET_PAGE);
  return { keys, users, more: keys.length === ADMIN_RESET_PAGE };
}

async function adminResetPasswordHash(env) {
  const custom = typeof env.ADMIN_RESET_PASSWORD === "string" ? env.ADMIN_RESET_PASSWORD : "";
  if (custom.length < 12 || custom.length > 128 || !custom.trim()) throw httpError(503, "admin reset sozlanmagan");
  return sha256Hex(ADMIN_RESET_SALT + custom);
}

// Faqat NOTO'G'RI urinishlar sanaladi (sahifalash har qadamda parolni qayta
// yuboradi). Limit tugagan bo'lsa, to'g'ri parol ham tekshirilmaydi.
async function assertAdminResetPassword(ctx, token, env, uid, password) {
  const expected = await adminResetPasswordHash(env);
  const key = "admin_reset_" + uid;
  const now = Date.now();
  const current = plainObj(await rtdbGet(ctx.dbUrl, "login_rate/" + key, token));
  const sameWindow = Number(current.windowStart) > 0 && now - Number(current.windowStart) < ADMIN_RESET_FAIL_WINDOW_MS;
  const failures = sameWindow ? Math.max(0, Number(current.count) || 0) : 0;
  if (failures >= ADMIN_RESET_FAIL_LIMIT) {
    throw httpError(429, "juda ko'p noto'g'ri urinish — birozdan keyin qayta urinib ko'ring", {
      retryAfter: Math.max(1, Math.ceil((Number(current.windowStart) + ADMIN_RESET_FAIL_WINDOW_MS - now) / 1000)),
    });
  }
  if (constantTimeEqual(await sha256Hex(ADMIN_RESET_SALT + password), expected)) return;
  await consumeLoginRate(ctx, token, key, ADMIN_RESET_FAIL_LIMIT, ADMIN_RESET_FAIL_WINDOW_MS);
  throw httpError(403, "parol noto'g'ri", {
    wrongPassword: true,
    attemptsLeft: Math.max(0, ADMIN_RESET_FAIL_LIMIT - failures - 1),
  });
}

// O'chiriladigan (ismi yoki raqami yo'q) mijozlarning boshqa tugunlardagi izlari.
// "full" rejimda AI suhbat, storis, sharh va h.k. tugunlar butunlay o'chgan bo'ladi.
async function adminResetDropPaths(ctx, token, mode, uids) {
  const drop = new Set(uids);
  const full = mode === "full";
  const [phoneIdx, phonePw, redirects, notifyReq, viewsShallow, repliesShallow, reviewsShallow, replyIdx] =
    await Promise.all([
      rtdbGet(ctx.dbUrl, "phone_index", token),
      rtdbGet(ctx.dbUrl, "phone_pw", token),
      rtdbGet(ctx.dbUrl, "uid_redirect", token),
      rtdbGet(ctx.dbUrl, "notify_requests", token),
      full ? null : rtdbQuery(ctx.dbUrl, "story_views", { shallow: "true" }, token),
      full ? null : rtdbQuery(ctx.dbUrl, "story_replies", { shallow: "true" }, token),
      full ? null : rtdbQuery(ctx.dbUrl, "reviews", { shallow: "true" }, token),
      full ? null : rtdbGet(ctx.dbUrl, "story_reply_index", token),
    ]);
  const u = {};
  for (const e of toEntries(phoneIdx)) if (drop.has(String(e.val.uid))) u["phone_index/" + e.key] = null;
  for (const e of toEntries(phonePw)) if (drop.has(String(e.val.uid))) u["phone_pw/" + e.key] = null;
  // Birlashtirilgan eski hisob o'chirilgan mijozga yo'naltirilgan bo'lsa — uni tiriltirmasin
  for (const e of toEntries(redirects)) if (drop.has(String(e.val.to))) u["uid_redirect/" + e.key] = null;
  for (const e of toEntries(notifyReq)) {
    for (const uid of Object.keys(asMap(e.val))) if (drop.has(uid)) u["notify_requests/" + e.key + "/" + uid] = null;
  }
  for (const e of toEntries(replyIdx)) if (drop.has(String(e.val.uid))) u["story_reply_index/" + e.key] = null;
  for (const uid of uids) {
    u["users/" + uid] = null;
    u["customer_registrations/" + uid] = null;
    u["customer_registration_pending/" + uid] = null;
    if (full) continue;
    u["loyalty_accounts/" + uid] = null;
    u["order_attempts/" + uid] = null;
    u["order_chats/" + uid] = null;
    u["ai_requests/" + uid] = null;
    u["admin_notifications/new_customer_" + uid] = null;
    for (const sid of Object.keys(asMap(viewsShallow))) u["story_views/" + sid + "/" + uid] = null;
    for (const sid of Object.keys(asMap(repliesShallow))) u["story_replies/" + sid + "/" + uid] = null;
    for (const pid of Object.keys(asMap(reviewsShallow))) u["reviews/" + pid + "/" + uid] = null;
  }
  return u;
}

async function adminResetUsersPage(ctx, token, env, mode, cursor, now) {
  const page = await readAdminResetPage(ctx, token, cursor);
  const admins = getAdminIds(env);
  const stats = { scanned: page.keys.length, deleted: 0, cleaned: 0, keptWithOrders: 0 };
  const drop = [];
  const keep = [];
  for (const uid of page.keys) {
    const user = plainObj(page.users[uid]);
    if (!admins.includes(uid) && !customerIdentity(user).complete) {
      if (mode === "incomplete" && toEntries(user.orders).length) { stats.keptWithOrders++; continue; }
      drop.push(uid);
    } else if (mode === "full") {
      keep.push({ uid, user });
    }
  }
  const u = {};
  if (keep.length) {
    const markers = asMap(await rtdbQuery(ctx.dbUrl, "customer_registrations", { shallow: "true" }, token));
    for (const { uid, user } of keep) {
      const base = "users/" + uid;
      u[base + "/orders"] = null;
      for (const k of Object.keys(plainObj(user.phase2))) {
        if (!ADMIN_RESET_KEEP_PHASE2.includes(k)) u[base + "/phase2/" + k] = null;
      }
      // Ilova shu belgini ko'rib telefondagi eski keshbek/bildirishnomalarni ham
      // tozalaydi — aks holda ular ko'rinib turar va serverga qayta yozilardi.
      u[base + "/phase2/resetAt"] = now;
      // Umumiy tozalash bilan shu sahifa orasida yaratilgan yozuvlar ham qolmasin.
      u["loyalty_accounts/" + uid] = null;
      u["order_attempts/" + uid] = null;
      u["order_chats/" + uid] = null;
      u["ai_requests/" + uid] = null;
      // Ro'yxatdan o'tganlik saqlanadi; admin inbox tozalangani uchun «yangi
      // mijoz» xabari qayta yaratilmasin (Worker ham, bot ham notify:false'ni hurmat qiladi).
      if (markers[uid]) u["customer_registrations/" + uid + "/notify"] = false;
    }
    stats.cleaned = keep.length;
  }
  if (drop.length) {
    Object.assign(u, await adminResetDropPaths(ctx, token, mode, drop));
    stats.deleted = drop.length;
  }
  if (Object.keys(u).length) await rtdbPatch(ctx.dbUrl, "", u, token);
  for (const uid of drop) redirectCache.delete(uid);
  return {
    stats,
    cursor: page.keys.length ? page.keys[page.keys.length - 1] : cursor,
    done: !page.more,
  };
}

async function handleAdminReset(request, env) {
  try {
    const body = await readJsonBody(request);
    const identity = await authenticateBody(body, env);
    if (!getAdminIds(env).includes(identity.uid)) throw httpError(403, "faqat admin");
    const mode = body.mode === "full" || body.mode === "incomplete" ? body.mode : "";
    if (!mode) throw httpError(400, "mode: full yoki incomplete");
    if (body.confirm !== ADMIN_RESET_CONFIRM) throw httpError(400, "tasdiq kerak (confirm: " + ADMIN_RESET_CONFIRM + ")");
    const password = typeof body.password === "string" ? body.password : "";
    if (!password || password.length > 128) throw httpError(400, "parol kerak");
    const cursor = body.cursor == null || body.cursor === "" ? "" : requireSafeUid(body.cursor, 400);
    // Fail closed before requesting DB credentials if no strong secret is configured.
    if (typeof env.ADMIN_RESET_PASSWORD !== "string" || env.ADMIN_RESET_PASSWORD.length < 12 || env.ADMIN_RESET_PASSWORD.length > 128 || !env.ADMIN_RESET_PASSWORD.trim()) throw httpError(503, "admin reset sozlanmagan");
    const ctx = getDbContext(env);
    const token = await getAccessToken(env);
    await assertAdminResetPassword(ctx, token, env, identity.uid, password);

    const now = Date.now();
    const out = { ok: true, mode };
    if (!cursor) {
      // Birinchi qadam: umumiy tugunlar (faqat full), jurnal yozuvi, jami mijozlar soni.
      const [usersShallow, outboxShallow] = await Promise.all([
        rtdbQuery(ctx.dbUrl, "users", { shallow: "true" }, token),
        mode === "full" ? rtdbQuery(ctx.dbUrl, "notification_outbox", { shallow: "true" }, token) : null,
      ]);
      out.total = Object.keys(asMap(usersShallow)).length;
      const g = {};
      if (mode === "full") {
        for (const node of ADMIN_RESET_WIPE_NODES) g[node] = null;
        // «Yangi mijoz» claim'lari QOLADI: ular Telegram'ga «Yangi mijoz ro'yxatdan
        // o'tdi» xabari ikkinchi marta ketishini to'sadi (account-delete ham shunday).
        for (const k of Object.keys(asMap(outboxShallow))) {
          if (k.indexOf("new_customer_") !== 0) g["notification_outbox/" + k] = null;
        }
      }
      g["audit_log/" + now + "_" + String(1000 + Math.floor(Math.random() * 9000))] = {
        ts: now, kind: "admin_reset", mode, by: identity.uid, source: identity.source, users: out.total,
      };
      await rtdbPatch(ctx.dbUrl, "", g, token);
    }
    const page = await adminResetUsersPage(ctx, token, env, mode, cursor, now);
    out.page = page.stats;
    out.cursor = page.cursor;
    out.done = page.done;
    return json(out);
  } catch (e) {
    const response = errorResponse(e);
    if (response.status === 429) response.headers.set("Retry-After", String(e.extra && e.extra.retryAfter || 900));
    return response;
  }
}
// Read-only public showcase: intentionally no privileged Firebase credentials.
// Only a bounded window of already-public products is read. Never return raw rows.
const PUBLIC_CATALOG_MAX_BYTES = 2 * 1024 * 1024;
const PUBLIC_CATALOG_LIMIT = 60;
function publicCatalogNumber(v) {
  return typeof v === "number" && Number.isFinite(v) ? v :
    typeof v === "string" && /^\d+(?:\.\d+)?$/.test(v.trim()) ? Number(v) : null;
}
function publicCatalogText(v, limit) {
  return typeof v === "string" ? v.trim().slice(0, limit) : "";
}
function publicCatalogRows(v) {
  return v && typeof v === "object" ? Object.values(v) : [];
}
function publicCatalogImage(v) {
  if (typeof v !== "string" || v.length > 2048) return "";
  try {
    const u = new URL(v);
    if (u.protocol !== "https:" || u.username || u.password || u.port) return "";
    if (!["i.ibb.co","ibb.co","i.postimg.cc","postimg.cc","firebasestorage.googleapis.com","storage.googleapis.com"].includes(u.hostname)) return "";
    return u.href;
  } catch (_) { return ""; }
}
function publicCatalogAvailability(p) {
  if (p.product_type === "razmerli") {
    const sizes = publicCatalogRows(p.sizes);
    if (!sizes.length) return null;
    const values = sizes.map(s => publicCatalogNumber(s?.stock));
    if (values.some(n => n === null || n < 0)) return null;
    return values.some(n => n > 0);
  }
  const n = publicCatalogNumber(p.stock);
  return n === null || n < 0 ? null : n > 0;
}
function publicCatalogProject(raw, now = Date.now()) {
  const items = [], seen = new Set();
  for (const p of publicCatalogRows(raw).reverse()) {
    if (!p || typeof p !== "object" || Array.isArray(p) || p.is_draft) continue;
    const id = publicCatalogNumber(p.id), name = publicCatalogText(p.name, 200);
    if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id) || !name) continue;
    seen.add(id);
    const price = publicCatalogNumber(p.price), old = publicCatalogNumber(p.oldPrice), flash = publicCatalogNumber(p.flashUntil);
    const validPrice = price !== null && price > 0 && price <= 500000000 && !(flash !== null && flash > 0 && flash <= now);
    const categories = [...new Set([p.category, ...publicCatalogRows(p.categories)].filter(v => typeof v === "string" && /^[a-z0-9][a-z0-9-]{0,59}$/.test(v)))].slice(0, 32);
    const image = [p.img, ...publicCatalogRows(p.images).slice(0, 5), p.image].map(publicCatalogImage).find(Boolean) || "";
    items.push({id, name, code: publicCatalogText(p.code, 80), categories, image,
      available: publicCatalogAvailability(p), price: validPrice ? price : null,
      new: p.badge === "new", hot: p.badge === "hot", promo: validPrice && old !== null && old > price});
    if (items.length >= PUBLIC_CATALOG_LIMIT) break;
  }
  return items;
}
async function publicCatalogRead(response) {
  if (!response.ok || Number(response.headers.get("content-length")) > PUBLIC_CATALOG_MAX_BYTES || !response.body?.getReader) throw Error("upstream");
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let text = "", bytes = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > PUBLIC_CATALOG_MAX_BYTES) { await reader.cancel(); throw Error("size"); }
      text += decoder.decode(value, {stream:true});
    }
    const raw = JSON.parse(text + decoder.decode());
    if (raw !== null && typeof raw !== "object") throw Error("shape");
    return raw;
  } finally { reader.releaseLock(); }
}
async function handlePublicCatalog(request, env) {
  const reply = (body, status = 200) => new Response(JSON.stringify(body), {
    status, headers: {...cors, "Content-Type":"application/json; charset=utf-8",
      "Cache-Control":status === 200 ? "public, max-age=15" : "no-store",
      "X-Content-Type-Options":"nosniff"}
  });
  if (request.method !== "GET") return reply({ok:false,error:"method"},405);
  if (new URL(request.url).search) return reply({ok:false,error:"query"},400);
  // Deployment opt-in: do not activate a new public endpoint on the existing Worker
  // until the owner has verified its staging response and configured it explicitly.
  if (env.PUBLIC_CATALOG_ENABLED !== "1") return reply({ok:false,error:"disabled"},503);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const endpoint = new URL((env.FIREBASE_DB_URL || DEFAULT_DB_URL).replace(/\/$/, "") + "/products.json");
    if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.port ||
        !/^[a-z0-9-]+(?:\.firebaseio\.com|(?:\.[a-z0-9-]+)?\.firebasedatabase\.app)$/.test(endpoint.hostname) ||
        endpoint.pathname !== "/products.json") throw Error("configuration");
    endpoint.searchParams.set("orderBy", '"$key"');
    endpoint.searchParams.set("limitToLast", String(PUBLIC_CATALOG_LIMIT));
    const read = async () => publicCatalogRead(await fetch(endpoint.toString(), {method:"GET",signal:controller.signal,redirect:"error"}));
    const recent = await read();
    let items = publicCatalogProject(recent);
    if (!items.length && publicCatalogRows(recent).filter(p=>p && typeof p==="object" && !Array.isArray(p)).length >= PUBLIC_CATALOG_LIMIT) {
      endpoint.searchParams.delete("limitToLast");
      endpoint.searchParams.set("limitToFirst", String(PUBLIC_CATALOG_LIMIT));
      items = publicCatalogProject(await read());
    }
    return reply({ok:true,version:1,scope:"selection",items});
  } catch (_) {
    return reply({ok:false,error:"catalog_unavailable"},controller.signal.aborted?504:502);
  } finally { clearTimeout(timeout); }
}
