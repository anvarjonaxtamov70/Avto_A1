"""No database, API keys, or network needed."""
import asyncio
import base64
import json
import logging
import os
from pathlib import Path
import re
from types import SimpleNamespace
import time
from unittest.mock import patch

source = Path(__file__).resolve().parents[1].joinpath("bot.py").read_text()
exec(source[source.index("_cover_starts = []"):source.index("async def process_ai_admin_tasks")])
original = "https://i.ibb.co/demo/original.jpg"
edited = "https://i.ibb.co/demo/result.jpg"
calls = []


class Response:
    def __init__(self, data, code=200):
        self.data, self.status, self.headers = data, code, {"ETag": "abc"}

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        pass

    def raise_for_status(self):
        assert self.status == 200

    async def json(self):
        return self.data


class Session(Response):
    def __init__(self, **kwargs):
        super().__init__(None)

    def post(self, url, **kwargs):
        calls.append(url)
        assert kwargs["allow_redirects"] is False
        if "api.openai.com" in url:
            payload = kwargs["json"]
            assert payload["images"] == [{"image_url": original}]
            assert payload["store"] is False and "Втулка" in payload["prompt"]
            return Response({"data": [{"b64_json": base64.b64encode(b"\xff\xd8\xffsample").decode()}]})
        assert "api.imgbb.com" in url
        return Response({"data": {"url": edited}})

    def get(self, *args, **kwargs):
        return Response(dict(task))

    def put(self, *args, **kwargs):
        assert kwargs["headers"]["if-match"] == "abc"
        return Response({}, 412)


task = dict(product_name="Втулка", image_url=original, created_at=int(time.time()*1000),
            needs_processing=True, action="product_cover")
aiohttp = SimpleNamespace(ClientSession=Session, ClientTimeout=lambda **kw: None,
                          FormData=lambda: SimpleNamespace(add_field=lambda *args, **kw: None))
fb_url = lambda path: path


async def test():
    with patch.dict(os.environ, {}, clear=True):
        assert await _make_cover(task) == {"error": "not_configured"}
        os.environ.update(A1_IMAGE_API_KEY="fixture", A1_IMGBB_KEY="fixture")
        for overrides in ({"image_url": "https://i.ibb.co.invalid/x/y.jpg"}, {"created_at": 0},
                          {"product_name": ""}, {"image_url": "file:///tmp/demo"}):
            assert await _make_cover({**task, **overrides}) == {"error": "invalid"}
        await _run_description_task(Session(), "demo", "product_cover")
        assert not calls
        assert await _make_cover(task) == {"cover_url": edited}
        _cover_starts.extend([time.monotonic()]*9)
        assert await _make_cover(task) == {"error": "limit"}
        assert len(calls) == 2


asyncio.run(test())
print("Product cover tests passed")
