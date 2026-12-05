"""Levels: realm files, the realm list and the enemy logic tables.

A realm places the player, the people and a navigation network of bouys on a
hood.  Positions in maps.py are ground pixels (x, y) on the 2D background;
the realm uses 3D units where z = y / sin(45 deg) for the 45 degree view.
"""

import math
import os
import re

import numpy as np

import maps
from common import ROOT, forge

SIN45 = math.sin(math.radians(45))
NOT_WALKABLE = 0x100
BOUY_SPACING = 72
MAX_BOUYS = 250


def class_ids():
    """ClassIDType values parsed from thing.h, so names stay in sync."""
    with open(os.path.join(ROOT, "thing.h")) as f:
        src = f.read()
    body = src[src.index("CHoodID = 0"):src.index("TotalIDs")]
    names = re.findall(r"\b(C\w+ID)\b", body)
    ids = {n: i for i, n in enumerate(names)}
    ids["None"] = len(names)  # TotalIDs means "no weapon"
    return ids


# Person types (Personatorium::Index) used by the generated levels.
PERSON = {"grenader": 0, "rocketman": 1, "gunner": 2, "cop": 3, "miner": 4, "swat": 5,
          "military": 9, "construction": 10, "man": 11, "woman": 12}

# Stockpile item indices (CStockPile).
ITEM = {"bullets": 0, "grenades": 1, "cocktails": 2, "rockets": 3, "napalms": 4, "shells": 5, "fuel": 6,
        "mines": 7, "health": 8, "heatseekers": 9, "machinegun": 10, "launcher": 11, "shotgun": 12,
        "spraycannon": 13, "flamer": 14, "napalmer": 15, "doublebarrel": 17, "kevlar": 18, "backpack": 19}

# Enemy roster cycled over a map's enemy positions: (person, weapon, logic).
ROSTER = [
    ("gunner", "CMachineGunID", "hostile"),
    ("cop", "CPistolID", "hostile"),
    ("man", "None", "civilian"),
    ("grenader", "CGrenadeID", "hostile"),
    ("swat", "CShotGunID", "hostile"),
    ("woman", "None", "civilian"),
    ("construction", "CUziID", "hostile"),
    ("military", "CAutoRifleID", "hostile"),
    ("rocketman", "CRocketID", "hostile"),
    ("grenader", "CFirebombID", "hostile"),
    ("man", "None", "civilian"),
    ("miner", "CFirestreamID", "hostile"),
    ("rocketman", "CNapalmID", "hostile"),
    ("woman", "None", "civilian"),
]

PYLON_MEN = [("swat", "CShotGunID"), ("gunner", "CMachineGunID"), ("construction", "CUziID"), ("military", "CAutoRifleID")]

LOGIC = {
    # Fighters: hold position until the player gets close, then attack.
    "hostile": [
        "DUDE_HEALTH TARGET_DIST RECENTLY_SHOT -> SET_ACTION",
        "dead * * Guard",
        "* OffScreen * Guard",
        "* * true Engage",
        "* Far * Advance",
        "* Medium * Engage",
        "* Close * Engage",
        "* VeryClose * Engage",
    ],
    # Men placed at pylons: pop out from behind cover, or run and shoot
    # between two points; hide at a safety pylon when hurt.
    "pylon": [
        "PYLON_AVAIL TARGET_DIST MY_HEALTH -> SET_ACTION",
        "popout * * Popout",
        "runshoot * * Run&Shoot",
        "safety * low Hide",
        "* OffScreen * Guard",
        "* * * Engage",
    ],
    # Bystanders: wander the bouy network and panic once shooting starts.
    "civilian": [
        "RECENTLY_SHOT IS_PANIC -> SET_ACTION",
        "true * Panic",
        "* true Panic",
        "* * Walk",
    ],
}


def load_terrain(out, plan):
    W, H = plan["size"]
    raw = out.tmppath("hoods/%s.mp1.raw" % plan["name"])
    return np.fromfile(raw, dtype="<u2").reshape(H, W)


def walkable(terrain, x, y, margin=6):
    H, W = terrain.shape
    x0, x1 = int(x) - margin, int(x) + margin + 1
    y0, y1 = int(y) - margin, int(y) + margin + 1
    if x0 < 0 or y0 < 0 or x1 > W or y1 > H:
        return False
    return not np.any(terrain[y0:y1, x0:x1] & NOT_WALKABLE)


def nearest_walkable(terrain, x, y):
    """Move a placement to the closest walkable spot (spiral search)."""
    for r in range(0, 120, 4):
        for a in range(0, 360, 15 if r else 360):
            cx = x + r * math.cos(math.radians(a))
            cy = y + r * math.sin(math.radians(a))
            if walkable(terrain, cx, cy, 6):
                return cx, cy
    raise SystemExit("no walkable ground near (%d, %d)" % (x, y))


def clear_path(terrain, a, b):
    n = int(max(abs(b[0] - a[0]), abs(b[1] - a[1])) / 4) + 1
    for i in range(n + 1):
        t = i / n
        if not walkable(terrain, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 4):
            return False
    return True


def bouy_network(terrain):
    # The densest grid that fits the engine's bouy limit, so cluttered maps
    # still get bouys in their yards and alleys.
    for s in range(40, BOUY_SPACING + 1, 4):
        bouys, links = _bouy_grid(terrain, s)
        if len(bouys) <= MAX_BOUYS:
            return bouys, links
    return _bouy_grid(terrain, BOUY_SPACING)


def _bouy_grid(terrain, s):
    H, W = terrain.shape
    grid = {}
    for gy in range(int(H / s)):
        for gx in range(int(W / s)):
            x, y = s // 2 + gx * s, s // 2 + gy * s
            if walkable(terrain, x, y, 10):
                grid[(gx, gy)] = (x, y)
            else:
                # Nudge into a gap nearby (between fences, beside a car).
                for dx, dy in ((s // 4, 0), (-s // 4, 0), (0, s // 4), (0, -s // 4)):
                    if walkable(terrain, x + dx, y + dy, 8):
                        grid[(gx, gy)] = (x + dx, y + dy)
                        break
    keys = sorted(grid)
    pts = {k: grid[k] for k in keys}
    links = []
    for (gx, gy) in keys:
        for dx, dy in ((1, 0), (0, 1), (1, 1), (-1, 1)):
            n = (gx + dx, gy + dy)
            if n in pts and clear_path(terrain, pts[(gx, gy)], pts[n]):
                links.append(((gx, gy), n))
    # Keep only the largest connected group so every bouy is reachable.
    adj = {k: [] for k in pts}
    for a, b in links:
        adj[a].append(b)
        adj[b].append(a)
    seen, best = set(), []
    for k in pts:
        if k in seen:
            continue
        group, stack = [], [k]
        seen.add(k)
        while stack:
            c = stack.pop()
            group.append(c)
            for n in adj[c]:
                if n not in seen:
                    seen.add(n)
                    stack.append(n)
        if len(group) > len(best):
            best = group
    keep = set(best)
    return {k: pts[k] for k in pts if k in keep}, [l for l in links if l[0] in keep]


def z_of(y):
    return y / SIN45


def facing(frm, to):
    """Engine rotation in degrees: 0 faces +x, 90 faces -z (up the screen)."""
    return math.degrees(math.atan2(-(to[1] - frm[1]), to[0] - frm[0])) % 360


def write_logic(out):
    for name, rows in LOGIC.items():
        path = out.path("res/logics/%s.lgk" % name)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as f:
            f.write(("\r\n".join(rows) + "\r\n").encode())
    # The engine's default logic file for people placed without one.
    with open(out.path("res/logics/default.lgk"), "wb") as f:
        f.write(("\r\n".join(LOGIC["hostile"]) + "\r\n").encode())


def build_realm(out, plan, ids):
    spec, nb = write_spec(out, plan, ids)
    rel = "res/levels/single/%s.rlm" % plan["name"]
    os.makedirs(os.path.dirname(out.path(rel)), exist_ok=True)
    forge("realm", out.path(rel), spec)
    return rel, nb


def write_spec(out, plan, ids):
    """The realm as a text spec (tmp/realms/<name>.txt): what forge realm
    turns into the .rlm, and what the 3D game reads directly."""
    terrain = load_terrain(out, plan)
    bouys, links = bouy_network(terrain)
    keys = {k: i + 1 for i, k in enumerate(sorted(bouys))}
    px, py = nearest_walkable(terrain, *plan["player"])
    lines = ["hood %s 1.0" % plan["name"], "navnet Main"]
    for k in sorted(bouys):
        x, y = bouys[k]
        lines.append("bouy %d %.1f %.1f" % (keys[k], x, z_of(y)))
    for a, b in links:
        lines.append("link %d %d" % (keys[a], keys[b]))
    lines.append("dude %.1f %.1f %.1f" % (px, z_of(py), 0))
    hostiles = 0
    for i, (ex, ey) in enumerate(plan["enemies"]):
        ex, ey = nearest_walkable(terrain, ex, ey)
        who, weapon, logic = ROSTER[i % len(ROSTER)]
        pass
        lines.append("person %d %.1f %.1f %.1f res/logics/%s.lgk %d" % (
            PERSON[who], ex, z_of(ey), facing((ex, ey), (px, py)), logic, ids[weapon]))
    for (x, y), item, amount in plan.get("pickups", []):
        x, y = nearest_walkable(terrain, x, y)
        lines.append("powerup %.1f %.1f %d %d" % (x, z_of(y), ITEM[item], amount))
    for (x, y) in plan.get("barrels", []):
        x, y = nearest_walkable(terrain, x, y)
        lines.append("barrel %.1f %.1f" % (x, z_of(y)))
    # Pylons (CPylon) and the men who use them: Psycho's own maps only.
    pid = 0
    for i, pyl in enumerate(plan.get("pylons", [])):
        kind, pts = pyl[0], [nearest_walkable(terrain, *q) for q in pyl[1:]]
        for j, (x, y) in enumerate(pts):
            pid += 1
            nxt = pid + 1 if j + 1 < len(pts) else (pid - 1 if len(pts) > 1 else 0)
            lines.append("pylon %d %.1f %.1f %s %d" % (pid, x, z_of(y), kind, nxt))
        if kind in ("popout", "runshoot"):
            who, weapon = PYLON_MEN[i % len(PYLON_MEN)]
            x, y = pts[0]
            lines.append("person %d %.1f %.1f %.1f res/logics/pylon.lgk %d" % (
                PERSON[who], x, z_of(y), facing((x, y), (px, py)), ids[weapon]))
    # Dispensers (CDispenser) and the person each one copies.
    for (x, y), logic, parms, most, who, weapon in plan.get("dispensers", []):
        x, y = nearest_walkable(terrain, x, y)
        lines.append("dispenser %.1f %.1f %s %d %d %d %d %d %d %.1f res/logics/hostile.lgk %d" % (
            x, z_of(y), logic, *parms, most, PERSON[who], facing((x, y), (px, py)), ids[weapon]))
    # Sentry guns (CSentry): Psycho's own maps only, the classic realm
    # builder doesn't take them.
    for (x, y), weapon, rng, delay in plan.get("sentries", []):
        x, y = nearest_walkable(terrain, x, y)
        lines.append("sentry %.1f %.1f %.1f %s %d %d %d" % (x, z_of(y), facing((x, y), (px, py)), weapon, 32000, rng, delay))
    lines.append("goal 0 %d" % plan.get("kill_percent", 80))
    spec = out.tmppath("realms/%s.txt" % plan["name"])
    os.makedirs(os.path.dirname(spec), exist_ok=True)
    with open(spec, "w") as f:
        f.write("\n".join(lines) + "\n")
    return spec, len(bouys)


def build(out):
    ids = class_ids()
    write_logic(out)
    ini = []
    for n, plan in enumerate(maps.MAPS, 1):
        rel, nb = build_realm(out, plan, ids)
        ini += ["[Realm%d]" % n, "RealmEasy = %s" % rel, "RealmMedium = %s" % rel,
                "RealmHard = %s" % rel, "Title = %s" % plan.get("title", plan["name"]),
                "Bg = res/cutscene/%s.bmp" % plan["name"], "Text = %s" % plan.get("briefing", ""), ""]
    # Online co-op (WebCoop.cpp) plays the same maps; the engine warps one
    # player in per browser at the map's start point.
    for n, plan in enumerate(maps.MAPS, 1):
        rel = "res/levels/single/%s.rlm" % plan["name"]
        ini += ["[RealmCoopNet%d]" % n, "Realm = %s" % rel, "Title = %s" % plan.get("title", plan["name"]), ""]
    path = out.path("res/levels/postal_plus_realms.ini")
    with open(path, "w") as f:
        f.write("\n".join(ini))
