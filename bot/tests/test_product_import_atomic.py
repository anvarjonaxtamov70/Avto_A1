import asyncio
import copy
import unittest
from product_import_atomic import append_products_atomic, build_catalog_append


def product(name="new"):
    return dict(name=name, price=1000, stock=1, is_draft=True, id=1)


class Response:
    def __init__(self, status, value=None, etag=None):
        self.status, self.value = status, value
        self.headers = {} if etag is None else {"ETag": etag}
    async def __aenter__(self):
        return self
    async def __aexit__(self, *args):
        pass
    async def json(self):
        return copy.deepcopy(self.value)


class Session:
    def __init__(self, missing=False, conflict=False, fail=False):
        self.rows = {"3": dict(id="7", stock=4)}
        self.version, self.puts = 0, 0
        self.missing, self.conflict, self.fail = missing, conflict, fail
    def get(self, url, **kw):
        assert url == "products" and kw["headers"]["X-Firebase-ETag"] == "true"
        return Response(200, self.rows, None if self.missing else str(self.version))
    def put(self, url, **kw):
        self.puts += 1
        assert kw["headers"]["if-match"] == str(self.version)
        if self.conflict:
            self.rows["9"] = dict(id=8, stock=2)
            self.rows["3"]["stock"] = 3
            self.version += 1
            self.conflict = False
            return Response(412)
        if self.fail:
            return Response(500)
        self.rows = copy.deepcopy(kw["json"])
        return Response(200)


class Tests(unittest.IsolatedAsyncioTestCase):
    async def test_conflict_reallocates_whole_batch(self):
        s = Session(conflict=True)
        self.assertTrue(await append_products_atomic(s, str, [product(), product("B")]))
        self.assertEqual(s.puts, 2)
        self.assertEqual(s.rows["3"]["stock"], 3)
        self.assertEqual(s.rows["9"]["id"], 8)
        self.assertEqual([s.rows[k]["id"] for k in ("10", "11")], [9, 10])
    async def test_missing_etag(self):
        s = Session(missing=True)
        self.assertFalse(await append_products_atomic(s, str, [product()]))
        self.assertEqual(s.puts, 0)
    async def test_failure_and_invalid_batch(self):
        s = Session(fail=True)
        self.assertFalse(await append_products_atomic(s, str, [product(), product()]))
        self.assertEqual(len(s.rows), 1)
        s = Session()
        self.assertFalse(await append_products_atomic(s, str, [product(), dict(product(), stock=-1)]))
        self.assertEqual(s.puts, 0)
    def test_sparse_and_empty(self):
        self.assertEqual(build_catalog_append(None, [product()])["0"]["id"], 1)
        rows = build_catalog_append([None, {"id": 8}], [product()])
        self.assertEqual(rows["2"]["id"], 9)
        self.assertEqual(rows["1"], {"id": 8})
        with self.assertRaises(ValueError):
            build_catalog_append("invalid", [product()])


if __name__ == "__main__":
    unittest.main()
