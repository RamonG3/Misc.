"""Build the Arena client: python web/build_arena.py  ->  web/dist/arena.html

One self-contained file, like dist/game.html: card data, art, fonts, spell and rune sounds, the engine and the bot are all
inlined. Run python web/arena_assets.py first when art or fonts change, and python web/arena_sounds.py when the
spell sounds do (this script runs each if its output is missing).
"""
import hashlib
import json
import os
import re
import subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
if not os.path.exists(os.path.join(HERE, "arena_assets.js")) or not os.path.exists(os.path.join(HERE, "arena_fonts.css")):
    subprocess.run(["python3", os.path.join(HERE, "arena_assets.py")], check=True)
if not os.path.exists(os.path.join(HERE, "arena_sounds.js")):
    subprocess.run(["python3", os.path.join(HERE, "arena_sounds.py")], check=True)

def read(name):
    return open(os.path.join(HERE, name)).read()


def engine_without_waiting(src):
    """engine.js with its async/await words taken out: the same rules, run synchronously, for the hard bot's playouts."""
    src = re.sub(r"\bawait\s+", "", re.sub(r"\basync\s+", "", src))
    return ("(function () {\n  var module = { exports: {} };\n  (function (window) {\n" + src +
            "\n  })({});\n  window.RSTCGSync = module.exports;\n})();")


def version_stamp():
    """The rules' version: the first 10 hex digits of sha256(engine.js + "\n" + cards.json), worked out exactly as
    server/build.js does for the online referee. The page sends it with every challenge; a mismatch means "update"."""
    raw = lambda f: open(os.path.join(HERE, f), "rb").read().replace(b"\r\n", b"\n")
    return hashlib.sha256(raw("engine.js") + b"\n" + raw("cards.json")).hexdigest()[:10]


src = open(os.path.join(HERE, "arena.src.html")).read()
data = json.load(open(os.path.join(HERE, "cards.json")))
parts = {
    "/*__FONTS__*/": open(os.path.join(HERE, "arena_fonts.css")).read(),
    "/*__DATA__*/": "window.RSTCG_DATA = " + json.dumps(data, separators=(",", ":")) + ";",
    "/*__ASSETS__*/": open(os.path.join(HERE, "arena_assets.js")).read(),
    "/*__ENGINE__*/": open(os.path.join(HERE, "engine.js")).read(),
    "/*__BOT__*/": open(os.path.join(HERE, "bot.js")).read(),
    "/*__SOUNDS__*/": read("arena_sounds.js"),
    # the recorded music (arena_music.py, from art/music); a page built without it plays only the synthesized songs
    "/*__MUSIC__*/": read("arena_music.js") if os.path.exists(os.path.join(HERE, "arena_music.js")) else "window.ARENA_MUSIC = {};",
    "/*__AUDIO__*/": open(os.path.join(HERE, "arena_audio.js")).read(),
    "/*__WIZ__*/": open(os.path.join(HERE, "deckwiz.js")).read(),
    "/*__DECKRULES__*/": read("deckrules.js"),
    "/*__REFEREE__*/": read("referee.js"),
    "/*__ONLINE__*/": read("online.js"),
    "/*__CLOUD__*/": read("cloudsave.js"),
    "/*__PACKS__*/": read("packs.js"),
    "/*__STORY__*/": read("story.js"),
    "/*__SKILLS__*/": read("skills.js"),
    "/*__TOURNEY__*/": read("tourney.js"),          # Tournament Mode's runner (after packs.js: its prizes)
    # the skills' icons and level-up jingles (arena_skills.py, from art/skills); a page built without them shows
    # a plain badge for an icon and plays the synthesized level-up fanfare
    "/*__SKILLART__*/": read("arena_skills.js") if os.path.exists(os.path.join(HERE, "arena_skills.js")) else "window.ARENA_SKILLS = {icons: {}, jingles: {}};",
    # the player portraits (arena_looks.py, from art/looks); a page built without them draws the old hooded stranger
    "/*__LOOKS__*/": read("arena_looks.js") if os.path.exists(os.path.join(HERE, "arena_looks.js")) else "window.ARENA_LOOKS = {};",
    "/*__VERSION__*/": "window.RSTCG_VERSION = %s;" % json.dumps(version_stamp()),
    "/*__ENGINESYNC__*/": engine_without_waiting(read("engine.js")),
    # the capes each bot deck may bring and its version of its list for each (export_cards.py, from bot_capes.py)
    "/*__BOTDECKS__*/": "window.RSTCG_BOT_DECKS = " + json.dumps(json.load(open(os.path.join(HERE, "bot_decks.json"))), separators=(",", ":")) + ";",
    "/*__BOTLEVELS__*/": read("bot_levels.js"),
}
for k, v in parts.items():
    assert src.count(k) == 1, k
    assert "</script" not in v.lower() and "</style" not in v.lower(), k
    src = src.replace(k, v)
os.makedirs(os.path.join(HERE, "dist"), exist_ok=True)
out = os.path.join(HERE, "dist", "arena.html")
open(out, "w").write(src)
sounds = json.loads(parts["/*__SOUNDS__*/"][len("window.ARENA_SOUNDS = "):-1])
skill_art = parts["/*__SKILLART__*/"]
jingles = skill_art.count("data:audio/")
looks = parts["/*__LOOKS__*/"].count("data:image/")
print(out, len(src) // 1024, "KB", "version", version_stamp(), "|", len(sounds), "recorded sounds (spells, runes and prayers)", "|", jingles, "level-up jingles", "|", looks, "portraits")
