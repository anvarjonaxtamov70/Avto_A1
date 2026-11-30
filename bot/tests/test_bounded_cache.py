"""Deterministic cache tests, no Telegram or Firebase connections."""
import ast
import asyncio
from collections import OrderedDict
from pathlib import Path

tree = ast.parse((Path(__file__).resolve().parents[1] / "bot.py").read_text(encoding="utf-8"))

class Clock:
    now = 0
    def monotonic(self):
        return self.now

clock = Clock()
env = {"OrderedDict": OrderedDict, "time": clock, "ADMIN_IDS": []}
names = {"BoundedTTLCache", "is_user_blocked"}
nodes = [n for n in tree.body if isinstance(n, (ast.ClassDef, ast.AsyncFunctionDef)) and n.name in names]
exec(compile(ast.Module(body=nodes, type_ignores=[]), "<cache>", "exec"), env)
Cache = env["BoundedTTLCache"]

c = Cache(max_size=2, ttl_seconds=10)
c["a"] = 1
clock.now = 2
c["b"] = 2
clock.now = 3
assert c["a"] == 1
c["c"] = 3
assert "b" not in c and "a" in c and "c" in c
clock.now = 14
c["d"] = 4
assert list(c._store) == ["d"]
assert c.get("a") is None
c["x"] = 5
assert c.pop("x") == 5
assert c.pop("x", 9) == 9

# A fresh write into a full cache inspects the prefix, not all entries.
class Counted(OrderedDict):
    examined = 0
    def items(self):
        for item in super().items():
            self.examined += 1
            yield item

c = Cache(max_size=5000, ttl_seconds=900)
c._store = Counted()
for i in range(5000):
    c[i] = i
c._store.examined = 0
c[5000] = 5000
assert len(c._store) == 5000 and 0 not in c
assert c._store.examined <= 2

# Frequent accesses cannot extend the fixed block decision deadline.
calls = []
async def get_block(path):
    calls.append(path)
    return len(calls) == 1

env.update(_BLOCKED_TTL=60, _BLOCKED_CACHE=Cache(5000, 60), firebase_get=get_block)
async def main():
    clock.now = 100
    check = env["is_user_blocked"]
    assert await check("7") is True
    clock.now = 150
    assert await check(7) is True and len(calls) == 1
    clock.now = 161
    assert await check(7) is False and len(calls) == 2
    assert not await check("invalid")
asyncio.run(main())
print("Bounded cache: LRU, expiration, constant prefix inspection and fixed block deadline OK")

# Use the actual isolated-turn helpers with a deterministic session cache.
env["ai_sessions"] = Cache(2, 60)
env["_ai_system_prompt"] = lambda *args, **kwargs: "system"
turn_nodes = [n for n in tree.body if isinstance(n, ast.FunctionDef)
              and n.name in {"_ensure_ai_session", "_commit_ai_turn"}]
exec(compile(ast.Module(body=turn_nodes, type_ignores=[]), "<turn>", "exec"), env)
begin, commit = env["_ensure_ai_session"], env["_commit_ai_turn"]
sessions = env["ai_sessions"]
base, failed_turn = begin(1, "uz", extra="private current data")
failed_turn.append({"role": "user", "content": "failed"})
assert sessions.get(1) == []
for i in range(30):
    baseline, turn = begin(1, "uz", extra="temporary")
    turn.extend([{"role":"user","content":str(i)}, {"role":"assistant","content":"ok"}])
    assert commit(1, baseline, turn)
assert len(sessions.get(1)) == 16
assert all(m["role"] != "system" for m in sessions.get(1))
assert not commit(1, base, failed_turn)
old, first = begin(1, "uz")
same, concurrent = begin(1, "uz")
assert old is same
first.extend([{"role":"user","content":"first"}, {"role":"assistant","content":"ok"}])
assert commit(1, old, first)
assert not commit(1, same, concurrent)
reset_base, reset_turn = begin(1, "uz")
sessions.pop(1)
assert not commit(1, reset_base, reset_turn)
assert sessions.get(1) is None
print("AI turns: failed requests not cached, bounded history, stale and reset fences OK")
