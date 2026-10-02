"""Build viewer/public/data.json from Hill's noble polyhedra library.

Every noble polyhedron is face-transitive, so a single canonical face (face 0)
stands for every piece. For that face we compute, in its own 2D frame:

  * chords      - where each other face's plane crosses the face region
  * contacts    - where another face's material actually meets this face
                  (overlap of the two regions along their common line)
  * partners    - the same contact seen from the other piece, mapped back onto
                  the canonical face by a symmetry of the polyhedron
"""
import glob, json, os, re
import numpy as np

from symmetry import group_for, mkey, name as group_name

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIB = os.path.join(ROOT, "third_party", "noble-tools-revised", "library")
OUT = os.path.join(ROOT, "viewer", "public", "data.json")
EPS = 1e-7


def load_off(path):
    with open(path) as f:
        toks = [l.split("#")[0].split() for l in f]
    toks = [t for t in toks if t]
    nv, nf = int(toks[1][0]), int(toks[1][1])
    V = np.array([[float(x) for x in t[:3]] for t in toks[2:2 + nv]])
    F = [[int(x) for x in t[1:1 + int(t[0])]] for t in toks[2 + nv:2 + nv + nf]]
    return V, F


class Frame:
    def __init__(self, P):
        self.c = P.mean(0)
        _, _, vt = np.linalg.svd(P - self.c)
        self.u, self.v, self.n = vt
        if np.dot(self.n, self.c) < 0:  # normal points away from the centre
            self.v, self.n = -self.v, -self.n

    def to2(self, P):
        P = np.atleast_2d(P) - self.c
        return np.c_[P @ self.u, P @ self.v]

    def to3(self, p):
        return self.c + p[0] * self.u + p[1] * self.v


def winding(p, Q):
    w = 0.0
    for i in range(len(Q)):
        a, b = Q[i] - p, Q[(i + 1) % len(Q)] - p
        w += np.arctan2(a[0] * b[1] - a[1] * b[0], a @ b)
    return int(round(w / (2 * np.pi)))


def region_intervals(Q2, p, d):
    """Parameter intervals of the line p + s*d (2D) lying in the closed region of
    polygon Q2 (non-zero winding), plus every parameter where the line meets an
    edge. Collinear edges count as boundary."""
    k = len(Q2)
    nrm = np.array([-d[1], d[0]])
    ss = []
    for i in range(k):
        a, b = Q2[i], Q2[(i + 1) % k]
        da, db = (a - p) @ nrm, (b - p) @ nrm
        if abs(da) < EPS and abs(db) < EPS:
            ss += [(a - p) @ d, (b - p) @ d]
        elif (da > EPS) != (db > EPS) or abs(da) < EPS or abs(db) < EPS:
            if abs(da - db) > EPS:
                t = da / (da - db)
                if -EPS <= t <= 1 + EPS:
                    ss.append(((a + t * (b - a)) - p) @ d)
    ss = sorted(set(np.round(ss, 9)))
    out = []
    for s0, s1 in zip(ss[:-1], ss[1:]):
        m = p + (s0 + s1) / 2 * d
        off = 1e-6 * nrm
        if winding(m + off, Q2) or winding(m - off, Q2):
            if out and abs(out[-1][1] - s0) < 1e-9:
                out[-1][1] = s1
            else:
                out.append([s0, s1])
    return out, ss


def sides(Q2, p, d, s):
    """How many sides of the line (0-2) have material at parameter s."""
    nrm = np.array([-d[1], d[0]]) * 1e-6
    m = p + s * d
    return int(winding(m + nrm, Q2) != 0) + int(winding(m - nrm, Q2) != 0)


def sides_dir(Q2, p, d, s):
    """+1 if the material at parameter s lies to the left of the line p + s*d, else -1."""
    nrm = np.array([-d[1], d[0]]) * 1e-6
    return 1 if winding(p + s * d + nrm, Q2) != 0 else -1


def edge_beyond(Q2, p, d, s, s0, s1):
    """Past this end of [s0, s1] along the line, does the material carry on as an edge (one side only)?"""
    away = 1 if s == s1 else -1
    return sides(Q2, p, d, s + away * 1e-3) == 1


def overlap(A, B):
    out = []
    for a0, a1 in A:
        for b0, b1 in B:
            lo, hi = max(a0, b0), min(a1, b1)
            if hi - lo > 1e-6:
                out.append((lo, hi))
    return out


def symmetries_to(V, faces, src, dst):
    """Orthogonal maps R with R(face src) == face dst as a point set that are
    symmetries of the whole polyhedron. Returns list of (R, det)."""
    A, B = V[faces[dst]], V[faces[src]]
    k = len(A)
    key = lambda P: {tuple(np.round(x, 5)) for x in P}
    vset = key(V)
    fset = {frozenset(f) for f in faces}
    found = []
    for rev in (False, True):
        order = list(range(k))[::-1] if rev else list(range(k))
        for sh in range(k):
            perm = [order[(i + sh) % k] for i in range(k)]
            Bp = B[perm]
            U, _, Wt = np.linalg.svd(Bp.T @ A)
            R = (U @ Wt).T
            if np.abs(Bp @ R.T - A).max() > 1e-5:
                continue
            RV = V @ R.T
            if key(RV) != vset:
                continue
            idx = {tuple(np.round(x, 5)): i for i, x in enumerate(V)}
            img = [idx[tuple(np.round(x, 5))] for x in RV]
            fidx = {frozenset(f): i for i, f in enumerate(faces)}
            fimg = [fidx.get(frozenset(img[j] for j in f)) for f in faces]
            if None not in fimg:
                found.append((R, round(float(np.linalg.det(R))), fimg))
    return found


def analyse(path):
    V, faces = load_off(path)
    V = V - V.mean(0)
    V = V / np.linalg.norm(V, axis=1).max()
    F = faces[0]
    fr = Frame(V[F])
    Q2 = fr.to2(V[F])
    k = len(F)

    # self-crossings of the canonical face
    crossings = []
    for i in range(k):
        for j in range(i + 2, k):
            if i == 0 and j == k - 1:
                continue
            a, b, c, d = Q2[i], Q2[(i + 1) % k], Q2[j], Q2[(j + 1) % k]
            r, s = b - a, d - c
            den = r[0] * s[1] - r[1] * s[0]
            if abs(den) < 1e-12:
                continue
            t = ((c - a)[0] * s[1] - (c - a)[1] * s[0]) / den
            w = ((c - a)[0] * r[1] - (c - a)[1] * r[0]) / den
            if 1e-9 < t < 1 - 1e-9 and 1e-9 < w < 1 - 1e-9:
                x = a + t * r
                if not any(np.linalg.norm(x - np.array(y)) < 1e-7 for y in crossings):
                    crossings.append(x.tolist())

    # the full symmetry group: every element maps some face onto the canonical one
    elems = [e for g in range(len(faces)) for e in symmetries_to(V, faces, g, 0)]
    SG, subs = group_for([R for R, _, _ in elems])
    fperm = [None] * SG.n
    for R, _, P in elems:
        fperm[SG.index[mkey(R)]] = P

    chords, contacts = [], []
    for g in range(1, len(faces)):
        G = faces[g]
        gfr = Frame(V[G])
        G2 = gfr.to2(V[G])
        dvec = np.cross(fr.n, gfr.n)
        sn = np.linalg.norm(dvec)
        if sn < 1e-9:
            continue
        dvec /= sn
        # a point on both planes; s parametrises the common line in all frames
        M = np.array([fr.n, gfr.n, dvec])
        p0 = np.linalg.solve(M, [fr.n @ fr.c, gfr.n @ gfr.c, 0])
        theta = float(np.degrees(np.arccos(min(1, abs(fr.n @ gfr.n)))))
        pF, dF = fr.to2(p0)[0], np.array([dvec @ fr.u, dvec @ fr.v])
        pG, dG = gfr.to2(p0)[0], np.array([dvec @ gfr.u, dvec @ gfr.v])
        IF, ssF = region_intervals(Q2, pF, dF)
        IG, ssG = region_intervals(G2, pG, dG)
        for s0, s1 in IF:
            chords.append({"g": g, "a": (pF + s0 * dF).tolist(), "b": (pF + s1 * dF).tolist()})
        endF = [s for iv in IF for s in iv]
        endG = [s for iv in IG for s in iv]
        is_end = lambda s, E: any(abs(s - e) < 1e-7 for e in E)
        for lo, hi in overlap(IF, IG):
            # split wherever either piece's edges meet the line, then label each part
            # by how many sides of the line carry material: 1+1 fold, 2+2 crossing
            cuts = sorted({lo, hi, *[s for s in list(ssF) + list(ssG) if lo + 1e-7 < s < hi - 1e-7]})
            parts = []
            for s0, s1 in zip(cuts[:-1], cuts[1:]):
                m = (s0 + s1) / 2
                nF, nG = sides(Q2, pF, dF, m), sides(G2, pG, dG, m)
                kind = "cross" if nF == 2 and nG == 2 else "edge" if nF == 1 and nG == 1 else "rim"
                # which side each piece's material is on; it swaps where a line runs
                # through a pinch, and the fold between the pieces changes with it
                side = (sides_dir(Q2, pF, dF, m), sides_dir(G2, pG, dG, m)) if kind == "edge" else None
                if parts and parts[-1][2] == kind and parts[-1][3] == side:
                    parts[-1][1] = s1
                else:
                    parts.append([s0, s1, kind, side])
            for s0, s1, kind, _ in parts:
                a3, b3 = p0 + s0 * dvec, p0 + s1 * dvec
                fold = None
                if kind == "edge":
                    # angle between the two pieces' material across the shared edge:
                    # small means they fold back over each other and thick sheets overlap
                    m = (s0 + s1) / 2
                    sideF = np.array([-dF[1], dF[0]]) * (1 if sides_dir(Q2, pF, dF, m) > 0 else -1)
                    sideG = np.array([-dG[1], dG[0]]) * (1 if sides_dir(G2, pG, dG, m) > 0 else -1)
                    wF = sideF[0] * fr.u + sideF[1] * fr.v
                    wG = sideG[0] * gfr.u + sideG[1] * gfr.v
                    fold = float(np.degrees(np.arccos(np.clip(wF @ wG, -1, 1))))
                contacts.append({
                    "g": g, "a": fr.to2(a3)[0].tolist(), "b": fr.to2(b3)[0].tolist(),
                    "a3": a3, "b3": b3, "theta": theta, "kind": kind, "fold": fold,
                    # an end is open for a piece when that piece's material stops there
                    # An end is open for a piece when its material stops there, or when it
                    # carries on along the line only as an edge (material on one side):
                    # a slot can then run out along that edge, shaving a strip off it.
                    "ends": [{"F": is_end(s, endF), "G": is_end(s, endG),
                              "Fe": edge_beyond(Q2, pF, dF, s, s0, s1), "Ge": edge_beyond(G2, pG, dG, s, s0, s1)}
                             for s in (s0, s1)],
                })

    lookup = {}
    for j, c in enumerate(contacts):
        ka, kb = tuple(np.round(c["a"], 4)), tuple(np.round(c["b"], 4))
        lookup[(c["g"], ka, kb)] = (j, False)
        lookup[(c["g"], kb, ka)] = (j, True)

    def image(i, h):
        c = contacts[i]
        a2, b2 = fr.to2(SG.R[h] @ c["a3"])[0], fr.to2(SG.R[h] @ c["b3"])[0]
        # the image joins face 0 to whichever face the pair (0, g) did not send to 0
        g = fperm[h][0] if fperm[h][c["g"]] == 0 else fperm[h][c["g"]]
        hit = lookup.get((g, tuple(np.round(a2, 4)), tuple(np.round(b2, 4))))
        if hit:
            return hit
        for j, e in enumerate(contacts):  # rounding fell on a boundary
            if e["g"] == g:
                A, B = np.array(e["a"]), np.array(e["b"])
                if np.linalg.norm(a2 - A) < 1e-5 and np.linalg.norm(b2 - B) < 1e-5:
                    return j, False
                if np.linalg.norm(a2 - B) < 1e-5 and np.linalg.norm(b2 - A) < 1e-5:
                    return j, True
        return None, None

    def design(H):
        """Joint bookkeeping when the cut pattern only has to respect subgroup H."""
        stab = [h for h in H if fperm[h][0] == 0]
        cls = []
        for i in range(len(contacts)):
            cls.append(min([i] + [j for j in (image(i, h)[0] for h in stab) if j is not None]))
        partner, flip = [], []
        for i, c in enumerate(contacts):
            # elements of H carrying the other piece onto the canonical face
            to0 = [h for h in H if fperm[h][c["g"]] == 0]
            imgs = [(*image(i, h), h) for h in to0]
            imgs = [m for m in imgs if m[0] is not None]
            own = [m for m in imgs if m[0] == i]
            if own:
                # a swap that keeps the line's direction means both pieces see the same end
                partner.append(i); flip.append(all(m[1] for m in own))
            elif imgs:
                j, f, _ = min(imgs, key=lambda m: m[0])
                partner.append(j); flip.append(f)
            else:
                partner.append(None); flip.append(None)
        turned = [all(np.linalg.det(SG.R[h]) < 0 for h in H if fperm[h][g] == 0) for g in range(len(faces))]
        flipped = sum(turned)
        rot = sum(1 for h in stab if np.linalg.det(SG.R[h]) > 0)
        mirrors = len(stab) > rot
        # Halving slots: this piece cuts from end e of a crossing line to a split
        # point, the other piece from the far end to the same point. One choice per
        # orbit, propagated through H so every copy carries the same cuts. For each
        # line we record its seed line, whether it runs reversed relative to the seed
        # (split u -> 1-u) and whether it is the other piece's half (end flips).
        opens = lambda end, who: end[who] or end[who + "e"]
        ok = lambda c, e: opens(c["ends"][e], "F") and opens(c["ends"][1 - e], "G")
        slot, seed, srev, conflict, fixed = [None] * len(contacts), [None] * len(contacts), [None] * len(contacts), set(), set()
        for i0, c0 in enumerate(contacts):
            if c0["kind"] != "cross" or seed[i0] is not None:
                continue
            # every crossing gets its orbit and direction (a mortise needs them too);
            # only crossings with a valid halving end get a slot
            e0 = next((e for e in (0, 1) if ok(c0, e)), None)
            todo = [(i0, 0, 0)]
            while todo:
                i, rev, role = todo.pop()
                if seed[i] is not None:
                    if e0 is not None and slot[i] != e0 ^ rev ^ role:
                        conflict.add(i0)
                    if srev[i] != rev:
                        fixed.add(i0)  # the split must map to itself: the midpoint
                    continue
                seed[i], srev[i] = i0, rev
                slot[i] = None if e0 is None else e0 ^ rev ^ role
                for h in H:
                    if fperm[h][0] == 0:                       # this piece onto itself
                        j, fl = image(i, h)
                        if j is not None:
                            todo.append((j, rev ^ int(fl), role))
                    if fperm[h][contacts[i]["g"]] == 0:        # the other piece onto this one
                        j, fl = image(i, h)
                        if j is not None:
                            todo.append((j, rev ^ int(fl), role ^ 1))
        place = []
        for g in range(len(faces)):
            h = next(h for h in H if fperm[h][0] == g)
            place.append(np.round(SG.R[h], 6).ravel().tolist())
        crossing = {cls[i] for i, c in enumerate(contacts) if c["kind"] == "cross"}
        clash = {cls[i] for i, c in enumerate(contacts) if c["kind"] == "cross" and partner[i] == i and not flip[i]}
        return {
            "name": group_name([SG.R[h] for h in H]), "order": len(H),
            "pieceSym": (f"D{rot}" if mirrors else f"C{rot}"),
            "flipped": flipped,
            "cutTypes": len(set(cls)), "crossTypes": len(crossing), "clashes": len(clash),
            "cls": cls, "partner": partner, "flip": flip,
            "mirror": [turned[c["g"]] for c in contacts],
            "slot": slot, "slotConflicts": len(conflict),
            "seed": seed, "srev": srev, "splitFixed": sorted(fixed), "conflictSeeds": sorted(conflict),
            "slotFree": [c["kind"] == "cross" and ok(c, 0) and ok(c, 1) for c in contacts],
            "place": place,
        }

    # every subgroup still carrying each face onto each other face, up to conjugacy
    designs, seen = [], set()
    for S in sorted(subs, key=len, reverse=True):
        if len(S) % len(faces) or len({fperm[h][0] for h in S}) != len(faces):
            continue
        key = SG.canon(S)
        if key in seen:
            continue
        seen.add(key)
        designs.append(design(S))
    for c in contacts:
        del c["a3"], c["b3"]

    rel = os.path.relpath(path, LIB).split(os.sep)
    name = os.path.splitext(rel[-1])[0]
    r = lambda x: np.round(np.asarray(x, float), 5).tolist()
    return {
        "name": name,
        "dof": int(rel[0][0]),
        "family": rel[1],
        "sides": k,
        "nfaces": len(faces),
        "nverts": len(V),
        "group": group_name(SG.R),
        "frame": {"c": r(fr.c), "u": r(fr.u), "v": r(fr.v), "n": r(fr.n)},
        "designs": designs,
        "face": r(Q2),
        "crossings": r(crossings),
        "chords": [{"g": c["g"], "a": r(c["a"]), "b": r(c["b"])} for c in chords],
        "contacts": [{**c, "a": r(c["a"]), "b": r(c["b"]), "theta": round(c["theta"], 3),
                      "fold": None if c["fold"] is None else round(c["fold"], 3)} for c in contacts],
        "V": r(V),
        "F": faces,
    }


def sort_key(path):
    name = os.path.splitext(os.path.basename(path))[0]
    return [int(t) if t.isdigit() else t for t in re.split(r"(\d+)", name)]


def main():
    paths = sorted(glob.glob(os.path.join(LIB, "**", "*.off"), recursive=True), key=lambda p: (os.path.relpath(p, LIB).split(os.sep)[0], sort_key(p)))
    data = []
    for p in paths:
        try:
            data.append(analyse(p))
        except Exception as e:
            print("skip", os.path.basename(p), e)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        json.dump(data, f, separators=(",", ":"))
    print(f"wrote {len(data)} polyhedra, {os.path.getsize(OUT)/1e6:.2f} MB")


if __name__ == "__main__":
    main()
