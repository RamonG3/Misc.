"""The skill level exclusives' rules (2026-11-29, EXCLUSIVES_BRIEF.md), one scripted situation each, in the Python
engine. Prints JSON; web/test/exclusive_rules.js prints the same from engine.js.
`node web/test/exclusive_rules.js --compare` runs both and diffs them."""
import json, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
from engine import Game  # noqa: E402
from cards import CARDS  # noqa: E402


class Rec:
    """Takes the first action of `plan` that is legal (else draws), and writes down what was legal."""
    def __init__(self, plan=(), react=None):
        self.plan, self.seen, self.reacted = list(plan), [], []
        self._react = react

    def choose(self, g, i, legal):
        keys = sorted("/".join("" if x is None else str(x) for x in a) for a in legal)
        self.seen.append(keys)
        for want in self.plan:
            for a in legal:
                if "/".join("" if x is None else str(x) for x in a) == want:
                    self.plan.remove(want)
                    return a
        return ("draw",)

    def discard_choice(self, g, i):
        return sorted(g.players[i].hand)[0]

    def react(self, g, j, amount, style, src, opts):
        self.reacted.append(sorted(opts))
        return self._react if self._react in opts else None


def fresh(loc=None, agents=(None, None)):
    g = Game([{"Bronze Bar": 60}, {"Bronze Bar": 60}], list(agents), seed=3)
    for q in g.players:
        q.hand, q.deck, q.discard = [], ["Bronze Bar"] * 20, ["Bronze Bar"] * 10
        q.materials.clear()
    g.location = loc
    g.turn = 4
    return g, g.players[0], g.players[1]


def snap(g):
    out = {"loc": g.location}
    for k, q in enumerate(g.players):
        out[f"p{k}"] = {"lp": q.lp, "weapon": q.weapon and {"name": q.weapon["name"], "dur": q.weapon["dur"]},
                        "shield": q.shield and {"name": q.shield["name"], "soak": q.shield["soak"]},
                        "ammo": q.ammo and {"card": q.ammo["card"], "shots": q.ammo["shots"]},
                        "armor": q.armor, "buff": q.buff, "hand": sorted(q.hand), "discard": sorted(q.discard),
                        "mats": {m: n for m, n in sorted(q.materials.items()) if n},
                        "lost": q.lost_actions, "bound": q.bound, "cake": [q.cake_left, q.cake_heal],
                        "pie": q.pie_turns, "lt": q.lt_bonus, "furnace": q.furnace_used,
                        "cape": {c: n for c, n in sorted(q.cape_prog.items()) if n}}
    return out


def norm(p, card):
    """After eating: healing took random cards from the discard (each engine its own dice), so set the piles to
    what both engines agree on: the food in the discard, Bronze Bars everywhere else."""
    p.deck = ["Bronze Bar"] * len(p.deck)
    p.discard = [card] + ["Bronze Bar"] * (len(p.discard) - (0 if card not in p.discard else 1)) if p.discard or card else p.discard


def acts(g, i, name):
    return sorted("" if a[2] is None else a[2] for a in g._card_actions(i, CARDS[name], False))


def run():
    R = {}
    # Battleaxes: two-handed (the shield goes), no shield while it's held; Slash and Crush take them
    g, p, o = fresh()
    p.materials.update({"Bronze Bar": 1, "Mithril Bar": 2})
    p.shield = {"name": "Kiteshield", "soak": 8}
    R["axe_legal"] = acts(g, 0, "Mithril Battleaxe")
    g._apply_card(0, "Mithril Battleaxe", None)
    R["axe"] = snap(g)
    R["axe_shield"] = acts(g, 0, "Mithril Towershield")
    R["axe_slash"], R["axe_crush"] = acts(g, 0, "Slash"), acts(g, 0, "Crush")
    g._apply_card(0, "Slash", None)
    R["axe_slashed"] = snap(g)
    # Towershields cost bars in play
    g, p, o = fresh()
    R["tower_none"] = acts(g, 0, "Rune Towershield")
    p.materials.update({"Rune Bar": 1})
    R["tower_rune"] = acts(g, 0, "Rune Towershield")
    g._apply_card(0, "Rune Towershield", None)
    g.deal(1, 18, "melee", "weapon", unreactable=True)
    R["tower_hit"] = snap(g)
    # Ava's Attractor: a bow with arrows (or its own shots), +3
    g, p, o = fresh()
    R["ava_nobow"] = acts(g, 0, "Ava's Attractor")
    p.weapon = {"name": "Shortbow", "dur": None, "energy": 0}
    p.ammo = {"card": "Mithril Arrows", "bonus": 3, "shots": 1, "tier": 2}
    R["ava_bow"] = acts(g, 0, "Ava's Attractor")
    g._apply_card(0, "Ava's Attractor", None)
    R["ava"] = snap(g)
    R["ava_free"] = g.is_free(0, ("play", "Ava's Attractor", None), 0)
    # Weaken: 5 damage and a lost action (twice in a turn: still one); Bind: 8 damage, no weapon attacks next turn
    g, p, o = fresh()
    p.materials.update({"Chaos Rune": 1, "Air Rune": 3})
    g._apply_card(0, "Weaken", None)
    g._apply_card(0, "Weaken", None)
    R["weaken"] = snap(g)
    g._apply_card(0, "Bind", None)
    R["bind"] = snap(g)
    # Bind and Weaken on the opponent's turn: what they may do, and how many actions they get
    rec = Rec(plan=["play/Slash/", "play/Mithril Battleaxe/"])
    g, p, o = fresh(agents=(None, rec))
    o.hand = ["Slash", "Mithril Battleaxe", "Rapid"]
    o.materials.update({"Bronze Bar": 1, "Mithril Bar": 2})
    o.weapon = {"name": "Mithril Scimitar", "dur": 3, "energy": 2, "played": 0}
    o.bound, o.lost_actions = True, 1
    g.active = 1
    g.turn = 5
    g.play_turn()
    R["bound_turn"] = {"seen": rec.seen, "after": snap(g), "turn": g.turn}
    rec = Rec()
    g, p, o = fresh(agents=(None, rec))
    o.weapon = {"name": "Mithril Scimitar", "dur": 3, "energy": 2, "played": 0}
    g.active, g.turn = 1, 5
    g.play_turn()
    R["free_turn"] = {"seen": rec.seen, "turn": g.turn}
    # Steel Skin: damage you take -2, any style but none; elite (3 turns)
    g, p, o = fresh()
    g._apply_card(1, "Steel Skin", None)
    R["steel"] = [g.compute_damage(0, 10, s) for s in ("melee", "ranged", "magic", "necrotic", "none")] + [g.compute_damage(0, 1, "melee")]
    R["steel_snap"] = snap(g)
    # Protect Item: the killing blow leaves 3 cards; not twice a round, not in the Duel Arena
    for k, loc in enumerate((None, "Duel Arena", "Lumbridge")):
        g, p, o = fresh(loc)
        o.hand = ["Protect Item"]
        o.deck = ["Bronze Bar"] * 6
        g.deal(0, 9, "melee", "weapon", unreactable=True)
        R[f"protect_{k}"] = {"snap": snap(g), "winner": g.winner}
    g, p, o = fresh()
    o.hand = ["Protect Item"]
    o.deck = ["Bronze Bar"] * 6
    o.reacted_round = g.turn // 2
    g.deal(0, 9, "melee", "weapon", unreactable=True)
    R["protect_reacted"] = {"snap": snap(g), "winner": g.winner}
    g, p, o = fresh()
    o.hand = ["Protect Item"]
    o.deck = ["Bronze Bar"] * 2
    g.deal(0, 9, "melee", "weapon", unreactable=True)
    R["protect_two"] = {"snap": snap(g), "winner": g.winner}
    # Cake: 2 now, 2 at the start of each of the next two turns; Wild Pie: +2 on the next Ranged attack, this turn or next
    rec = Rec()
    g, p, o = fresh(agents=(rec, rec))
    p.deck = ["Bronze Bar"] * 20
    g.active, g.turn = 0, 4
    g._apply_card(0, "Cake", None)
    norm(p, "Cake")
    a = snap(g)
    seen = [a["p0"]["lp"]]
    for _ in range(3):
        g.active = 0
        g.play_turn()
        seen.append([g.players[0].lp, g.players[0].cake_left])
    R["cake"] = [a, seen]
    g, p, o = fresh()
    p.weapon = {"name": "Shortbow", "dur": None, "energy": 0}
    p.ammo = {"card": None, "bonus": 0, "shots": 4, "tier": 1}
    g._apply_card(0, "Wild Pie", None)
    norm(p, "Wild Pie")
    R["pie_bonus"] = [g.attack_bonus(0, "ranged", "bow"), g.attack_bonus(0, "melee", "weapon"), g.attack_bonus(0, "ranged", "punch")]
    g.shoot(0)
    R["pie_shot"] = snap(g)
    R["pie_after"] = g.attack_bonus(0, "ranged", "bow")
    rec = Rec()
    g, p, o = fresh(agents=(rec, rec))
    p.weapon = {"name": "Shortbow", "dur": None, "energy": 0}
    g._apply_card(0, "Wild Pie", None)
    out = []
    for _ in range(2):
        g.active = 0
        g.play_turn()
        out.append([g.players[0].pie_turns, g.attack_bonus(0, "ranged", "bow")])
    R["pie_expires"] = out
    # Hatchets and the Massive Pouch: every choice of logs (runes) from the deck
    g, p, o = fresh()
    p.deck = ["Willow Logs", "Normal Logs", "Willow Logs", "Bronze Bar", "Yew Logs", "Air Rune", "Fire Rune", "Fire Rune", "Death Rune"]
    R["hatchet_m"], R["hatchet_r"], R["pouch_l"] = acts(g, 0, "Mithril Hatchet"), acts(g, 0, "Rune Hatchet"), acts(g, 0, "Massive Pouch")
    g._apply_card(0, "Rune Hatchet", "Normal Logs|Willow Logs|Willow Logs")
    g._apply_card(0, "Massive Pouch", "Air Rune|Fire Rune")
    R["gathered"] = snap(g)
    R["gather_short"] = [acts(g, 0, "Mithril Hatchet"), acts(g, 0, "Massive Pouch")]
    p.deck = ["Bronze Bar"]
    R["gather_none"] = [acts(g, 0, "Mithril Hatchet"), acts(g, 0, "Massive Pouch")]
    # Blast Furnace: the first bar each turn is free, outside the cap; other materials and the second bar are not
    g, p, o = fresh("Blast Furnace")
    bar, log = ("play", "Mithril Bar", None), ("play", "Normal Logs", None)
    R["furnace"] = [g.is_free(0, bar, 3), g.is_free(0, log, 0), list(g.spend(0, bar, 2, 3)), g.is_free(0, bar, 0),
                    list(g.spend(0, bar, 2, 0)), g.is_free(1, bar, 0)]
    g, p, o = fresh()
    R["no_furnace"] = [g.is_free(0, bar, 0), list(g.spend(0, bar, 2, 0))]
    # Masterwork Armour
    g, p, o = fresh()
    o.armor = "Masterwork Armour"
    p.armor = "Masterwork Armour"
    R["masterwork"] = [g.compute_damage(0, 10, s, src="weapon") for s in ("melee", "ranged", "magic", "necrotic")]
    # the Wicked Hood: one rune of any kind, wherever it's short, but never a bar
    g, p, o = fresh()
    p.materials.update({"Wicked Hood": 1, "Chaos Rune": 1, "Air Rune": 1})
    R["hood"] = [p.meets(CARDS["Weaken"].req), p.meets(CARDS["Bind"].req), p.meets((("Death Rune", 1), ("Chaos Rune", 1))),
                 p.meets((("Death Rune", 2),)), p.meets((("Bronze Bar", 1),)), p.family_count("rune"), p.family_count("any"),
                 acts(g, 0, "Weaken"), acts(g, 0, "Bind")]
    # Life Transfer: needs a weapon with durability (or a bow with arrows) and more deck than it costs
    g, p, o = fresh()
    R["lt_none"] = acts(g, 0, "Life Transfer")
    p.weapon = {"name": "Mithril Scimitar", "dur": 1, "energy": 0, "played": 0}
    R["lt_sword"] = acts(g, 0, "Life Transfer")
    g._apply_card(0, "Life Transfer", None)
    a = snap(g)
    b = g.attack_bonus(0, "melee", "weapon")
    g.do_swing(0, "melee")
    R["lt"] = [a, b, snap(g), g.attack_bonus(0, "melee", "weapon")]
    g, p, o = fresh()
    p.weapon = {"name": "Shortbow", "dur": None, "energy": 0}
    p.ammo = {"card": None, "bonus": 0, "shots": 1, "tier": 1}
    g._apply_card(0, "Life Transfer", None)
    R["lt_bow"] = snap(g)
    p.deck = ["Bronze Bar"] * 2
    R["lt_short"] = acts(g, 0, "Life Transfer")
    # Darkness: blocks an attack of any style, once a round; not a Punch; not in the Duel Arena
    out = {}
    for style in ("melee", "ranged", "magic", "necrotic"):
        rec = Rec(react="Darkness")
        g, p, o = fresh(agents=(None, rec))
        o.hand = ["Darkness", "Protect from Melee"]
        dealt = g.deal(0, 9, style, "weapon")
        out[style] = [rec.reacted, dealt, snap(g)["p1"]["lp"], sorted(o.hand)]
    rec = Rec(react="Darkness")
    g, p, o = fresh(agents=(None, rec))
    o.hand = ["Darkness"]
    g.deal(0, 2, "melee", "punch", ignore_armor=True, ignore_prayer=True)
    out["punch"] = rec.reacted
    g, p, o = fresh("Duel Arena", agents=(None, rec))
    o.hand = ["Darkness"]
    g.deal(0, 9, "magic", "spell")
    out["arena"] = [rec.reacted, o.lp]
    R["darkness"] = out
    return R


if __name__ == "__main__":
    print(json.dumps(run(), sort_keys=True))
