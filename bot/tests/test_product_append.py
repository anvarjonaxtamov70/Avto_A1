import ast
import asyncio
import copy
import logging
import time
import uuid
from pathlib import Path

# Run the real functions without importing aiohttp or contacting Firebase.
tree = ast.parse((Path(__file__).resolve().parents[1] / "bulk_import_fixed.py").read_text(encoding="utf-8"))
nodes = [n for n in tree.body if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)) and n.name in {"_node_items", "_append_products_safe", "_claim_request", "_finish"}]
env = {"asyncio": asyncio, "log": logging.getLogger("test"), "time": time, "uuid": uuid}
exec(compile(ast.Module(body=nodes, type_ignores=[]), "<product-append>", "exec"), env)
append = env["_append_products_safe"]

class Response:
    def __init__(self, status, value=None, etag=None):
        self.status, self.value = status, value
        self.headers = {"ETag": etag} if etag else {}
    async def __aenter__(self):
        return self
    async def __aexit__(self, *args):
        return False
    async def json(self):
        return copy.deepcopy(self.value)

class Session:
    def __init__(self, rows, race=False, no_etag=False):
        self.rows, self.race, self.no_etag = rows, race, no_etag
        self.version, self.puts = 0, 0
    def get(self, url, **kwargs):
        assert url == "products"
        return Response(200, self.rows, None if self.no_etag else str(self.version))
    def put(self, url, json, headers, **kwargs):
        assert url == "products"
        self.puts += 1
        if self.race:
            self.race = False
            self.rows["7"] = {"id": 8, "stock": 9}
            self.rows["3"]["stock"] -= 1
            self.version += 1
        if headers["if-match"] != str(self.version):
            return Response(412)
        self.rows = copy.deepcopy(json)
        self.version += 1
        return Response(200)

class RequestSession:
    def __init__(self):
        self.value = {"needs_processing": True, "status": "pending", "request_id": "r1"}
        self.version = 0
        self.puts = 0
    def get(self, url, **kwargs):
        assert url == "ai_bulk_requests/1"
        return Response(200, self.value, str(self.version))
    def put(self, url, json, headers, **kwargs):
        assert url == "ai_bulk_requests/1"
        self.puts += 1
        if headers["if-match"] != str(self.version):
            return Response(412)
        self.value = copy.deepcopy(json)
        self.version += 1
        return Response(200)

async def main():
    req = RequestSession()
    observed = copy.deepcopy(req.value)
    claim = await env["_claim_request"](req, str, "1", observed)
    assert claim and req.value["status"] == "processing"
    assert await env["_claim_request"](req, str, "1", observed) is None
    assert not await env["_finish"](req, str, "1", "wrong", "done", "", 3)
    assert await env["_finish"](req, str, "1", claim["claim_id"], "done", "", 3)
    assert req.value["added"] == 3 and req.value["status"] == "done"
    req.value = dict(observed, request_id="r2")
    req.version += 1
    assert not await env["_finish"](req, str, "1", claim["claim_id"], "done", "", 3)
    assert req.value["request_id"] == "r2" and req.value["status"] == "pending"

    s = Session({"3": {"id": 2, "stock": 5}}, race=True)
    products = [{"id": 3, "name": "A"}, {"id": 4, "name": "B"}]
    assert await append(s, lambda x:x, products, 4)
    assert s.puts == 2 and s.rows["3"]["stock"] == 4 and s.rows["7"]["id"] == 8
    assert [p["id"] for p in products] == [9, 10]
    assert s.rows["8"]["id"] == 9 and s.rows["9"]["id"] == 10
    s = Session({"3": {"id": 2}}, no_etag=True)
    assert not await append(s, lambda x:x, products, 4) and s.puts == 0
    s = Session({"3": {"id": 2}, "5": {"id": 2}})
    assert not await append(s, lambda x:x, products, 6) and s.puts == 0
    # Preparation is independent from catalog IDs; only the CAS append reads.
    s = Session({"12": {"id": 99, "stock": 2}})
    temporary = [{"id": 1, "name": "Prepared"}, {"id": 2, "name": "Prepared 2"}]
    assert await append(s, str, temporary, 0)
    assert [p["id"] for p in temporary] == [100, 101]
    assert s.puts == 1 and s.rows["12"]["stock"] == 2
    bulk_node = next(n for n in tree.body if isinstance(n, ast.AsyncFunctionDef) and n.name == "_process_single")
    assert not any(isinstance(n, ast.Name) and n.id in {"_read_products_raw", "_product_offsets"} for n in ast.walk(bulk_node))
    lock_nodes = [n for n in ast.walk(bulk_node) if isinstance(n, ast.AsyncWith)]
    assert len(lock_nodes) == 1
    assert not any(isinstance(n, ast.Name) and n.id == "fetch_image" for n in ast.walk(lock_nodes[0]))
    bot_tree = ast.parse((Path(__file__).resolve().parents[1] / "bot.py").read_text(encoding="utf-8"))
    excel_node = next(n for n in bot_tree.body if isinstance(n, ast.AsyncFunctionDef) and n.name == "_run_import")
    assert not any(isinstance(n, ast.Name) and n.id == "product_offsets" for n in ast.walk(excel_node))
    assert all(not any(isinstance(n, ast.Name) and n.id == "parse_excel_file" for n in ast.walk(lock)) for lock in ast.walk(excel_node) if isinstance(lock, ast.AsyncWith))
    print("Atomic import: entire batch, ID race, missing ETag, duplicate IDs and lock scope OK")

asyncio.run(main())
