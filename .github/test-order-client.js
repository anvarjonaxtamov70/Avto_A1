/* =====================================================================
 *  test-order-client.js — Mini App buyurtma qatlami (index.html)
 *
 *  index.html dan HAQIQIY kod bo'laklari kesib olinadi (nusxa emas) va
 *  toza `vm` kontekstida bajariladi. Qo'riqlanadi:
 *    1. Eskirgan initData (>50 daq) yuborilmaydi — idToken ishlatiladi;
 *       401 bo'lsa yangi idToken bilan BIR MARTA qayta uriladi.
 *    2. Yangi Worker (notify:"server") — brauzer adminga xabar YUBORMAYDI
 *       (dublikat bo'lmasin); eski Worker — BARCHA adminlarga yuboradi.
 *    3. Bekor qilish / qaytarish tasdiqsiz bajarilmaydi.
 *    4. Eski Worker fallback xabarida tovarlar ro'yxati bor (itemDetails).
 *    5. Mijoz faqat "kutilmoqda" buyurtmani bekor qila oladi; tugma faqat
 *       shunda ko'rinadi.
 *    6. Admin holat tugmasi: soatcha darhol, notifyMode:"split" + xabar
 *       /order-deliver bilan alohida turtiladi, yozuv optimistik yangilanadi
 *       (butun ro'yxat qayta yuklanmaydi), ikki marta bosish — bitta so'rov,
 *       409 da faqat shu buyurtma serverdan qayta o'qiladi.
 *
 *  ISHGA TUSHIRISH:  node .github/test-order-client.js
 * ===================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
function slice(startLit, endLit, label) {
  const i = HTML.indexOf(startLit);
  if (i < 0 || HTML.indexOf(startLit, i + 1) >= 0) { console.error('❌ marker topilmadi/takror: ' + label); process.exit(1); }
  const j = HTML.indexOf(endLit, i);
  if (j < 0) { console.error('❌ oxiri topilmadi: ' + label); process.exit(1); }
  return HTML.slice(i, j);
}
const AUTH = slice('    window._initDataAgeSec = function', '    // 🔐 Auth kafolati', 'auth');
const STATUS = slice('// ✅ Tasdiq oynasi', '    function openModal(id) {', 'changeOrderStatus');
const CHECKOUT = slice('window.confirmOrder = async (paymentMethod) => {', '// 📦 1. VIZUAL KUZATUV', 'confirmOrder');
const CANCEL = slice('window._renderOrderCancel = function', '// 🧾 ADMIN buyurtma qatorlari', 'cancelMyOrder');
const REORDER = slice('window.reorderItems = () => {', '// 2. GRAFIK STATISTIKA', 'reorderItems');

let passed = 0, failed = 0;
function ok(c, m) { if (c) passed++; else { failed++; console.error('  ❌ ' + m); } }

function initData(ageSec) {
  return 'auth_date=' + (Math.floor(Date.now() / 1000) - ageSec) + '&user=%7B%22id%22%3A1%7D&hash=x';
}

function makeCtx(opts) {
  opts = opts || {};
  const calls = { fetch: [], tg: [], toasts: [], confirms: [], admin: 0 };
  const responses = (opts.responses || []).slice();
  const elements = {};
  const el = (id) => elements[id] || (elements[id] = { innerHTML: '', innerText: '', style: {}, classList: { add() {}, remove() {} } });
  const ctx = {
    console, URLSearchParams, JSON, Promise, Object, Array, String, Number, Math, Date, setTimeout, clearTimeout,
    TG_PROXY: 'https://w.test',
    ADMIN_IDS: [5105291033, 483425630, 5302078],
    ADMIN_ID: 5105291033,
    currentUser: opts.currentUser || '777',
    tg: { initData: opts.initData === undefined ? initData(60) : opts.initData, initDataUnsafe: {}, close() {}, openTelegramLink() {},
      showConfirm: undefined, showAlert(t) { calls.toasts.push('ALERT:' + t); } },
    firebase: { auth: () => ({ currentUser: opts.noFirebase ? null : { getIdToken: async (force) => (force ? 'fresh-token' : 'cached-token') } }) },
    fetch: async (url, init) => {
      const body = JSON.parse(init.body);
      calls.fetch.push({ url, body });
      const r = responses.length ? responses.shift() : { status: 200, data: { ok: true } };
      return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.data };
    },
    showToast: (t) => calls.toasts.push(t),
    tgProxySend: async (p) => { calls.tg.push(p); return { ok: true }; },
    escTg: (s) => String(s), escHtml: (s) => String(s),
    document: { getElementById: el, querySelector: () => ({ innerText: '📦 Buyurtmalar' }) },
    localStorage: { _s: {}, getItem(k) { return this._s[k] || null; }, setItem(k, v) { this._s[k] = v; }, removeItem(k) { delete this._s[k]; } },
    navigator: {},
    confirm: (t) => { calls.confirms.push(t); return opts.confirm !== false; },
    alert: (t) => calls.toasts.push('ALERT:' + t),
    getTimelineHTML: (s) => 'TL:' + s,
    renderMyOrders: () => {},
    openAdminOrders: () => { calls.admin++; },
    openCustomerSpecificOrders: () => {},
    cart: { '1||': 2 }, productsDB: [{ id: 1, name: 'Porshen', price: 100000 }],
    myProfile: { name: 'Ali', phone: '+998901112233', address: 'Toshkent' }, userName: 'Ali',
    saveLocalCart() {}, updateCartBadge() {}, shootConfetti() {},
    myOrders: opts.myOrders || [],
  };
  ctx.window = ctx;
  if (opts.db) {
    ctx.db = { ref: (p) => ({ once: async () => { calls.dbReads = (calls.dbReads || []).concat(p); return { val: () => opts.db[p] || null }; } }) };
  }
  ctx._invalidateUsersCache = () => {};
  ctx._orderItemsSummary = () => ({ lines: '', total: 0 });
  ctx._orderAttemptId = () => 'attempt_test_123';
  ctx._orderAttemptClear = () => {};
  ctx.allFetchedOrders = opts.allFetchedOrders || [];
  vm.createContext(ctx);
  ctx.currentOpenOrderId = opts.currentOpenOrderId || null;
  ctx.closeModal = () => {}; ctx.openModal = () => {};
  vm.runInContext(AUTH + '\n' + STATUS + '\n' + CHECKOUT + '\n' + CANCEL + '\n' + REORDER.replace(/\/\/ =+\s*$/, ''), ctx);
  return { ctx, calls, elements };
}

(async function main() {
  // ===== 1) initData yangiligi =====
  console.log('▶ 1) auth kredential');
  let t = makeCtx({ initData: initData(60) });
  let c = await t.ctx._authCred();
  ok(c && c.initData, 'yangi initData ishlatiladi');
  t = makeCtx({ initData: initData(2 * 3600) });
  c = await t.ctx._authCred();
  ok(c && c.idToken === 'cached-token', 'eskirgan initData o\'rniga idToken (' + JSON.stringify(c) + ')');
  c = await t.ctx._authCred({ preferToken: true });
  ok(c && c.idToken === 'fresh-token', 'preferToken — majburan yangilangan token');
  t = makeCtx({ initData: initData(2 * 3600), noFirebase: true });
  c = await t.ctx._authCred();
  ok(c && c.initData, 'token yo\'q bo\'lsa — baribir initData (server sababini aytadi)');
  t = makeCtx({ initData: '', noFirebase: true });
  ok((await t.ctx._authCred()) === null, 'hech narsa yo\'q — null');

  // ===== 2) 401 da qayta urinish =====
  console.log('▶ 2) _workerPost 401 -> idToken');
  t = makeCtx({ initData: initData(60), responses: [{ status: 401, data: { ok: false, error: 'initData eskirgan' } }, { status: 200, data: { ok: true } }] });
  let r = await t.ctx._workerPost('/order-status', { a: 1, initData: 'begona' });
  ok(t.calls.fetch.length === 2, 'ikki marta yuborildi');
  ok(t.calls.fetch[0].body.initData && !t.calls.fetch[0].body.idToken, '1-urinish initData bilan');
  ok(t.calls.fetch[1].body.idToken === 'fresh-token' && !t.calls.fetch[1].body.initData, '2-urinish YANGI idToken bilan, initData olib tashlandi');
  ok(t.calls.fetch[0].body.initData !== 'begona', 'chaqiruvchi bergan kredential ishlatilmaydi');
  ok(r.resp.status === 200, 'natija — ikkinchi javob');

  // ===== 3) Checkout: notify server / eski Worker =====
  console.log('▶ 3) confirmOrder xabarlari');
  const order = { id: 'o1', code: 'A1-XYZ', uid: '777', status: 'kutilmoqda', total: 200000, itemDetails: [{ name: 'Porshen', qty: 2, unitPrice: 100000, lineTotal: 200000 }] };
  t = makeCtx({ responses: [{ status: 201, data: { ok: true, committed: true, order, notify: 'server' } }] });
  r = await t.ctx.confirmOrder('Naqd pul');
  ok(r && r.ok === true, 'buyurtma o\'tdi');
  ok(t.calls.fetch[0].url === 'https://w.test/order-commit', '/order-commit ga yuborildi');
  ok(t.calls.fetch[0].body.notifyMode === 'split', 'buyurtma notifyMode:"split" bilan (xabar alohida so\'rovda)');
  ok(t.calls.tg.length === 0, 'yangi Worker: brauzer Telegram xabar YUBORMADI (dublikat yo\'q)');
  t = makeCtx({ responses: [{ status: 201, data: { ok: true, committed: true, order, notify: 'server', deliver: '777_o1' } }, { status: 200, data: { ok: true } }] });
  r = await t.ctx.confirmOrder('Naqd pul');
  await new Promise((res) => setTimeout(res, 0));
  ok(r.ok && t.calls.fetch[1] && t.calls.fetch[1].url === 'https://w.test/order-deliver' && t.calls.fetch[1].body.outboxKey === '777_o1' && t.calls.fetch[1].body.initData,
    'javobdan keyin DARHOL /order-deliver turtildi (kredential bilan)');
  t = makeCtx({ responses: [{ status: 201, data: { ok: true, committed: true, order, notify: 'server', deliver: '777_o1' } }, { status: 502, data: null }, { status: 200, data: { ok: true } }] });
  await t.ctx.confirmOrder('Naqd pul');
  await new Promise((res) => setTimeout(res, 2700));
  ok(t.calls.fetch.filter((f) => f.url.endsWith('/order-deliver')).length === 2, 'turtish yiqilsa — bir marta qayta uriladi');
  t = makeCtx({ responses: [{ status: 201, data: { ok: true, committed: true, order } }] });
  r = await t.ctx.confirmOrder('Naqd pul');
  const toAdmins = t.calls.tg.filter((p) => [5105291033, 483425630, 5302078].includes(p.chat_id)).map((p) => p.chat_id);
  ok(toAdmins.length === 3, 'eski Worker: UCHALA adminga yuborildi (ilgari faqat bittasiga) — ' + JSON.stringify(toAdmins));
  t = makeCtx({ responses: [{ status: 401, data: { ok: false, error: 'initData eskirgan' } }, { status: 401, data: { ok: false, error: 'x' } }] });
  r = await t.ctx.confirmOrder('Naqd pul');
  ok(r.ok === false && t.calls.toasts.some((m) => /qayta oching/.test(m)), '401: tushunarli xabar');

  // ===== 4) Admin holat o'zgartirishi =====
  console.log('▶ 4) changeOrderStatus');
  const afo = [{ uI: '777', id: 'o1', code: 'A1-XYZ', status: 'yetkazildi', total: 200000, itemDetails: order.itemDetails }];
  t = makeCtx({ allFetchedOrders: afo, confirm: false, currentUser: '5105291033' });
  await t.ctx.changeOrderStatus('777', 'o1', 'bekor_qilingan');
  ok(t.calls.fetch.length === 0, 'qaytarishdan voz kechilsa — so\'rov yuborilmaydi');
  ok(/QAYTARILDI/.test(t.calls.confirms[0] || ''), 'tasdiq matni "qaytarildi" deydi');
  t = makeCtx({ allFetchedOrders: afo, currentUser: '5105291033', responses: [{ status: 200, data: { ok: true, notify: 'server' } }] });
  await t.ctx.changeOrderStatus('777', 'o1', 'bekor_qilingan');
  ok(t.calls.fetch.length === 1 && t.calls.fetch[0].body.status === 'bekor_qilingan', 'tasdiqdan keyin yuborildi');
  ok(t.calls.tg.length === 0, 'yangi Worker: brauzer xabar yubormadi');
  const afo2 = [{ uI: '777', id: 'o1', code: 'A1-XYZ', status: 'kutilmoqda', total: 200000, items: { l_abc: 2 }, itemDetails: order.itemDetails }];
  t = makeCtx({ allFetchedOrders: afo2, currentUser: '5105291033', responses: [{ status: 200, data: { ok: true } }] });
  await t.ctx.changeOrderStatus('777', 'o1', 'qabul');
  ok(t.calls.confirms.length === 0, 'qabul — tasdiqsiz');
  const adm = t.calls.tg.filter((p) => p.parse_mode === 'HTML').map((p) => p.chat_id);
  ok(adm.length === 2 && !adm.includes(5105291033), 'eski Worker: boshqa 2 adminga (o\'ziga emas)');
  const cust = t.calls.tg.find((p) => String(p.chat_id) === '777');
  ok(cust && /Porshen/.test(cust.text), 'mijoz xabarida tovar nomi bor (ilgari "l_<hash>" sabab bo\'sh edi)');
  const afo409 = [{ ...afo2[0] }];
  t = makeCtx({ allFetchedOrders: afo409, currentUser: '5105291033', responses: [{ status: 409, data: { ok: false, error: "status o'tishi mumkin emas" } }],
    db: { 'orders/777_o1': { status: 'yolda' } } });
  await t.ctx.changeOrderStatus('777', 'o1', 'qabul');
  await new Promise((r) => setTimeout(r, 0));
  ok(t.calls.admin === 0, '409: butun ro\'yxat QAYTA YUKLANMADI (eng sekin qism edi)');
  ok((t.calls.dbReads || []).join() === 'orders/777_o1' && afo409[0].status === 'yolda', '409: faqat shu buyurtmaning haqiqiy holati o\'qildi (' + afo409[0].status + ')');
  ok(t.calls.toasts.some((m) => /o'tishi mumkin emas/.test(m)), '409: serverning aniq sababi ko\'rsatildi');
  const afo409b = [{ ...afo2[0] }];
  t = makeCtx({ allFetchedOrders: afo409b, currentUser: '5105291033', responses: [{ status: 409, data: { ok: false, error: 'x', currentStatus: 'qabul' } }] });
  await t.ctx.changeOrderStatus('777', 'o1', 'yolda');
  ok(afo409b[0].status === 'qabul' && t.calls.toasts.some((m) => /allaqachon «Qabul qilingan»/.test(m)), '409 + currentStatus: holat joyida tuzatildi');

  // ⚡ Yangi oqim: split xabar, optimistik yangilanish, ikki marta bosish
  const afo3 = [{ uI: '777', id: 'o1', code: 'A1-XYZ', status: 'kutilmoqda', total: 200000, itemDetails: order.itemDetails }];
  t = makeCtx({ allFetchedOrders: afo3, currentUser: '5105291033',
    responses: [{ status: 200, data: { ok: true, notify: 'server', status: 'qabul', deliver: '777_o1_status_1' } }, { status: 200, data: { ok: true, queued: true } }] });
  const loader = [];
  t.ctx._ordLoader = { show: (txt, o) => loader.push(['show', txt, o]), finish: (okk, txt) => { loader.push(['finish', okk, txt]); return Promise.resolve(); }, hide() {} };
  const p1 = t.ctx.changeOrderStatus('777', 'o1', 'qabul');
  const p2 = t.ctx.changeOrderStatus('777', 'o1', 'qabul');   // ikkinchi (tasodifiy) bosish
  await Promise.all([p1, p2]);
  await new Promise((r) => setTimeout(r, 0));
  ok(t.calls.fetch.filter((f) => f.url.endsWith('/order-status')).length === 1, 'ikki marta bosish — BITTA so\'rov');
  ok(t.calls.fetch[0].body.notifyMode === 'split', 'holat so\'rovi notifyMode:"split" bilan');
  ok(t.calls.fetch.some((f) => f.url === 'https://w.test/order-deliver' && f.body.outboxKey === '777_o1_status_1'), 'xabar alohida /order-deliver bilan turtildi');
  ok(afo3[0].status === 'qabul', 'optimistik: ro\'yxatdagi yozuv darhol "qabul"');
  ok(t.calls.admin === 0, 'muvaffaqiyatdan keyin butun ro\'yxat qayta yuklanmadi');
  ok(loader[0] && loader[0][0] === 'show' && /Qabul qilinmoqda/.test(loader[0][1]) && loader[0][2].minSpin < 1000, 'soatcha darhol, qisqa rejimda (' + JSON.stringify(loader[0]) + ')');
  ok(loader.some((l) => l[0] === 'finish' && l[1] === true && /Qabul qilindi/.test(l[2])), 'pticha: "Qabul qilindi"');
  ok(t.calls.tg.length === 0, 'yangi Worker: brauzer Telegram xabar yubormadi');
  t.ctx._aoStatusBusy = false;
  t = makeCtx({ allFetchedOrders: afo3, currentUser: '5105291033', responses: [{ status: 503, data: { ok: false, error: 'x', retryable: true } }] });
  t.ctx._ordLoader = { show() {}, finish: (okk) => { loader.push(['finish2', okk]); return Promise.resolve(); }, hide() {} };
  await t.ctx.changeOrderStatus('777', 'o1', 'yolda');
  ok(loader.some((l) => l[0] === 'finish2' && l[1] === false) && afo3[0].status === 'qabul', 'xatoda: krestcha, holat o\'zgarmadi');
  ok(t.ctx._aoStatusBusy === false, 'xatodan keyin qulf ochildi (keyingi bosish ishlaydi)');
  // Javob kelmasa (osilib qolgan tarmoq) — soatcha ekranni abadiy to'smaydi
  const afo4 = [{ uI: '777', id: 'o1', code: 'A1-XYZ', status: 'kutilmoqda', total: 1, itemDetails: order.itemDetails }];
  t = makeCtx({ allFetchedOrders: afo4, currentUser: '5105291033' });
  let releaseLate;
  t.ctx.fetch = async (url, init) => {
    t.calls.fetch.push({ url, body: JSON.parse(init.body) });
    if (url.endsWith('/order-status')) await new Promise((res) => { releaseLate = res; });
    return { ok: true, status: 200, json: async () => ({ ok: true, notify: 'server', status: 'qabul', deliver: '777_o1_status_1' }) };
  };
  t.ctx._aoStatusTimeoutMs = 60;
  const lg = [];
  t.ctx._ordLoader = { show() {}, finish: (okk, txt) => { lg.push([okk, txt]); return Promise.resolve(); }, hide() {} };
  await t.ctx.changeOrderStatus('777', 'o1', 'qabul');
  ok(lg.length === 1 && lg[0][0] === false && /Javob kelmadi/.test(lg[0][1]) && t.ctx._aoStatusBusy === false, 'javob kelmasa — 20 s dan keyin soatcha yopiladi, qulf ochiladi');
  ok(afo4[0].status === 'kutilmoqda', 'javobsiz — holat taxmin qilinmadi');
  releaseLate();
  await new Promise((r) => setTimeout(r, 10));
  ok(afo4[0].status === 'qabul' && t.calls.fetch.some((f) => f.url.endsWith('/order-deliver')), 'kech kelgan muvaffaqiyatli javob baribir qo\'llandi (+ xabar turtildi)');
  t = makeCtx({ allFetchedOrders: afo2, currentUser: '5105291033', responses: [{ status: 200, data: { ok: true, notify: 'server', restockSkipped: [{ id: '9', name: 'Eski filtr' }] } }] });
  await t.ctx.changeOrderStatus('777', 'o1', 'bekor_qilingan');
  ok(t.calls.toasts.some((m) => /QAYTARILMADI[\s\S]*Eski filtr/.test(m)), 'qaytarilmagan tovar adminga ko\'rsatildi');

  // ===== 5) Mijozning bekor qilishi =====
  console.log('▶ Parallel taps, late checkout, identity and disconnected storage');
  t = makeCtx({ responses: [{status:201,data:{ok:true,committed:true,order,notify:'server'}}] });
  const pair = await Promise.all([t.ctx.confirmOrder('Naqd'), t.ctx.confirmOrder('Naqd')]);
  ok(pair[0].ok && pair[1].reason === 'busy' && t.calls.fetch.length === 1, 'double tap makes one commit');
  t = makeCtx();
  t.ctx._a1CommitTimeout = 35;
  let releaseCommit;
  t.ctx._workerPost = () => new Promise(resolve => { releaseCommit = resolve; });
  const lost = await t.ctx.confirmOrder('Naqd');
  ok(!lost.ok && t.ctx.cart['1||'] === 2 && !t.ctx._a1Committing, 'no reply keeps cart and releases spinner');
  releaseCommit({resp:{ok:true}, data:{ok:true,committed:true,order,deliver:'777_o1'}});
  await new Promise(resolve=>setTimeout(resolve,10));
  ok(t.calls.fetch.length === 1 && t.calls.fetch[0].url.endsWith('/order-deliver'), 'late commit sends notification without a second commit');
  t = makeCtx();
  t.ctx.localStorage.getItem = () => { throw new Error('storage disabled'); };
  vm.runInContext(slice('function _randAttemptId()', 'window.confirmOrder = async (paymentMethod)', 'attempt memory'), t.ctx);
  const firstAttempt = t.ctx._orderAttemptId('same');
  ok(firstAttempt === t.ctx._orderAttemptId('same'), 'same cart keeps attempt without storage');
  t.ctx._orderAttemptClear();
  ok(firstAttempt !== t.ctx._orderAttemptId('same'), 'next purchase gets its own attempt');
  t = makeCtx({myOrders:[{id:'abc',status:'kutilmoqda'}]});
  await Promise.all([t.ctx.cancelMyOrder('abc'),t.ctx.cancelMyOrder('abc')]);
  ok(t.calls.fetch.length === 1 && t.calls.confirms.length === 1, 'double cancel requests once');

  console.log('▶ 5) cancelMyOrder');
  const mine = { id: 'o5', code: 'A1-5', status: 'kutilmoqda' };
  t = makeCtx({ myOrders: [mine] });
  t.ctx._renderOrderCancel(mine);
  ok(/Buyurtmani bekor qilish/.test(t.elements['od-cancel-box'].innerHTML), 'kutilmoqda — tugma ko\'rinadi');
  t.ctx._renderOrderCancel({ id: 'o6', status: 'qabul' });
  ok(t.elements['od-cancel-box'].innerHTML === '', 'qabul qilingan — tugma YO\'Q');
  t = makeCtx({ myOrders: [{ ...mine }], responses: [{ status: 200, data: { ok: true, deliver: '777_o5_status_1' } }, { status: 200, data: { ok: true } }] });
  await t.ctx.cancelMyOrder('o5');
  await new Promise((res) => setTimeout(res, 0));
  ok(t.calls.fetch[0].body.uid === '777' && t.calls.fetch[0].body.status === 'bekor_qilingan' && t.calls.fetch[0].body.orderId === 'o5', 'o\'z uid si bilan bekor so\'rovi');
  ok(t.calls.fetch[0].body.notifyMode === 'split' && t.calls.fetch[1] && t.calls.fetch[1].url.endsWith('/order-deliver'), 'bekor xabari alohida turtildi');
  ok(t.ctx.myOrders[0].status === 'bekor_qilingan', 'mahalliy holat yangilandi');
  t = makeCtx({ myOrders: [{ ...mine }], confirm: false });
  await t.ctx.cancelMyOrder('o5');
  ok(t.calls.fetch.length === 0, 'voz kechilsa — so\'rov yo\'q');
  t = makeCtx({ myOrders: [{ ...mine }], responses: [{ status: 409, data: { ok: false, error: 'x', currentStatus: 'qabul' } }] });
  await t.ctx.cancelMyOrder('o5');
  ok(t.ctx.myOrders[0].status === 'qabul' && t.elements['od-cancel-box'].innerHTML === '', '409: holat yangilandi, tugma yo\'qoldi');
  t = makeCtx({ myOrders: [{ id: 'o7', status: 'yolda' }] });
  await t.ctx.cancelMyOrder('o7');
  ok(t.calls.fetch.length === 0, 'yo\'ldagi buyurtma — so\'rov ham yuborilmaydi');

  // ===== 6) Qayta buyurtma (server yozgan buyurtma) =====
  console.log('▶ 6) reorderItems');
  const srv = { id: 'o9', status: 'yetkazildi', items: { l_aaa: 2, l_bbb: 1 },
    itemDetails: [{ id: '1', size: 'Universal', qty: 2 }, { id: '2', size: '92.5', qty: 1 }, { id: '1', size: 'Universal', carModel: 'Gazel Next', qty: 1 }] };
  t = makeCtx({ myOrders: [srv], currentOpenOrderId: 'o9' });
  t.ctx.productsDB.push({ id: 2, name: 'Klapan', price: 5, product_type: 'razmerli', sizes: [{ size: '92.5', stock: 3 }] });
  t.ctx.productsDB[0].stock = 5;
  t.ctx.cart = {};
  vm.runInContext('cart = {};', t.ctx);
  t.ctx.reorderItems();
  const cartNow = vm.runInContext('cart', t.ctx);
  ok(cartNow['1||Universal'] === 2 && cartNow['2||92_dot_5'] === 1 && cartNow['1||Gazel Next'] === 1,
    'server buyurtmasi savatga to\'g\'ri qayta qo\'shildi (ilgari "l_<hash>" sabab bo\'sh) — ' + JSON.stringify(cartNow));

  console.log('\n' + passed + ' ta tekshiruv o\'tdi, ' + failed + ' ta xato');
  if (failed) { console.error('❌ Mini App buyurtma qatlami sinovi MUVAFFAQIYATSIZ'); process.exit(1); }
  console.log('✅ Mini App buyurtma qatlami — toza');
})().catch((e) => { console.error(e); process.exit(1); });
