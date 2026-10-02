"""Finite point groups: subgroup enumeration, conjugacy and Schoenflies names.

A group is a list of 3x3 orthogonal matrices. Elements are referred to by index;
subgroups are frozensets of indices.
"""
import numpy as np

_cache = {}


def mkey(R):
    return tuple(np.round(R, 5).ravel() + 0.0)


class PointGroup:
    def __init__(self, mats):
        self.R = [np.asarray(m) for m in mats]
        self.n = len(self.R)
        self.index = {mkey(m): i for i, m in enumerate(self.R)}
        self.mul = np.array([[self.index[mkey(a @ b)] for b in self.R] for a in self.R])
        self.e = self.index[mkey(np.eye(3))]
        self.inv = [int(np.where(self.mul[i] == self.e)[0][0]) for i in range(self.n)]

    def closure(self, gens):
        H = {self.e}
        frontier = [self.e]
        gens = list(set(gens))
        while frontier:
            nxt = []
            for h in frontier:
                for g in gens:
                    x = int(self.mul[h, g])
                    if x not in H:
                        H.add(x)
                        nxt.append(x)
            frontier = nxt
        return frozenset(H)

    def subgroups(self):
        subs = {self.closure([g]) for g in range(self.n)}
        todo = list(subs)
        while todo:
            S = todo.pop()
            for g in range(self.n):
                if g in S:
                    continue
                T = self.closure(list(S) + [g]) if len(S) < 8 else self.closure(_gens(self, S) + [g])
                if T not in subs:
                    subs.add(T)
                    todo.append(T)
        return subs

    def conj(self, g, S):
        gi = self.inv[g]
        return frozenset(int(self.mul[self.mul[g, s], gi]) for s in S)

    def canon(self, S):
        return min(tuple(sorted(self.conj(g, S))) for g in range(self.n))


def _gens(G, S):
    """A small generating set for subgroup S."""
    gens, H = [], frozenset([G.e])
    for s in sorted(S, key=lambda s: -order(G, s)):
        if s not in H:
            gens.append(s)
            H = G.closure(gens)
            if H == S:
                break
    return gens


def order(G, g):
    k, x = 1, g
    while x != G.e:
        x = int(G.mul[x, g])
        k += 1
    return k


def group_for(mats):
    key = frozenset(mkey(m) for m in mats)
    if key not in _cache:
        G = PointGroup(mats)
        _cache[key] = (G, G.subgroups())
    return _cache[key]


def _rot_type(mats):
    n = len(mats)
    if n == 1:
        return ("C", 1)
    orders = []
    for R in mats:
        turns = np.arccos(np.clip((np.trace(R) - 1) / 2, -1, 1)) / (2 * np.pi)
        orders.append(next(m for m in range(1, 121) if abs(m * turns - round(m * turns)) < 1e-6))
    m = max(orders)
    if m == n:
        return ("C", n)
    if 2 * m == n:
        return ("D", m)
    return {12: ("T", 0), 24: ("O", 0), 60: ("I", 0)}[n]


def name(mats):
    det = [np.linalg.det(R) > 0 for R in mats]
    K = [R for R, d in zip(mats, det) if d]
    if all(det):
        t, n = _rot_type(K)
        return f"{t}{n}" if n else t
    inv = any(np.allclose(R, -np.eye(3), atol=1e-6) for R in mats)
    t, n = _rot_type(K)
    if inv:
        if t == "C":
            return "Ci" if n == 1 else f"C{n}h" if n % 2 == 0 else f"S{2 * n}"
        if t == "D":
            return f"D{n}h" if n % 2 == 0 else f"D{n}d"
        return t + "h"
    tp, m = _rot_type(K + [-R for R, d in zip(mats, det) if not d])
    if t == "C" and n == 1:
        return "Cs"
    if t == "C" and tp == "C":
        return f"C{n}h" if n % 2 else f"S{2 * n}"
    if t == "C" and tp == "D":
        return f"C{n}v"
    if t == "D":
        return f"D{n}h" if n % 2 else f"D{n}d"
    return "Td"
