"""Skill level exclusive cards (EXCLUSIVES_BRIEF.md, Project doc, 2026-11-29): the 20 level 50 / 80 rewards,
simulated before anything is built.

SIMULATION ONLY. engine.py, cards.py and the web engine are untouched: the new cards are added to CARDS in memory
when this module is imported, and their rules live in ExGame (a Game subclass) and ExBot (a HeuristicBot subclass).
Once Ramon settles the numbers, the rules go into both engines for real, with parity checks.

Each card is measured in a host deck where it belongs, against the starter + tournament field, three ways:
  with    k copies of the new card in place of k copies of the pack card it would replace
  pack    the host as it is (the pack card)
  blank   those k copies as a Blank (a card that can never be played)
Per copy, value over blank = (with - blank) / k; the pack card's = (pack - blank) / k. The rule (Ramon): an
exclusive is no stronger than what's in packs, so its value should sit at or a little under the pack card's,
and a level-80 card ideally above its level-50 partner.

    python exclusives.py smoke            # a few games of each host with the new cards, rules counted
    python exclusives.py test 120         # every card (seeds per opponent per seat)
    python exclusives.py test 120 Bind    # one card
"""
import dataclasses
import json
import sys
from collections import Counter
from multiprocessing import Pool

import engine
from bot import FUTURE, HeuristicBot
from cards import CARDS, Card
from engine import Game, Player

ELEMENTAL = ("Air Rune", "Water Rune", "Earth Rune", "Fire Rune")
ATTACK_SRC = ("weapon", "bow", "thrown", "autocast", "ability", "spec")

# ---------------------------------------------------------------- the cards (Claude's drafts)
NEW = [
    # Attack: two-handed battleaxes (Ramon). Slash and Crush take them.
    Card("Mithril Battleaxe", "weapon", "melee", req=(("Bronze Bar", 1), ("Mithril Bar", 2)), hit=11, durability=3,
         wclass="battleaxe", two_handed=True),
    Card("Rune Battleaxe", "weapon", "melee", req=(("Mithril Bar", 1), ("Rune Bar", 2)), hit=16, durability=3,
         wclass="battleaxe", two_handed=True),
    # Defence: bigger shields that cost bars
    Card("Mithril Towershield", "shield", req=(("Mithril Bar", 2),), soak=11),
    Card("Rune Towershield", "shield", req=(("Rune Bar", 1),), soak=14),                 # r2: 1 Rune Bar (was 2)
    # Ranged
    Card("Ava's Attractor", "attractor", "ranged", free=True, reward_val=3),   # r2: your arrows +3 shots, free (was +2, an action)
    Card("Rune Crossbow", "bow", "ranged", req=(("Willow Logs", 1), ("Yew Logs", 2)), hit=9, arrow_tier=3),
    # Magic: no damage, a hindrance (Elemental Rune: any of the four, so any mage deck can cast them)
    Card("Weaken", "spell", "magic", req=(("Chaos Rune", 1), ("Elemental Rune", 2)), effect="weaken", damage=5),   # r2: + 5 damage
    Card("Bind", "spell", "magic", req=(("Chaos Rune", 1), ("Elemental Rune", 3)), effect="bind", damage=8),       # r2: + 8 damage
    # Prayer
    Card("Steel Skin", "buff", "neutral", duration=3, effect="steelskin"),
    Card("Protect Item", "prayer", "neutral", prayer="", effect="protectitem", reward_val=3),   # never played: it answers a kill; r2: keep 3 (was 1)
    # Cooking
    Card("Cake", "food", heal=2, effect="cake", reward_val=2, duration=2),    # r2: 2 now, +2 at the start of your next two turns (was 3+3+3)
    Card("Wild Pie", "food", heal=6, effect="wildpie"),                  # and your next Ranged attack +2
    # Woodcutting: logs from your deck into play
    Card("Mithril Hatchet", "hatchet", reward_val=2, free=True),         # r2: free (was an action)
    Card("Rune Hatchet", "hatchet", reward_val=3, free=True),
    # Smithing
    Card("Blast Furnace", "location"),     # r3: the first bar each player plays each turn is free (r1: bars counted double: worth nothing)
    Card("Masterwork Armour", "armor", "melee", req=(("Mithril Bar", 1), ("Rune Bar", 2)), bonus=3,     # r2: Rune Platebody's cost
         armor=(("melee", -2), ("ranged", -4), ("magic", -2), ("necrotic", -1))),
    # Runecrafting
    Card("Large Pouch", "largepouch", reward_val=2, free=True),          # 2 basic runes from your deck into play; r2: free
    Card("Wicked Hood", "material", mat="hood"),                         # counts as one rune of your choice
    # Necromancy (reworked 2026-11-29: any weapon; Darkness cancels a reaction)
    Card("Life Transfer", "lifetransfer", "necrotic", reward_val=2, free=True),   # r2: discard 2 (was 3), free: weapon +2 dur, +2 next hit
    Card("Darkness", "prayer", "necrotic", prayer="any", effect="darkness"),   # r4: a reaction against any style
]
for c in NEW:
    CARDS[c.name] = c
CARDS["Blank"] = Card("Blank", "spell", req=(("Blank Rune", 99),))
for n in ("Slash", "Crush"):
    CARDS[n] = dataclasses.replace(CARDS[n], allowed=CARDS[n].allowed + ("battleaxe",))


# ---------------------------------------------------------------- materials: the Blast Furnace and the Wicked Hood
_count, _meets, _family = Player.count, Player.meets, Player.family_count


def is_rune(m):
    return m == "Elemental Rune" or (m in CARDS and CARDS[m].mat == "rune")


FURNACE_DOUBLES = False     # round 1's Blast Furnace (bars count double); round 3's makes a bar a turn free (ExGame.is_free)


def count(self, mat, real=False):
    n = _count(self, mat, real)
    if FURNACE_DOUBLES and getattr(self, "furnace", False) and mat in CARDS and CARDS[mat].mat == "bar":
        n *= 2
    return n


def meets(self, req, real=False):
    hood = self.materials.get("Wicked Hood", 0)
    if not hood:
        return all(count(self, m, real) >= k for m, k in req)
    short = 0
    for m, k in req:
        d = max(0, k - count(self, m, real))
        if d and not is_rune(m):
            return False
        short += d
    return short <= hood


def family_count(self, fam):
    n = _family(self, fam)
    if FURNACE_DOUBLES and fam == "bar" and getattr(self, "furnace", False):
        n *= 2
    if fam == "rune":
        n += self.materials.get("Wicked Hood", 0)
    return n


Player.count, Player.meets, Player.family_count = count, meets, family_count


# ---------------------------------------------------------------- the rules
class ExGame(Game):
    @property
    def location(self):
        return self.__dict__.get("_location")

    @location.setter
    def location(self, v):
        self.__dict__["_location"] = v
        for p in self.__dict__.get("players", []):
            p.furnace = v == "Blast Furnace"

    def __init__(self, *a, **kw):
        super().__init__(*a, **kw)
        self.location = self.location
        self.ex = [Counter(), Counter()]          # what the new cards did, per player

    def _card_actions(self, i, c, no_damage):
        p = self.players[i]
        k = c.kind
        if k == "attractor":
            w = p.weapon_card()
            return [("play", c.name, None)] if w and w.kind == "bow" and p.ammo else []
        if k == "hatchet":
            return [("play", c.name, None)] if any(CARDS[n].mat == "log" for n in p.deck) else []
        if k == "largepouch":
            return [("play", c.name, None)] if any(n in ELEMENTAL for n in p.deck) else []
        if k == "lifetransfer":
            w = p.weapon_card()
            ok = w and ((w.kind == "bow" and p.ammo) or (w.kind != "bow" and p.weapon.get("dur")))
            return [("play", c.name, None)] if ok and len(p.deck) > c.reward_val + 2 else []
        return super()._card_actions(i, c, no_damage)

    def is_free(self, i, a, free_plays):
        p = self.players[i]
        if (a[0] == "play" and self.location == "Blast Furnace" and CARDS[a[1]].kind == "material"
                and CARDS[a[1]].mat == "bar" and not getattr(p, "furnace_used", False)):
            return True
        return super().is_free(i, a, free_plays)

    def spend(self, i, a, actions, free_plays):
        p = self.players[i]
        if (a[0] == "play" and self.location == "Blast Furnace" and CARDS[a[1]].kind == "material"
                and CARDS[a[1]].mat == "bar" and not getattr(p, "furnace_used", False)):
            p.furnace_used = True
            return actions, free_plays          # outside the cap of free plays, like the Grand Exchange
        return super().spend(i, a, actions, free_plays)

    def legal_actions(self, i):
        acts = super().legal_actions(i)
        if getattr(self.players[i], "bound_now", False):       # Bind: no weapon attacks this turn
            no = ("swing", "free_swing", "spec")
            acts = [a for a in acts if a[0] not in no and not (a[0] == "play" and CARDS[a[1]].kind in ("ability", "rapid", "longrange"))]
            if not acts:
                acts = [("pass",)]
        return acts

    def _take(self, p, names, n, want):
        """Up to n of the cards `names` from p's deck into play, the most wanted first."""
        got = 0
        for _ in range(n):
            pool = [x for x in p.deck if x in names]
            if not pool:
                break
            pick = max(set(pool), key=want)
            p.deck.remove(pick)
            p.materials[pick] += 1
            got += 1
        self.rng.shuffle(p.deck)
        return got

    def _apply_card(self, i, name, target):
        p, o = self.players[i], self.opp(i)
        c = CARDS[name]
        k, e = c.kind, c.effect
        ag = self.agents[i]
        want = lambda m: ag.need[i].get(m, 0) - p.count(m, real=True) if hasattr(ag, "need") else 0
        if k == "attractor":
            p.ammo["shots"] += c.reward_val or 2
            p.discard.append(name)
            self.ex[i]["attractor"] += 1
            return
        if k == "hatchet":
            logs = {n for n in p.deck if CARDS[n].mat == "log"}
            self.ex[i]["logs"] += self._take(p, logs, c.reward_val, want)
            p.discard.append(name)
            return
        if k == "largepouch":
            self.ex[i]["runes"] += self._take(p, set(ELEMENTAL), c.reward_val, want)
            p.discard.append(name)
            return
        if k == "lifetransfer":
            for _ in range(c.reward_val):
                if p.deck:
                    p.discard.append(p.deck.pop())
            w = p.weapon_card()
            if w.kind == "bow":
                p.ammo["shots"] += 2
            else:
                p.weapon["dur"] += 2
            p.lt_bonus = 2
            p.discard.append(name)
            self.ex[i]["life_transfer"] += 1
            return
        super()._apply_card(i, name, target)
        if e == "weaken":
            o.lost_actions += 1
            self.ex[i]["weaken"] += 1
        elif e == "bind":
            o.bound = True
            self.ex[i]["bind"] += 1
        elif e == "cake":
            p.cake_left, p.cake_heal = c.duration, c.reward_val
        elif e == "wildpie":
            p.pie_turns = 2

    def play_turn(self):
        p = self.players[self.active]
        p.bound_now, p.bound = getattr(p, "bound", False), False
        p.furnace_used = False
        if getattr(p, "pie_turns", 0):
            p.pie_turns -= 1
        if getattr(p, "cake_left", 0) and self.winner is None:
            p.cake_left -= 1
            gain = min(getattr(p, "cake_heal", 3), self.rules["max_lp"] - p.lp, len(p.discard))
            if gain > 0:
                p.lp += gain
                self.stats[self.active]["healed"] += gain
                self.ex[self.active]["cake"] += gain
        try:
            super().play_turn()
        finally:
            p.bound_now = False

    def attack_bonus(self, i, style, src):
        b = super().attack_bonus(i, style, src)
        p = self.players[i]
        if src in ATTACK_SRC:
            b += getattr(p, "lt_bonus", 0)
            if style == "ranged" and getattr(p, "pie_turns", 0) > 0:
                b += 2
        return b

    def compute_damage(self, i, amount, style, ignore_armor=False, ignore_prayer=False, src=None, ignore_shield=False, punch=False):
        o = self.opp(i)
        if o.buff == "Steel Skin" and not punch and src != "punch":
            amount = max(0, amount - 2)                 # (taken off before armour and shields, like Excalibur's)
        return super().compute_damage(i, amount, style, ignore_armor, ignore_prayer, src, ignore_shield, punch)

    def deal(self, i, amount, style, src, **kw):
        o, p = self.opp(i), self.players[i]
        if o.buff == "Steel Skin" and src != "punch":
            before = o.lp
        r = super().deal(i, amount, style, src, **kw)
        if src in ATTACK_SRC:
            if getattr(p, "lt_bonus", 0):
                p.lt_bonus = 0
            if style == "ranged" and getattr(p, "pie_turns", 0) > 0:
                p.pie_turns = 0
        # Protect Item: an attack that would empty your deck leaves you one card (once a round, like a reaction)
        if self.winner == i and self.end_reason == "damage" and "Protect Item" in o.hand \
                and o.reacted_round != self.turn // 2 and not self.no_prayers() and o.discard:
            self.winner, self.end_reason = None, None
            for _ in range(CARDS["Protect Item"].reward_val or 1):
                if o.discard:
                    o.deck.append(o.discard.pop())
            o.hand.remove("Protect Item")
            o.discard.append("Protect Item")
            o.reacted_round = self.turn // 2
            self.ex[1 - i]["protect_item"] += 1
        return r

    def offer_reaction(self, i, amount, style, src):
        """Darkness (Ramon, 2026-11-29: a plain defensive reaction against any attack style)."""
        d = self.players[1 - i]
        if "Darkness" not in d.hand:
            return super().offer_reaction(i, amount, style, src)
        real = CARDS["Darkness"]
        CARDS["Darkness"] = dataclasses.replace(real, prayer=style)
        try:
            choice = super().offer_reaction(i, amount, style, src)
        finally:
            CARDS["Darkness"] = real
        if choice == "Darkness":
            self.ex[1 - i]["darkness"] += 1
            left = dark_left(amount)
            if left > 0:
                self.deal(i, left, style, src, unreactable=True, no_bonus=True)
        return choice


DARK = "block"      # block | half | minus<N>


def dark_left(amount):
    if DARK == "block":
        return 0
    if DARK == "half":
        return amount - amount // 2
    return max(0, amount - int(DARK[5:]))


# ---------------------------------------------------------------- the bot
class ExBot(HeuristicBot):
    def react(self, g, j, amount, style, src, opts):
        if "Darkness" not in opts or DARK == "block":
            return super().react(g, j, amount, style, src, opts)
        others = [n for n in opts if n != "Darkness"]
        pick = super().react(g, j, amount, style, src, others) if others else None
        if pick:
            return pick
        me, att = g.players[j], 1 - j
        full, soak = g.compute_damage(att, amount, style)
        left, _ = g.compute_damage(att, dark_left(amount), style)
        saved = full - left
        return "Darkness" if (full >= me.lp > left) or saved >= 7 else None

    def location_value(self, g, i, name):
        if name == "Blast Furnace":         # a free bar a turn, for whoever plays bars
            bars = lambda j: sum(n for m, n in g.players[j].decklist.items() if CARDS[m].mat == "bar")
            return 0.12 * (bars(i) - bars(1 - i))
        return super().location_value(g, i, name)

    def base_score(self, g, i, a):
        if a[0] != "play":
            return super().base_score(g, i, a)
        p, o = g.players[i], g.opp(i)
        c = CARDS[a[1]]
        k, e = c.kind, c.effect
        if k == "attractor":
            w = p.weapon_card()
            return (c.reward_val or 2) * (w.hit + p.ammo["bonus"]) * FUTURE + 0.5
        if k in ("hatchet", "largepouch"):
            fam = "log" if k == "hatchet" else None
            pool = [n for n in p.deck if (CARDS[n].mat == fam if fam else n in ELEMENTAL)]
            short = sum(max(0, self.need[i].get(m, 0) - p.count(m, real=True)) for m in set(pool))
            v = 1.2 * min(c.reward_val, len(pool)) + 2.5 * min(short, c.reward_val)
            if p.deck_life:
                v -= 0.4 * c.reward_val                 # the cards leave your deck: your life
            return v
        if k == "lifetransfer":
            w = p.weapon_card()
            hit = (w.hit + (p.ammo["bonus"] if w.kind == "bow" else 0)) * w.hits
            v = 2 * hit * FUTURE + 2 * 0.8
            return v - c.reward_val * (0.4 + (1.5 if p.lp <= 12 else 0.0))
        if e == "weaken":
            return 3.0 + (self.hit_value(g, i, c.damage, "magic") if c.damage else 0)
        if e == "bind":
            w = o.weapon_card()
            dmg = self.hit_value(g, i, c.damage, "magic") if c.damage else 0
            if not w:
                return 0.5 + dmg
            loaded = (w.kind == "bow" and o.ammo) or (w.kind != "bow" and o.weapon.get("dur"))
            return dmg + (0.8 * (w.hit + (o.ammo["bonus"] if w.kind == "bow" and o.ammo else 0)) * w.hits if loaded else 0.5)
        if e == "steelskin":
            return (4.5 if not p.buff else 1.0) if not g.no_prayers() else -5.0
        if e == "cake":
            missing = g.rules["max_lp"] - p.lp
            urgency = 1.2 if p.lp <= 15 else 0.8 if p.lp <= 30 else 0.3
            return min(c.heal + c.reward_val * c.duration, missing, len(p.discard)) * urgency * 0.85
        v = super().base_score(g, i, a)
        if e == "wildpie":
            w = p.weapon_card()
            if w and w.style == "ranged":
                v += 1.5
        return v


# ---------------------------------------------------------------- decks
DATA = json.load(open("web/cards.json"))
D = {d["name"]: dict(d["cards"]) for d in DATA["decks"]}
FIELD = [d["name"] for d in DATA["decks"] if d["group"] in ("Starter decks", "Tournament decks")]


def swap(deck, out, add):
    d = dict(deck)
    for k, n in out.items():
        assert d.get(k, 0) >= n, (k, n, d.get(k))
        d[k] -= n
        if not d[k]:
            del d[k]
    for k, n in add.items():
        d[k] = d.get(k, 0) + n
    assert sum(d.values()) == 60, sum(d.values())
    return d


# hosts for the rune-tier cards: nothing in the field plays Rune Bars or Yew Logs yet
H = dict(D)
H["Rune Melee"] = swap(D["Melee"], {"Mithril Bar": 5, "Mithril Scimitar": 3, "Mithril Sword": 2},
                       {"Rune Bar": 5, "Rune Scimitar": 3, "Rune Dagger": 2})
H["Rune Plate Melee"] = swap(H["Rune Melee"], {"Bronze Platebody": 2}, {"Rune Platebody": 2})
H["Yew Ranged"] = swap(D["Ranged"], {"Willow Logs": 4, "Shortbow": 2, "Mithril Arrows": 3},
                       {"Yew Logs": 4, "Yew Shortbow": 2, "Rune Arrows": 3})

# card: (host, the pack card it replaces, copies)
TESTS = {
    "Mithril Battleaxe": ("Melee", "Mithril Scimitar", 2),
    "Rune Battleaxe": ("Rune Melee", "Rune Scimitar", 2),
    "Mithril Towershield": ("Melee", "Kiteshield", 2),
    "Rune Towershield": ("Rune Melee", "Kiteshield", 2),
    "Ava's Attractor": ("Ranged", "Rapid", 2),
    "Rune Crossbow": ("Yew Ranged", "Yew Shortbow", 2),
    "Weaken": ("Air Mage", "Air Strike", 2),
    "Bind": ("Air Mage", "Air Strike", 2),
    "Steel Skin": ("Lean Melee", "Burst of Strength", 2),
    "Protect Item": ("Melee", "Ricochet", 2),
    "Cake": ("Ranged", "Lobster", 2),
    "Wild Pie": ("Ranged", "Lobster", 2),
    "Mithril Hatchet": ("Ranged", "Longrange", 2),
    "Rune Hatchet": ("Ranged", "Longrange", 2),
    "Blast Furnace": ("Melee", "Wilderness", 1),
    "Masterwork Armour": ("Rune Plate Melee", "Rune Platebody", 2),
    "Large Pouch": ("Air Mage", "Rune Pouch", 2),
    "Wicked Hood": ("Air Mage", "Air Rune", 2),
    "Life Transfer": ("Melee", "Slash", 2),
    "Darkness": ("Melee", "Ricochet", 2),
}
EXTRA = {   # the same card in a second deck, where it should work too (Life Transfer and Darkness: any deck)
    "Life Transfer": [("Ranged", "Longrange", 2), ("Air Mage", "Air Strike", 2)],
    "Darkness": [("Air Mage", "Protect from Missiles", 1), ("Ranged", "Mirror Shield", 1)],
    "Steel Skin": [("Air Mage", "Mystic Will", 2)],
}


# ---------------------------------------------------------------- running games
def game(decks, seed):
    g = ExGame(decks, [ExBot(seed * 2 + 1), ExBot(seed * 2 + 2)], seed=seed)
    g.run()
    return g


def _vs(args):
    deck, opp, n, base = args
    od = H[opp]
    w = 0
    ex = Counter()
    for s in range(n):
        for seat in (0, 1):
            ds = [None, None]
            ds[seat], ds[1 - seat] = deck, od
            g = game(ds, base + s)
            w += g.winner == seat
            ex.update(g.ex[seat])
    return w / (2 * n), ex


def rate(pool, deck, n, base=900_000):
    rs = pool.map(_vs, [(deck, o, n, base) for o in FIELD])
    ex = Counter()
    for _, e in rs:
        ex.update(e)
    return 100 * sum(r for r, _ in rs) / len(rs), ex


def test(n, only=None):
    with Pool() as pool:
        hosts = {}
        print(f"{'card':20s} {'host':12s} {'replaces':18s} {'k':>2s} {'pack':>6s} {'with':>6s} {'blank':>6s} {'new/copy':>8s} {'pack/copy':>9s}  used per game", flush=True)
        for card, spec in TESTS.items():
            if only and card not in only:
                continue
            for host, out, k in [spec] + EXTRA.get(card, []):
                if host not in hosts:
                    hosts[host] = rate(pool, H[host], n)[0]
                pk = hosts[host]
                w, ex = rate(pool, swap(H[host], {out: k}, {card: k}), n)
                bl, _ = rate(pool, swap(H[host], {out: k}, {"Blank": k}), n)
                games = 2 * n * len(FIELD)
                used = ", ".join(f"{a} {b / games:.2f}" for a, b in ex.items()) or "-"
                print(f"{card:20s} {host:12s} {out:18s} {k:2d} {pk:6.1f} {w:6.1f} {bl:6.1f} {(w - bl) / k:+8.1f} {(pk - bl) / k:+9.1f}  {used}", flush=True)


def smoke():
    same = 0
    from bot import HeuristicBot as HB
    for s in range(40):
        a, b = FIELD[s % len(FIELD)], FIELD[(s * 5 + 3) % len(FIELD)]
        g1 = Game([D[a], D[b]], [HB(2 * s + 1), HB(2 * s + 2)], seed=s); g1.run()
        g2 = ExGame([D[a], D[b]], [ExBot(2 * s + 1), ExBot(2 * s + 2)], seed=s); g2.run()
        same += (g1.winner, g1.turn, g1.players[0].lp, g1.players[1].lp) == (g2.winner, g2.turn, g2.players[0].lp, g2.players[1].lp)
    print(f"field decks, plain engine vs ExGame: {same}/40 games identical")
    for card, (host, out, k) in TESTS.items():
        deck = swap(H[host], {out: k}, {card: k})
        ex, wins, played = Counter(), 0, 0
        for s in range(30):
            g = game([deck, H[FIELD[s % len(FIELD)]]], 5000 + s)
            wins += g.winner == 0
            ex.update(g.ex[0])
            played += sum(1 for line in g.log if card in line)
        print(f"{card:20s} in {host:12s} {wins}/30 wins; {dict(ex)}")


if __name__ == "__main__":
    import os
    DARK = os.environ.get("DARK", DARK)
    cmd = sys.argv[1] if len(sys.argv) > 1 else "smoke"
    if cmd == "smoke":
        smoke()
    elif cmd == "test":
        test(int(sys.argv[2]) if len(sys.argv) > 2 else 60, set(sys.argv[3:]) or None)
