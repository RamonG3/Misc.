"""Skill exclusives parity (2026-11-29): the same matchups as web/test/parity_exclusives.js, in the Python engine and
bot. Prints JSON {"<card> in <host>": win %}.   python web/test/parity_exclusives.py 60"""
import json, os, sys
from multiprocessing import Pool
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", ".."))
from engine import Game  # noqa: E402
from bot import HeuristicBot as HB  # noqa: E402
DATA = json.load(open(os.path.join(HERE, "..", "cards.json")))
SPEC = json.load(open(os.path.join(HERE, "parity_exclusives.json")))
D = {d["name"]: dict(d["cards"]) for d in DATA["decks"]}
FIELD = [d["name"] for d in DATA["decks"] if d["group"] in ("Starter decks", "Tournament decks")]
N = int(sys.argv[1]) if len(sys.argv) > 1 else 60


def swap(deck, out, add):
    d = dict(deck)
    for k, n in out.items():
        d[k] -= n
        if not d[k]:
            del d[k]
    for k, n in add.items():
        d[k] = d.get(k, 0) + n
    return d


for name, (base, out, add) in SPEC["hosts"].items():
    D[name] = swap(D[base], out, add)


def one(args):
    card, host, out, k, opp = args
    deck = swap(D[host], {out: k}, {card: k})
    w = 0
    for s in range(N):
        for seat in (0, 1):
            ds = [None, None]
            ds[seat], ds[1 - seat] = deck, D[opp]
            g = Game(ds, [HB(2 * s + 1 + 7 * seat), HB(2 * s + 2 + 7 * seat)], seed=800_000 + s)
            g.run()
            w += g.winner == seat
    return w


if __name__ == "__main__":
    jobs = [(c, h, o, k, opp) for c, h, o, k in SPEC["tests"] for opp in FIELD]
    with Pool() as pool:
        rs = pool.map(one, jobs)
    out = {}
    for (c, h, o, k, opp), w in zip(jobs, rs):
        out[f"{c} in {h}"] = out.get(f"{c} in {h}", 0) + w
    print(json.dumps({key: 100 * v / (2 * N * len(FIELD)) for key, v in out.items()}))
