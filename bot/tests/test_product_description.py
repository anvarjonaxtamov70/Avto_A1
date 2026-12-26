"""Exercise production copywriter with a simulated Groq endpoint, no credentials."""
import asyncio
import json
import logging
import os
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

src = (Path(__file__).resolve().parents[1] / "bot.py").read_text()
exec(src[src.index("def _model_is_gone("):src.index("async def _describe_product(")].split("# ===")[0])
exec(src[src.index("async def _describe_product("):src.index("async def _run_description_task(")])
config = src[src.index("GROQ_TEXT_MODEL = os.getenv"):src.index("# Firebase service-account JSON")]
task = {"product_name": "Подушка двигателя", "image_url": "https://i.ibb.co/test/a.jpg"}
vision = "qwen/qwen3.8-27b"
old = "qwen/qwen3.6-27b"


async def create(model, messages, **kwargs):
    calls.append(model)
    if mode == "unavailable":
        raise ValueError("simulated provider error")
    if model == old:
        raise ValueError("model_decommissioned")
    if model == vision:
        assert isinstance(messages[1]["content"], list)
    else:
        assert isinstance(messages[1]["content"], str)
    reply = "Подушка двигателя motorni ushlab turadi va tebranishni kamaytiradi."
    if mode == "unclear" or (mode == "short" and model == vision):
        reply = "NEED_DETAILS"
    return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=reply))])


for mode in ("standard", "legacy", "short", "unclear", "missing"):
    calls = []
    with patch.dict(os.environ, {"GROQ_VISION_MODEL": old} if mode == "legacy" else {}, clear=True):
        exec(config)
    groq_client = None if mode == "missing" else SimpleNamespace(
        chat=SimpleNamespace(completions=SimpleNamespace(create=create)))
    result = asyncio.run(_describe_product(task))
    if mode == "missing":
        assert not calls and result["error"] == "not_configured"
    elif mode == "unclear":
        assert result["error"] == "need_details"
    elif mode == "short":
        assert calls == [vision, GROQ_TEXT_MODEL] and result["source"] == "text"
    else:
        assert result["source"] == "vision"
        assert calls == ([old, vision] if mode == "legacy" else [vision])
print("5 product description scenarios passed")

for mode in ('image_only', 'unavailable', 'unclear'):
    calls = []
    groq_client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))
    result = asyncio.run(_describe_product({**task, 'product_name': ''}))
    assert calls == [vision]
    if mode == 'image_only':
        assert result['source'] == 'vision'
    else:
        assert result['error'] == ('image_unavailable' if mode == 'unavailable' else 'need_details')
print('3 image-only scenarios passed')
