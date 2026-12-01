"""The bots' capes: which capes each bot deck may bring, and the version of its list it brings for each.

Ramon (2026-11-30, BOT_CAPES_BRIEF.md): the bots bring more kinds of cape, and play towards the one they brought.
Each bot deck brings one of several capes (rolled evenly in the Arena), with a version of its list built for that
cape: the deck with a few cards swapped. The versions are hidden; you still face "Melee".

    VERSIONS[deck][cape] = None                    the deck's own list
    VERSIONS[deck][cape] = (cards out, cards in)   a version: the same deck with these cards swapped
    HARD                                           capes only Champion brings (Ramon: the only bot that can plan for
                                                   the Quest Point Cape)

export_cards.py writes them to web/bot_decks.json, which web/bot_levels.js reads (rollCape). They are kept out of
web/cards.json on purpose: they are the bots' lists alone, so the rules' version stamp (and the online server) never
change because of them. Each version was tuned in the JS engine against the bot field (BOT_CAPES_BRIEF.md has the
numbers): plausible capes only, each version near its deck's own win rate, one usually best.
"""

HARD = {"Quest Point Cape"}

# The quest package that lets a deck reach 6 QP (two quests, each finished once per duel).
_QUESTS = {"Romeo & Juliet": 3, "Goblin Diplomacy": 2, "Sheep Shearer": 2, "Vampyre Slayer": 2, "Demon Slayer": 2,
           "The Restless Ghost": 1}

VERSIONS = {
    # ---------- the starters ----------
    "Melee": {
        "Attack Cape": None,
        "Smithing Cape": ({"Crush": 1, "Stab": 1, "Ricochet": 1}, {"Mithril Bar": 2, "Doric": 1}),
        "Prayer Cape": ({"Burst of Strength": 2, "Crush": 1, "Ricochet": 1, "Stab": 1},
                        {"Piety": 2, "Redemption": 1, "Smite": 1, "Brother Jered": 1}),
        "Quest Point Cape": ({"Crush": 1, "Stab": 2, "Ricochet": 2, "Gunnar's Crusade": 1, "Wilderness": 1, "Bronze Dagger": 2,
                              "Burst of Strength": 2, "Smith's Hammer": 1, "Bronze Mace": 1, "Slash": 1},
                             {**_QUESTS, "Lobster": 2}),
    },
    "Ranged": {
        "Defence Cape": None,
        "Ranged Cape": None,
        "Woodcutting Cape": ({"Longrange": 2, "Tinderbox": 1}, {"Willow Logs": 2, "Lowe": 1}),
        "Cooking Cape": ({"Longrange": 2, "Tinderbox": 1, "Sharp Eye": 2, "Mirror Shield": 1},
                         {"Shrimp": 2, "Lobster": 1, "Swordfish": 2, "Karambwan": 1}),
        "Quest Point Cape": ({"Longrange": 2, "Tinderbox": 1, "Grand Exchange": 1, "Mirror Shield": 1, "Sharp Eye": 2, "Rapid": 1,
                              "Shortbow": 1, "Bronze Arrows": 1},
                             {"Romeo & Juliet": 3, "Sheep Shearer": 2, "Ernest the Chicken": 2, "The Restless Ghost": 1,
                              "Cook's Assistant": 1, "Lobster": 1}),
    },
    "Air Mage": {
        "Magic Cape": None,
        "Runecrafting Cape": ({"Mystic Will": 2, "Tinderbox": 1}, {"Air Rune": 2, "Archmage Sedridor": 1}),
        "Prayer Cape": ({"Mystic Will": 2, "Tinderbox": 1}, {"Augury": 2, "Brother Jered": 1}),
    },
    "Necromancy": {
        "Necromancy Cape": None,
        "Runecrafting Cape": None,
        "Defence Cape": ({"Decay": 2, "Wooden Shield": 2, "Rasial's Greed": 1},
                         {"Bone Shield": 1, "Kiteshield": 2, "Horvik": 1, "Anti-dragon Shield": 1}),
        "Prayer Cape": ({"Decay": 2, "Rasial's Greed": 1}, {"Accelerated Decay": 2, "Brother Jered": 1}),
        "Quest Point Cape": ({"Decay": 2, "Rasial's Greed": 1, "City of Um": 1, "Mirror Shield": 1, "Wooden Shield": 2,
                              "Protect from Melee": 1, "Touch of Death": 2},
                             {"Romeo & Juliet": 3, "Sheep Shearer": 3, "Rune Mysteries": 2, "Ernest the Chicken": 2}),
    },
    # ---------- the tournament decks ----------
    "Lean Melee": {
        "Attack Cape": None,
        "Smithing Cape": None,
        "Defence Cape": ({"Stab": 2, "Bronze Dagger": 2, "Burst of Strength": 1},
                         {"Kiteshield": 1, "Anti-dragon Shield": 2, "Horvik": 1, "Wooden Shield": 1}),
        "Quest Point Cape": ({"Stab": 4, "Burst of Strength": 3, "Bronze Dagger": 2, "Slash": 2, "Parry": 1, "Wooden Shield": 1},
                             {**_QUESTS, "Lobster": 1}),
    },
    "Lean Mage": {
        "Magic Cape": None,
        "Runecrafting Cape": None,
        "Prayer Cape": ({"Air Strike": 2, "Banker": 1}, {"Augury": 2, "Brother Jered": 1}),
    },
    "Lean Ranged": {
        "Ranged Cape": None,
        "Woodcutting Cape": None,
        "Defence Cape": ({"Longrange": 1, "Ricochet": 1}, {"Anti-dragon Shield": 1, "Horvik": 1}),
    },
    "Smoke Mage": {
        "Magic Cape": None,
        "Runecrafting Cape": None,
        "Prayer Cape": ({"Air Strike": 3, "Wooden Shield": 1, "Fire Strike": 1}, {"Augury": 4, "Brother Jered": 1}),
    },
    "Thrown Ranged": {
        "Smithing Cape": None,
        "Ranged Cape": None,
        "Prayer Cape": ({"Bronze Darts": 2, "Longrange": 1}, {"Rigour": 1, "Smite": 1, "Brother Jered": 1}),
    },
    "Mage/Ranged+": {     # the hybrid leans towards the style of the cape it brought
        "Magic Cape": ({"Willow Shortbow": 2, "Bronze Arrows": 2, "Rapid": 2, "Sharp Eye": 1},
                       {"Air Battlestaff": 3, "Augury": 2, "Air Rune": 2}),
        "Ranged Cape": ({"Air Strike": 4, "Air Bolt": 2, "Wizards' Tower": 1, "Rune Pouch": 2},
                        {"Magic Shortbow": 3, "Willow Logs": 3, "Rapid": 2, "Sharp Eye": 1}),
    },
    "Mage/Melee+": {
        "Magic Cape": None,
        "Attack Cape": None,
        "Prayer Cape": ({"Air Strike": 2, "Wizards' Tower": 1, "Wooden Shield": 1, "Mirror Shield": 1},
                        {"Smite": 2, "Piety": 2, "Augury": 1}),
    },
    "Melee/Ranged+": {
        "Attack Cape": None,
        "Ranged Cape": None,
        "Defence Cape": ({"Bronze Scimitar": 2, "Sharp Eye": 1, "Ricochet": 1},
                         {"Shieldbow": 1, "Kiteshield": 1, "Anti-dragon Shield": 1, "Horvik": 1}),
    },
    "Melee/Thrown": {
        "Smithing Cape": None,
        "Attack Cape": None,
        "Ranged Cape": None,
    },
    "Lean Necrotic": {
        "Necromancy Cape": None,
        "Prayer Cape": ({"City of Um": 1, "Wooden Shield": 1}, {"Accelerated Decay": 1, "Brother Jered": 1}),
        "Runecrafting Cape": None,
    },
    "Skeleton Melee": {
        "Necromancy Cape": ({"Bronze Scimitar": 2, "Stab": 2, "Burst of Strength": 1},
                            {"Skeleton Warrior": 1, "Ectoplasm": 2, "Necromancy Ritual": 2}),
        "Attack Cape": None,
        "Smithing Cape": None,
    },
    "Zombie Ranged": {
        "Necromancy Cape": ({"Bronze Arrows": 2, "Longrange": 2, "Sharp Eye": 1, "Ricochet": 1},
                            {"Putrid Zombie": 1, "Ectoplasm": 2, "Necromancy Ritual": 2, "Skull Lantern": 1}),
        "Ranged Cape": None,
        "Woodcutting Cape": None,
    },
    "Ghost Mage": {
        "Magic Cape": None,
        "Necromancy Cape": ({"Air Strike": 2, "Wizards' Tower": 2, "Wooden Shield": 2, "Rune Pouch": 1, "Mirror Shield": 1,
                             "Air Blast": 1},
                            {"Vengeful Ghost": 2, "Ectoplasm": 2, "Skull Lantern": 1, "Necromancy Ritual": 2, "Death Rune": 2}),
        "Runecrafting Cape": None,
    },
}


def swap(deck, out, add):
    """The deck with `out` taken out and `add` put in."""
    d = dict(deck)
    for n, k in out.items():
        assert d.get(n, 0) >= k, f"no {k} x {n} to take out"
        d[n] -= k
        if not d[n]:
            del d[n]
    for n, k in add.items():
        d[n] = d.get(n, 0) + k
    return d


def build(decks, capes):
    """Every bot deck's capes as a list: [{cape, cards?, hard?}], in VERSIONS' order. `decks` is {name: cards} (the
    exported lists), `capes` the cape names. A deck not in VERSIONS brings its own `capes` list, unchanged."""
    out = {}
    for name, vs in VERSIONS.items():
        assert name in decks, name
        rows = []
        for cape, change in vs.items():
            assert cape in capes, cape
            row = {"cape": cape}
            if change is not None:
                row["cards"] = swap(decks[name], *change)
            if cape in HARD:
                row["hard"] = True
            rows.append(row)
        assert any(not r.get("hard") for r in rows), name
        out[name] = rows
    return out
