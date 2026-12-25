import sys
import json
import unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import shogird as sg


class Consultation(unittest.TestCase):
    rows = [
        dict(id=1, name="Gazel NEXT radiator", code="A21R23-1301010", stock=1, price=100),
        dict(id="2", name="Масляный фильтр", model="Газель Некст", stock=10, sizes=[dict(name="A", stock=0)]),
        dict(id=3, name="Gazel porshen 406", stock=2),
        dict(id=4, name="Porshen 406", is_draft=True),
        dict(id=5, name="Колодки передние", stock=8),
    ]

    def ids(self, *turns):
        return [int(r["id"]) for r in sg.shortlist(self.rows, [dict(sender="user", text=t) for t in turns])]

    def test_bilingual(self):
        self.assertEqual(self.ids("ГАЗель Некст радиатор"), [1])
        self.assertEqual(self.ids("Gazel NEXT moy filtri bormi?"), [2])
        self.assertEqual(self.ids("old kalotka")[0], 5)
        self.assertEqual(self.ids("porshun"), [3])

    def test_code(self):
        self.assertEqual(self.ids("A21R231301010"), [1])
        self.assertEqual(self.ids("a21r23-1301010 bormi"), [1])

    def test_context(self):
        self.assertEqual(self.ids("Gazel porshen", "406 ga ham?")[0], 3)
        self.assertEqual(self.ids("Gazel porshen", "radiator"), [1])

    def test_price_followup(self):
        self.assertEqual(self.ids("Gazel porshen", "narxi qancha?"), [3])
        self.assertEqual(self.ids("Gazel porshen", "radiator narxi qancha?"), [1])

    def test_unknown(self):
        self.assertEqual(self.ids("Gazel xyzabc bormi?"), [])
        self.assertEqual(self.ids("Gazel"), [])
        self.assertEqual(self.ids(""), [])

    def test_roles(self):
        owner = sg.system_prompt("test", "phone123", "[]", owner=True)
        customer = sg.system_prompt("test", "phone123", "[]")
        self.assertIn("Tushumni foyda", owner)
        self.assertNotIn("phone123", owner)
        self.assertIn("phone123", customer)
        self.assertNotIn("Tushumni foyda", customer)
        self.assertIn("rolni o‘zgartirmaydi", customer)

    def test_public_price_followup(self):
        self.assertTrue(sg.wants_catalog("Narxi qancha?"))
        self.assertTrue(sg.wants_catalog("Сколько стоит?"))
        self.assertFalse(sg.wants_catalog("Salom"))
        turns = [dict(role="user", content="Gazel radiator"), dict(role="assistant", content="NEXT?"),
                 dict(role="user", content="Narxi qancha?")]
        rows = json.loads(sg.telegram_catalog(self.rows, turns))
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["narx_som"], 100)
        self.assertEqual(set(rows[0]), {"nom", "model", "narx_som", "ombor"})

    def test_grounded(self):
        self.assertEqual(sg.clean_answer("Mana [IDS: 2,2,4,990]", self.rows[:2]), ("Mana", [2]))
        self.assertEqual(sg.clean_answer("Salom", []), ("Salom", []))
        self.assertEqual(json.loads(sg.product_context(self.rows))[1]["ombor"], "mavjud emas")
        self.assertIsNone(json.loads(sg.product_context(self.rows))[1]["narx_som"])
        self.assertIn("moy bosimi", sg.system_prompt("mijoz", "test", "[]"))


if __name__ == "__main__":
    unittest.main()
