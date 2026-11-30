# =====================================================================
#  AVTO A1 — AI ommaviy import moduli
#  bot.py shu moduldagi process_ai_bulk_requests_v2() ni chaqiradi.
#
#  Vazifa:
#    1) Firebase 'ai_bulk_requests' tugunini poylab turadi.
#    2) Admin Mini App'da yozgan erkin matnli ro'yxatni
#       (mas: "Damas kalotka - 15$") Groq AI yordamida
#       [{name, price_usd}] ko'rinishida tuzilmalashtiradi.
#       AI ishlamasa — oddiy regex tahlilchi ishlaydi (fallback).
#    3) usd_rate va markup_pct asosida so'mdagi yakuniy narxni hisoblaydi.
#    4) Mahsulotlarni 'products' ga QORALAMA (is_draft=True) qo'shadi.
#    5) So'rov holatini yangilaydi: needs_processing=False, status="done",
#       added=<son>, processed_at=<vaqt>. Xato bo'lsa status="error".
#
#  Muhim:
#    - fb_url(path) — bot.py'dan uzatiladigan, token bilan to'liq RTDB URL
#      quradigan funksiya (admin yozuvi 401 bermasligi uchun).
#    - products_lock — bot.py'dagi asyncio.Lock. Excel import bilan AYNI
#      vaqtda ishlaganda ID poyga holatini (race condition) oldini oladi.
# =====================================================================

import asyncio
import json
import logging
import math
import os
import re
import time
import uuid

import aiohttp

log = logging.getLogger(__name__)


def _node_items(node):
    """Firebase tugunini (dict YOKI list) (kalit, qiymat) juftliklariga aylantiradi.
    RTDB ketma-ket raqamli kalitlarni list qilib qaytaradi; .items() to'g'ridan-to'g'ri
    chaqirilsa AttributeError beradi. Bu yordamchi har ikki holatni qo'llab-quvvatlaydi."""
    if not node:
        return []
    if isinstance(node, dict):
        return list(node.items())
    if isinstance(node, list):
        return [(str(i), v) for i, v in enumerate(node)]
    return []

# DIQQAT: `llama-3.3-70b-versatile` Groq bepul/developer tarifida
# 2026-08-16 da O'CHIRILDI. O'rniga `openai/gpt-oss-120b`.
GROQ_TEXT_MODEL = os.getenv("GROQ_TEXT_MODEL", "openai/gpt-oss-120b")

# Bir so'rovda nechta qatorni qabul qilamiz (suiiste'mol/qotishni oldini olish)
MAX_LINES = 200
# Bir tsiklda nechta so'rovni qayta ishlaymiz
POLL_INTERVAL = 3


def _round_price(price_usd: float, usd_rate: float, markup_pct: float) -> int:
    """USD narxni so'mga aylantirib, ustama qo'shib, 1000 ga yumaloqlaydi."""
    raw = price_usd * usd_rate * (1.0 + markup_pct / 100.0)
    return int(math.ceil(raw / 1000.0) * 1000)


def _regex_parse_lines(raw_text: str):
    """AI ishlamaganda zaxira tahlilchi.

    Har bir qatordan nom va USD narxni ajratadi. Qo'llab-quvvatlanadigan
    ko'rinishlar: 'Nomi - 15$', 'Nomi 15', 'Nomi — 15 usd', 'Nomi: 15$'.
    """
    items = []
    for line in raw_text.splitlines():
        line = line.strip()
        if not line:
            continue
        # Oxiridagi sonni (narx) topamiz
        m = re.search(r"([0-9]+(?:[.,][0-9]+)?)\s*(?:\$|usd|у\.?е\.?|dollar)?\s*$", line, re.IGNORECASE)
        if not m:
            continue
        try:
            price = float(m.group(1).replace(",", "."))
        except ValueError:
            continue
        if not math.isfinite(price) or price <= 0:
            continue
        # Narxdan oldingi qism — nom (ajratuvchilarni tozalaymiz)
        name = line[: m.start()].strip(" -—:•\t")
        if not name:
            continue
        items.append({"name": name[:120], "price_usd": price})
    return items


async def _ai_parse_lines(groq_client, raw_text: str):
    """Groq AI bilan erkin matnni tuzilmaga aylantiradi. None qaytarsa fallback."""
    if groq_client is None:
        return None
    prompt = (
        "Quyidagi avto-zapchast ro'yxatini JSON ga aylantir. "
        "Har bir element uchun mahsulot nomi (name) va USD dagi narxi (price_usd, son) ni ajrat. "
        "Narxi yo'q yoki tushunarsiz qatorlarni tashlab ket. "
        "Faqat shu ko'rinishda JSON qaytar: "
        '{"items":[{"name":"...","price_usd":12.5}]}\n\n'
        f"RO'YXAT:\n{raw_text}"
    )
    try:
        resp = await groq_client.chat.completions.create(
            messages=[
                {"role": "system", "content": "Sen aniq ishlaydigan JSON ajratuvchisan. Faqat to'g'ri JSON qaytarasan."},
                {"role": "user", "content": prompt},
            ],
            model=GROQ_TEXT_MODEL,
            temperature=0.1,
            response_format={"type": "json_object"},
        )
        content = (resp.choices[0].message.content or "").strip()
        data = json.loads(content)
        items = data.get("items") if isinstance(data, dict) else None
        if not isinstance(items, list):
            return None
        clean = []
        for it in items[:MAX_LINES]:
            if not isinstance(it, dict):
                continue
            name = str(it.get("name", "")).strip()
            try:
                price = float(it.get("price_usd"))
            except (TypeError, ValueError):
                continue
            if name and math.isfinite(price) and price > 0:
                clean.append({"name": name[:120], "price_usd": price})
        return clean or None
    except Exception as e:
        log.warning(f"AI bulk parse xatosi (fallback ishlatiladi): {e}")
        return None


async def _read_products_raw(session, fb_url):
    """`products` tugunini RAW (dict/list/None) ko'rinishida o'qiydi."""
    async with session.get(fb_url("products")) as r:
        if r.status != 200:
            raise RuntimeError(f"products o'qib bo'lmadi (status={r.status})")
        return await r.json()


def _product_offsets(raw):
    """RAW products dan (keyingi_id, keyingi_indeks) ni hisoblaydi.
    Butun massivni qayta yozmaslik (append-only) uchun keyingi_indeks kerak."""
    if isinstance(raw, list):
        items = [p for p in raw if isinstance(p, dict)]
        next_index = len(raw)
    elif isinstance(raw, dict):
        items = [v for v in raw.values() if isinstance(v, dict)]
        nums = [int(k) for k in raw.keys() if str(k).isdigit()]
        next_index = (max(nums) + 1) if nums else len(raw)
    else:
        items, next_index = [], 0
    next_id = max([p.get("id", 0) for p in items], default=0) + 1
    return next_id, next_index


async def _append_products_safe(session, fb_url, new_products, start_index, max_probe=64):
    """Allocate IDs and slots from one ETag-protected catalog snapshot.

    Both Excel and AI imports use this path. A 412 retries the entire batch
    against the latest data; an ambiguous network failure is not retried.
    """
    if not new_products:
        return True
    if not all(isinstance(p, dict) for p in new_products):
        return False
    for attempt in range(min(max_probe, 8)):
        try:
            async with session.get(fb_url("products"),
                                   headers={"X-Firebase-ETag": "true"}, timeout=30) as gr:
                if gr.status != 200 or not gr.headers.get("ETag") or gr.headers["ETag"].strip() == "*":
                    return False
                etag = gr.headers["ETag"]
                raw = await gr.json()
            if raw is not None and not isinstance(raw, (list, dict)):
                return False
            rows = {str(k): v for k, v in _node_items(raw) if v is not None}
            max_id = 0
            seen = set()
            for p in rows.values():
                if not isinstance(p, dict) or isinstance(p.get("id"), bool):
                    return False
                pid = int(p["id"])
                if str(pid) != str(p["id"]) and p["id"] != pid:
                    return False
                if pid in seen or pid < 0 or pid > 9007199254740991:
                    return False
                seen.add(pid)
                max_id = max(max_id, pid)
            max_key = max((int(k) for k in rows if k.isascii() and k.isdigit()), default=-1)
            if max_id + len(new_products) > 9007199254740991 or max_key + len(new_products) > 2147483646:
                return False
            assigned = []
            for offset, product in enumerate(new_products, 1):
                pid = max_id + offset
                rows[str(max_key + offset)] = {**product, "id": pid}
                assigned.append(pid)
            async with session.put(fb_url("products"), json=rows,
                                   headers={"if-match": etag}, timeout=30) as pr:
                if pr.status == 200:
                    for product, pid in zip(new_products, assigned):
                        product["id"] = pid
                    return True
                if pr.status != 412:
                    log.error("Catalog append rejected (status=%s)", pr.status)
                    return False
        except Exception as exc:
            log.error("Catalog append failed: %s", type(exc).__name__)
            return False
        await asyncio.sleep(min(0.05 * (attempt + 1), 0.4))
    return False


async def process_ai_bulk_requests_v2(bot, fb_url, groq_client, fetch_image=None,
                                      products_lock=None, admin_ids=None):
    """ai_bulk_requests tugunini doimiy poylab, AI yordamida qoralama mahsulot qo'shadi.

    Parametrlar:
      bot            — aiogram Bot (adminga xabar yuborish uchun, ixtiyoriy).
      fb_url         — token bilan RTDB URL quradigan funksiya: fb_url("products").
      groq_client    — AsyncGroq mijoz (None bo'lsa regex fallback).
      fetch_image    — nom bo'yicha rasm qaytaradigan async funksiya (ixtiyoriy).
      products_lock  — asyncio.Lock (Excel import bilan ID poyga holatini oldini olish).
      admin_ids      — ruxsat etilgan admin ID'lari. FAQAT shu ID'lardan kelgan
                       so'rovlar qayta ishlanadi.

    ⚠️ XAVFSIZLIK (tuzatilgan jiddiy teshik): ilgari bu tsikl `needs_processing:true`
       bo'lgan HAR QANDAY uid tugunini qayta ishlardi. Firebase qoidalari esa har
       foydalanuvchiga O'Z tuguniga yozishga ruxsat beradi. Ya'ni oddiy mijoz
       `ai_bulk_requests/{o'z_id}` ga yozib, bot orqali (bot admin tokeni bilan
       yozadi!) do'kon katalogiga tovar qo'shib yuborishi mumkin edi.
       Endi admin bo'lmagan so'rovlar rad etiladi va bayrog'i o'chiriladi.
    """
    allowed = set()
    for a in (admin_ids or []):
        try:
            allowed.add(str(int(a)))
        except (TypeError, ValueError):
            continue
    if not allowed:
        log.warning("AI bulk: admin_ids berilmadi — so'rovlar qayta ishlanmaydi (xavfsizlik)")
    # fb_url string bo'lib kelib qolsa (eski chaqiruv), uni funksiyaga aylantiramiz.
    if isinstance(fb_url, str):
        base = fb_url.rstrip("/")
        fb_url = lambda path, _b=base: f"{_b}/{path}.json"

    lock = products_lock or asyncio.Lock()

    async with aiohttp.ClientSession() as session:
        while True:
            try:
                async with session.get(fb_url("ai_bulk_requests")) as resp:
                    if resp.status != 200:
                        await asyncio.sleep(POLL_INTERVAL)
                        continue
                    requests = await resp.json()

                if requests:
                    for uid, data in _node_items(requests):
                        if not isinstance(data, dict) or data.get("needs_processing") is not True:
                            continue
                        # 🔐 FAQAT ADMIN. Admin bo'lmasa — bayrog'ini o'chirib, rad etamiz
                        # (aks holda tsikl har 3 soniyada shu tugunni qayta ko'rardi).
                        if str(uid) not in allowed:
                            log.warning(f"AI bulk: RUXSAT YO'Q — so'rov rad etildi (uid={uid})")
                            continue
                        await _process_single(session, fb_url, groq_client, fetch_image, lock, bot, uid, data)
            except aiohttp.ClientError as e:
                log.error(f"AI bulk: tarmoq xatosi: {e}")
            except Exception as e:
                log.error(f"AI bulk: kutilmagan xato: {e}", exc_info=True)

            await asyncio.sleep(POLL_INTERVAL)


async def _claim_request(session, fb_url, uid, observed):
    """Claim exactly the polled version; only one bot instance can win."""
    path = fb_url(f"ai_bulk_requests/{uid}")
    try:
        async with session.get(path, headers={"X-Firebase-ETag": "true"}, timeout=15) as resp:
            etag = resp.headers.get("ETag")
            if resp.status != 200 or not etag or etag.strip() == "*":
                return None
            current = await resp.json()
        if (not isinstance(current, dict) or current != observed
                or current.get("needs_processing") is not True
                or current.get("status") not in (None, "pending")):
            return None
        claimed = dict(current, needs_processing=False, status="processing",
                       claim_id=uuid.uuid4().hex, claimed_at=int(time.time()*1000))
        async with session.put(path, json=claimed, headers={"if-match": etag}, timeout=15) as resp:
            return claimed if resp.status == 200 else None
    except Exception as exc:
        log.warning("AI bulk claim failed: %s", type(exc).__name__)
        return None


async def _process_single(session, fb_url, groq_client, fetch_image, lock, bot, uid, data):
    """Bitta ai_bulk_requests/{uid} so'rovini qayta ishlaydi."""
    data = await _claim_request(session, fb_url, uid, data)
    if data is None:
        return
    claim_id = data["claim_id"]

    raw_text = str(data.get("raw_text", "")).strip()
    try:
        usd_rate = float(data.get("usd_rate", 12600))
    except (TypeError, ValueError):
        usd_rate = 12600.0
    try:
        markup_pct = float(data.get("markup_pct", 25))
    except (TypeError, ValueError):
        markup_pct = 25.0

    # 🛡 QIYMATLARNI CHEKLASH.
    # ⚠️ ILGARI hech qanday chegara yo'q edi: markup_pct = -100 bo'lsa narx 0,
    #    -200 bo'lsa MANFIY narx chiqardi; usd_rate = 0 bo'lsa hamma tovar 0 so'm
    #    bo'lib katalogga tushardi.
    if not (100.0 <= usd_rate <= 1000000.0):
        usd_rate = 12600.0
    if not (-90.0 <= markup_pct <= 1000.0):
        markup_pct = 25.0

    if not raw_text:
        await _finish(session, fb_url, uid, claim_id, status="error", error="Matn bo'sh", added=0)
        return

    # Juda uzun ro'yxatni cheklaymiz
    lines = [ln for ln in raw_text.splitlines() if ln.strip()]
    if len(lines) > MAX_LINES or len(raw_text) > 200000 or any(len(ln) > 1000 for ln in lines):
        await _finish(session, fb_url, uid, claim_id, status="error", error="Ro'yxat juda uzun", added=0)
        return
    raw_text = "\n".join(lines)

    # 1) AI bilan tahlil, bo'lmasa regex fallback
    parsed = await _ai_parse_lines(groq_client, raw_text)
    if not parsed:
        parsed = _regex_parse_lines(raw_text)

    if not parsed:
        await _finish(session, fb_url, uid, claim_id, status="error",
                      error="Hech qanday mahsulot ajratib bo'lmadi", added=0)
        return

    partiya_nomi = f"AI_{time.strftime('%d_%m_%Y_%H_%M')}"

    # 2) products'ni o'qib-yozishni LOCK ostida bajaramiz (ID poyga holatini oldini olish)
    async with lock:
        try:
            raw = await _read_products_raw(session, fb_url)
        except Exception as e:
            log.error(f"AI bulk: products o'qishda xato ({uid}): {e}")
            await _finish(session, fb_url, uid, claim_id, status="error", error=str(e), added=0)
            return

        next_id, next_index = _product_offsets(raw)

        new_products = []
        for it in parsed[:MAX_LINES]:
            raw_price = it["price_usd"] * usd_rate * (1 + markup_pct / 100)
            if not math.isfinite(raw_price) or not 0 < raw_price <= 500000000:
                continue
            img = ""
            if fetch_image is not None:
                try:
                    img = await fetch_image(it["name"]) or ""
                except Exception:
                    img = ""
            new_products.append({
                "id": next_id,
                "name": it["name"],
                "price": _round_price(it["price_usd"], usd_rate, markup_pct),
                "unit": "dona",
                "desc": "",
                "category": "umumiy",
                "categories": ["umumiy"],
                "brand": "Umumiy",
                "model": "Umumiy",
                "img": img,
                "images": [img] if img else [],
                "product_type": "oddiy",
                "stock": 10,
                "is_draft": True,
                "batch_id": partiya_nomi,
                "has_conflict": False,
            })
            next_id += 1

        # Har bir mahsulotni bo'sh slotga ETag (if-match) bilan ATOMIK qo'shamiz.
        # Shunda admin Mini App'da boshqa mahsulotlarga kiritgan o'zgarishlar
        # (tahrir/o'chirish/qo'shish) ustidan HECH QACHON yozib yuborilmaydi.
        if not new_products:
            await _finish(session, fb_url, uid, claim_id, status="error",
                          error="Yaroqli narx topilmadi", added=0)
            return
        ok = await _append_products_safe(session, fb_url, new_products, next_index)
        if not ok:
            await _finish(session, fb_url, uid, claim_id, status="review_required",
                          error="Yozuv natijasi noaniq. Qoralamalarni tekshiring; qayta yubormang.", added=0)
            return

    added = len(new_products)
    finished = await _finish(session, fb_url, uid, claim_id, status="done", error="", added=added)
    if not finished:
        log.warning("AI bulk: committed batch but final status not confirmed")
        return
    log.info(f"AI bulk: {added} ta qoralama qo'shildi (uid={uid}, partiya={partiya_nomi})")

    # Adminni xabardor qilamiz (ixtiyoriy)
    if bot is not None and added:
        try:
            await bot.send_message(
                chat_id=int(uid),
                text=(f"AI ommaviy import tugadi: <b>{added} ta</b> tovar "
                      "qoralama sifatida qo'shildi.\n'Qoralamalar' bo'limidan tasdiqlang."),
                parse_mode="HTML",
            )
        except Exception as e:
            log.warning(f"AI bulk: adminga xabar yuborilmadi ({uid}): {e}")


async def _finish(session, fb_url, uid, claim_id, status, error, added):
    """Never finish a newer request or overwrite another worker's claim."""
    path = fb_url(f"ai_bulk_requests/{uid}")
    try:
        async with session.get(path, headers={"X-Firebase-ETag": "true"}, timeout=15) as resp:
            etag = resp.headers.get("ETag")
            if resp.status != 200 or not etag or etag.strip() == "*":
                return False
            current = await resp.json()
        if (not isinstance(current, dict) or current.get("claim_id") != claim_id
                or current.get("status") != "processing"):
            return False
        finished = dict(current, needs_processing=False, status=status,
                        error=error, added=added, processed_at=int(time.time()*1000))
        async with session.put(path, json=finished, headers={"if-match": etag}, timeout=15) as resp:
            return resp.status == 200
    except Exception as exc:
        log.warning("AI bulk finalization failed: %s", type(exc).__name__)
        return False
