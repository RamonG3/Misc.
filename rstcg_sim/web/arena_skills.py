"""Pack the skills' icons and level-up jingles for the Arena: python web/arena_skills.py  ->  web/arena_skills.js

Ramon's files in art/skills/ (SKILLS_BRIEF.md, 2026-11-29; kept out of the repo, like the art):
  <Skill>_detail.png                    the skill's icon (RS3's), about 100-125 px, see-through
  <Skill>_Level_Up!_(1-49).ogg          the jingle for levels 2-49
  <Skill>_Level_Up!_(50-...).ogg        the jingle from level 50 (Ramon: every skill switches at 50, Necromancy too,
                                        whatever its files are called: (1-98) is its low one, (99-120) its high one)

The icons are shrunk to ICON px (on their longer side) and inlined as PNG. Each jingle is converted once to a small
mono MP3 in art/skills/game/ (as arena_sounds.py does, so Safari plays it), brought to one loudness (TARGET dB mean:
as recorded they range from -14 to -26), and inlined. Never cut short (Ramon): the whole jingle is kept. ffmpeg is
only needed for a jingle that is new or has changed; run this on Ramon's PC (the MP3s made there are the ones that
ship), then python web/build_arena.py.

    python web/arena_skills.py
    RSTCG_SKILLS=some/folder python web/arena_skills.py      # another folder (the tests use made-up files)
"""
import base64
import io
import json
import os
import re
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SRC = os.environ.get("RSTCG_SKILLS", os.path.join(ROOT, "art", "skills"))
GAME = os.path.join(SRC, "game")
OUT = os.path.join(HERE, "arena_skills.js")
SKILLS = ["Attack", "Defence", "Ranged", "Prayer", "Magic", "Necromancy", "Runecrafting", "Smithing", "Woodcutting", "Cooking"]
ICON = 96
TARGET = -20.0          # dB, mean volume of every jingle once packed (the page sets one volume for them all)
MONO = "pan=mono|c0=0.5*c0+0.5*c1"
TRIM = "silenceremove=start_periods=1:start_threshold=-60dB"
ENCODE = ["-codec:a", "libmp3lame", "-q:a", "5", "-map_metadata", "-1", "-id3v2_version", "0", "-fflags", "+bitexact", "-flags:a", "+bitexact"]
LOW = re.compile(r"\(1-(49|98)\)")       # the low jingle's file name; the other one is the high


def mean_db(path):
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", path, "-af", MONO + ",volumedetect", "-f", "null", "-"],
                       capture_output=True, text=True)
    m = re.search(r"mean_volume:\s*(-?[\d.]+) dB", r.stderr)
    if not m:
        raise SystemExit(f"ffmpeg couldn't measure {path}")
    return float(m.group(1))


def mp3(src, key):
    """The jingle as packed: art/skills/game/<key>.mp3, made again only when the source or the settings change."""
    os.makedirs(GAME, exist_ok=True)
    out = os.path.join(GAME, key + ".mp3")
    stamp = out + ".src"
    st = os.stat(src)
    want = json.dumps([os.path.basename(src), st.st_size, int(st.st_mtime), TARGET, MONO, TRIM] + ENCODE)
    if os.path.exists(out) and os.path.exists(stamp) and open(stamp).read() == want:
        return open(out, "rb").read()
    if not shutil.which("ffmpeg"):
        raise SystemExit(f"{key}: ffmpeg is needed to convert {src} (run this on the PC)")
    gain = TARGET - mean_db(src)
    subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", src,
                    "-af", f"{MONO},{TRIM},volume={gain:.2f}dB,alimiter=limit=0.97:level=disabled"] + ENCODE + [out], check=True)
    open(stamp, "w").write(want)
    return open(out, "rb").read()


def icon(path):
    from PIL import Image
    im = Image.open(path).convert("RGBA")
    k = ICON / max(im.size)
    if k < 1:
        im = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "PNG", optimize=True)
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


def main():
    if not os.path.isdir(SRC):
        raise SystemExit(f"no {SRC}: put Ramon's skill icons and jingles there")
    files = os.listdir(SRC)
    icons, jingles, missing = {}, {}, []
    for s in SKILLS:
        pic = next((f for f in files if f.lower() == f"{s.lower()}_detail.png"), None)
        if pic:
            icons[s] = icon(os.path.join(SRC, pic))
        else:
            missing.append(f"{s} icon")
        tunes = sorted(f for f in files if f.lower().startswith(f"{s.lower()}_level_up") and f.lower().endswith(".ogg"))
        lo = next((f for f in tunes if LOW.search(f)), None)
        hi = next((f for f in tunes if f != lo), None)
        for which, f in (("lo", lo), ("hi", hi)):
            if not f:
                missing.append(f"{s} jingle ({which})")
                continue
            data = mp3(os.path.join(SRC, f), f"{s}_{which}")
            jingles.setdefault(s, {})[which] = "data:audio/mpeg;base64," + base64.b64encode(data).decode()
    text = "window.ARENA_SKILLS = " + json.dumps({"icons": icons, "jingles": jingles}, separators=(",", ":")) + ";"
    open(OUT, "w").write(text)
    n = sum(len(v) for v in jingles.values())
    print(f"{OUT}: {len(icons)} icons, {n} jingles, {len(text) // 1024} KB" + (f" | missing: {', '.join(missing)}" if missing else ""))


if __name__ == "__main__":
    main()
