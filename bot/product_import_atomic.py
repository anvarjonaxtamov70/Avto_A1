"""Shared conditional RTDB batch creation for Excel and AI imports."""
import asyncio
import logging
import re

log = logging.getLogger(__name__)
MAX_ID = 2**53 - 1
MAX_KEY = 2147483646


def _positive_id(value):
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        n = value
    elif isinstance(value, float) and value.is_integer():
        n = int(value)
    elif isinstance(value, str) and re.fullmatch(r"[0-9]{1,16}", value):
        n = int(value)
    else:
        return None
    return n if 0 < n <= MAX_ID else None


def build_catalog_append(raw, products):
    if raw is None:
        rows = {}
    elif isinstance(raw, list):
        rows = {str(i): p for i, p in enumerate(raw) if p is not None}
    elif isinstance(raw, dict):
        rows = dict(raw)
    else:
        raise ValueError("Invalid catalog")
    max_id, max_key = 0, -1
    for key, row in rows.items():
        if re.fullmatch(r"[0-9]{1,16}", str(key)):
            max_key = max(max_key, int(key))
        if isinstance(row, dict):
            pid = _positive_id(row.get("id"))
            if pid is not None:
                max_id = max(max_id, pid)
    if max_id + len(products) > MAX_ID or max_key + len(products) > MAX_KEY:
        raise ValueError("Catalog ID capacity exceeded")
    for offset, p in enumerate(products, 1):
        if not isinstance(p, dict):
            raise ValueError("Invalid product")
        price, stock = p.get("price"), p.get("stock")
        if (type(price) is not int or not 0 < price <= 500000000
                or type(stock) is not int or not 0 <= stock <= 1000000
                or not isinstance(p.get("name"), str) or not p["name"].strip()
                or p.get("is_draft") is not True):
            raise ValueError("Invalid draft product")
        rows[str(max_key + offset)] = dict(p, id=max_id + offset)
    return rows


async def append_products_atomic(session, fb_url, products, max_attempts=8):
    """All-or-nothing batch, reallocate keys and IDs after every ETag conflict.

    A transport failure after PUT is ambiguous; do not automatically retry it.
    No unconditional write is permitted, even for an empty catalog.
    """
    if not products:
        return True
    for attempt in range(max_attempts):
        try:
            async with session.get(fb_url("products"), headers={"X-Firebase-ETag": "true"}, timeout=30) as response:
                etag = response.headers.get("ETag")
                if response.status != 200 or not etag or etag.strip() == "*":
                    return False
                raw = await response.json()
            rows = build_catalog_append(raw, products)
            async with session.put(fb_url("products"), json=rows, headers={"if-match": etag}, timeout=60) as response:
                if response.status == 200:
                    return True
                if response.status != 412:
                    return False
        except Exception as exc:
            log.warning("Catalog batch failed (%s); verify database before retry", type(exc).__name__)
            return False
        if attempt + 1 < max_attempts:
            await asyncio.sleep(min(0.05 * (2**attempt), 1))
    return False
