"""Invariants of the generated viewer data and the point-group code.

Run with `npm run test:py` (needs `npm run build` first).
"""
import glob
import json
import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))

from build_data import LIB, load_off, symmetries_to  # noqa: E402
from symmetry import group_for, name  # noqa: E402

ROTATIONS = {"I", "O", "T"} | {f"{k}{n}" for k in "CD" for n in range(1, 13)}


def load_data():
    with open(os.path.join(ROOT, "viewer", "data.js")) as f:
        text = f.read()
    return json.loads(text[text.index("=") + 1:text.rindex(";")])


class DataTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = load_data()
        cls.by_name = {p["name"]: p for p in cls.data}

    def test_every_polyhedron_present(self):
        self.assertEqual(len(self.data), len(glob.glob(os.path.join(LIB, "**", "*.off"), recursive=True)))
        self.assertEqual(len(self.data), 148)

    def test_every_contact_has_a_partner_and_pairing_is_mutual(self):
        for p in self.data:
            for D in p["designs"]:
                for i in range(len(p["contacts"])):
                    j = D["partner"][i]
                    self.assertIsNotNone(j, f"{p['name']} {D['name']} line {i + 1}")
                    # the partner of the partner is the same cut as the original
                    self.assertEqual(D["cls"][D["partner"][j]], D["cls"][i], f"{p['name']} {D['name']} line {i + 1}")

    def test_rotation_groups_never_clash(self):
        # a rotation swapping two pieces along their shared line must reverse it
        for p in self.data:
            for D in p["designs"]:
                if D["name"] in ROTATIONS:
                    self.assertEqual(D["clashes"], 0, f"{p['name']} {D['name']}")
                    self.assertEqual(D["slotConflicts"], 0, f"{p['name']} {D['name']}")

    def test_edges_split_where_the_fold_changes(self):
        p = self.by_name["sC-6.1"]
        folds = [round(c["fold"]) for c in p["contacts"] if c["kind"] == "edge" and c["g"] == 5]
        self.assertEqual(folds, [42, 138, 42])  # sides swap at the pinch on this edge
        for q in self.data:
            for c in q["contacts"]:
                if c["kind"] == "edge":
                    self.assertTrue(abs(c["fold"] - c["theta"]) < 0.01 or abs(c["fold"] - (180 - c["theta"])) < 0.01)

    def test_first_design_is_the_full_group(self):
        for p in self.data:
            self.assertEqual(p["designs"][0]["name"], p["group"], p["name"])

    def test_known_pieces(self):
        p = self.by_name["sC-5.1"]
        self.assertEqual((p["group"], p["nfaces"], p["sides"]), ("O", 24, 5))
        D = p["designs"][0]
        cross = [i for i, c in enumerate(p["contacts"]) if c["kind"] == "cross"]
        self.assertEqual(len(cross), 3)
        self.assertEqual([D["slot"][i] for i in cross], [1, 1, 0])
        self.assertEqual(D["splitFixed"], [cross[2]])  # its own partner: split stays mid-line

        p = self.by_name["ID-1"]
        self.assertEqual([D["name"] for D in p["designs"]], ["Ih", "I"])
        self.assertEqual([D["clashes"] for D in p["designs"]], [3, 0])

    def test_piece_placements_are_orthogonal(self):
        import numpy as np
        for p in self.data[::7]:
            for D in p["designs"]:
                for R in D["place"]:
                    R = np.array(R).reshape(3, 3)
                    self.assertTrue(np.allclose(R @ R.T, np.eye(3), atol=1e-4), p["name"])


class GroupTest(unittest.TestCase):
    def group(self, name_):
        path = glob.glob(os.path.join(LIB, "**", name_ + ".off"), recursive=True)[0]
        V, F = load_off(path)
        V = V - V.mean(0)
        elems = [e for g in range(len(F)) for e in symmetries_to(V, F, g, 0)]
        return group_for([R for R, _, _ in elems])

    def test_subgroup_counts_match_known_values(self):
        G, subs = self.group("I-2")
        self.assertEqual((G.n, name(G.R), len(subs)), (120, "Ih", 164))
        G, subs = self.group("C-1")
        self.assertEqual((G.n, name(G.R), len(subs)), (48, "Oh", 98))


if __name__ == "__main__":
    unittest.main()
