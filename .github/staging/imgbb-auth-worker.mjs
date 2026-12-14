// Isolated owner-operated staging ONLY. Never deploy this module as the sales Worker.
const STAGING_HOST = "avtoa1-imgbb-staging.anvaraxtamov70.workers.dev";
const DEFAULT_ADMIN_IDS = [];
const DEFAULT_FIREBASE_PROJECT_ID = "";
const cors = {};
const TELEGRAM_INIT_MAX_AGE = 60 * 60;
const CLOCK_SKEW_SECONDS = 300;
const JWKS_REFRESH_COOLDOWN_MS = 5 * 1000;
const JWKS_NEGATIVE_TTL_MS = 60 * 1000;
const IMG_PROXY_HOSTS = ["i.ibb.co", "image.ibb.co"];
const IMGBB_UPLOAD_MAX = 8 * 1024 * 1024;
const firebaseCertCache = {
  keys: null,
  expiresAt: 0,
  refreshPromise: null,
  nextForcedRefreshAt: 0,
  negativeKids: new Map(),
};
const IMGBB_UPLOAD_TYPES = new Map([
  ["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"], ["image/gif", "gif"],
]);

function httpError(status, message, extra) {
  // Object.assign: natija o'sha-o'sha (Error + status/extra), lekin Cloudflare
  // muharriridagi TypeScript tekshiruvi "status Error'da yo'q" deb qizil chizmaydi.
  return Object.assign(new Error(message), { status, extra: extra || null });
}

function requireSafeUid(value, status) {
  const uid = String(value == null ? "" : value);
  if (!uid || uid.length > 128 || /[.#$\[\]/\u0000-\u001F\u007F]/.test(uid)) {
    throw httpError(status || 400, "uid noto'g'ri");
  }
  return uid;
}

function constantTimeEqual(a, b) {
  a = String(a);
  b = String(b);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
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

function decodeJwtPart(part) {
  try {
    return JSON.parse(new TextDecoder().decode(base64UrlToBytes(part)));
  } catch (_) {
    throw httpError(401, "ID token formati noto'g'ri");
  }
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

function getAdminIds(env) {
  if (env && env.ADMIN_IDS) {
    return String(env.ADMIN_IDS)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return DEFAULT_ADMIN_IDS;
}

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

const JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
async function fetch(input, options = {}) {
  // Only these two outbound destinations exist. No database, signing or bot API.
  if (input === "https://api.imgbb.com/1/upload") {
    return globalThis.fetch(input + "?expiration=600", {...options, redirect:"manual"});
  }
  if (input === JWKS_URL) {
    return globalThis.fetch(input, {...options, redirect:"manual", signal:AbortSignal.timeout(15000)});
  }
  throw new Error("staging destination blocked");
}
function stageReply(status, error) {
  return new Response(JSON.stringify({ok:false,error}), {status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.hostname !== STAGING_HOST || url.protocol !== "https:" || url.port) return stageReply(404,"not_found");
    if (url.pathname === "/" && request.method === "GET") {
      return new Response(JSON.stringify({ok:true,mode:"staging-only",version:"imgbb-auth-v1"}),{headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
    }
    if (url.pathname !== "/imgbb-upload" || url.search || request.method !== "POST") return stageReply(404,"not_found");
    const gate = env.STAGING_TEST_TOKEN;
    const supplied = request.headers.get("X-Staging-Test-Token") || "";
    if (typeof gate !== "string" || !/^[a-f0-9]{64}$/.test(gate) || !constantTimeEqual(gate,supplied)) return stageReply(401,"staging_gate");
    if (typeof env.ADMIN_IDS !== "string" || !env.ADMIN_IDS.trim()) return stageReply(503,"staging_admin_not_configured");
    // Test identities only: no production signing key, service account or database.
    if (request.headers.has("X-Init-Data") && (typeof env.BOT_TOKEN !== "string" || !env.BOT_TOKEN)) return stageReply(503,"staging_bot_not_configured");
    if (request.headers.has("Authorization") && !/^avtoa1-auth-staging(?:-[a-z0-9]+)?$/.test(env.FIREBASE_PROJECT_ID || "")) return stageReply(503,"staging_firebase_not_configured");
    return handleImgbbUpload(request,env);
  }
};
