/* =====================================================================
   test-order-flow.js — BUYURTMA OQIMINING TO'LIQ SINOVI (Worker)
   ---------------------------------------------------------------------
   Haqiqiy cloudflare-worker.js import qilinadi (nusxa emas). Tashqi
   xizmatlar SOXTA, lekin haqiqiy xatti-harakat bilan:
     • Firebase RTDB  — ETag / If-Match (412), massiv <-> obyekt;
     • Google OAuth   — access_token;
     • Telegram API   — har chaqiruv yoziladi, xato berdirish mumkin.
   Qo'riqlanadigan narsalar (hammasi haqiqiy nosozliklardan):
     1) Yangi buyurtma BARCHA adminlarga tugmali kartochka bilan boradi
        (ilgari faqat ADMIN_IDS[0], tugmasiz, mijoz brauzeridan).
     2) Takroriy so'rov dublikat xabar bermaydi.
     3) Holat o'zgarsa kartochkalar yangilanadi, mijozga xabar boradi.
     4) Bot HMAC imzosi: to'g'ri — o'tadi; buzuq/eski/begona — rad.
     5) Mijoz faqat "kutilmoqda" buyurtmani bekor qila oladi.
     6) Qaytarish (yetkazildi -> bekor): stok + cashback qaytadi.
     7) Eski (legacy) buyurtma holatini o'zgartirish mumkin (ilgari 404).
     8) O'chirilgan tovar bekor qilishni BLOKLAMAYDI.
     9) Telegram vaqtincha ishlamasa — /order-notify faqat yetmaganlarga.
    9b) Mijoz xabari KO'PI BILAN BIR MARTA (yakuniy yozuv yo'qolsa ham —
        ilgari "qabul qilindi" ikki marta kelardi); 429 — qayta yuboriladi.
    9c) notifyMode:"split" + /order-deliver; Cloudflare bepul rejasi
        byudjeti (bitta so'rovga 50 ta tashqi fetch) oshib ketmaydi.
   Ishga tushirish: node .github/test-order-flow.js
   ===================================================================== */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const nodeCrypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const BOT_TOKEN = '123:TEST_TOKEN_FOR_ORDER_FLOW';
const ADMINS = ['5105291033', '483425630', '5302078'];
const CUSTOMER = '777000111';
const OTHER = '777000222';

let passed = 0, failed = 0;
const fails = [];
function ok(cond, msg) {
  if (cond) { passed++; }
  else { failed++; fails.push(msg); console.error('  ❌ ' + msg); }
}
function eq(a, b, msg) {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  ok(A === B, msg + '  (kutilgan ' + B + ', chiqdi ' + A + ')');
}

// ---------------------------------------------------------------------
//  SOXTA RTDB
// ---------------------------------------------------------------------
function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
function normalize(v) {
  // Firebase massivni obyekt sifatida saqlaydi; o'qishda zich raqamli
  // kalitlarni yana massivga aylantiradi.
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) {
    const o = {};
    v.forEach((x, i) => { if (x !== null && x !== undefined) o[String(i)] = normalize(x); });
    return Object.keys(o).length ? o : null;
  }
  const o = {};
  for (const k of Object.keys(v)) {
    const n = normalize(v[k]);
    if (n !== null && n !== undefined) o[k] = n;
  }
  return Object.keys(o).length ? o : null;
}
function render(v) {
  if (v === null || typeof v !== 'object') return v;
  const keys = Object.keys(v);
  const allInt = keys.length && keys.every((k) => /^(0|[1-9]\d*)$/.test(k));
  if (allInt) {
    const max = Math.max(...keys.map(Number));
    if (max < keys.length * 2) {
      const arr = new Array(max + 1).fill(null);
      keys.forEach((k) => { arr[Number(k)] = render(v[k]); });
      return arr;
    }
  }
  const o = {};
  keys.forEach((k) => { o[k] = render(v[k]); });
  return o;
}
class FakeDB {
  constructor(data) { this.root = normalize(clone(data)) || {}; this.writes = []; }
  parts(p) { return String(p).split('/').filter(Boolean); }
  get(p) {
    let n = this.root;
    for (const k of this.parts(p)) { if (!n || typeof n !== 'object') return null; n = n[k]; }
    return n === undefined ? null : n;
  }
  set(p, val) {
    const parts = this.parts(p);
    const v = normalize(clone(val));
    if (!parts.length) { this.root = v || {}; return; }
    let n = this.root;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!n[parts[i]] || typeof n[parts[i]] !== 'object') n[parts[i]] = {};
      n = n[parts[i]];
    }
    const last = parts[parts.length - 1];
    if (v === null || v === undefined) delete n[last]; else n[last] = v;
    this.writes.push(p);
  }
  etag(p) { return '"' + nodeCrypto.createHash('sha1').update(JSON.stringify(this.get(p))).digest('hex') + '"'; }
  read(p) { return render(clone(this.get(p))); }
}

// ---------------------------------------------------------------------
//  SOXTA fetch
// ---------------------------------------------------------------------
const DB_URL = 'https://test-rtdb.example';
let db, tgCalls, tgFail, tgThrow, dbFail, dbLoseResponse, msgSeq;
// Har bir chaqiruvdagi tashqi fetch soni (Cloudflare bepul rejasi: 50 ta).
let fetchCount = 0;
function resetWorld(data) {
  db = new FakeDB(data);
  tgCalls = [];
  tgFail = null;   // (method, payload) => null | {status, description}
  tgThrow = null;  // (method, payload) => true — fetch tarmoq xatosi tashlaydi
  dbFail = null;   // (method, path, body) => null | HTTP status
  dbLoseResponse = null; // (method, path, value) => true AFTER durable write
  msgSeq = 1000;
}
function jsonResponse(obj, status, headers) {
  return new Response(JSON.stringify(obj), { status: status || 200, headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}) });
}
globalThis.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input.url;
  const opts = init || {};
  const method = String(opts.method || 'GET').toUpperCase();
  fetchCount++;
  if (url.startsWith('https://oauth2.googleapis.com/token')) {
    return jsonResponse({ access_token: 'test-access-token', expires_in: 3600 });
  }
  if (url.startsWith('https://api.telegram.org/bot')) {
    const tail = url.slice('https://api.telegram.org/bot'.length);
    const tgMethod = tail.slice(tail.indexOf('/') + 1);
    const payload = JSON.parse(opts.body || '{}');
    tgCalls.push({ method: tgMethod, payload });
    if (tgThrow && tgThrow(tgMethod, payload)) throw new Error('network connection lost');
    const f = tgFail && tgFail(tgMethod, payload);
    if (f) return jsonResponse({ ok: false, description: f.description || 'fail' }, f.status || 500);
    return jsonResponse({ ok: true, result: { message_id: ++msgSeq } });
  }
  if (url.startsWith(DB_URL)) {
    const u = new URL(url);
    const p = decodeURIComponent(u.pathname.replace(/\.json$/, ''));
    const h = new Headers(opts.headers || {});
    if (h.get('Authorization') !== 'Bearer test-access-token') return jsonResponse({ error: 'auth' }, 401);
    const dbErr = dbFail && dbFail(method, p, opts.body);
    if (dbErr) return jsonResponse({ error: 'injected' }, dbErr);
    if (method === 'GET') {
      const headers = {};
      if (u.searchParams.has('print')) return jsonResponse({ error: 'unexpected GET print' }, 400);
      if (h.get('X-Firebase-ETag') === 'true') headers.ETag = db.etag(p);
      return jsonResponse(db.read(p), 200, headers);
    }
    // Match the actual RTDB REST restriction, not just the happy path.
    if (u.searchParams.get('print') === 'silent' && (h.has('If-Match') || h.has('If-None-Match'))) {
      return jsonResponse({error:"print=silent cannot be combined with conditional requests"}, 400);
    }
    if (method === 'PUT') {
      const im = h.get('If-Match');
      if (im && im !== db.etag(p)) return jsonResponse({ error: 'etag' }, 412);
      const val = JSON.parse(opts.body);
      db.set(p, val);
      if (dbLoseResponse && dbLoseResponse(method, p, val)) throw new Error('response lost after durable RTDB write');
      return u.searchParams.get('print') === 'silent' ? new Response(null, { status: 204 }) : jsonResponse(val);
    }
    if (method === 'PATCH') {
      const val = JSON.parse(opts.body);
      for (const k of Object.keys(val)) db.set(p + '/' + k, val[k]);
      return u.searchParams.get('print') === 'silent' ? new Response(null, { status: 204 }) : jsonResponse(val);
    }
    return jsonResponse({ error: 'method' }, 405);
  }
  throw new Error('kutilmagan fetch: ' + url);
};

// ---------------------------------------------------------------------
//  Yordamchilar
// ---------------------------------------------------------------------
function hmac(key, msg) { return nodeCrypto.createHmac('sha256', key).update(msg).digest(); }
function initDataFor(uid, ageSeconds, firstName) {
  const authDate = Math.floor(Date.now() / 1000) - (ageSeconds || 0);
  const params = new URLSearchParams();
  params.set('auth_date', String(authDate));
  params.set('query_id', 'AAH' + uid);
  params.set('user', JSON.stringify({ id: Number(uid), first_name: firstName || 'Test' }));
  const pairs = [];
  for (const [k, v] of params) pairs.push(k + '=' + v);
  pairs.sort();
  const secret = hmac('WebAppData', BOT_TOKEN);
  params.set('hash', hmac(secret, pairs.join('\n')).toString('hex'));
  return params.toString();
}
function botAuth(route, actor, fields, tsOverride) {
  const ts = tsOverride || Math.floor(Date.now() / 1000);
  const key = nodeCrypto.createHash('sha256').update('avto-a1-bot-auth|' + BOT_TOKEN).digest();
  const msg = ['a1bot', route, String(ts), String(actor)].concat(fields.map(String)).join('|');
  return { ts, actor: String(actor), sig: hmac(key, msg).toString('hex') };
}

let worker, env;
async function call(route, body) {
  const req = new Request('https://worker.test' + route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  fetchCount = 0;
  const res = await worker.fetch(req, env, undefined);
  let data = null;
  try { data = await res.json(); } catch (_) {}
  return { status: res.status, data, fetches: fetchCount };
}
const tgBy = (m) => tgCalls.filter((c) => c.method === m);

function baseData() {
  return {
    products: [
      { id: 1, name: 'Porshen', price: 100000, stock: 5 },
      { id: 2, name: 'Klapan', price: 50000, stock: 10, product_type: 'razmerli',
        sizes: [{ size: '92.5', stock: 4 }, { size: '93', stock: 2 }] },
      { id: 3, name: 'Moy filtri', price: 30000, stock: 7 },
    ],
    users: {
      [CUSTOMER]: { profile: { name: 'Ali', phone: '+998901112233', lang: 'uz' } },
      [OTHER]: { profile: { name: 'Vali', phone: '+998905556677', lang: 'ru' } },
    },
  };
}

async function placeOrder(uid, items, attemptId) {
  return call('/order-commit', {
    initData: initDataFor(uid),
    attemptId: attemptId || ('att_' + uid + '_' + Math.random().toString(36).slice(2, 10)),
    items,
    customer: { name: uid === CUSTOMER ? 'Ali' : 'Vali', phone: '+998901112233', address: 'Toshkent' },
    delivery: { method: 'courier', address: 'Chilonzor 5' },
    payment: { method: 'Naqd pul (yetkazilganda)' },
  });
}
async function setStatus(actorUid, uid, orderId, status, extra) {
  return call('/order-status', Object.assign({ initData: initDataFor(actorUid, 0, 'Anvar'), uid, orderId, status }, extra || {}));
}
async function botStatus(actor, uid, orderId, status, expectedFrom, tamper) {
  const auth = botAuth('order-status', actor, [uid, orderId, status, expectedFrom || '']);
  if (tamper) tamper(auth);
  const body = { uid, orderId, status, botAuth: auth };
  if (expectedFrom) body.expectedFrom = expectedFrom;
  return call('/order-status', body);
}
const stockOf = (idx) => db.read('products/' + idx + '/stock');

// ---------------------------------------------------------------------
async function main() {
  const tmp = path.join(os.tmpdir(), 'avto_worker_' + process.pid + '.mjs');
  fs.copyFileSync(path.join(ROOT, 'cloudflare-worker.js'), tmp);
  worker = (await import('file://' + tmp)).default;
  const { privateKey } = nodeCrypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  env = {
    BOT_TOKEN,
    FIREBASE_CLIENT_EMAIL: 'svc@test.iam.gserviceaccount.com',
    FIREBASE_PRIVATE_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    FIREBASE_DB_URL: DB_URL,
    ADMIN_IDS: ADMINS.join(','),
  };

  // Real REST helpers, backed by the same fake Firebase used by all order tests.
  // Conditional writes return a JSON body; unconditional writes can be silent.
  {
    resetWorld({ bandwidthProbe: { stock: 3 } });
    const src = fs.readFileSync(path.join(ROOT, 'cloudflare-worker.js'), 'utf8');
    const start = src.indexOf('function rtdbUrl(');
    const end = src.indexOf('async function rtdbCreateIfNull(', start);
    const { rtdbGet, rtdbGetEtag, rtdbPut, rtdbPatch } =
      new Function(src.slice(start, end) + '; return { rtdbGet, rtdbGetEtag, rtdbPut, rtdbPatch };')();
    const token = 'test-access-token';
    const before = await rtdbGetEtag(DB_URL, 'bandwidthProbe', token);
    eq(before.value, { stock: 3 }, 'ETag GET keeps JSON');
    const put = await rtdbPut(DB_URL, 'bandwidthProbe', { stock: 2 }, token, before.etag);
    eq(put.status, 200, 'conditional PUT is compatible with RTDB REST');
    eq(await put.json(), { stock: 2 }, 'conditional PUT returns committed value');
    const conflict = await rtdbPut(DB_URL, 'bandwidthProbe', { stock: 1 }, token, before.etag);
    eq(conflict.status, 412, 'stale ETag still rejects write');
    eq(await rtdbGet(DB_URL, 'bandwidthProbe', token), { stock: 2 }, 'conflict preserves committed stock');
    const unconditional = await rtdbPut(DB_URL, 'bandwidthProbe', { stock: 3 }, token);
    eq(unconditional.status, 204, 'unconditional PUT remains silent');
    eq(await unconditional.text(), '', 'unconditional PUT body is empty');
    const patch = await rtdbPatch(DB_URL, '', { 'bandwidthProbe/stock': 4 }, token);
    eq(patch.status, 204, 'root multipath PATCH suppresses response body');
    eq(await patch.text(), '', 'PATCH body is empty');
    eq(await rtdbGet(DB_URL, 'bandwidthProbe', token), { stock: 4 }, 'root multipath PATCH commits');
  }

  // ===== 1) Yangi buyurtma -> BARCHA adminlarga tugmali kartochka =====
  console.log('▶ 1) yangi buyurtma bildirishnomasi');
  resetWorld(baseData());
  const r1 = await placeOrder(CUSTOMER, [{ id: '1', size: '', qty: 2 }], 'attempt_one_123');
  eq(r1.status, 201, 'buyurtma yaratildi (201)');
  ok(r1.data && r1.data.notify === 'server', 'javobda notify:"server" bor (ilova o\'zi yubormaydi)');
  const o1 = r1.data.order;
  const key1 = CUSTOMER + '_' + o1.id;
  const sends1 = tgBy('sendMessage');
  const adminSends = sends1.filter((c) => ADMINS.includes(String(c.payload.chat_id)));
  eq(adminSends.map((c) => String(c.payload.chat_id)).sort(), ADMINS.slice().sort(), 'UCHALA adminga ham kartochka ketdi');
  ok(adminSends.every((c) => c.payload.reply_markup && c.payload.reply_markup.inline_keyboard.length === 2), 'kartochkada tugmalar bor');
  ok(adminSends[0].payload.text.includes('YANGI BUYURTMA') && adminSends[0].payload.text.includes('Porshen'), 'kartochkada mahsulot nomi bor');
  ok(adminSends[0].payload.text.includes('200 000'), 'kartochkada jami summa bor');
  const cust1 = sends1.filter((c) => String(c.payload.chat_id) === CUSTOMER);
  eq(cust1.length, 1, 'mijozga bitta tasdiq ketdi');
  ok(cust1[0].payload.text.includes(o1.code), 'mijoz xabarida buyurtma kodi bor');
  const ob1 = db.read('notification_outbox/' + key1);
  ok(ob1 && ob1.delivered === true && ob1.state === 'sent', 'outbox yetkazildi deb belgilandi');
  eq(Object.keys(db.read('order_tg/' + key1 + '/msgs') || {}).sort(), ADMINS.slice().sort(), 'har admin kartochkasi message_id saqlandi');
  eq(stockOf(0), 3, 'stok serverda kamaydi (5 -> 3)');

  // ===== 2) Takroriy so'rov — dublikat xabar YO'Q =====
  console.log('▶ 2) takroriy so\'rov');
  const before = tgCalls.length;
  const r1b = await placeOrder(CUSTOMER, [{ id: '1', size: '', qty: 2 }], 'attempt_one_123');
  eq(r1b.status, 200, 'takror -> 200');
  eq(r1b.data.order.id, o1.id, 'takror o\'sha buyurtmani qaytardi');
  eq(tgCalls.length, before, 'takror Telegram xabar YUBORMADI');
  eq(stockOf(0), 3, 'takror stokni ikkinchi marta kamaytirmadi');

  // ===== 3) Admin (Mini App) qabul qiladi -> kartochkalar yangilanadi =====
  console.log('▶ 3) admin holatni o\'zgartiradi');
  tgCalls = [];
  const r3 = await setStatus(ADMINS[1], CUSTOMER, o1.id, 'qabul');
  eq(r3.status, 200, 'qabul -> 200');
  ok(r3.data.notify === 'server', 'holat javobida notify:"server"');
  const edits = tgBy('editMessageText');
  eq(edits.length, 3, 'uchala admin kartochkasi tahrirlandi');
  ok(edits.every((c) => c.payload.reply_markup.inline_keyboard[0][0].callback_data.startsWith('ord:y:')), 'keyingi tugma — "Yo\'lga chiqdi"');
  ok(edits[0].payload.text.includes('Qabul qilindi') && edits[0].payload.text.includes('Anvar'), 'kartochkada yangi holat va kim o\'zgartirgani');
  const cust3 = tgBy('sendMessage').filter((c) => String(c.payload.chat_id) === CUSTOMER);
  eq(cust3.length, 1, 'mijozga holat xabari ketdi');
  ok(cust3[0].payload.text.includes('qabul qilindi') && cust3[0].payload.text.includes('Porshen'), 'mijoz xabarida tovarlar ro\'yxati bor (ilgari bo\'sh edi)');
  eq(db.read('users/' + CUSTOMER + '/orders/' + o1.id + '/status'), 'qabul', 'mijoz ro\'yxati yangilandi');
  eq(db.read('orders/' + key1 + '/status'), 'qabul', 'markaziy yozuv yangilandi');
  // takroriy bosish
  tgCalls = [];
  const r3b = await setStatus(ADMINS[0], CUSTOMER, o1.id, 'qabul');
  ok(r3b.status === 200 && r3b.data.duplicate === true, 'qayta bosish — duplicate, xato emas');
  eq(tgCalls.length, 0, 'qayta bosish yangi xabar yubormadi');

  // ===== 4) Bot HMAC imzosi =====
  console.log('▶ 4) bot imzosi');
  const bad = await botStatus(ADMINS[0], CUSTOMER, o1.id, 'yolda', '', (a) => { a.sig = a.sig.replace(/^./, (c) => (c === 'a' ? 'b' : 'a')); });
  eq(bad.status, 401, 'buzuq imzo -> 401');
  const stale = await call('/order-status', { uid: CUSTOMER, orderId: o1.id, status: 'yolda',
    botAuth: botAuth('order-status', ADMINS[0], [CUSTOMER, o1.id, 'yolda', ''], Math.floor(Date.now() / 1000) - 3600) });
  eq(stale.status, 401, 'eski imzo -> 401');
  const notAdmin = await botStatus(CUSTOMER, CUSTOMER, o1.id, 'yolda');
  eq(notAdmin.status, 403, 'admin bo\'lmagan actor -> 403');
  const swapped = await call('/order-status', { uid: CUSTOMER, orderId: o1.id, status: 'bekor_qilingan',
    botAuth: botAuth('order-status', ADMINS[0], [CUSTOMER, o1.id, 'yolda', '']) });
  eq(swapped.status, 401, 'imzolangan maydonni almashtirish -> 401');
  eq(db.read('orders/' + key1 + '/status'), 'qabul', 'rad etilgan so\'rovlar hech narsa o\'zgartirmadi');
  const wrongFrom = await botStatus(ADMINS[0], CUSTOMER, o1.id, 'yolda', 'kutilmoqda');
  eq(wrongFrom.status, 409, 'expectedFrom mos emas -> 409');
  const good = await botStatus(ADMINS[0], CUSTOMER, o1.id, 'yolda', 'qabul');
  eq(good.status, 200, 'to\'g\'ri imzo -> holat o\'zgardi');
  eq(db.read('orders/' + key1 + '/status'), 'yolda', 'bot orqali yolda');
  const skip = await botStatus(ADMINS[0], CUSTOMER, o1.id, 'kutilmoqda');
  eq(skip.status, 409, 'orqaga (yolda -> kutilmoqda) o\'tish taqiqlangan');

  // ===== 5) Mijozning bekor qilishi =====
  console.log('▶ 5) mijoz bekor qilishi');
  const late = await setStatus(CUSTOMER, CUSTOMER, o1.id, 'bekor_qilingan');
  eq(late.status, 409, 'yo\'ldagi buyurtmani mijoz bekor qila olmaydi');
  const r5 = await placeOrder(CUSTOMER, [{ id: '2', size: '92.5', qty: 3 }], 'attempt_two_123');
  eq(r5.status, 201, '2-buyurtma yaratildi');
  const o2 = r5.data.order;
  eq(db.read('products/1/sizes/0/stock'), 1, 'razmer stoki kamaydi (4 -> 1)');
  const foreign = await setStatus(OTHER, CUSTOMER, o2.id, 'bekor_qilingan');
  eq(foreign.status, 403, 'begona mijoz bekor qila olmaydi');
  const accept = await setStatus(CUSTOMER, CUSTOMER, o2.id, 'qabul');
  eq(accept.status, 403, 'mijoz o\'zi qabul qila olmaydi');
  tgCalls = [];
  const self = await setStatus(CUSTOMER, CUSTOMER, o2.id, 'bekor_qilingan');
  eq(self.status, 200, 'mijoz kutilmoqda buyurtmani bekor qildi');
  eq(db.read('products/1/sizes/0/stock'), 4, 'razmer stoki qaytdi (1 -> 4)');
  const alerts = tgBy('sendMessage').filter((c) => ADMINS.includes(String(c.payload.chat_id)));
  eq(alerts.length, 3, 'uchala adminga "mijoz bekor qildi" ogohlantirishi');
  ok(alerts[0].payload.text.includes('Mijoz buyurtmani bekor qildi'), 'ogohlantirish matni');
  ok(alerts[0].payload.reply_parameters && alerts[0].payload.reply_parameters.message_id, 'ogohlantirish kartochkaga javob sifatida');
  const selfMsg = tgBy('sendMessage').filter((c) => String(c.payload.chat_id) === CUSTOMER);
  ok(selfMsg.length === 1 && selfMsg[0].payload.text.includes('bekor qildingiz'), 'mijozga "siz bekor qildingiz" xabari');
  eq(tgBy('editMessageText').length, 3, 'kartochkalar "bekor" holatiga yangilandi');
  eq(tgBy('editMessageText')[0].payload.reply_markup.inline_keyboard, [], 'bekor kartochkada tugma qolmadi');

  // ===== 6) Yetkazildi -> Qaytarish =====
  console.log('▶ 6) yetkazildi va qaytarish');
  const d = await setStatus(ADMINS[0], CUSTOMER, o1.id, 'yetkazildi');
  eq(d.status, 200, 'yetkazildi');
  const earned = db.read('loyalty_accounts/' + CUSTOMER + '/earned');
  ok(earned > 0, 'cashback berildi (' + earned + ')');
  tgCalls = [];
  const ret = await setStatus(ADMINS[0], CUSTOMER, o1.id, 'bekor_qilingan');
  eq(ret.status, 200, 'yetkazilgan buyurtmani qaytarish mumkin (ilgari taqiqlangan edi)');
  eq(stockOf(0), 5, 'qaytarilgan tovar omborga qaytdi (3 -> 5)');
  eq(db.read('loyalty_accounts/' + CUSTOMER + '/reversed'), earned, 'berilgan cashback qaytarib olindi');
  const retMsg = tgBy('sendMessage').filter((c) => String(c.payload.chat_id) === CUSTOMER);
  ok(retMsg.length === 1 && retMsg[0].payload.text.includes('qaytarildi'), 'mijozga "qaytarildi" xabari');
  const again = await setStatus(ADMINS[0], CUSTOMER, o1.id, 'qabul');
  eq(again.status, 409, 'bekor qilingandan keyin hech qayerga o\'tib bo\'lmaydi');

  // ===== 7) Eski (legacy) buyurtma =====
  console.log('▶ 7) eski buyurtma');
  const legacyData = baseData();
  legacyData.users[OTHER].orders = [
    { id: 1700000000001, code: 'A1-OLD01', status: 'kutilmoqda', total: 100000, items: { '2||92_dot_5': 2 }, date: '01.01.2025', time: '10:00' },
    { id: 1700000000002, code: 'A1-OLD02', status: 'qabul', total: 30000, items: { '3||Universal': 1 } },
  ];
  legacyData.products[1].sizes[0].stock = 1;
  resetWorld(legacyData);
  const l1 = await setStatus(ADMINS[0], OTHER, '1700000000002', 'yolda');
  eq(l1.status, 200, 'eski buyurtma holati o\'zgardi (ilgari 404 edi)');
  const usersOrders = db.read('users/' + OTHER + '/orders');
  const legacyArr = Array.isArray(usersOrders) ? usersOrders : Object.values(usersOrders);
  eq(legacyArr.find((o) => o.code === 'A1-OLD02').status, 'yolda', 'mijoz ro\'yxatidagi eski yozuv yangilandi');
  eq(legacyArr.find((o) => o.code === 'A1-OLD01').status, 'kutilmoqda', 'qo\'shni eski buyurtmaga tegilmadi');
  ok(db.read('orders/' + OTHER + '_1700000000002/legacyAdopted') === true, 'markaziy yozuv yaratildi');
  const ruMsg = tgBy('sendMessage').filter((c) => String(c.payload.chat_id) === OTHER);
  ok(ruMsg.length === 1 && ruMsg[0].payload.text.includes('в пути'), 'mijozga O\'Z TILIDA (rus) xabar');
  const l2 = await setStatus(ADMINS[0], OTHER, '1700000000001', 'bekor_qilingan');
  eq(l2.status, 200, 'eski buyurtmani bekor qilish');
  eq(db.read('products/1/sizes/0/stock'), 3, 'eski "92_dot_5" razmeri to\'g\'ri tiklandi (1 -> 3)');

  // ===== 7b) Eski buyurtma — pul xavfsizligi (review topilmalari) =====
  console.log('▶ 7b) eski buyurtma: cashback ikki marta qaytmasligi');
  const lg = baseData();
  lg.users[CUSTOMER].orders = [
    // eski oqimda bekor qilingan, cashback eski mijoz kodi tomonidan QAYTARILGAN
    { id: 1700000000010, code: 'A1-C1', status: 'bekor_qilingan', total: 100000, cashbackUsed: 20000, items: { '1||Universal': 1 } },
    // eski oqimda yetkazilgan (cashback eski kod bilan berilgan)
    { id: 1700000000011, code: 'A1-D1', status: 'yetkazildi', total: 100000, items: { '1||Universal': 1 } },
    // eski "kutilmoqda" (aslida berilgan bo'lishi mumkin)
    { id: 1700000000012, code: 'A1-K1', status: 'kutilmoqda', total: 50000, items: { '3': 2, '1||Gazel Biznes': 1 } },
  ];
  lg.users[CUSTOMER].phase2 = { cashbackTotal: 5000, cashbackSpent: 20000, cashbackRefunded: 20000 };
  resetWorld(lg);
  const dupCust = await setStatus(CUSTOMER, CUSTOMER, '1700000000010', 'bekor_qilingan');
  eq(dupCust.status, 403, 'mijoz eski buyurtmani bekor qila olmaydi');
  tgCalls = [];
  const dupAdm = await setStatus(ADMINS[0], CUSTOMER, '1700000000010', 'bekor_qilingan');
  ok(dupAdm.status === 200 && dupAdm.data.duplicate === true, 'eski bekor buyurtmaga takror — duplicate');
  const acct = db.read('loyalty_accounts/' + CUSTOMER);
  ok(!acct || !acct.refunded || acct.refunded === 20000, 'cashback IKKINCHI marta qaytarilmadi (refunded=' + (acct && acct.refunded) + ')');
  eq(tgCalls.length, 0, 'takror — mijozga yana "bekor qilindi" xabari ketmadi');
  const retLegacy = await setStatus(ADMINS[0], CUSTOMER, '1700000000011', 'bekor_qilingan');
  eq(retLegacy.status, 409, 'eski oqimda yetkazilgan buyurtmani qaytarish bloklandi');
  eq(stockOf(0), 5, 'bloklangan qaytarish stokka tegmadi');
  const selfLegacy = await setStatus(CUSTOMER, CUSTOMER, '1700000000012', 'bekor_qilingan');
  eq(selfLegacy.status, 403, 'mijoz eski "kutilmoqda" buyurtmani ham bekor qila olmaydi');
  const admLegacy = await setStatus(ADMINS[0], CUSTOMER, '1700000000012', 'bekor_qilingan');
  eq(admLegacy.status, 200, 'admin eski buyurtmani bekor qila oladi');
  eq(stockOf(2), 9, '"||" siz eski kalit ("3") omborga qaytdi (7 -> 9)');
  eq(stockOf(0), 6, 'razmersiz tovardagi mashina nomi ("1||Gazel Biznes") umumiy stokka qaytdi');
  const toKut = await setStatus(ADMINS[0], CUSTOMER, '1700000000011', 'kutilmoqda');
  eq(toKut.status, 409, 'hech qaysi holatdan "kutilmoqda" ga o\'tib bo\'lmaydi');

  // ===== 7c) Mashina modeli tanlangan razmersiz tovar =====
  console.log('▶ 7c) mashina modeli tanlovi');
  resetWorld(baseData());
  const car = await placeOrder(CUSTOMER, [{ id: '1', size: 'Gazel Biznes', qty: 1 }, { id: '1', size: 'Gazel Next', qty: 1 }], 'attempt_car_123');
  eq(car.status, 201, 'mashina tanlangan oddiy tovar SOTIB OLINADI (ilgari 400 edi)');
  eq(stockOf(0), 3, 'umumiy stokdan ayirildi (5 -> 3)');
  const carCard = tgBy('sendMessage').find((c) => String(c.payload.chat_id) === ADMINS[0]);
  ok(carCard && carCard.payload.text.includes('Gazel Biznes') && carCard.payload.text.includes('Gazel Next'), 'kartochkada mashina modeli ko\'rinadi');
  eq(Object.keys(car.data.order.items).length, 2, 'ikki mashina — ikki alohida qator');
  const carCancel = await setStatus(ADMINS[0], CUSTOMER, car.data.order.id, 'bekor_qilingan');
  ok(carCancel.status === 200 && stockOf(0) === 5, 'bekor qilinganda stok to\'liq qaytdi');

  // ===== 7d) Kartochka HTML'i rad etilsa — oddiy matn =====
  console.log('▶ 7d) kartochka zaxira yo\'li');
  resetWorld(baseData());
  tgFail = (m, p) => (m === 'sendMessage' && p.parse_mode === 'HTML' && ADMINS.includes(String(p.chat_id))
    ? { status: 400, description: "Bad Request: can't parse entities" } : null);
  const pf = await placeOrder(CUSTOMER, [{ id: '1', size: '', qty: 1 }], 'attempt_parse_123');
  const plainCards = tgBy('sendMessage').filter((c) => ADMINS.includes(String(c.payload.chat_id)) && !c.payload.parse_mode);
  eq(plainCards.length, 3, 'HTML rad etilsa — uchala adminga ODDIY MATN kartochka ketdi');
  ok(plainCards[0].payload.reply_markup && !/<b>/.test(plainCards[0].payload.text), 'oddiy matnda teg yo\'q, tugmalar bor');
  ok(db.read('notification_outbox/' + CUSTOMER + '_' + pf.data.order.id).delivered === true, 'yetkazildi');
  tgFail = null;
  resetWorld(baseData());
  const longName = '&'.repeat(100);
  const lr = await call('/order-commit', { initData: initDataFor(CUSTOMER), attemptId: 'attempt_long_123',
    items: [{ id: '1', size: '', qty: 1 }],
    customer: { name: longName, phone: '+998901112233', address: '&'.repeat(300) },
    delivery: { method: 'courier', address: '&'.repeat(300), note: '&'.repeat(500) }, payment: { method: 'Naqd' } });
  eq(lr.status, 201, 'juda uzun maydonli buyurtma');
  const longCards = tgBy('sendMessage').filter((c) => ADMINS.includes(String(c.payload.chat_id)));
  ok(longCards.length === 3 && longCards.every((c) => c.payload.text.length <= 4096), 'juda uzun kartochka ham yetib bordi (<=4096)');

  // ===== 8) O'chirilgan tovar bekor qilishni bloklamaydi =====
  console.log('▶ 8) o\'chirilgan tovar');
  resetWorld(baseData());
  const r8 = await placeOrder(CUSTOMER, [{ id: '3', size: '', qty: 1 }, { id: '1', size: '', qty: 1 }], 'attempt_del_123');
  const o8 = r8.data.order;
  db.set('products/2', null);   // Moy filtri o'chirildi
  const c8 = await setStatus(ADMINS[0], CUSTOMER, o8.id, 'bekor_qilingan');
  eq(c8.status, 200, 'o\'chirilgan tovar bo\'lsa ham bekor qilindi');
  ok(Array.isArray(c8.data.restockSkipped) && c8.data.restockSkipped[0].id === '3', 'o\'tkazib yuborilgan qator adminga ko\'rsatildi');
  eq(stockOf(0), 5, 'qolgan tovar stoki tiklandi');

  // ===== 9) Telegram vaqtincha ishlamasa — qayta urinish =====
  console.log('▶ 9) Telegram nosozligi va /order-notify');
  resetWorld(baseData());
  tgFail = (m, p) => (m === 'sendMessage' && String(p.chat_id) === ADMINS[2] ? { status: 502, description: 'Bad Gateway' } : null);
  const r9 = await placeOrder(CUSTOMER, [{ id: '1', size: '', qty: 1 }], 'attempt_fail_123');
  const key9 = CUSTOMER + '_' + r9.data.order.id;
  const ob9 = db.read('notification_outbox/' + key9);
  ok(ob9.delivered === false && ob9.state === 'retry', 'yetmagan xabar "retry" holatida qoldi');
  ok(ob9.retryAt > Date.now(), 'keyingi urinish vaqti (retryAt) belgilandi');
  ok(ob9.done['admin_' + ADMINS[0]] === true && !ob9.done['admin_' + ADMINS[2]], 'kimga yetgani alohida belgilandi');
  tgFail = null;
  tgCalls = [];
  const badNotify = await call('/order-notify', { outboxKey: key9, botAuth: botAuth('order-notify', ADMINS[0], ['boshqa']) });
  eq(badNotify.status, 401, '/order-notify imzosiz/buzuq -> 401');
  const n9 = await call('/order-notify', { outboxKey: key9, botAuth: botAuth('order-notify', ADMINS[0], [key9]) });
  eq(n9.status, 200, '/order-notify ishladi');
  const resent = tgBy('sendMessage').map((c) => String(c.payload.chat_id));
  eq(resent, [ADMINS[2]], 'faqat yetmagan adminga qayta yuborildi (dublikat yo\'q)');
  ok(db.read('notification_outbox/' + key9).delivered === true, 'endi yetkazildi');
  ok(db.read('notification_outbox/' + key9).retryAt == null, 'yetkazilgach retryAt o\'chdi (watchdog indeksidan chiqdi)');
  const n9b = await call('/order-notify', { outboxKey: key9, botAuth: botAuth('order-notify', ADMINS[0], [key9]) });
  ok(n9b.data.state === 'delivered', 'yetkazilganini qayta yubormaydi');
  // Ko'p urinishdan keyin voz kechadi (abadiy indeksda qolmaydi)
  resetWorld(baseData());
  tgFail = (m, p) => (String(p.chat_id) === ADMINS[1] ? { status: 502, description: 'down' } : null);
  const r9g = await placeOrder(CUSTOMER, [{ id: '1', size: '', qty: 1 }], 'attempt_giveup_123');
  const key9g = CUSTOMER + '_' + r9g.data.order.id;
  for (let i = 0; i < 8; i++) {
    db.set('notification_outbox/' + key9g + '/leaseUntil', 0);
    await call('/order-notify', { outboxKey: key9g, botAuth: botAuth('order-notify', ADMINS[0], [key9g]) });
  }
  const ob9g = db.read('notification_outbox/' + key9g);
  ok(ob9g.state === 'gave_up' && ob9g.retryAt == null, '8 urinishdan keyin voz kechildi, retryAt o\'chdi');
  // Worker 8-urinishda "o'ldirilgan" (attempts=8, retryAt qolgan) — /order-notify uni yakunlaydi
  db.set('notification_outbox/' + key9g + '/retryAt', Date.now() - 1000);
  db.set('notification_outbox/' + key9g + '/state', 'sending');
  const stuck = await call('/order-notify', { outboxKey: key9g, botAuth: botAuth('order-notify', ADMINS[0], [key9g]) });
  ok(stuck.data.state === 'gave_up' && db.read('notification_outbox/' + key9g + '/retryAt') == null, 'osilib qolgan yozuv indeksdan chiqarildi');
  // Ikki xil mashina — umumiy stokdan oshib ketmaydi
  resetWorld(baseData());
  const over = await placeOrder(CUSTOMER, [{ id: '1', size: 'Gazel Biznes', qty: 3 }, { id: '1', size: 'Gazel Next', qty: 3 }], 'attempt_over_123');
  ok(over.status === 409 && over.data.error === 'stock', 'ikki mashina birga stokdan oshsa — rad (oversell yo\'q)');
  eq(stockOf(0), 5, 'rad etilganda stok o\'zgarmadi');
  tgFail = null;
  // Bloklangan mijoz (403) — abadiy qayta urinmaydi
  resetWorld(baseData());
  tgFail = (m, p) => (String(p.chat_id) === CUSTOMER ? { status: 403, description: 'Forbidden: bot was blocked by the user' } : null);
  const r9c = await placeOrder(CUSTOMER, [{ id: '1', size: '', qty: 1 }], 'attempt_block_123');
  const ob9c = db.read('notification_outbox/' + CUSTOMER + '_' + r9c.data.order.id);
  ok(ob9c.delivered === true && String(ob9c.done.customer).startsWith('err:'), 'botni bloklagan mijoz — doimiy xato, qayta urinilmaydi');

  // ===== 9b) Mijoz xabari KO'PI BILAN BIR MARTA (dublikat "qabul qilindi") =====
  console.log('▶ 9b) mijoz xabari ikki marta ketmaydi');
  const custSends = () => tgBy('sendMessage').filter((c) => String(c.payload.chat_id) === CUSTOMER);
  const notifyAgain = async (key) => {
    db.set('notification_outbox/' + key + '/leaseUntil', 0);
    return call('/order-notify', { outboxKey: key, botAuth: botAuth('order-notify', ADMINS[0], [key]) });
  };
  // a) Xabar ketdi, lekin YAKUNIY yozuv yo'qoldi (ilgari: watchdog qayta yuborardi)
  resetWorld(baseData());
  dbFail = (m, p, b) => (m === 'PUT' && p.startsWith('/notification_outbox/') && String(b || '').includes('"finishedAt"') ? 503 : null);
  const r9d = await placeOrder(CUSTOMER, [{ id: '1', size: '', qty: 1 }], 'attempt_dup_123');
  eq(r9d.status, 201, 'buyurtma yaratildi');
  const key9d = CUSTOMER + '_' + r9d.data.order.id;
  eq(custSends().length, 1, 'mijozga birinchi xabar ketdi');
  eq(db.read('notification_outbox/' + key9d + '/done/customer'), 'sending', 'yuborishdan OLDIN "sending" belgisi bazada');
  dbFail = null;
  await notifyAgain(key9d);
  eq(custSends().length, 1, 'yakuniy yozuv yo\'qolsa ham watchdog mijozga QAYTA yubormadi');
  ok(db.read('notification_outbox/' + key9d).delivered === true, 'keyingi urinish yozuvni yakunladi');
  eq(tgBy('sendMessage').filter((c) => ADMINS.includes(String(c.payload.chat_id))).length, 3, 'adminlarga ham dublikat ketmadi');
  // Reject the entire admin claim wave: no card may be sent without a marker.
  resetWorld(baseData());
  dbFail = (m,p,b) => (m === 'PUT' && p.startsWith('/notification_outbox/') && String(b || '').includes('"admin_' + ADMINS[0] + '":"sending"') ? 503 : null);
  const waveRejected = await placeOrder(CUSTOMER, [{id:'1',size:'',qty:1}], 'attempt_wave_rejected_123');
  const waveKey = CUSTOMER + '_' + waveRejected.data.order.id;
  eq(tgBy('sendMessage').filter(c=>ADMINS.includes(String(c.payload.chat_id))).length,0,'failed wave claim sends no cards');
  dbFail = null;
  await notifyAgain(waveKey);
  eq(tgBy('sendMessage').filter(c=>ADMINS.includes(String(c.payload.chat_id))).length,3,'retry sends three cards after successful claim');
  // Admin card accepted by Telegram but message ID projection fails.
  resetWorld(baseData());
  dbFail = (m, p, b) => (m === 'PATCH' && p.startsWith('/order_tg/') && p.endsWith('/msgs') && String(b || '').includes(ADMINS[0]) ? 503 : null);
  const projectionLost = await placeOrder(CUSTOMER, [{id:'1',size:'',qty:1}], 'attempt_card_projection_123');
  const projectionKey = CUSTOMER + '_' + projectionLost.data.order.id;
  dbFail = null;
  const admin0Sends = () => tgBy('sendMessage').filter(c => String(c.payload.chat_id) === ADMINS[0]);
  eq(admin0Sends().length, 1, 'first admin card accepted once');
  const projectionRecord = db.read('notification_outbox/' + projectionKey);
  ok(projectionRecord.deliveryUncertain.includes('admin_' + ADMINS[0]), 'lost message ID explicitly uncertain');
  await notifyAgain(projectionKey);
  eq(admin0Sends().length, 1, 'projection failure does not duplicate admin card');

  // b) Belgini yozib bo'lmadi — bu safar YUBORILMAYDI, keyingi urinish yuboradi
  resetWorld(baseData());
  dbFail = (m, p, b) => (m === 'PUT' && p.startsWith('/notification_outbox/') && String(b || '').includes('"customer":"sending"') ? 503 : null);
  const r9e = await placeOrder(CUSTOMER, [{ id: '1', size: '', qty: 1 }], 'attempt_mark_123');
  const key9e = CUSTOMER + '_' + r9e.data.order.id;
  eq(custSends().length, 0, 'belgi yozilmasa mijozga yuborilmadi (dublikat xavfi yo\'q)');
  ok(db.read('notification_outbox/' + key9e).state === 'retry', 'hodisa qayta urinishga qoldi');
  dbFail = null;
  await notifyAgain(key9e);
  eq(custSends().length, 1, 'keyingi urinish mijozga BIR marta yubordi');
  // c) Telegram 429 (javob keldi — xabar yetmagan) — qayta yuboriladi
  resetWorld(baseData());
  tgFail = (m, p) => (String(p.chat_id) === CUSTOMER ? { status: 429, description: 'Too Many Requests' } : null);
  const r9f = await placeOrder(CUSTOMER, [{ id: '1', size: '', qty: 1 }], 'attempt_429_123');
  const key9f = CUSTOMER + '_' + r9f.data.order.id;
  ok(!db.read('notification_outbox/' + key9f + '/done/customer'), '429 dan keyin belgi olib tashlandi');
  tgFail = null;
  await notifyAgain(key9f);
  eq(custSends().length, 2, '429 — keyingi urinish mijozga qayta yubordi (1 rad etilgan + 1 yetgan)');
  ok(db.read('notification_outbox/' + key9f + '/done/customer') === true, 'endi yetkazildi');
  // d) Tarmoq uzildi (yetganmi — noma'lum) — dublikatdan ko'ra yo'qotish
  resetWorld(baseData());
  tgThrow = (m, p) => String(p.chat_id) === CUSTOMER;
  const r9g2 = await placeOrder(CUSTOMER, [{ id: '1', size: '', qty: 1 }], 'attempt_net_123');
  const key9g2 = CUSTOMER + '_' + r9g2.data.order.id;
  tgThrow = null;
  ok(String(db.read('notification_outbox/' + key9g2 + '/done/customer')).startsWith('uncertain'), 'noaniq natija belgilandi');
  ok(db.read('notification_outbox/' + key9g2).delivered === true, 'noaniq mijoz xabari qayta urinishga sabab bo\'lmadi');
  ok(db.read('notification_outbox/' + key9g2).deliveryUncertain.includes('customer'), 'noaniq natija alohida audit maydonida');
  // Ambiguous admin send must not be retried blindly.
  resetWorld(baseData());
  tgThrow = (m,p) => String(p.chat_id) === ADMINS[0];
  const ambiguousCard = await placeOrder(CUSTOMER, [{id:'1',size:'',qty:1}], 'attempt_card_network_123');
  const ambiguousKey = CUSTOMER + '_' + ambiguousCard.data.order.id;
  tgThrow = null;
  ok(db.read('notification_outbox/' + ambiguousKey).deliveryUncertain.includes('admin_' + ADMINS[0]), 'ambiguous admin recorded');
  await notifyAgain(ambiguousKey);
  eq(admin0Sends().length,1,'ambiguous admin card not duplicated');
  // A lost lease immediately before a send must not permit the stale worker to send.
  resetWorld(baseData());
  let fenced = false;
  dbFail = (m, p, b) => {
    if (!fenced && m === 'GET' && p.startsWith('/notification_outbox/') && tgBy('sendMessage').length === 3) {
      fenced = true;
      db.set(p.slice(1) + '/leaseUntil', 0);
    }
    return null;
  };
  const fencedOrder = await placeOrder(CUSTOMER, [{id:'1',size:'',qty:1}], 'attempt_fence_123');
  dbFail = null;
  eq(fencedOrder.status, 201, 'lease expiry does not undo order');
  ok(fenced, 'lease expiry injected');
  eq(custSends().length, 0, 'expired lease cannot send customer notice');
  // e) Matnlar: "yuborildi" va "qabul qilindi" endi bir-biriga o'xshamaydi
  resetWorld(baseData());
  const r9h = await placeOrder(CUSTOMER, [{ id: '1', size: '', qty: 1 }], 'attempt_txt_123');
  const created = custSends()[0].payload.text;
  ok(!/qabul qilindi/i.test(created) && /yuborildi/.test(created), 'yangi buyurtma xabari "qabul qilindi" demaydi');
  tgCalls = [];
  await setStatus(ADMINS[0], CUSTOMER, r9h.data.order.id, 'qabul');
  const accepted = custSends()[0].payload.text;
  ok(/qabul qilindi/.test(accepted) && accepted.split('\n')[0] !== created.split('\n')[0], 'admin qabul qilgandagi xabar boshqacha boshlanadi');
  const ruText = await (async () => {
    resetWorld(baseData());
    const r = await placeOrder(OTHER, [{ id: '1', size: '', qty: 1 }], 'attempt_ru_123');
    return tgBy('sendMessage').filter((c) => String(c.payload.chat_id) === OTHER)[0].payload.text;
  })();
  ok(!/принят/i.test(ruText) && /отправлен/.test(ruText), 'ruscha matn ham "принят" demaydi');

  {
  // A delayed acceptance event must not announce an older state after shipment.
  resetWorld(baseData());
  const delayedNoticeOrder = await placeOrder(CUSTOMER, [{id:'1',size:'',qty:1}], 'attempt_stale_notice_123');
  const lateId = delayedNoticeOrder.data.order.id;
  const lateAccept = await call('/order-status', {initData:initDataFor(ADMINS[0]),uid:CUSTOMER,orderId:lateId,status:'qabul',notifyMode:'split'});
  eq(lateAccept.status,200,'acceptance queued');
  const lateShip = await call('/order-status', {initData:initDataFor(ADMINS[0]),uid:CUSTOMER,orderId:lateId,status:'yolda',notifyMode:'split'});
  eq(lateShip.status,200,'shipment queued');
  tgCalls = [];
  await notifyAgain(lateShip.data.deliver);
  eq(custSends().length,1,'current shipment notice sent');
  await notifyAgain(lateAccept.data.deliver);
  eq(custSends().length,1,'stale acceptance notice not sent');
  eq(tgBy('editMessageText').length,3,'stale event does not edit cards');
  eq(db.read('notification_outbox/' + lateAccept.data.deliver + '/done/customer'),'skip: superseded','stale outcome explicitly recorded');

  }

  // ===== 9c) notifyMode:"split" + /order-deliver + subrequest byudjeti =====
  console.log('▶ 9c) alohida yetkazish (split) va byudjet');
  const LIMIT = 50;   // Cloudflare bepul rejasi: bitta so'rovga 50 ta tashqi fetch
  const many = baseData();
  for (let i = 0; i < 12; i++) many.products.push({ id: 100 + i, name: 'Tovar ' + i, price: 1000, stock: 9 });
  resetWorld(many);
  const items12 = Array.from({ length: 12 }, (_, i) => ({ id: String(100 + i), size: '', qty: 1 }));
  const sp = await call('/order-commit', {
    initData: initDataFor(CUSTOMER), attemptId: 'attempt_split_123', items: items12, notifyMode: 'split',
    customer: { name: 'Ali', phone: '+998901112233', address: 'Toshkent' },
    delivery: { method: 'courier', address: 'Chilonzor 5' }, payment: { method: 'Naqd' },
  });
  eq(sp.status, 201, '12 tovarli buyurtma yaratildi (ilgari limitga urilib 503 berardi)');
  ok(sp.fetches <= 45, '12 tovarli buyurtma byudjetga sig\'di (' + sp.fetches + ' <= 45)');
  const spKey = CUSTOMER + '_' + sp.data.order.id;
  eq(sp.data.deliver, spKey, 'javobda deliver kaliti bor');
  eq(tgCalls.length, 0, 'split rejimida buyurtma so\'rovi xabar YUBORMADI');
  const prodsAfter = db.read('products');
  ok(prodsAfter.some((p) => p && p._orderReservations), 'band belgilari hali turibdi (fonda tozalanadi)');
  const foreignDeliver = await call('/order-deliver', { initData: initDataFor(OTHER), outboxKey: spKey });
  eq(foreignDeliver.status, 403, 'begona mijoz boshqaning xabarini turta olmaydi');
  eq(tgCalls.length, 0, 'rad etilgan turtish hech narsa yubormadi');
  const dl = await call('/order-deliver', { initData: initDataFor(CUSTOMER), outboxKey: spKey });
  ok(dl.status === 200 && dl.data.queued === true, '/order-deliver ishladi');
  ok(dl.fetches <= 45, 'yetkazish alohida byudjetga sig\'di (' + dl.fetches + ' <= 45)');
  eq(tgBy('sendMessage').filter((c) => ADMINS.includes(String(c.payload.chat_id))).length, 3, 'uchala adminga kartochka');
  eq(custSends().length, 1, 'mijozga bitta xabar');
  ok(db.read('notification_outbox/' + spKey).delivered === true, 'yetkazildi');
  ok(!db.read('products').some((p) => p && p._orderReservations), 'band belgilari fonda tozalandi');
  const dl2 = await call('/order-deliver', { initData: initDataFor(CUSTOMER), outboxKey: spKey });
  ok(dl2.status === 200 && tgBy('sendMessage').length === 4, 'qayta turtish dublikat yubormadi');
  tgCalls = [];
  const ss = await call('/order-status', { initData: initDataFor(ADMINS[0], 0, 'Anvar'), uid: CUSTOMER, orderId: sp.data.order.id, status: 'qabul', notifyMode: 'split' });
  ok(ss.status === 200 && ss.data.deliver === spKey + '_status_1', 'holat javobida deliver kaliti');
  ok(ss.fetches <= 16, 'qabul — kam so\'rov (' + ss.fetches + ' <= 16; ilgari ~25 + xabarlar)');
  eq(tgCalls.length, 0, 'split: holat so\'rovi xabar yubormadi');
  const sd = await call('/order-deliver', { initData: initDataFor(ADMINS[0], 0, 'Anvar'), outboxKey: ss.data.deliver });
  eq(sd.status, 200, 'admin istalgan hodisani turta oladi');
  eq(tgBy('editMessageText').length, 3, 'kartochkalar yangilandi');
  eq(custSends().length, 1, 'mijozga holat xabari');
  tgCalls = [];
  const sc = await call('/order-status', { initData: initDataFor(ADMINS[0], 0, 'Anvar'), uid: CUSTOMER, orderId: sp.data.order.id, status: 'bekor_qilingan', notifyMode: 'split' });
  ok(sc.status === 200 && sc.fetches <= LIMIT - 5, '12 tovarli bekor qilish byudjetga sig\'di (' + sc.fetches + ')');
  ok(db.read('products').filter((p) => p && p._orderOperations).length > 0, 'tiklash belgilari hali turibdi (fonda tozalanadi)');
  eq(Number(db.read('products/5/stock')), 9, 'bekor qilinganda stok qaytdi');
  const scd = await call('/order-deliver', { initData: initDataFor(ADMINS[0], 0, 'Anvar'), outboxKey: sc.data.deliver });
  ok(scd.fetches <= LIMIT - 5, 'bekor xabari + tozalash byudjetga sig\'di (' + scd.fetches + ')');
  ok(!db.read('products').some((p) => p && p._orderOperations), 'tiklash belgilari fonda tozalandi');
  // Eski ilova (notifyMode yo'q) — 1 tovar: hammasi BITTA so'rovda, limitdan past
  resetWorld(baseData());
  const legacy1 = await placeOrder(CUSTOMER, [{ id: '1', size: '', qty: 1 }], 'attempt_leg1_123');
  ok(legacy1.fetches <= LIMIT - 8, 'eski oqim: buyurtma + xabarlar bitta so\'rovda byudjetga sig\'di (' + legacy1.fetches + ')');
  ok(db.read('notification_outbox/' + CUSTOMER + '_' + legacy1.data.order.id).delivered === true, 'eski oqim: darhol yetkazildi');
  // Eski ilova — ko'p tovar: xabar watchdog'ga qoldiriladi (limit o'rtasida uzilmasin)
  resetWorld(many);
  const legacy12 = await placeOrder(CUSTOMER, items12, 'attempt_leg12_123');
  ok(legacy12.status === 201 && legacy12.fetches <= LIMIT, 'eski oqim: 12 tovar ham limitdan oshmadi (' + legacy12.fetches + ')');
  eq(tgCalls.length, 0, 'eski oqim + ko\'p tovar: xabar watchdog\'ga qoldi');
  const lk = CUSTOMER + '_' + legacy12.data.order.id;
  ok(db.read('notification_outbox/' + lk).retryAt > Date.now(), 'watchdog uchun retryAt bor');
  const lw = await notifyAgain(lk);
  ok(lw.fetches <= LIMIT && db.read('notification_outbox/' + lk).delivered === true, 'watchdog yetkazdi (' + lw.fetches + ')');

  // Reservation race: a product can be hidden after quote creation.
  const workerSource = fs.readFileSync(path.join(ROOT, 'cloudflare-worker.js'), 'utf8');
  {
  const cleanupSrc = workerSource.slice(workerSource.indexOf('async function cleanReservationMarkers('), workerSource.indexOf('function canonicalMatchesAttempt('));
  const cleanedKeys = [];
  const clean = new Function('reservationMarkerKey','rtdbEtagMutate','cloneJson', cleanupSrc + ';return cleanReservationMarkers;')(
    async () => 'marker', async (url,key,token,mutate) => {
      cleanedKeys.push(key);
      const next = mutate({_orderReservations:{marker:true,other:true},stock:7});
      ok(next.value.stock === 7 && next.value._orderReservations.other === true && !next.value._orderReservations.marker,'cleanup preserves stock and other markers');
    }, clone);
  await clean({dbUrl:'mock'},'token',{items:[{productKey:0},{productKey:'0'},{productKey:'4'},{productKey:null}]});
  eq(cleanedKeys,['products/0','products/4'],'duplicate reservation cleanup keys coalesced');
  }
  {
    // Large catalog regression: count ID inspections, not flaky wall-clock timing.
    const stockSrc = workerSource.slice(workerSource.indexOf('async function resolveOrderStockItems('), workerSource.indexOf('async function restockOperationKey('));
    let reads = 0;
    const catalog = Array.from({length:10000}, (_, key) => ({
      key:String(key), val:{get id(){reads++;return key+1},name:'Part '+key,stock:5}
    }));
    const resolve = new Function('rtdbGet','toEntries','retryableInventoryConflict', stockSrc + ';return resolveOrderStockItems;')(
      async()=>catalog, raw=>raw || [], message=>{throw Error(message)});
    const details = Array.from({length:40},(_,i)=>({id:String(i+1),qty:1,size:'Universal',lineKey:'line'+i,productKey:String(i)}));
    const resolved = await resolve({dbUrl:'mock'},'token',{itemDetails:details});
    eq(resolved.length,40,'large catalog resolves all 40 items');
    ok(reads<=10100,'catalog identity inspections are linear: '+reads);
    catalog.push({key:'duplicate',val:{id:1,name:'Duplicate',stock:3}});
    const dup = await resolve({dbUrl:'mock'},'token',{itemDetails:[{id:'1',qty:1,size:'Universal',lineKey:'dup'}]});
    eq(dup.length,0,'ambiguous legacy ID not restored');
    eq(dup.skipped[0].reason,'noaniq mahsulot','duplicate reason preserved');
    const stored = await resolve({dbUrl:'mock'},'token',{itemDetails:[details[0]]});
    eq(stored[0].productKey,'0','matching persisted key retains original behavior');
  }
  const reservationSource = workerSource.slice(workerSource.indexOf('async function reserveQuoteItems('), workerSource.indexOf('async function releaseQuoteItems('));
  const item = {id:'1', name:'Test', size:'Universal', sizeKey:null, productKey:'0', lineKey:'i0', qty:2};
  const quote = {items:[item]};
  let product = {id:'1', stock:5, is_draft:true};
  let releases = 0;
  const reserve = new Function('reservationMarkerKey','renewAttemptLeaseIfDue','rtdbEtagMutate','cloneJson','releaseQuoteItems', reservationSource + ';return reserveQuoteItems;')(
    async () => 'marker', async () => {}, async (url, key, token, mutate) => {
      const result = await mutate(product);
      if (!result.abort) product = result.value;
      return result;
    }, clone, async () => { releases++; }
  );
  const runReserve = () => reserve({dbUrl:'mock'}, 'token', CUSTOMER, 'attempt', quote, 'attemptPath', 'owner', 1, {});
  product = {id:'1',stock:5,product_type:'razmerli',sizes:[{size:'A',stock:5}]};
  const changedType = await runReserve();
  ok(!changedType.ok && product.stock === 5, 'newly sized product rejects stale universal quote');
  releases = 0;
  product = {id:'1',stock:5,is_draft:true};
  const hidden = await runReserve();
  ok(!hidden.ok && product.stock === 5 && releases === 1, 'draft after quote: no new reservation');
  product.is_draft = false;
  const live = await runReserve();
  ok(live.ok && product.stock === 3, 'active product reserves normally');
  product.is_draft = true;
  const replay = await runReserve();
  ok(replay.ok && product.stock === 3 && releases === 1, 'existing reservation remains idempotent after hiding');

  // Rollback must not credit a replacement product or a different variant.
  const releaseSource = workerSource.slice(workerSource.indexOf('async function releaseQuoteItems('), workerSource.indexOf('async function cleanReservationMarkers('));
  const rollbackItem = {id:'1', size:'A', sizeKey:'0', productKey:'0', lineKey:'i0', qty:2};
  const rollbackQuote = {items:[rollbackItem]};
  let rollbackProduct;
  let cleanupCalls = 0;
  const release = new Function('reservationMarkerKey','renewAttemptLeaseIfDue','rtdbEtagMutate','cloneJson','cleanReservationMarkers','httpError','toEntries', releaseSource + ';return releaseQuoteItems;')(
    async () => 'marker', async () => {}, async (url,key,token,mutate) => {
      const result = await mutate(rollbackProduct);
      if (!result.abort) rollbackProduct = result.value;
      return result;
    }, clone, async () => { cleanupCalls++; }, (status,message,details) => Object.assign(new Error(message), {status,...details}), v => Object.entries(v || {}).filter(([,x]) => x)
  );
  const rollback = () => release({dbUrl:'mock'},'token',CUSTOMER,'attempt',rollbackQuote,'path','owner',1,{});
  for (const [id,sizes,qty] of [['2',[{size:'A',stock:3}],2],['1',[{size:'B',stock:3}],2],['1',[],2],['1',[{size:'A',stock:3}],1]]) {
    rollbackProduct = {id,stock:3,sizes,_orderReservations:{marker:{items:{i0:{state:'reserved',qty}}}}};
    const before = clone(rollbackProduct);
    let conflict = false;
    try { await rollback(); } catch (e) { conflict = e.status === 409 && e.retryable === true; }
    ok(conflict, 'rollback conflict is retryable');
    eq(rollbackProduct,before,'rollback conflict preserves stock and marker');
  }
  eq(cleanupCalls,0,'conflicting rollback never cleans markers');
  rollbackProduct = {id:'1',stock:3,sizes:[{size:'A',stock:3}],_orderReservations:{marker:{items:{i0:{state:'reserved',qty:2}}}}};
  await rollback();
  await rollback();
  eq(rollbackProduct.stock,5,'rollback restores total once');
  eq(rollbackProduct.sizes[0].stock,5,'rollback restores variant once');
  eq(cleanupCalls,0,'rollback retains markers until durable rejection');
  eq(rollbackProduct._orderReservations.marker.items.i0.state,'released','released marker survives rollback retry');
  product = {id:'1',stock:5,_orderReservations:{marker:{items:{i0:{state:'released',qty:2}}}}};
  const afterRollback = await runReserve();
  ok(!afterRollback.ok && product.stock === 5,'retry after rollback cannot reserve again');

  {
    const source = workerSource.slice(workerSource.indexOf('async function assertNotBlocked('),workerSource.indexOf('function decodeJwtPart('));
    const check = new Function('getAdminIds','blockedCache','getDbContext','getAccessToken','rtdbGet','httpError',source+';return assertNotBlocked;')(
      () => [], new Map(), () => ({dbUrl:'mock'}), async () => 'token', async () => {throw Error('offline');}, (status,message,details) => Object.assign(new Error(message),{status,...details})
    );
    let failedClosed = false;
    try { await check('12345',{}); } catch(e) { failedClosed = e.status === 503 && e.retryable === true; }
    ok(failedClosed,'block lookup failure denies access with retryable response');
    const projectionSource = workerSource.slice(workerSource.indexOf('async function reconcileUserOrderProjection('),workerSource.indexOf('async function reconcileCommittedOrder('));
    const current = {uid:'123',id:'1',payloadHash:'hash',total:100,cashbackUsed:0,payable:100,status:'yetkazildi',statusUpdatedAt:200};
    let decision;
    const reconcile = new Function('rtdbEtagMutate','cloneJson','httpError',projectionSource+';return reconcileUserOrderProjection;')(
      async (url,key,token,mutate) => {decision=mutate(current);},clone,(status,message)=>Object.assign(new Error(message),{status})
    );
    await reconcile({dbUrl:'mock'},'token',{uid:'123'},{orderId:'1'},'hash',{...current,status:'kutilmoqda',statusUpdatedAt:100});
    ok(decision.abort && decision.result.status === 'yetkazildi','stale commit cannot regress user order status');
    await reconcile({dbUrl:'mock'},'token',{uid:'123'},{orderId:'1'},'hash',{...current,status:'bekor_qilingan',statusUpdatedAt:300});
    ok(!decision.abort && decision.value.status === 'bekor_qilingan','newer canonical status reconciles');
  }

  // ===== Financial regression: legacy bootstrap, concurrent spend, projection recovery =====
  {
    const legacySource = workerSource.slice(workerSource.indexOf('function loyaltyAvailable('), workerSource.indexOf('async function ensureLoyaltyAccount('));
    const helpers = new Function(legacySource + ';return {legacyLoyaltyTotals,loyaltyAvailable};')();
    const legacy = helpers.legacyLoyaltyTotals({cashbackTotal:50000,cashback:12000});
    eq(legacy.spent,38000,'legacy balance reconstructs previously spent cashback');
    eq(helpers.loyaltyAvailable(legacy),12000,'legacy balance is not inflated during bootstrap');
    eq(helpers.loyaltyAvailable(helpers.legacyLoyaltyTotals({cashbackTotal:50000,cashbackRefunded:3000,cashback:12000})),12000,'legacy balance includes refunds exactly once');
    eq(helpers.loyaltyAvailable(helpers.legacyLoyaltyTotals({cashbackTotal:50000,cashbackSpent:0,cashback:12000})),50000,'explicit zero spent takes precedence');
    const data = baseData();
    data.users[CUSTOMER].phase2 = {cashbackTotal:50000,cashback:12000};
    resetWorld(data);
    const spendOrder = attemptId => call('/order-commit', {
      initData:initDataFor(CUSTOMER),attemptId,items:[{id:'1',size:'',qty:1}],
      customer:{name:'Ali'},delivery:{method:'courier'},payment:{method:'cash'},
      cashbackRequested:10000,notifyMode:'split'
    });
    const [a,b] = await Promise.all([spendOrder('finance_parallel_a'),spendOrder('finance_parallel_b')]);
    ok(a.status===201 && b.status===201,'parallel cashback orders both commit');
    if (a.data && a.data.order && b.data && b.data.order) {
      const used = a.data.order.cashbackUsed + b.data.order.cashbackUsed;
      eq(used,12000,'parallel orders cannot spend more than migrated balance');
      eq(db.read('loyalty_accounts/'+CUSTOMER+'/spent'),50000,'parallel spends atomically update ledger');
      const projection = db.read('users/'+CUSTOMER+'/phase2');
      eq(projection.cashbackTotal + projection.cashbackRefunded - projection.cashbackSpent,0,'server and projected balance agree');
      const again = await spendOrder('finance_parallel_a');
      eq(again.data.order.cashbackUsed,a.data.order.cashbackUsed,'retry keeps original cashback amount');
      eq(db.read('loyalty_accounts/'+CUSTOMER+'/spent'),50000,'retry does not debit twice');
      const orderId = a.data.order.id;
      const p = '/users/'+CUSTOMER+'/orders/'+orderId;
      dbFail = (method,key) => method==='PUT' && key===p ? 500 : null;
      const accepted = await setStatus(ADMINS[0],CUSTOMER,orderId,'qabul',{notifyMode:'split'});
      eq(accepted.status,503,'failed user projection is retryable after canonical transition');
      dbFail = null;
      const shipped = await setStatus(ADMINS[0],CUSTOMER,orderId,'yolda',{notifyMode:'split'});
      eq(shipped.status,200,'next status can advance after projection failure');
      eq(db.read(p+'/status'),'yolda','projection catches up across missed status');
      const delivered = await setStatus(ADMINS[0],CUSTOMER,orderId,'yetkazildi',{notifyMode:'split'});
      eq(delivered.status,200,'delivery succeeds');
      const earned = Math.round(a.data.order.payable * a.data.order.cbRate);
      eq(db.read('loyalty_accounts/'+CUSTOMER+'/earned'),50000+earned,'delivery credits payable amount');
      const cancelled = await setStatus(ADMINS[0],CUSTOMER,orderId,'bekor_qilingan',{notifyMode:'split'});
      eq(cancelled.status,200,'cancellation succeeds');
      const cancelAgain = await setStatus(ADMINS[0],CUSTOMER,orderId,'bekor_qilingan',{notifyMode:'split'});
      eq(cancelAgain.status,200,'duplicate cancellation succeeds');
      eq(db.read('loyalty_accounts/'+CUSTOMER+'/refunded'),a.data.order.cashbackUsed,'cashback refunded once');
      eq(db.read('loyalty_accounts/'+CUSTOMER+'/reversed'),earned,'earned cashback reversed once');
      eq(db.read(p+'/status'),'bekor_qilingan','cancelled projection is terminal');
      eq(db.read('products/0/stock'),4,'cancelled order restocked once');
    }
    const source = workerSource.slice(workerSource.indexOf('async function reconcileUserOrderStatus('),workerSource.indexOf('// Eski (server-authoritative'));
    let current = {id:'ord1',status:'bekor_qilingan'};
    const reconcile = new Function('rtdbEtagMutate','cloneJson','ORDER_STATUSES',source+';return reconcileUserOrderStatus;')(
      async (url,key,token,mutate) => {const result=mutate(current);if(!result.abort)current=result.value;return {result:result.result};},
      clone,['kutilmoqda','qabul','yolda','yetkazildi','bekor_qilingan']
    );
    await reconcile({dbUrl:'mock'},'token',CUSTOMER,'ord1','yolda','yetkazildi');
    eq(current.status,'bekor_qilingan','late delivery publication cannot reopen cancelled order');
  }

  // ===== Recovery, zero-balance projection and lease retry regression =====
  {
    const data = baseData();
    data.users[CUSTOMER].phase2 = {cashbackTotal:10000,cashbackSpent:0};
    data.loyalty_accounts = {[CUSTOMER]:{version:3,earned:10000,spent:10000,refunded:0,reversed:0}};
    resetWorld(data);
    const request = {initData:initDataFor(CUSTOMER),attemptId:'finance_zero_repair',
      items:[{id:'1',size:'',qty:1}],customer:{name:'Ali'},delivery:{method:'courier'},
      payment:{method:'cash'},cashbackRequested:10000,notifyMode:'split'};
    const zero = await call('/order-commit', request);
    eq(zero.status,201,'zero balance order succeeds without discount');
    eq(zero.data.order.cashbackUsed,0,'server never spends stale client balance');
    eq(db.read('users/'+CUSTOMER+'/phase2/cashbackSpent'),10000,'zero spend repairs stale balance projection');
    eq(db.read('users/'+CUSTOMER+'/phase2/loyaltyProjection/version'),4,'zero spend publishes current version');
    const repeat = await call('/order-commit',request);
    eq(repeat.status,200,'zero spend retry succeeds');
    eq(db.read('loyalty_accounts/'+CUSTOMER+'/version'),4,'zero spend retry cannot duplicate operation');

    const states = ['kutilmoqda','qabul','yolda','yetkazildi','bekor_qilingan'];
    const transitions = {kutilmoqda:['qabul','bekor_qilingan'],qabul:['yolda','bekor_qilingan'],yolda:['yetkazildi','bekor_qilingan'],yetkazildi:['bekor_qilingan'],bekor_qilingan:[]};
    const stateSource = workerSource.slice(workerSource.indexOf('function orderStateMatchesCommit('),workerSource.indexOf('async function reconcileCommittedOrder('));
    const matches = new Function('ORDER_STATUSES','ORDER_TRANSITIONS',stateSource+';return orderStateMatchesCommit;')(states,transitions);
    ok(matches({current:'bekor_qilingan',version:4},'kutilmoqda'),'stale commit can finalize after cancellation');
    ok(matches({current:'qabul',version:2,pending:{from:'qabul',target:'yolda',transitionVersion:2}},'yolda'),'valid pending transition accepted');
    ok(!matches({current:'qabul',version:2},'yetkazildi'),'unexplained earlier state rejected');
    ok(!matches({current:'kutilmoqda',version:2,pending:{from:'kutilmoqda',target:'yetkazildi',transitionVersion:2}},'yetkazildi'),'invalid transition rejected');
    ok(!matches({current:'unknown',version:2},'qabul'),'invalid state rejected');

    const finalizeSrc = workerSource.slice(workerSource.indexOf('async function finalizeOrderAttempt('),workerSource.indexOf('async function reconcileUserOrderProjection('));
    const durable = {ok:true,committed:true,attemptId:'a',order:{id:'o',status:'yetkazildi'}};
    const finalize = new Function('rtdbEtagMutate','httpError',finalizeSrc+';return finalizeOrderAttempt;')(
      async (url,key,token,mutate)=>({result:mutate({state:'committed',payloadHash:'h',result:durable}).result}),
      (status,message)=>Object.assign(new Error(message),{status})
    );
    eq(await finalize({dbUrl:'mock'},'token','path','u','a','h',{id:'o',status:'kutilmoqda'}),durable,'concurrent finalize returns durable response');

    const attemptSrc = workerSource.slice(workerSource.indexOf('async function claimOrderAttempt('),workerSource.indexOf('async function finalizeOrderAttempt('));
    const statusSrc = workerSource.slice(workerSource.indexOf('async function claimOrderStatus('),workerSource.indexOf('function retryableInventoryConflict('));
    let now = 1000;
    const delayedMutation = async (url,key,token,mutate) => {
      mutate(null); // first ETag attempt loses
      now += 50000;
      const decision = mutate(null);
      return {result:decision.result,value:decision.value};
    };
    const claimAttempt = new Function('rtdbEtagMutate','Date','ATTEMPT_LEASE_MS',attemptSrc+';return claimOrderAttempt;')(delayedMutation,{now:()=>now},45000);
    const claimedAttempt = await claimAttempt({dbUrl:'mock'},'token','path','u','a','h',{},'owner');
    eq(claimedAttempt.leaseUntil,now+45000,'attempt lease recalculated after ETag retry');
    const claimStatus = new Function('rtdbEtagMutate','Date','STATUS_LEASE_MS','ORDER_TRANSITIONS',statusSrc+';return claimOrderStatus;')(delayedMutation,{now:()=>now},45000,transitions);
    const claimedStatus = await claimStatus({dbUrl:'mock'},'token','u_o','kutilmoqda','qabul','owner');
    eq(claimedStatus.state.pending.leaseUntil,now+45000,'status lease recalculated after ETag retry');
  }

  // Variant identity scans must remain linear for many lines of one product.
  {
    const src = workerSource;
    const quoteSrc = src.slice(src.indexOf('async function buildOrderQuote('),src.indexOf('async function renewAttemptLease('));
    const stockSrc = src.slice(src.indexOf('async function resolveOrderStockItems('),src.indexOf('async function restockOperationKey('));
    let reads = 0;
    const variants = Array.from({length:1000},(_,i)=>({key:String(i),val:{get size(){reads++;return 'v'+i},stock:5}}));
    const catalog = [{key:'p',val:{id:1,name:'Variant',price:100,product_type:'razmerli',sizes:variants}}];
    const get = async (url,path)=>path==='products'?catalog:[];
    const entries = raw=>raw || [];
    const error = (status,message)=>Object.assign(Error(message),{status});
    const quote = new Function('rtdbGet','toEntries','httpError','cleanText',quoteSrc+';return buildOrderQuote;')(get,entries,error,v=>String(v||''));
    const restore = new Function('rtdbGet','toEntries','retryableInventoryConflict',stockSrc+';return resolveOrderStockItems;')(get,entries,message=>{throw Error(message)});
    const items = Array.from({length:40},(_,i)=>({id:'1',size:'v'+i,qty:1,lineKey:'line'+i}));
    const intent = {items,customer:{name:'Test'},delivery:{},payment:{},cashbackRequested:0};
    const result = await quote({dbUrl:'mock'},'token','u',intent,'1234567890123456');
    eq(result.total,4000,'40 variant quote lines preserve total');
    eq(result.items.map(x=>x.sizeKey),items.map((_,i)=>String(i)),'quote preserves variant keys');
    eq(reads,1000,'quote scans each variant label once');
    reads=0;
    const restored = await restore({dbUrl:'mock'},'token',{itemDetails:items});
    eq(restored.map(x=>x.sizeKey),items.map((_,i)=>String(i)),'restock preserves variant keys');
    eq(reads,1000,'restock scans each variant label once');
    variants.push({key:'duplicate',val:{size:'v0',stock:1}});
    let rejected=false;
    try {await quote({dbUrl:'mock'},'token','u',intent,'1234567890123456')} catch(e){rejected=e.status===409}
    ok(rejected,'duplicate requested variant still rejects quote');
    const ambiguous = await restore({dbUrl:'mock'},'token',{itemDetails:items});
    eq(ambiguous.length,39,'ambiguous variant alone is skipped in restore');
    eq(ambiguous.skipped[0].reason,'razmer topilmadi','ambiguous restore reason preserved');
  }
  // Two independent customers contend for the last unit, not just cashback.
  {
    const data=baseData(); data.products[0].stock=1; resetWorld(data);
    const buy=(uid,attemptId)=>call('/order-commit',{
      initData:initDataFor(uid),attemptId,items:[{id:'1',size:'',qty:1}],
      customer:{name:'Test'},delivery:{method:'courier'},payment:{method:'cash'},notifyMode:'split'
    });
    const results=await Promise.all([buy(CUSTOMER,'scarce_stock_a'),buy(OTHER,'scarce_stock_b')]);
    eq(results.map(x=>x.status).sort((a,b)=>a-b),[201,409],'only one concurrent buyer can reserve the last unit');
    eq(stockOf(0),0,'parallel buyers never make stock negative');
    const winner=results[0].status===201?0:1;
    const retry=await buy(winner===0?CUSTOMER:OTHER,winner===0?'scarce_stock_a':'scarce_stock_b');
    eq(retry.status,200,'winning attempt is idempotent');
    eq(stockOf(0),0,'winning retry does not decrement stock twice');
  }

  // Concurrent status requests against the same canonical order.
  // Exercise the shipped Worker and ETag-aware fake RTDB, not a copied state machine.
  {
    const data=baseData();
    data.users[CUSTOMER].phase2={cashbackTotal:30000,cashback:30000};
    resetWorld(data);
    const purchase=await call('/order-commit',{
      initData:initDataFor(CUSTOMER),attemptId:'parallel_status_refund',
      items:[{id:'1',size:'',qty:2},{id:'2',size:'92.5',qty:1}],
      customer:{name:'Ali'},delivery:{method:'courier'},payment:{method:'cash'},
      cashbackRequested:10000,notifyMode:'split'
    });
    eq(purchase.status,201,'parallel cancellation fixture commits');
    if(purchase.status===201&&purchase.data.order){
      const order=purchase.data.order;
      const orderKey=CUSTOMER+'_'+order.id;
      const account='loyalty_accounts/'+CUSTOMER;
      eq(stockOf(0),3,'fixture reserves simple stock');
      eq(stockOf(1),9,'fixture reserves aggregate variant stock');
      eq(db.read('products/1/sizes/0/stock'),3,'fixture reserves variant stock');
      eq(order.cashbackUsed,10000,'fixture spends cashback');
      for(const status of ['qabul','yolda','yetkazildi']){
        const advance=await setStatus(ADMINS[0],CUSTOMER,order.id,status,{notifyMode:'split'});
        eq(advance.status,200,'fixture advances to '+status);
      }
      const earned=Math.round(order.payable*order.cbRate);
      const beforeEarned=db.read(account+'/earned');
      const cancel=actor=>setStatus(actor,CUSTOMER,order.id,'bekor_qilingan',{notifyMode:'split'});
      const pair=await Promise.all([cancel(ADMINS[0]),cancel(ADMINS[1])]);
      ok(pair.some(r=>r.status===200),'at least one simultaneous cancellation succeeds');
      ok(pair.every(r=>r.status===200||r.status===409),'concurrent cancellation succeeds or returns a conflict');
      const retry=await cancel(ADMINS[2]);
      eq(retry.status,200,'completed cancellation is safely retried by a third admin');
      eq(db.read('orders/'+orderKey+'/status'),'bekor_qilingan','canonical cancellation is terminal');
      eq(db.read('order_state/'+orderKey+'/current'),'bekor_qilingan','state machine agrees with canonical cancellation');
      eq(db.read('users/'+CUSTOMER+'/orders/'+order.id+'/status'),'bekor_qilingan','customer projection agrees');
      eq(stockOf(0),5,'simultaneous cancellation restores simple stock exactly once');
      eq(stockOf(1),10,'simultaneous cancellation restores aggregate variant stock exactly once');
      eq(db.read('products/1/sizes/0/stock'),4,'simultaneous cancellation restores selected variant exactly once');
      eq(db.read('products/1/sizes/1/stock'),2,'unselected variant remains unchanged');
      eq(db.read(account+'/refunded'),order.cashbackUsed,'simultaneous cancellation refunds cashback exactly once');
      eq(db.read(account+'/reversed'),earned,'simultaneous cancellation reverses earned cashback exactly once');
      eq(db.read(account+'/earned'),beforeEarned,'cancellation does not issue additional cashback');
      const late=await setStatus(ADMINS[0],CUSTOMER,order.id,'yetkazildi',{notifyMode:'split'});
      eq(late.status,409,'late delivery cannot revive cancelled order');
      eq(stockOf(0),5,'late delivery cannot change restored stock');
    }
  }
  // Customer cancellation and admin acceptance race for the same pending order.
  {
    resetWorld(baseData());
    const purchase=await call('/order-commit',{
      initData:initDataFor(CUSTOMER),attemptId:'parallel_accept_customer_cancel',
      items:[{id:'1',size:'',qty:1}],customer:{name:'Ali'},
      delivery:{method:'courier'},payment:{method:'cash'},notifyMode:'split'
    });
    eq(purchase.status,201,'accept/cancel race fixture commits');
    if(purchase.status===201&&purchase.data.order){
      const id=purchase.data.order.id;
      const key=CUSTOMER+'_'+id;
      const [accept,cancel]=await Promise.all([
        setStatus(ADMINS[0],CUSTOMER,id,'qabul',{notifyMode:'split'}),
        setStatus(CUSTOMER,CUSTOMER,id,'bekor_qilingan',{notifyMode:'split'})
      ]);
      eq([accept.status,cancel.status].sort((a,b)=>a-b),[200,409],'only one competing status transition succeeds');
      const status=accept.status===200?'qabul':'bekor_qilingan';
      eq(db.read('orders/'+key+'/status'),status,'winning status is canonical');
      eq(db.read('order_state/'+key+'/current'),status,'winning status is durable');
      eq(db.read('users/'+CUSTOMER+'/orders/'+id+'/status'),status,'winning status is projected');
      eq(stockOf(0),status==='qabul'?4:5,'stock agrees with the winning transition');
      const losingRetry=status==='qabul'
        ?await setStatus(CUSTOMER,CUSTOMER,id,'bekor_qilingan',{notifyMode:'split'})
        :await setStatus(ADMINS[0],CUSTOMER,id,'qabul',{notifyMode:'split'});
      eq(losingRetry.status,409,'losing request cannot bypass customer authorization or terminal cancellation');
      eq(stockOf(0),status==='qabul'?4:5,'losing retry leaves stock unchanged');
    }
  }

  // Recover interrupted cancellation across the actual durable write boundaries.
  // Expire the stored lease explicitly; do not sleep or touch any live database.
  for(const phase of ['second-stock','canonical','cashback','complete-state']){
    const data=baseData();
    data.users[CUSTOMER].phase2={cashbackTotal:30000,cashback:30000};
    resetWorld(data);
    const purchase=await call('/order-commit',{
      initData:initDataFor(CUSTOMER),attemptId:'recovery_cancel_'+phase,
      items:[{id:'1',size:'',qty:2},{id:'2',size:'92.5',qty:1}],
      customer:{name:'Ali'},delivery:{method:'courier'},payment:{method:'cash'},
      cashbackRequested:10000,notifyMode:'split'
    });
    eq(purchase.status,201,phase+': fixture commits');
    if(purchase.status!==201||!purchase.data.order)continue;
    const order=purchase.data.order;
    const key=CUSTOMER+'_'+order.id;
    const state='order_state/'+key;
    const canonical='orders/'+key;
    const account='loyalty_accounts/'+CUSTOMER;
    const userOrder='users/'+CUSTOMER+'/orders/'+order.id;
    for(const status of ['qabul','yolda','yetkazildi']){
      const advance=await setStatus(ADMINS[0],CUSTOMER,order.id,status,{notifyMode:'split'});
      eq(advance.status,200,phase+': fixture advances to '+status);
    }
    const earned=Math.round(order.payable*order.cbRate);
    const beforeEarned=db.read(account+'/earned');
    const beforeSpent=db.read(account+'/spent');
    const beforeRefund=Number(db.read(account+'/refunded'))||0;
    const beforeReversed=Number(db.read(account+'/reversed'))||0;
    let injected=0;
    dbFail=(method,path,body)=>{
      if(method!=='PUT')return null;
      const matches=phase==='second-stock'?path==='/products/1':
        phase==='canonical'?path==='/'+canonical:
        phase==='cashback'?path==='/'+account:
        path==='/'+state&&JSON.parse(body).current==='bekor_qilingan'&&!JSON.parse(body).pending;
      if(matches){injected++;return 503;}
      return null;
    };
    const cancel=actor=>setStatus(actor,CUSTOMER,order.id,'bekor_qilingan',{notifyMode:'split'});
    const partial=await cancel(ADMINS[0]);
    eq(partial.status,503,phase+': interrupted cancellation is retryable');
    ok(injected>0,phase+': intended write failure actually injected');
    eq(db.read(state+'/pending/target'),'bekor_qilingan',phase+': recovery target is durable');
    eq(stockOf(0),5,phase+': first item restored before interruption');
    eq(stockOf(1),phase==='second-stock'?9:10,phase+': variant aggregate matches interruption boundary');
    eq(db.read('products/1/sizes/0/stock'),phase==='second-stock'?3:4,phase+': variant matches interruption boundary');
    eq(db.read(canonical+'/status'),['cashback','complete-state'].includes(phase)?'bekor_qilingan':'yetkazildi',phase+': canonical status matches interruption boundary');
    eq(Number(db.read(account+'/refunded'))||0,beforeRefund+(phase==='complete-state'?order.cashbackUsed:0),phase+': refund matches interruption boundary');
    eq(Number(db.read(account+'/reversed'))||0,beforeReversed+(phase==='complete-state'?earned:0),phase+': reversal matches interruption boundary');
    dbFail=null;
    const active=await cancel(ADMINS[1]);
    eq(active.status,409,phase+': active lease prevents premature takeover');
    db.set(state+'/pending/leaseUntil',0);
    const recovered=await cancel(ADMINS[1]);
    eq(recovered.status,200,phase+': expired lease permits recovery');
    const duplicate=await cancel(ADMINS[2]);
    eq(duplicate.status,200,phase+': completed cancellation is idempotent');
    eq(stockOf(0),5,phase+': simple stock restored once');
    eq(stockOf(1),10,phase+': aggregate stock restored once');
    eq(db.read('products/1/sizes/0/stock'),4,phase+': selected variant restored once');
    eq(db.read('products/1/sizes/1/stock'),2,phase+': unrelated variant untouched');
    eq(db.read(account+'/earned'),beforeEarned,phase+': earned cashback unchanged');
    eq(db.read(account+'/spent'),beforeSpent,phase+': spent cashback unchanged');
    eq(db.read(account+'/refunded'),beforeRefund+order.cashbackUsed,phase+': cashback refunded exactly once');
    eq(db.read(account+'/reversed'),beforeReversed+earned,phase+': cashback reversed exactly once');
    eq(db.read(canonical+'/status'),'bekor_qilingan',phase+': canonical order cancelled');
    eq(db.read(state+'/current'),'bekor_qilingan',phase+': state completed');
    ok(!db.read(state+'/pending'),phase+': no unfinished transition remains');
    eq(db.read(userOrder+'/status'),'bekor_qilingan',phase+': customer projection recovered');
  }

  // Fault matrix for order creation after inventory reservation, including
  // the gap between a durable cashback debit and the canonical order write.
  for(const phase of ['cashback','canonical','user-order','order-state','outbox','loyalty-projection','finalize']){
    const data=baseData();
    data.users[CUSTOMER].phase2={cashbackTotal:30000,cashback:30000};
    resetWorld(data);
    const attemptId='commit_recovery_'+phase;
    const attempt='order_attempts/'+CUSTOMER+'/'+attemptId;
    const account='loyalty_accounts/'+CUSTOMER;
    const request={
      initData:initDataFor(CUSTOMER),attemptId,
      items:[{id:'1',size:'',qty:2},{id:'2',size:'92.5',qty:1}],
      customer:{name:'Ali'},delivery:{method:'courier'},payment:{method:'cash'},
      cashbackRequested:10000,notifyMode:'split'
    };
    let injected=0;
    dbFail=(method,path,body)=>{
      if(method!=='PUT')return null;
      const matches=phase==='cashback'?path==='/'+account:
        phase==='canonical'?path.startsWith('/orders/'+CUSTOMER+'_'):
        phase==='user-order'?path.startsWith('/users/'+CUSTOMER+'/orders/'):
        phase==='order-state'?path.startsWith('/order_state/'+CUSTOMER+'_'):
        phase==='outbox'?path.startsWith('/notification_outbox/'+CUSTOMER+'_'):
        phase==='loyalty-projection'?path==='/users/'+CUSTOMER+'/phase2':
        path==='/'+attempt&&JSON.parse(body).state==='committed';
      if(matches){injected++;return 503;}
      return null;
    };
    const partial=await call('/order-commit',request);
    eq(partial.status,503,phase+': interrupted commit is retryable');
    ok(injected>0,phase+': intended failure was injected');
    const quote=db.read(attempt+'/quote');
    ok(quote&&quote.orderKey,phase+': quote persisted before financial writes');
    if(!quote||!quote.orderKey){dbFail=null;continue;}
    const canonical='orders/'+quote.orderKey;
    const projection='users/'+CUSTOMER+'/orders/'+quote.orderId;
    eq(stockOf(0),3,phase+': simple stock reserved before interruption');
    eq(stockOf(1),9,phase+': aggregate stock reserved before interruption');
    eq(db.read('products/1/sizes/0/stock'),3,phase+': selected variant reserved');
    eq(Number(db.read(account+'/spent'))||0,phase==='cashback'?0:10000,phase+': cashback debit matches interruption boundary');
    eq(!!db.read(canonical),!['cashback','canonical'].includes(phase),phase+': canonical order matches interruption boundary');
    eq(db.read(attempt+'/state'),'processing',phase+': incomplete attempt remains recoverable');
    dbFail=null;
    if(['cashback','canonical'].includes(phase)){
      const busy=await call('/order-commit',request);
      eq(busy.status,503,phase+': unexpired attempt cannot be taken over');
      db.set(attempt+'/leaseUntil',0);
    }
    const recovered=await call('/order-commit',request);
    ok([200,201].includes(recovered.status),phase+': same attempt recovers');
    const duplicate=await call('/order-commit',request);
    eq(duplicate.status,200,phase+': completed attempt replays');
    const order=db.read(canonical);
    ok(order&&order.id===quote.orderId,phase+': original order identity preserved');
    if(order){
      eq(order.total,250000,phase+': authoritative total preserved');
      eq(order.cashbackUsed,10000,phase+': cashback applied exactly once');
      eq(order.payable,240000,phase+': payable preserved');
    }
    eq(stockOf(0),3,phase+': simple stock not decremented again');
    eq(stockOf(1),9,phase+': aggregate stock not decremented again');
    eq(db.read('products/1/sizes/0/stock'),3,phase+': variant not decremented again');
    eq(db.read('products/1/sizes/1/stock'),2,phase+': other variant untouched');
    eq(db.read(account+'/spent'),10000,phase+': cashback debit not duplicated');
    eq(db.read('users/'+CUSTOMER+'/phase2/cashbackSpent'),10000,phase+': loyalty projection repaired');
    eq(db.read(projection+'/id'),quote.orderId,phase+': customer order repaired');
    eq(db.read('order_state/'+quote.orderKey+'/current'),'kutilmoqda',phase+': initial state repaired');
    eq(db.read('notification_outbox/'+quote.orderKey+'/orderId'),quote.orderId,phase+': notification record repaired');
    eq(db.read(attempt+'/state'),'committed',phase+': attempt finalized durably');
    const changed=await call('/order-commit',{...request,cashbackRequested:9000});
    eq(changed.status,409,phase+': altered payload cannot reuse committed attempt');
    eq(db.read(account+'/spent'),10000,phase+': altered retry leaves ledger intact');
  }

  // Unlike HTTP 503 before a write, these failures happen AFTER the fake
  // Firebase has durably applied an ETag-guarded write. The caller cannot
  // know whether its operation succeeded until reconciliation.
  for(const phase of ['reserve','spend','canonical','finalize']){
    const data=baseData();
    data.users[CUSTOMER].phase2={cashbackTotal:30000,cashback:30000};
    resetWorld(data);
    const attemptId='lost_commit_'+phase;
    const attempt='order_attempts/'+CUSTOMER+'/'+attemptId;
    const account='loyalty_accounts/'+CUSTOMER;
    const request={initData:initDataFor(CUSTOMER),attemptId,
      items:[{id:'1',size:'',qty:2},{id:'2',size:'92.5',qty:1}],
      customer:{name:'Ali'},delivery:{method:'courier'},payment:{method:'cash'},
      cashbackRequested:10000,notifyMode:'split'};
    let injected=0;
    dbLoseResponse=(method,path,value)=>{
      const match=phase==='reserve'?path==='/products/0':
        phase==='spend'?path==='/'+account:
        phase==='canonical'?path.startsWith('/orders/'+CUSTOMER+'_'):
        path==='/'+attempt&&value.state==='committed';
      if(match&&injected===0){injected++;return true;}
      return false;
    };
    const first=await call('/order-commit',request);
    eq(injected,1,phase+': response lost after committed write');
    ok([200,201,503].includes(first.status),phase+': reconciled or retryable result');
    dbLoseResponse=null;
    const persisted=db.read(attempt);
    ok(!!persisted,phase+': attempt durable');
    if(!persisted)continue;
    const orderKey=persisted.orderKey||(persisted.quote&&persisted.quote.orderKey);
    ok(!!orderKey,phase+': order identity persisted');
    if(!orderKey)continue;
    if(persisted.state==='processing'&&!db.read('orders/'+orderKey)){
      db.set(attempt+'/leaseUntil',0);
    }
    const recovered=await call('/order-commit',request);
    ok([200,201].includes(recovered.status),phase+': original attempt recovers');
    const replay=await call('/order-commit',request);
    eq(replay.status,200,phase+': completed attempt replays');
    const order=db.read('orders/'+orderKey);
    ok(!!order,phase+': canonical order exists');
    if(order){
      eq(order.total,250000,phase+': total correct');
      eq(order.cashbackUsed,10000,phase+': cashback correct');
      eq(order.payable,240000,phase+': payable correct');
      eq(db.read('users/'+CUSTOMER+'/orders/'+order.id+'/id'),order.id,phase+': customer projection repaired');
      eq(db.read('notification_outbox/'+orderKey+'/orderId'),order.id,phase+': notification identity preserved');
    }
    eq(stockOf(0),3,phase+': simple reservation applied once');
    eq(stockOf(1),9,phase+': aggregate reservation applied once');
    eq(db.read('products/1/sizes/0/stock'),3,phase+': variant reservation applied once');
    eq(db.read(account+'/spent'),10000,phase+': debit applied once');
    eq(db.read(attempt+'/state'),'committed',phase+': attempt finalized');
    eq(db.read('order_state/'+orderKey+'/current'),'kutilmoqda',phase+': state matches order');
  }
  // Lose acknowledgement after each cancellation side effect. The next
  // request must use the durable operation marker rather than repeat it.
  for(const phase of ['restock','canonical','refund','complete']){
    const data=baseData();
    data.users[CUSTOMER].phase2={cashbackTotal:30000,cashback:30000};
    resetWorld(data);
    const purchase=await call('/order-commit',{
      initData:initDataFor(CUSTOMER),attemptId:'lost_cancel_'+phase,
      items:[{id:'1',size:'',qty:2},{id:'2',size:'92.5',qty:1}],
      customer:{name:'Ali'},delivery:{method:'courier'},payment:{method:'cash'},
      cashbackRequested:10000,notifyMode:'split'});
    eq(purchase.status,201,phase+': cancellation fixture commits');
    if(purchase.status!==201||!purchase.data.order)continue;
    const order=purchase.data.order;
    const key=CUSTOMER+'_'+order.id;
    const state='order_state/'+key;
    const account='loyalty_accounts/'+CUSTOMER;
    for(const status of ['qabul','yolda','yetkazildi']){
      const r=await setStatus(ADMINS[0],CUSTOMER,order.id,status,{notifyMode:'split'});
      eq(r.status,200,phase+': fixture advances to '+status);
    }
    const earned=Math.round(order.payable*order.cbRate);
    const beforeEarned=db.read(account+'/earned');
    const beforeRefund=Number(db.read(account+'/refunded'))||0;
    const beforeReverse=Number(db.read(account+'/reversed'))||0;
    let injected=0;
    dbLoseResponse=(method,path,value)=>{
      const match=phase==='restock'?path==='/products/0':
        phase==='canonical'?path==='/orders/'+key:
        phase==='refund'?path==='/'+account:
        path==='/'+state&&value.current==='bekor_qilingan'&&!value.pending;
      if(match&&injected===0){injected++;return true;}
      return false;
    };
    const cancel=actor=>setStatus(actor,CUSTOMER,order.id,'bekor_qilingan',{notifyMode:'split'});
    const first=await cancel(ADMINS[0]);
    eq(injected,1,phase+': cancellation acknowledgement lost');
    ok([200,503].includes(first.status),phase+': cancellation is reconciled or retryable');
    dbLoseResponse=null;
    if(db.read(state+'/pending'))db.set(state+'/pending/leaseUntil',0);
    const recovered=await cancel(ADMINS[1]);
    eq(recovered.status,200,phase+': cancellation recovers');
    const duplicate=await cancel(ADMINS[2]);
    eq(duplicate.status,200,phase+': cancellation retry succeeds');
    eq(stockOf(0),5,phase+': simple restock once');
    eq(stockOf(1),10,phase+': aggregate restock once');
    eq(db.read('products/1/sizes/0/stock'),4,phase+': variant restock once');
    eq(db.read(account+'/earned'),beforeEarned,phase+': no extra earning');
    eq(db.read(account+'/refunded'),beforeRefund+order.cashbackUsed,phase+': refund once');
    eq(db.read(account+'/reversed'),beforeReverse+earned,phase+': reversal once');
    eq(db.read('orders/'+key+'/status'),'bekor_qilingan',phase+': canonical cancelled');
    eq(db.read(state+'/current'),'bekor_qilingan',phase+': durable state cancelled');
    ok(!db.read(state+'/pending'),phase+': pending cleared');
    eq(db.read('users/'+CUSTOMER+'/orders/'+order.id+'/status'),'bekor_qilingan',phase+': projection cancelled');
  }

  // Media peek and cache limits: exercise actual Worker helpers.
  {
    const cacheSrc = workerSource.slice(workerSource.indexOf('const FILE_PATH_TTL ='),workerSource.indexOf('// ===================== /media :'));
    const paths = new Function(cacheSrc+';return {cacheGetPath,cacheSetPath,filePathCache};')();
    for(let i=0;i<400;i++) paths.cacheSetPath('f'+i,'path'+i);
    paths.cacheSetPath('f399','updated');
    eq(paths.filePathCache.size,400,'updating a full file cache retains its capacity');
    eq(paths.cacheGetPath('f0'),'path0','updating one file does not evict another');
    eq(paths.cacheGetPath('f399'),'updated','updated path is available');
    paths.cacheSetPath('new','newpath');
    eq(paths.filePathCache.size,400,'file cache stays bounded');
    eq(paths.cacheGetPath('f0'),null,'only oldest entry is evicted');
    const start=workerSource.indexOf('async function sniffMime(');
    const end=workerSource.indexOf('\n}\n',start);
    ok(start>=0&&end>start,'media MIME helper located');
    const sniff=new Function(workerSource.slice(start,end+2)+';return sniffMime;')();
    const chunk=new Uint8Array(1024*1024);
    chunk.set([0,0,0,16,102,116,121,112,0,0,0,0]);
    let copied=0,cancelled=0,released=0;
    const original=chunk.subarray.bind(chunk);
    chunk.subarray=(a,b)=>{const slice=original(a,b);copied+=slice.length;return slice};
    const source={getReader:()=>({read:async()=>({value:chunk,done:false}),cancel:()=>{cancelled++;return Promise.reject(Error('closed'))},releaseLock(){released++}})};
    eq(await sniff(source),'video/mp4','large chunk still detects MP4');
    eq(copied,16,'peek copies only sixteen bytes from large chunk');
    eq(cancelled,1,'peek branch cancellation attempted');
    eq(released,1,'peek reader lock released');
    const split=new ReadableStream({start(controller){controller.enqueue(Uint8Array.of(255));controller.enqueue(Uint8Array.of(216,255));controller.close()}});
    eq(await sniff(split),'image/jpeg','split signature still detected');
    const empty=new ReadableStream({start(controller){controller.close()}});
    eq(await sniff(empty),null,'empty stream has no MIME signature');
  }

  // Image proxy: bound decoded bytes and check each redirect before fetching.
  {
    const start=workerSource.indexOf('const IMG_PROXY_HOSTS =');
    const end=workerSource.indexOf('function guessMime(',start);
    const helpers=new Function('fetch','cors',workerSource.slice(start,end)+';return {readBoundedImageBody,fetchImageProxyTarget,handleImageProxy};');
    let requests=[];
    const responses=[];
    const h=helpers(async(url,opts)=>{requests.push({url,redirect:opts.redirect,cache:opts.cache});return responses.shift()}, {});
    const stream=parts=>new ReadableStream({start(c){for(const p of parts)c.enqueue(Uint8Array.from(p));c.close()}});
    eq(Array.from(await h.readBoundedImageBody(stream([[1,2],[3,4]]),4)),[1,2,3,4],'image exact limit preserves all bytes');
    eq(await h.readBoundedImageBody(stream([[1,2],[3,4,5]]),4),null,'oversized image rejected without content length');
    let cancelled=0,reads=0;
    const oversized={getReader:()=>({read:async()=>{reads++;return {done:false,value:new Uint8Array(5)}},cancel:()=>{cancelled++;return Promise.resolve()},releaseLock(){}})};
    eq(await h.readBoundedImageBody(oversized,4),null,'oversized first chunk rejected');
    eq(reads,1,'oversized stream stops reading immediately');
    eq(cancelled,1,'oversized stream is cancelled');
    const redirect=location=>new Response(null,{status:302,headers:{Location:location}});
    responses.push(redirect('https://example.invalid/private'));
    eq(await h.fetchImageProxyTarget(new URL('https://i.ibb.co/a'),undefined),null,'off-list redirect rejected');
    eq(requests.length,1,'off-list host never fetched');
    eq(requests[0].redirect,'manual','automatic redirect disabled');
    requests=[];responses.push(redirect('https://image.ibb.co/b'),new Response('ok'));
    eq((await h.fetchImageProxyTarget(new URL('https://i.ibb.co/a'),undefined)).status,200,'allowlisted HTTPS redirect works');
    eq(requests.map(x=>x.url),['https://i.ibb.co/a','https://image.ibb.co/b'],'only allowlisted destinations fetched');
    requests=[];responses.push(...Array.from({length:4},()=>redirect('/loop')));
    eq(await h.fetchImageProxyTarget(new URL('https://i.ibb.co/a'),undefined),null,'redirect loop bounded');
    eq(requests.length,4,'maximum four upstream requests');
    requests=[];
    responses.push(new Response(Uint8Array.from([255,216,255,1,2,3,4,5,6,7,8,9]),{headers:{'Content-Type':'image/jpeg'}}));
    const original='https://i.ibb.co/photo.jpg?variant=large';
    const image=await h.handleImageProxy(new Request('https://worker.test/img?u='+encodeURIComponent(original)));
    eq(image.status,200,'valid upstream image returned');
    eq(requests[0].url,original,'source query parameters preserved');
    eq(requests[0].cache,'no-store','unvalidated upstream response bypasses cache');
  }

  // ===== Persisted quotes and ambiguous catalog recovery =====
  {
    resetWorld(baseData());
    db.set('products/3',{id:1,name:'Duplicate',price:100000,stock:5});
    const duplicate = await placeOrder(CUSTOMER,[{id:'1',size:'',qty:1}],'ambiguous_product');
    eq(duplicate.status,409,'duplicate product ID fails closed');
    eq(stockOf(0),5,'duplicate ID leaves original stock untouched');
    eq(stockOf(3),5,'duplicate ID leaves other stock untouched');
    resetWorld(baseData());
    db.set('products/1/sizes/2',{size:'92.5',stock:4});
    const variant = await placeOrder(CUSTOMER,[{id:'2',size:'92.5',qty:1}],'ambiguous_variant');
    eq(variant.status,409,'duplicate size fails closed');
    eq(db.read('products/1/sizes/0/stock'),4,'duplicate size leaves original stock untouched');
    eq(db.read('products/1/sizes/2/stock'),4,'duplicate size leaves second stock untouched');

    resetWorld(baseData());
    const items = [{id:'1',size:'',qty:1},{id:'3',size:'',qty:1}];
    dbFail = (method,key)=>method==='PUT' && key==='/products/2' ? 503 : null;
    const partial = await placeOrder(CUSTOMER,items,'persisted_quote_retry');
    eq(partial.status,503,'partial reservation returns retryable error');
    eq(stockOf(0),4,'first universal item reserved once');
    eq(stockOf(2),7,'second universal item not reserved yet');
    const ap = 'order_attempts/'+CUSTOMER+'/persisted_quote_retry';
    ok(db.read(ap+'/quote/items/1/sizeKey')==null,'RTDB omits null sizeKey on persisted quote');
    db.set(ap+'/leaseUntil',0);
    dbFail = null;
    const recovered = await placeOrder(CUSTOMER,items,'persisted_quote_retry');
    eq(recovered.status,201,'persisted universal quote resumes successfully');
    eq(stockOf(0),4,'recovery does not decrement first stock twice');
    eq(stockOf(2),6,'recovery reserves remaining universal stock');

    resetWorld(baseData());
    dbFail = (method,key)=>method==='PUT' && key==='/products/2' ? 503 : null;
    const rollback = await placeOrder(CUSTOMER,items,'persisted_quote_rollback');
    eq(rollback.status,503,'partial rollback fixture starts with interrupted reservation');
    db.set('products/2/stock',0);
    db.set('order_attempts/'+CUSTOMER+'/persisted_quote_rollback/leaseUntil',0);
    dbFail = null;
    const rejected = await placeOrder(CUSTOMER,items,'persisted_quote_rollback');
    eq(rejected.status,409,'resumed shortage rejects order');
    eq(stockOf(0),5,'persisted universal quote releases original reservation');
    eq(stockOf(2),0,'shortage stock remains unchanged');
    eq(db.read('order_attempts/'+CUSTOMER+'/persisted_quote_rollback/state'),'rejected','rollback durably rejects attempt');

    const source=workerSource.slice(workerSource.indexOf('async function applyStatusLoyalty('),workerSource.indexOf('async function renewStatusLease('));
    const acct={earned:500,spent:0,refunded:0,reversed:0,ops:{}};
    const apply=new Function('sha256Hex','mutateLoyalty',source+';return applyStatusLoyalty;')(
      async ()=>'hash',async (ctx,token,uid,key,fn)=>{
        if(acct.ops[key])return {operation:acct.ops[key],account:acct};
        acct.ops[key]=fn(acct);return {operation:acct.ops[key],account:acct};
      }
    );
    const order={uid:CUSTOMER,id:'old',payable:100000,cbRate:0.008,cashbackUsed:0};
    await apply({},'token',CUSTOMER,order,'bekor_qilingan');
    const late=await apply({},'token',CUSTOMER,order,'yetkazildi');
    eq(late.operation.amount,0,'late delivery cannot credit cancelled order');
    eq(acct.earned,500,'cancelled order does not inflate balance');
    const repeat=await apply({},'token',CUSTOMER,order,'yetkazildi');
    eq(repeat.operation.amount,0,'late delivery retry stays zero');
  }

  // ===== 10) Eskirgan initData =====
  console.log('▶ 10) eskirgan initData');
  const oldInit = await call('/order-status', { initData: initDataFor(ADMINS[0], 2 * 3600), uid: CUSTOMER, orderId: '1', status: 'qabul' });
  ok(oldInit.status === 401 && /eskirgan/.test(oldInit.data.error), 'eski initData -> 401 (ilova idToken bilan qayta uradi)');

  // ===== 11) Tugmalar (bot.py bilan bir xil bo'lishi SHART) =====
  console.log('▶ 11) tugmalar');
  const tmpSrc = fs.readFileSync(path.join(ROOT, 'cloudflare-worker.js'), 'utf8');
  const fnSrc = tmpSrc.slice(tmpSrc.indexOf('function orderAdminKeyboard('), tmpSrc.indexOf('function orderDeliveryLabel('));
  const orderAdminKeyboard = new Function(fnSrc + '; return orderAdminKeyboard;')();
  const EXPECTED = JSON.parse(fs.readFileSync(path.join(__dirname, 'order-keyboards.json'), 'utf8'));
  for (const st of Object.keys(EXPECTED)) {
    eq(orderAdminKeyboard(st, 'abc123'), EXPECTED[st], 'tugmalar: ' + st);
  }

  // ===== 12) Bot imzosi — Python bilan moslik vektori =====
  const vec = botAuth('order-status', '5105291033', ['111', 'ord-1', 'qabul', ''], 1700000000);
  eq(vec.sig, EXPECTED_VECTOR_SIG, 'HMAC vektori (bot/tests/test_order_buttons.py da ham shu)');

  try { fs.unlinkSync(tmp); } catch (_) {}
  console.log('\n' + passed + ' ta tekshiruv o\'tdi, ' + failed + ' ta xato');
  if (failed) {
    console.error('\n❌ Buyurtma oqimi sinovi MUVAFFAQIYATSIZ:\n - ' + fails.join('\n - '));
    process.exit(1);
  }
  console.log('✅ Buyurtma oqimi (Worker) — toza');
}

// BOT_TOKEN = '123:TEST_TOKEN_FOR_ORDER_FLOW', ts = 1700000000
const EXPECTED_VECTOR_SIG = '389a5039a4c7236130d95c78ba2adcc001d48f2b0e990f0a84ac3b907f552678';

main().catch((e) => { console.error(e); process.exit(1); });
