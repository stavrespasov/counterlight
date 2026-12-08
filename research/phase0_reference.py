#!/usr/bin/env python3
"""Independent, tiny, exhaustive specification oracle. Not the production solver."""
from functools import lru_cache
from itertools import combinations, product
import json
from random import Random

def step(rule, x):
    n = len(x)
    return tuple((rule >> (4*x[(i-1)%n] + 2*x[i] + x[(i+1)%n])) & 1
                 for i in range(n))

def observe(world, probe):
    rule, initial = world
    edits, tick, cell, _cost = probe
    x = list(initial)
    for i, value in edits:
        x[i] = value
    for _ in range(tick):
        x = step(rule, x)
    return x[cell]

def compare(worlds, labels, probes):
    table = [[observe(w,q) for q in probes] for w in worlds]
    costs = [q[3] for q in probes]
    pairs = [(i,j) for i in range(len(worlds)) for j in range(i)
             if labels[i] != labels[j]]
    @lru_cache(None)
    def adaptive(s):
        if len({labels[i] for i in s}) <= 1:
            return 0
        scores = []
        for j,c in enumerate(costs):
            a = tuple(i for i in s if table[i][j] == 0)
            b = tuple(i for i in s if table[i][j] == 1)
            if a and b:
                scores.append(c + max(adaptive(a), adaptive(b)))
        return min(scores, default=float("inf"))
    static = min((sum(costs[j] for j in qs)
                  for k in range(len(probes)+1)
                  for qs in combinations(range(len(probes)), k)
                  if all(any(table[a][j] != table[b][j] for j in qs)
                         for a,b in pairs)), default=float("inf"))
    worst = adaptive(tuple(range(len(worlds))))
    witness = next(((a,b) for a,b in pairs if table[a] == table[b]), None)
    clean = lambda v: None if v == float("inf") else v
    return {"matrix":table,"adaptive":clean(worst),"static":clean(static),"witness":witness}

def probe(pattern, cost=1):
    return (tuple(zip((2,3,4), pattern)), 1, 3, cost)

def main():
    zero = (0,)*7
    rules = [0,64,128,136]
    a = compare([(r,zero) for r in rules], rules,
                [probe(tuple(map(int,p))) for p in ("111","110","011")])
    assert a["matrix"] == [[0,0,0],[0,1,0],[1,0,0],[1,0,1]], a
    assert (a["adaptive"],a["static"]) == (2,3), a
    patterns = list(product((0,1), repeat=3))
    b = [compare([(0,zero),(128,zero)],[0,128],
                 [probe(p) for p in patterns if sum(p)<=k]) for k in range(4)]
    assert [r["adaptive"] for r in b] == [None,None,None,1], b
    assert all(r["witness"] is not None for r in b[:3]), b
    # Less hand-picked comparison: same catalogue for every group, common textbook rules.
    sets = list(combinations((18,30,45,54,60,90,110,126,150,184),4))
    hist = {}
    witness = None
    for rs in sets:
        out = compare([(r,zero) for r in rs],rs,[probe(p) for p in patterns])
        key = str((out["adaptive"],out["static"]))
        hist[key] = hist.get(key,0)+1
        if witness is None and None not in (out["adaptive"],out["static"]) and out["adaptive"] < out["static"]:
            witness = {"rules":rs,**out}
    # Bounded deterministic design, different from the one-step truth-table survey.
    # Publish every case result, including impossible cases; this is not a statistical sample.
    rng = Random(20261207)
    hard_results = []
    hard_hist = {}
    for rs in sets[::5]:
        worlds = [(r, tuple(rng.randrange(2) for _ in range(7)))
                  for r in rs for _ in range(2)]
        labels = [r for r in rs for _ in range(2)]
        probes = []
        for j in range(9):
            count = j % 4
            edits = tuple((i, rng.randrange(2))
                          for i in sorted(rng.sample(range(7), count)))
            tick = (j % 3) + 1
            q = (edits, tick, rng.randrange(7), tick + count)
            probes.append(q)
        out = compare(worlds, labels, probes)
        key = str((out["adaptive"],out["static"]))
        hard_hist[key] = hard_hist.get(key,0)+1
        hard_results.append({"worlds":worlds,"probes":probes,**out})
    print(json.dumps({"adaptivityFixture":a,"editCapFixture":b,
                      "nuisanceSurvey":{"seed":20261207,"cases":len(hard_results),
                                        "histogram":hard_hist,"results":hard_results},
                      "survey":{"cases":len(sets),"histogram":hist,"firstGap":witness}}, indent=2))

if __name__ == "__main__":
    main()

