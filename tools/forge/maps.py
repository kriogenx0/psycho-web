"""Level plans.

Each plan describes one hood (its painted layout) and the realm placed on it.
All coordinates are background pixels: x to the right, y down the screen, on
the ground plane.  Rectangles are (x0, y0, x1, y1) with y1 the south edge.
"""

import random as _random

import winding as _winding


_NEAR = {}


def _near_road(plan, margin):
    """Pixels within a winding road's width and walks (plus margin)."""
    import numpy as np
    key = (plan["name"], len(plan.get("winding", [])))
    if key not in _NEAR:
        # How far each pixel is outside the nearest road's edge.
        W, H = plan["size"]
        yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
        out = np.full((H, W), np.inf, np.float32)
        for r in plan.get("winding", []):
            d, _ = _winding.field(r["points"], xx, yy)
            out = np.minimum(out, d - (r.get("width", 64) / 2 + r.get("walk", 18)))
        _NEAR[key] = out
    return _NEAR[key] < margin


def _scatter(plan, kinds, n, seed, gap=16, margin=8, allow_lots=False, area=None):
    """Drop n things of the given kinds where nothing else stands: off the
    roads and walks, clear of buildings, hedges, fences, cars, earlier props,
    and (unless allow_lots) the paved lots."""
    rnd = _random.Random(seed)
    W, H = plan["size"]
    blocked = []
    for key in ("buildings", "hedges", "fences"):
        blocked += [b["rect"] for b in plan.get(key, [])]
    blocked += [p["rect"] for p in plan.get("props", []) if "rect" in p]
    if not allow_lots:
        blocked += [l["rect"] for l in plan.get("lots", [])]
    for c in plan.get("cars", []):
        x, y = c["pos"]
        w, d = c.get("size", (70, 34))
        blocked.append((x, y - d, x + w, y))
    taken = [p["pos"] for p in plan.get("props", []) if "pos" in p] + [t["pos"] for t in plan.get("trees", [])]
    import numpy as np
    out = []
    tries = 0
    while len(out) < n and tries < n * 60:
        tries += 1
        x0, y0, x1, y1 = area or (20, 20, W - 20, H - 20)
        x, y = rnd.uniform(x0, x1), rnd.uniform(y0, y1)
        if any(bx0 - margin < x < bx1 + margin and by0 - margin < y < by1 + margin for bx0, by0, bx1, by1 in blocked):
            continue
        if any((x - tx) ** 2 + (y - ty) ** 2 < gap * gap for tx, ty in taken):
            continue
        if _near_road(plan, margin)[min(H - 1, int(y)), min(W - 1, int(x))]:
            continue
        k = rnd.choice(kinds)
        out.append({"kind": k, "pos": (round(x), round(y))})
        taken.append((x, y))
    return out


MAPLE_COURT = {
    "name": "maple",
    "title": "Maple Court",
    "briefing": "A tangle of streets, yards and junk. Somebody here wants you gone.",
    "size": (1280, 1024),
    "seed": 11,
    # A main road snaking from west to east, a lane winding down from the
    # north and a loop dropping south.
    "winding": [
        {"points": [(-20, 320), (170, 290), (330, 370), (450, 510), (620, 560), (780, 500), (930, 555),
                    (1060, 690), (1300, 740)], "width": 64, "walk": 16},
        {"points": [(700, -20), (650, 110), (740, 240), (690, 380), (780, 500)], "width": 52, "walk": 14},
        {"points": [(450, 510), (390, 680), (470, 840), (640, 900), (780, 1044)], "width": 52, "walk": 14},
        # Dirt tracks linking the pockets.
        {"points": [(240, 250), (300, 200), (470, 250), (560, 300), (690, 380)], "width": 22, "surface": "dirt"},
        {"points": [(820, 820), (900, 780), (1000, 760), (1120, 790)], "width": 20, "surface": "dirt"},
        {"points": [(200, 600), (240, 640), (300, 660), (390, 680)], "width": 20, "surface": "dirt"},
        {"points": [(1000, 310), (1060, 340), (1130, 350), (1260, 350)], "width": 20, "surface": "dirt"},
    ],
    "roads": [],
    "sidewalks": [],
    "lots": [
        {"rect": (800, 330, 990, 440)},           # market parking
        {"rect": (540, 640, 820, 820)},           # the work yard
        {"rect": (40, 880, 200, 990)},            # body shop forecourt
    ],
    "walks": [],
    "drives": [],
    "paths": [{"rect": (240, 180, 254, 250)}, {"rect": (1100, 950, 1114, 1010)}],
    "beds": [{"rect": (60, 170, 200, 178)}, {"rect": (300, 150, 420, 158)}],
    "crosswalks": [],
    "manholes": [(250, 320), (620, 555), (1000, 610), (700, 300), (420, 700)],
    "props": [
        # Rubble ridges that split the map into pockets.
        {"kind": "ridge", "points": [(330, 600), (300, 560), (330, 460)], "r": 11},
        {"kind": "ridge", "points": [(860, 650), (960, 690), (1000, 740)], "r": 12},
        {"kind": "ridge", "points": [(1200, 40), (1260, 120)], "r": 12},
        {"kind": "ridge", "points": [(470, 960), (520, 990), (600, 1000)], "r": 10},
        {"kind": "ridge", "points": [(20, 280), (60, 260)], "r": 10},
        {"kind": "barrier", "rect": (840, 450, 960, 458)},
        {"kind": "barrier", "rect": (560, 630, 640, 638)},
        {"kind": "barrier", "rect": (1180, 760, 1188, 820)},
    ],
    "lights": [
        {"pos": (300, 420)}, {"pos": (560, 610)}, {"pos": (760, 180)}, {"pos": (880, 610)},
        {"pos": (1100, 650)}, {"pos": (520, 860)}, {"pos": (140, 250)},
    ],
    "buildings": [
        # North west.
        {"rect": (40, 60, 220, 170), "height": 70, "wall": "sand", "roof": "brick", "door": 130},
        {"rect": (290, 40, 440, 150), "height": 64, "wall": "blue", "roof": "asphalt", "door": 365},
        {"rect": (470, 150, 590, 240), "height": 40, "wall": "gray", "roof": "asphalt", "flat": True, "door": 530},
        # North east: the market and a liquor store.
        {"rect": (830, 120, 1110, 300), "height": 96, "wall": "brick", "roof": "concrete", "flat": True,
         "door": 970, "door_ramp": "teal", "sign": True},
        {"rect": (1140, 180, 1260, 300), "height": 60, "wall": "concrete", "roof": "gray", "flat": True,
         "door": 1200, "door_ramp": "blood"},
        {"rect": (1060, 380, 1250, 500), "height": 66, "wall": "olive", "roof": "dirt", "door": 1150},
        # South west: trailers and houses.
        {"rect": (30, 430, 120, 480), "height": 30, "wall": "concrete", "roof": "gray", "flat": True, "door": 75},
        {"rect": (30, 530, 120, 580), "height": 30, "wall": "sand", "roof": "gray", "flat": True, "door": 70},
        {"rect": (170, 470, 300, 560), "height": 60, "wall": "purple", "roof": "dirt", "door": 235},
        {"rect": (60, 680, 280, 800), "height": 72, "wall": "concrete", "roof": "purple", "door": 170},
        {"rect": (60, 870, 190, 930), "height": 44, "wall": "gray", "roof": "concrete", "flat": True, "door": 125},
        # The yard office and south east houses.
        {"rect": (700, 740, 800, 800), "height": 34, "wall": "gray", "roof": "concrete", "flat": True, "door": 750},
        {"rect": (1020, 820, 1240, 940), "height": 66, "wall": "olive", "roof": "dirt", "door": 1110},
        {"rect": (860, 900, 980, 980), "height": 44, "wall": "brick", "roof": "gray", "flat": True, "door": 920},
        {"rect": (300, 920, 420, 1000), "height": 58, "wall": "blue", "roof": "asphalt", "door": 360},
    ],
    "hedges": [
        {"rect": (40, 200, 200, 212)}, {"rect": (290, 180, 430, 192)},
        {"rect": (1040, 960, 1240, 972)}, {"rect": (300, 880, 400, 892)},
        {"rect": (1150, 320, 1260, 332)},
    ],
    "fences": [
        {"rect": (530, 640, 536, 820), "ramp": "dirt"}, {"rect": (536, 820, 640, 826), "ramp": "dirt"},
        {"rect": (700, 820, 830, 826), "ramp": "dirt"}, {"rect": (830, 640, 836, 760), "ramp": "dirt"},
        {"rect": (30, 600, 150, 606), "ramp": "dirt"}, {"rect": (20, 400, 26, 600), "ramp": "dirt"},
        {"rect": (1000, 800, 1006, 960), "ramp": "sand"}, {"rect": (440, 20, 446, 140), "ramp": "dirt"},
    ],
    "trees": [],
    "cars": [
        # Abandoned on the roads.
        {"pos": (120, 330), "ramp": "purple"}, {"pos": (380, 460), "kind": "pickup", "ramp": "gray", "face": -1},
        {"pos": (540, 575), "ramp": "sand"}, {"pos": (820, 545), "kind": "van", "ramp": "blood", "face": -1},
        {"pos": (1150, 735), "kind": "police"}, {"pos": (660, 170), "ramp": "blue", "face": -1},
        {"pos": (400, 700), "kind": "pickup", "ramp": "olive"}, {"pos": (600, 905), "kind": "ambulance", "face": -1},
        {"pos": (1200, 745), "kind": "police", "face": -1},
        # Parked.
        {"pos": (810, 425), "ramp": "blue"}, {"pos": (900, 425), "kind": "van", "ramp": "sand"},
        {"pos": (580, 700), "ramp": "olive", "face": -1}, {"pos": (620, 790), "ramp": "sand"},
        {"pos": (60, 975), "ramp": "blood"}, {"pos": (110, 870), "ramp": "gray", "face": -1},
        {"pos": (1160, 560), "ramp": "sand"}, {"pos": (220, 640), "ramp": "blue"},
    ],
    # Realm contents.
    "player": (620, 560),
    "pickups": [((600, 545), "health", 50), ((650, 575), "bullets", 100), ((590, 580), "grenades", 6),
                ((150, 900), "shotgun", 1), ((700, 700), "health", 30), ((880, 380), "grenades", 4),
                ((1150, 960), "health", 50), ((300, 300), "bullets", 100)],
    "barrels": [(680, 540), (600, 680), (760, 700), (960, 330), (100, 630), (1200, 520), (450, 600)],
    "enemies": [
        (200, 300), (360, 400), (820, 360), (1000, 600), (960, 470),
        (300, 640), (470, 860), (880, 860), (1150, 780), (660, 760),
        (700, 60), (1220, 700), (1000, 330), (100, 520), (400, 200), (1200, 360),
    ],
}

def _finish(plan):
    """Vehicle sizes by kind (the classic hood and the 3D scene must agree),
    and ridges block scatter like walls do."""
    for c in plan["cars"]:
        c.setdefault("size", {"van": (84, 36), "ambulance": (88, 38), "pickup": (78, 36)}.get(c.get("kind"), (70, 34)))
    for p in plan["props"]:
        if p["kind"] == "ridge":
            xs = [q[0] for q in p["points"]]
            ys = [q[1] for q in p["points"]]
            p["rect"] = (min(xs) - 12, min(ys) - 12, max(xs) + 12, max(ys) + 12)


def _edge_trees(plan, seed, skip=(), sides="nswe", rows=1):
    """Tree lines along the map edges (natural borders), leaving gaps where
    the roads leave the map: skip is a list of (side, lo, hi)."""
    rnd = _random.Random(seed)
    W, H = plan["size"]
    blocked = [b["rect"] for k in ("buildings", "hedges", "fences") for b in plan.get(k, [])]
    blocked += [(x, y - d, x + w, y) for c in plan.get("cars", []) for (x, y), (w, d) in [(c["pos"], c["size"])]]
    out = []
    for side in sides:
        n = W if side in "ns" else H
        for row in range(rows):
            for t in range(24 + row * 20, n - 20, 44):
                if any(sd == side and lo < t < hi for sd, lo, hi in skip):
                    continue
                d = 22 + row * 40 + rnd.randint(-6, 8)
                x, y = {"n": (t, d), "s": (t, H - d), "w": (d, t), "e": (W - d, t)}[side]
                x += rnd.randint(-8, 8)
                r = rnd.choice([22, 26, 30])
                if any(bx0 - 14 < x < bx1 + 14 and by0 - 14 < y < by1 + 14 for bx0, by0, bx1, by1 in blocked):
                    continue
                if _near_road(plan, 4)[min(H - 1, max(0, y)), min(W - 1, max(0, x))]:
                    continue
                out.append({"pos": (x, y), "r": r})
    plan["trees"] += out


_finish(MAPLE_COURT)

# Tree lines close off the north edge and the corners.
_edge = _random.Random(3)
MAPLE_COURT["trees"] = []
for _x in range(30, 1260, 46):
    if not 600 < _x < 760:
        MAPLE_COURT["trees"].append({"pos": (_x + _edge.randint(-8, 8), 24 + _edge.randint(0, 10)),
                                     "r": _edge.choice([22, 26, 30])})

# Clutter everywhere: bushes thickest, then junk.
MAPLE_COURT["trees"] += [{"pos": p["pos"], "r": r} for p, r in zip(
    _scatter(MAPLE_COURT, ["tree"], 22, 5, gap=40, margin=18), [18, 22, 26, 30, 20, 24] * 4)]
MAPLE_COURT["props"] += _scatter(MAPLE_COURT, ["crate", "dumpster", "tires", "junk", "pallet"], 14, 9, gap=30,
                                 allow_lots=True, area=(540, 640, 820, 820))
MAPLE_COURT["props"] += _scatter(MAPLE_COURT, ["crate", "tires", "junk", "cone", "pallet"], 6, 13, gap=24,
                                 allow_lots=True, area=(800, 330, 990, 440))
MAPLE_COURT["props"] += _scatter(MAPLE_COURT, ["bush"] * 6 + ["junk", "tires", "crate", "bin", "dumpster"], 140, 7,
                                 gap=18, margin=6)
MAPLE_COURT["props"] += _scatter(MAPLE_COURT, ["bush"], 120, 17, gap=16, margin=4)
MAPLE_COURT["props"] += _scatter(MAPLE_COURT, ["mailbox", "hydrant", "bin", "bench", "planter", "cone"], 16, 21,
                                 gap=30, margin=1)

# ---------------------------------------------------------------------------
# Pine Hollow: a trailer park deep in the woods. Dirt loops between trailers,
# one paved lane through, rock outcrops, a fenced junk yard, forest all round.

PINE_HOLLOW = {
    "name": "pine",
    "title": "Pine Hollow",
    "briefing": "Trailers, dirt and pines. They've got the whole hollow armed.",
    "size": (1280, 1024),
    "seed": 23,
    "mood": "night",
    "winding": [
        # The county lane: in from the south, out to the east.
        {"points": [(640, 1044), (610, 920), (680, 780), (570, 640), (620, 480), (800, 420), (990, 470),
                    (1130, 430), (1300, 450)], "width": 48, "walk": 0},
        # A side lane from the west.
        {"points": [(-20, 600), (150, 620), (330, 580), (570, 640)], "width": 42, "walk": 0},
        # The trailer loop.
        {"points": [(330, 580), (290, 430), (220, 310), (320, 200), (500, 190), (610, 300), (620, 480)],
         "width": 30, "surface": "dirt"},
        # Track up to the junk yard.
        {"points": [(800, 420), (850, 320), (940, 250), (1030, 230)], "width": 26, "surface": "dirt"},
        # South east cabins.
        {"points": [(680, 780), (820, 800), (960, 880), (1120, 860), (1200, 780)], "width": 24, "surface": "dirt"},
        # South west, down to the creek bed.
        {"points": [(150, 620), (130, 760), (250, 880), (420, 900)], "width": 22, "surface": "dirt"},
    ],
    "roads": [], "sidewalks": [], "walks": [], "drives": [], "crosswalks": [], "manholes": [],
    "lots": [],
    "paths": [
        {"rect": (900, 70, 1230, 200)},          # the junk yard floor
        {"rect": (380, 300, 520, 420)},          # the trailer park common
    ],
    "beds": [{"rect": (420, 250, 500, 258)}, {"rect": (980, 620, 1060, 628)}],
    "props": [
        # Rock outcrops cutting the hollow into pockets.
        {"kind": "ridge", "points": [(720, 560), (770, 620), (790, 700)], "r": 14},
        {"kind": "ridge", "points": [(440, 700), (490, 760), (470, 820)], "r": 13},
        {"kind": "ridge", "points": [(1000, 330), (1070, 360), (1150, 350)], "r": 12},
        {"kind": "ridge", "points": [(120, 420), (150, 480), (130, 530)], "r": 12},
        {"kind": "ridge", "points": [(860, 940), (930, 980)], "r": 11},
        {"kind": "ridge", "points": [(1180, 560), (1220, 640)], "r": 12},
        # Fire pit ring in the common, made of tyres and junk.
        {"kind": "tires", "pos": (430, 360)}, {"kind": "junk", "pos": (470, 350)},
        {"kind": "wall", "rect": (880, 560, 960, 570), "height": 18, "mat": "block"},
        {"kind": "wall", "rect": (320, 800, 330, 862), "height": 18, "mat": "block"},
    ],
    "lights": [
        {"pos": (600, 470)}, {"pos": (330, 560)}, {"pos": (800, 400)}, {"pos": (690, 800)},
        {"pos": (980, 860)}, {"pos": (450, 300)}, {"pos": (1060, 220)}, {"pos": (250, 330)},
    ],
    "buildings": [
        # Trailers inside the loop.
        {"rect": (350, 230, 460, 270), "height": 30, "wall": "sand", "roof": "gray", "flat": True, "door": 400},
        {"rect": (330, 330, 370, 440), "height": 30, "wall": "blue", "roof": "gray", "flat": True, "door": 350},
        {"rect": (420, 440, 540, 480), "height": 30, "wall": "olive", "roof": "gray", "flat": True, "door": 480},
        {"rect": (540, 310, 580, 420), "height": 30, "wall": "concrete", "roof": "gray", "flat": True, "door": 560},
        # Trailers around it.
        {"rect": (40, 250, 150, 290), "height": 30, "wall": "purple", "roof": "gray", "flat": True, "door": 95},
        {"rect": (60, 330, 100, 400), "height": 30, "wall": "sand", "roof": "gray", "flat": True, "door": 80},
        {"rect": (370, 90, 480, 130), "height": 30, "wall": "teal", "roof": "gray", "flat": True, "door": 420},
        {"rect": (190, 110, 290, 150), "height": 30, "wall": "olive", "roof": "gray", "flat": True, "door": 240},
        {"rect": (660, 230, 760, 270), "height": 30, "wall": "blood", "roof": "gray", "flat": True, "door": 700},
        {"rect": (30, 770, 70, 850), "height": 30, "wall": "gray", "roof": "gray", "flat": True, "door": 50},
        {"rect": (190, 700, 230, 800), "height": 30, "wall": "blue", "roof": "gray", "flat": True, "door": 210},
        {"rect": (380, 760, 420, 860), "height": 30, "wall": "sand", "roof": "gray", "flat": True, "door": 400},
        {"rect": (40, 860, 150, 900), "height": 30, "wall": "purple", "roof": "gray", "flat": True, "door": 95},
        # Cabins and sheds.
        {"rect": (860, 640, 980, 720), "height": 50, "wall": "dirt", "roof": "brick", "door": 920},
        {"rect": (1060, 560, 1160, 640), "height": 46, "wall": "olive", "roof": "dirt", "door": 1110},
        {"rect": (1080, 920, 1200, 990), "height": 48, "wall": "dirt", "roof": "asphalt", "door": 1140},
        {"rect": (760, 900, 840, 960), "height": 28, "wall": "gray", "roof": "concrete", "flat": True, "door": 800},
        {"rect": (1150, 230, 1240, 290), "height": 52, "wall": "concrete", "roof": "gray", "flat": True,
         "door": 1195, "door_ramp": "blood", "sign": True, "sign_text": "BAIT"},
        {"rect": (220, 960, 300, 1000), "height": 26, "wall": "gray", "roof": "concrete", "flat": True, "door": 260},
    ],
    "hedges": [
        {"rect": (40, 300, 150, 310)}, {"rect": (860, 730, 980, 740)}, {"rect": (1060, 650, 1160, 660)},
        {"rect": (20, 700, 105, 710)},
    ],
    "fences": [
        # The junk yard.
        {"rect": (890, 60, 896, 210), "ramp": "gray"}, {"rect": (890, 60, 1240, 66), "ramp": "gray"},
        {"rect": (1234, 60, 1240, 210), "ramp": "gray"}, {"rect": (896, 204, 1010, 210), "ramp": "gray"},
        {"rect": (1080, 204, 1240, 210), "ramp": "gray"},
        # Yard fences.
        {"rect": (30, 664, 110, 670), "ramp": "dirt"}, {"rect": (660, 290, 760, 296), "ramp": "dirt"},
        {"rect": (1040, 900, 1046, 990), "ramp": "dirt"},
    ],
    "trees": [],
    "cars": [
        # Wrecks in the junk yard.
        {"pos": (920, 120), "ramp": "blood"}, {"pos": (1010, 110), "kind": "pickup", "ramp": "olive", "face": -1},
        {"pos": (1110, 130), "ramp": "gray"}, {"pos": (960, 190), "kind": "van", "ramp": "sand"},
        {"pos": (1150, 190), "ramp": "purple", "face": -1},
        # Parked by the trailers and on the lane.
        {"pos": (240, 360), "kind": "pickup", "ramp": "blue"}, {"pos": (470, 520), "ramp": "sand", "face": -1},
        {"pos": (690, 470), "kind": "pickup", "ramp": "gray"}, {"pos": (90, 600), "ramp": "olive"},
        {"pos": (640, 870), "kind": "police", "face": -1}, {"pos": (1000, 470), "kind": "van", "ramp": "blood"},
        {"pos": (880, 830), "kind": "pickup", "ramp": "sand", "face": -1}, {"pos": (280, 870), "ramp": "blue"},
        {"pos": (1200, 450), "kind": "police"},
    ],
    "player": (655, 770),
    "pickups": [((660, 940), "health", 50), ((600, 980), "bullets", 100), ((450, 400), "shotgun", 1),
                ((1100, 160), "grenades", 6), ((920, 700), "health", 40), ((120, 700), "health", 40),
                ((560, 200), "grenades", 4), ((1170, 900), "bullets", 100)],
    "barrels": [(500, 500), (620, 420), (950, 160), (1080, 160), (200, 680), (820, 640), (300, 180),
                (1100, 500), (720, 860)],
    "enemies": [
        (400, 300), (470, 400), (250, 400), (100, 350), (420, 120), (700, 300),
        (950, 140), (1180, 140), (1100, 280), (1100, 520), (920, 760), (1150, 880),
        (480, 600), (220, 650), (100, 800), (400, 920), (800, 860), (700, 640),
    ],
}
_finish(PINE_HOLLOW)
_edge_trees(PINE_HOLLOW, 31, skip=[("s", 560, 720), ("w", 540, 660), ("e", 380, 520)], rows=2)
PINE_HOLLOW["trees"] += [{"pos": p["pos"], "r": r} for p, r in zip(
    _scatter(PINE_HOLLOW, ["tree"], 70, 41, gap=34, margin=14), [18, 22, 26, 30, 20, 24, 28] * 12)]
PINE_HOLLOW["props"] += _scatter(PINE_HOLLOW, ["junk", "tires", "crate", "pallet", "dumpster"], 26, 43, gap=26,
                                 area=(900, 70, 1230, 200))
PINE_HOLLOW["props"] += _scatter(PINE_HOLLOW, ["bush"] * 5 + ["junk", "tires", "crate", "bin", "pallet"], 130, 47,
                                 gap=18, margin=6)
PINE_HOLLOW["props"] += _scatter(PINE_HOLLOW, ["bush"], 110, 53, gap=16, margin=4)


# ---------------------------------------------------------------------------
# Ash Street: downtown at night. Blocks of tall buildings broken up by a
# diagonal avenue, a curved park, alleys and parking lots.

ASH_STREET = {
    "name": "ash",
    "title": "Ash Street",
    "briefing": "Downtown after dark. The whole block has turned on you.",
    "size": (1280, 1024),
    "seed": 37,
    "mood": "night",
    "winding": [
        {"points": [(-20, 380), (400, 400), (800, 360), (1300, 390)], "width": 60, "walk": 18},
        {"points": [(520, -20), (540, 380), (500, 700), (560, 1044)], "width": 56, "walk": 18},
        {"points": [(800, 360), (1000, 600), (1300, 820)], "width": 52, "walk": 16},
        {"points": [(-20, 760), (300, 740), (500, 700)], "width": 52, "walk": 16},
        # The park path.
        {"points": [(660, 720), (720, 840), (860, 900), (960, 820), (900, 700), (760, 660), (660, 720)],
         "width": 18, "surface": "dirt"},
    ],
    "roads": [], "sidewalks": [], "drives": [], "crosswalks": [],
    "manholes": [(300, 390), (540, 300), (900, 480), (200, 750), (530, 860)],
    "lots": [{"rect": (60, 450, 300, 560)}, {"rect": (1080, 80, 1250, 250)}],
    "paths": [], "beds": [{"rect": (700, 940, 860, 948)}],
    # Paved everywhere but the park.
    "walks": [{"rect": (0, 0, 1280, 640)}, {"rect": (0, 640, 640, 1024)}, {"rect": (1000, 640, 1280, 1024)},
              {"rect": (640, 960, 1000, 1024)}],
    "props": [
        # A police roadblock on the avenue and barriers round the dig.
        {"kind": "barrier", "rect": (220, 360, 300, 368)}, {"kind": "barrier", "rect": (1100, 370, 1180, 378)},
        {"kind": "wall", "rect": (620, 640, 640, 660), "height": 16},
        {"kind": "wall", "rect": (1000, 750, 1080, 762), "height": 20, "mat": "brick"},
        {"kind": "ridge", "points": [(980, 940), (1020, 980)], "r": 10},
    ],
    "lights": [
        {"pos": (200, 440)}, {"pos": (460, 330)}, {"pos": (600, 450)}, {"pos": (760, 310)}, {"pos": (980, 430)},
        {"pos": (1180, 450)}, {"pos": (600, 620)}, {"pos": (450, 800)}, {"pos": (150, 800)}, {"pos": (800, 780)},
        {"pos": (1100, 700)}, {"pos": (600, 950)},
    ],
    "buildings": [
        # North west block.
        {"rect": (30, 40, 200, 300), "height": 120, "wall": "brick", "roof": "concrete", "flat": True,
         "door": 115, "door_ramp": "teal", "sign": True, "sign_text": "HOTEL ASH"},
        {"rect": (220, 60, 330, 300), "height": 90, "wall": "concrete", "roof": "gray", "flat": True, "door": 275},
        {"rect": (350, 40, 460, 170), "height": 100, "wall": "gray", "roof": "asphalt", "flat": True, "door": 405},
        {"rect": (350, 210, 460, 300), "height": 70, "wall": "blue", "roof": "gray", "flat": True,
         "door": 405, "door_ramp": "blood", "sign": True, "sign_text": "LIQUOR"},
        # North east block.
        {"rect": (610, 40, 780, 290), "height": 130, "wall": "concrete", "roof": "concrete", "flat": True, "door": 695},
        {"rect": (820, 60, 960, 170), "height": 90, "wall": "brick", "roof": "gray", "flat": True, "door": 890},
        {"rect": (820, 210, 1010, 300), "height": 70, "wall": "sand", "roof": "concrete", "flat": True,
         "door": 915, "door_ramp": "teal", "sign": True, "sign_text": "DINER"},
        # Middle.
        {"rect": (340, 460, 450, 650), "height": 80, "wall": "brick", "roof": "gray", "flat": True,
         "door": 395, "door_ramp": "blood", "sign": True, "sign_text": "PAWN"},
        {"rect": (40, 590, 280, 680), "height": 70, "wall": "sand", "roof": "concrete", "flat": True, "door": 160},
        {"rect": (610, 460, 780, 590), "height": 90, "wall": "gray", "roof": "gray", "flat": True, "door": 695},
        {"rect": (1100, 470, 1250, 610), "height": 100, "wall": "concrete", "roof": "asphalt", "flat": True, "door": 1175},
        # South.
        {"rect": (40, 830, 200, 990), "height": 100, "wall": "olive", "roof": "gray", "flat": True, "door": 120},
        {"rect": (240, 830, 440, 1000), "height": 80, "wall": "brick", "roof": "concrete", "flat": True,
         "door": 340, "door_ramp": "teal", "sign": True, "sign_text": "ARCADE"},
        {"rect": (1080, 880, 1250, 1000), "height": 90, "wall": "gray", "roof": "concrete", "flat": True, "door": 1165},
        {"rect": (660, 980, 820, 1010), "height": 40, "wall": "concrete", "roof": "gray", "flat": True, "door": 740},
    ],
    "hedges": [{"rect": (640, 960, 900, 970)}, {"rect": (980, 660, 990, 800)}],
    "fences": [{"rect": (1074, 74, 1080, 256), "ramp": "gray"}, {"rect": (1080, 250, 1180, 256), "ramp": "gray"}],
    "trees": [
        {"pos": (720, 760), "r": 26}, {"pos": (820, 740), "r": 30}, {"pos": (900, 800), "r": 24},
        {"pos": (780, 860), "r": 22}, {"pos": (690, 900), "r": 26}, {"pos": (940, 900), "r": 28},
        {"pos": (860, 840), "r": 18},
    ],
    "cars": [
        # Parked along the streets.
        {"pos": (40, 425), "ramp": "blue"}, {"pos": (130, 425), "ramp": "sand", "face": -1},
        {"pos": (650, 340), "kind": "van", "ramp": "gray"}, {"pos": (960, 345), "ramp": "blood", "face": -1},
        {"pos": (1200, 425), "kind": "police"}, {"pos": (1110, 425), "kind": "police", "face": -1},
        {"pos": (80, 790), "ramp": "olive"}, {"pos": (330, 785), "kind": "pickup", "ramp": "purple", "face": -1},
        {"pos": (920, 600), "ramp": "sand"}, {"pos": (1160, 760), "kind": "ambulance", "face": -1},
        # In the lots.
        {"pos": (70, 500), "ramp": "gray"}, {"pos": (160, 500), "ramp": "blue", "face": -1},
        {"pos": (220, 550), "kind": "van", "ramp": "olive"}, {"pos": (1090, 130), "ramp": "purple"},
        {"pos": (1160, 200), "kind": "pickup", "ramp": "sand", "face": -1}, {"pos": (1090, 245), "ramp": "blood"},
    ],
    "player": (540, 420),
    "pickups": [((560, 440), "health", 50), ((520, 470), "bullets", 100), ((800, 800), "shotgun", 1),
                ((150, 520), "grenades", 6), ((1150, 160), "health", 40), ((300, 900), "grenades", 4),
                ((1000, 900), "bullets", 100), ((400, 720), "health", 30)],
    "barrels": [(470, 340), (600, 620), (320, 520), (1060, 440), (870, 330), (200, 720), (1000, 860), (480, 950)],
    "enemies": [
        (300, 330), (460, 200), (580, 200), (800, 190), (1040, 160), (1200, 300),
        (200, 470), (470, 560), (800, 520), (1050, 650), (1220, 700), (700, 800),
        (900, 760), (220, 790), (480, 880), (850, 1000), (1000, 960), (100, 760),
    ],
}
_finish(ASH_STREET)
ASH_STREET["props"] += _scatter(ASH_STREET, ["dumpster", "crate", "bin", "pallet", "junk", "tires"], 40, 59,
                                gap=24, margin=4)
ASH_STREET["props"] += _scatter(ASH_STREET, ["bush"] * 3 + ["bench", "planter"], 40, 61, gap=18, margin=4,
                                area=(640, 640, 1000, 960))
ASH_STREET["props"] += _scatter(ASH_STREET, ["hydrant", "bin", "bench", "planter", "mailbox", "cone"], 30, 67,
                                gap=26, margin=1)
ASH_STREET["props"] += _scatter(ASH_STREET, ["crate", "tires", "cone", "pallet"], 10, 71, gap=24,
                                allow_lots=True, area=(60, 450, 300, 560))


# ---------------------------------------------------------------------------
# Slag Works: a fenced industrial yard. Haul roads, warehouses, a walled
# compound, slag heaps and stacks of everything.

SLAG_WORKS = {
    "name": "slag",
    "title": "Slag Works",
    "briefing": "The plant's shut down and the night shift is armed to the teeth.",
    "size": (1280, 1024),
    "seed": 43,
    "mood": "dusk",
    "winding": [
        {"points": [(-20, 230), (300, 280), (520, 230), (760, 320), (900, 520), (1100, 600), (1300, 560)],
         "width": 58, "walk": 0},
        {"points": [(400, 1044), (450, 820), (620, 660), (900, 520)], "width": 52, "walk": 0},
        {"points": [(300, 280), (250, 500), (320, 700), (450, 820)], "width": 26, "surface": "dirt"},
        {"points": [(760, 320), (900, 180), (1150, 130)], "width": 24, "surface": "dirt"},
        {"points": [(1100, 600), (1120, 800), (980, 940)], "width": 24, "surface": "dirt"},
    ],
    "roads": [], "sidewalks": [], "walks": [], "drives": [], "crosswalks": [],
    "manholes": [(520, 240), (900, 520), (450, 820)],
    "lots": [{"rect": (520, 370, 740, 480)}, {"rect": (60, 320, 210, 470)}, {"rect": (940, 660, 1060, 820)}],
    # A dirt and gravel yard inside a strip of scrub.
    "paths": [{"rect": (30, 30, 1250, 994)}],
    "beds": [],
    "props": [
        # Slag heaps.
        {"kind": "ridge", "points": [(380, 360), (420, 440), (400, 520)], "r": 16},
        {"kind": "ridge", "points": [(700, 860), (780, 900), (860, 880)], "r": 15},
        {"kind": "ridge", "points": [(1180, 260), (1220, 340), (1200, 420)], "r": 16},
        {"kind": "ridge", "points": [(120, 860), (180, 920)], "r": 14},
        {"kind": "ridge", "points": [(980, 400), (1040, 440)], "r": 12},
        # The compound walls.
        {"kind": "wall", "rect": (510, 360, 620, 370), "height": 24},
        {"kind": "wall", "rect": (680, 360, 750, 370), "height": 24},
        {"kind": "wall", "rect": (510, 370, 520, 490), "height": 24},
        {"kind": "wall", "rect": (740, 370, 750, 490), "height": 24},
        {"kind": "wall", "rect": (560, 480, 750, 490), "height": 24},
        {"kind": "barrier", "rect": (220, 580, 300, 588)}, {"kind": "barrier", "rect": (1000, 520, 1008, 580)},
        {"kind": "wall", "rect": (40, 760, 200, 770), "height": 20, "mat": "brick"},
    ],
    "lights": [
        {"pos": (300, 320)}, {"pos": (700, 420)}, {"pos": (520, 190)}, {"pos": (880, 470)}, {"pos": (1060, 650)},
        {"pos": (560, 700)}, {"pos": (130, 400)}, {"pos": (900, 220)}, {"pos": (330, 760)}, {"pos": (1150, 860)},
    ],
    "buildings": [
        {"rect": (40, 40, 260, 180), "height": 100, "wall": "gray", "roof": "asphalt", "flat": True,
         "door": 150, "door_ramp": "teal", "sign": True, "sign_text": "SLAG WORKS"},
        {"rect": (320, 40, 480, 170), "height": 80, "wall": "brick", "roof": "gray", "flat": True, "door": 400},
        {"rect": (560, 40, 800, 190), "height": 110, "wall": "concrete", "roof": "concrete", "flat": True, "door": 680},
        {"rect": (960, 230, 1130, 360), "height": 90, "wall": "olive", "roof": "gray", "flat": True, "door": 1045},
        {"rect": (40, 540, 200, 720), "height": 90, "wall": "sand", "roof": "asphalt", "flat": True, "door": 120},
        {"rect": (620, 720, 680, 800), "height": 40, "wall": "gray", "roof": "concrete", "flat": True, "door": 650},
        {"rect": (560, 900, 800, 1000), "height": 100, "wall": "brick", "roof": "concrete", "flat": True,
         "door": 680, "door_ramp": "blood", "sign": True, "sign_text": "FOUNDRY"},
        {"rect": (1090, 900, 1250, 1000), "height": 80, "wall": "concrete", "roof": "gray", "flat": True, "door": 1170},
        {"rect": (580, 385, 680, 435), "height": 34, "wall": "blue", "roof": "gray", "flat": True, "door": 630},
        {"rect": (1150, 40, 1250, 100), "height": 44, "wall": "gray", "roof": "concrete", "flat": True, "door": 1200},
        {"rect": (190, 900, 340, 1000), "height": 70, "wall": "olive", "roof": "gray", "flat": True, "door": 265},
    ],
    "hedges": [],
    "fences": [
        {"rect": (1144, 634, 1150, 770), "ramp": "gray"}, {"rect": (1150, 764, 1256, 770), "ramp": "gray"},
        {"rect": (1150, 634, 1256, 640), "ramp": "gray"},
        {"rect": (20, 500, 220, 506), "ramp": "gray"}, {"rect": (900, 980, 1050, 986), "ramp": "gray"},
    ],
    "trees": [],
    "cars": [
        {"pos": (80, 380), "kind": "van", "ramp": "gray"}, {"pos": (110, 460), "ramp": "olive", "face": -1},
        {"pos": (600, 476), "kind": "pickup", "ramp": "sand"}, {"pos": (950, 720), "kind": "van", "ramp": "blood"},
        {"pos": (960, 810), "kind": "pickup", "ramp": "gray", "face": -1}, {"pos": (420, 290), "kind": "van",
                                                                          "ramp": "sand", "face": -1},
        {"pos": (820, 560), "ramp": "purple"}, {"pos": (1180, 590), "kind": "police", "face": -1},
        {"pos": (500, 760), "kind": "pickup", "ramp": "olive"}, {"pos": (180, 270), "ramp": "blue"},
        {"pos": (1160, 700), "ramp": "blood"},
    ],
    "player": (620, 660),
    "pickups": [((650, 640), "health", 50), ((590, 690), "bullets", 100), ((700, 455), "shotgun", 1),
                ((130, 420), "grenades", 6), ((1200, 700), "health", 40), ((1000, 300), "grenades", 4),
                ((300, 950), "bullets", 100), ((900, 120), "health", 40)],
    "barrels": [(540, 395), (720, 455), (340, 600), (880, 600), (1050, 760), (200, 230), (500, 880),
                (960, 450), (1220, 200), (150, 800), (720, 230), (380, 700)],
    "enemies": [
        (540, 420), (715, 400), (300, 200), (150, 300), (440, 220), (850, 250),
        (1050, 180), (1200, 480), (1000, 640), (1200, 720), (880, 760), (520, 980),
        (180, 820), (100, 500), (330, 640), (760, 620), (1150, 830), (960, 980),
    ],
}
_finish(SLAG_WORKS)
SLAG_WORKS["props"] += _scatter(SLAG_WORKS, ["crate", "pallet", "dumpster", "tires", "junk"], 22, 73, gap=22,
                                allow_lots=True, area=(520, 370, 740, 480))
SLAG_WORKS["props"] += _scatter(SLAG_WORKS, ["crate", "pallet", "tires", "junk", "dumpster", "cone", "bin"], 140, 79,
                                gap=20, margin=5)
SLAG_WORKS["props"] += _scatter(SLAG_WORKS, ["bush"], 40, 83, gap=18, margin=4)
_edge_trees(SLAG_WORKS, 89, skip=[("w", 170, 300), ("e", 500, 640), ("s", 330, 470)])


# Sentry guns (CSentry): ((x, y), weapon, range, ms between shots).
PINE_HOLLOW["sentries"] = [((960, 170), "CMachineGunID", 260, 300), ((260, 380), "CShotGunID", 220, 600),
                           ((1120, 860), "CRocketID", 300, 3500)]
ASH_STREET["sentries"] = [((800, 220), "CMachineGunID", 260, 300), ((1040, 680), "CShotGunID", 220, 600),
                          ((200, 720), "CRocketID", 300, 3500)]
SLAG_WORKS["sentries"] = [((1050, 140), "CMachineGunID", 260, 300), ((170, 320), "CShotGunID", 220, 600),
                          ((960, 950), "CRocketID", 300, 3500), ((1180, 500), "CMachineGunID", 240, 300)]

# Pylons (CPylon): a man waits behind the first point of a "popout" pair and
# steps out to the second to shoot once the player comes near; "runshoot"
# men run between the two points, firing as they go.
PINE_HOLLOW["pylons"] = [("popout", (474, 235), (500, 298)), ("popout", (84, 805), (110, 742)),
                         ("popout", (994, 685), (1020, 748))]
ASH_STREET["pylons"] = [("popout", (974, 135), (1000, 198)), ("popout", (1086, 575), (1060, 638)),
                        ("popout", (214, 865), (240, 802)), ("runshoot", (1200, 300), (1050, 300)),
                        ("runshoot", (700, 800), (700, 680))]
SLAG_WORKS["pylons"] = [("popout", (814, 155), (840, 218)), ("popout", (214, 685), (240, 748)),
                        ("popout", (1076, 935), (1050, 872)), ("runshoot", (300, 200), (150, 200)),
                        ("runshoot", (520, 980), (370, 980))]

# Dispensers (CDispenser): reinforcements walking in where the roads leave
# the map. ((x, y), logic, parms, max, who, weapon); logic is "timed"
# (min, max, initial delay), "exists" (min, max delay after the last one
# dies, initial delay) or "distance" (min, max distance to the player, check
# every ms, initial delay).
PINE_HOLLOW["dispensers"] = [((40, 600), "distance", (0, 450, 4000, 20000), 4, "gunner", "CMachineGunID")]
ASH_STREET["dispensers"] = [((1240, 820), "distance", (0, 450, 4000, 20000), 4, "cop", "CPistolID"),
                            ((40, 380), "exists", (6000, 12000, 30000, 0), 3, "swat", "CShotGunID")]
SLAG_WORKS["dispensers"] = [((40, 230), "distance", (0, 450, 4000, 20000), 4, "construction", "CUziID"),
                            ((400, 984), "exists", (6000, 12000, 30000, 0), 3, "military", "CAutoRifleID")]

# The classic arsenal lying about (launchers, molotovs, mines, armour).
MAPLE_COURT["pickups"] += [((560, 520), "launcher", 1), ((700, 640), "cocktails", 5), ((150, 940), "kevlar", 50), ((1120, 600), "napalmer", 1), ((440, 760), "mines", 3), ((980, 380), "flamer", 1), ((260, 340), "heatseekers", 3), ((900, 990), "spraycannon", 1), ((1180, 430), "backpack", 1)]
PINE_HOLLOW["pickups"] += [((690, 820), "cocktails", 5), ((470, 420), "flamer", 1), ((1150, 170), "launcher", 1), ((960, 740), "mines", 3), ((150, 740), "kevlar", 50), ((300, 560), "napalmer", 1), ((1180, 880), "fuel", 100), ((700, 300), "spraycannon", 1)]
ASH_STREET["pickups"] += [((580, 420), "launcher", 1), ((180, 540), "kevlar", 50), ((820, 820), "cocktails", 5), ((1180, 140), "spraycannon", 1), ((350, 880), "heatseekers", 3), ((1020, 880), "napalmer", 1), ((470, 700), "mines", 3), ((900, 520), "backpack", 1)]
SLAG_WORKS["pickups"] += [((640, 690), "cocktails", 5), ((720, 420), "launcher", 1), ((150, 440), "flamer", 1), ((1210, 730), "napalmer", 1), ((1020, 320), "mines", 3), ((330, 960), "kevlar", 50), ((880, 140), "fuel", 100), ((560, 980), "heatseekers", 3)]

# Maps both games play (the classic engine's data build makes these).
MAPS = [MAPLE_COURT]

# Maps only the 3D game plays: webgame.py builds their terrain and realm
# itself, so the classic data build (and the server's build time) stays as
# it is.
PSYCHO_ONLY = [PINE_HOLLOW, ASH_STREET, SLAG_WORKS]
