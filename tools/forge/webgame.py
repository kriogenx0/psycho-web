#!/usr/bin/env python3
"""Export Psycho's original content for the native browser game (game/).

    python3 tools/forge/webgame.py --out <dir>

Pure Python (NumPy + Pillow); it does not need the psycho-forge tool.  It
reads the same sources as the engine data build, so any change to a map
plan, a character look, a clip or a prop shows up in both games:

  maps.py          level plans          -> game.json "maps", maps/<name>.ground.png
  humans.py        skeleton, looks, clips -> game.json "skeleton", "families", "clips"
  props.py         weapons and pickups  -> game.json "props"
  palette.py       master palette       -> game.json "palette"

The ground picture is painted with the hood painter (hoods.py) but leaves
out everything the browser game builds as real 3D shapes: buildings, trees,
hedges, fences, cars and lamp posts.
"""

import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402

import hoods  # noqa: E402
import humans  # noqa: E402
import maps  # noqa: E402
import palette  # noqa: E402
import props  # noqa: E402


def r(v, n=3):
    if isinstance(v, (list, tuple)):
        return [r(x, n) for x in v]
    if isinstance(v, float):
        return round(v, n)
    return v


def jsonable(v):
    if isinstance(v, dict):
        return {k: jsonable(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [jsonable(x) for x in v]
    if isinstance(v, np.generic):
        return v.item()
    return v


# -- ground -----------------------------------------------------------------

def paint_ground_only(plan):
    W, H = plan["size"]
    c = hoods.Canvas(W, H, plan.get("seed", 1))
    hoods.paint_ground(c, plan)
    for l in plan.get("lots", []):
        hoods.paint_lot(c, l)
    for rd in plan.get("roads", []):
        hoods.paint_road(c, rd)
    for s in plan.get("sidewalks", []):
        hoods.paint_sidewalk(c, s)
    for l in plan.get("lights", []):
        hoods.paint_puddle_light(c, l)
    hoods.paint_border(c)
    bg = c.bg.copy()
    bg[bg == 0] = 1
    pal = np.array(palette.PALETTE, np.uint8)
    return Image.fromarray(pal[bg], "RGB")


def export_map(plan, out_dir):
    name = plan["name"]
    img = paint_ground_only(plan)
    os.makedirs(os.path.join(out_dir, "maps"), exist_ok=True)
    img.save(os.path.join(out_dir, "maps", name + ".ground.png"), optimize=True)
    m = jsonable(plan)
    m["ground_image"] = "maps/%s.ground.png" % name
    return m


# -- characters ---------------------------------------------------------------

def export_family(look):
    mesh = humans.box_body_mesh(look)
    # Boxes: every 8 vertices + 12 triangles in Mesh.box order.
    boxes = []
    for b in range(len(mesh.verts) // 8):
        v = mesh.verts[b * 8:(b + 1) * 8]
        joint = v[0][0]
        mat = mesh.mats[b * 12][0]
        boxes.append({"joint": joint, "mat": mat, "corners": [r(list(p[1:])) for p in v]})
    schemes = []
    for s in range(len(look["schemes"])):
        mats = humans.materials(look, s)
        schemes.append({k: palette.index(ramp, shade) for k, (ramp, shade) in mats.items()})
    return {"boxes": boxes, "schemes": schemes}


def export_pose(p):
    out = {}
    for k, v in p.items():
        if k == "root":
            out[k] = {"pos": r(list(v.get("pos", (0, 0, 0)))), "rot": r(list(v.get("rot") or (0, 0, 0)))}
        elif v is not None:
            out[k] = r(list(v), 2)
    return out


def export_clips(names):
    clips = {}
    for name in names:
        frames, interval, posefn, evfn = humans.CLIPS[name]
        clips[name] = {
            "interval": interval,
            "frames": [export_pose(posefn(i / frames)) for i in range(frames)],
            "events": [evfn(i) if evfn else 0 for i in range(frames)],
        }
    return clips


CLIP_NAMES = ["stand", "idle", "run", "runshoot", "walk", "shoot", "strafe", "grenade", "missile",
              "die", "blownup", "shot", "onfire", "writhing", "crouch", "search", "getup"]


def export_boxes(boxes):
    return [{"lo": r(list(lo)), "hi": r(list(hi)), "c": palette.index(ramp, shade), "taper": taper}
            for lo, hi, ramp, shade, taper in boxes]


# -- skinned people (body.py), as the classic engine draws them -------------------

def export_family_skin(look):
    mesh = humans.body_mesh(look)
    names = [j[0] for j in humans.SKELETON.joints]
    jidx = {n: i for i, n in enumerate(names)}
    weights = []
    for ws in mesh.weights:
        ws = sorted(ws, key=lambda t: -t[1])[:4]
        tot = sum(w for _, w in ws)
        weights.append([[jidx[j], round(w / tot, 3)] for j, w in ws])
    mats = sorted(set(m for m, _ in getattr(mesh, "shaded", [(m, 0) for m in mesh.mats])))
    tri_mats = [m for m, _ in mesh.shaded] if hasattr(mesh, "shaded") else list(mesh.mats)
    schemes = []
    for s in range(len(look["schemes"])):
        mt = humans.materials(look, s)
        schemes.append({k: palette.index(ramp, shade) for k, (ramp, shade) in mt.items()})
    return {
        "rest": [r(list(p)) for p in mesh.rest],
        "weights": weights,
        "tris": [list(t) for t in mesh.tris],
        "mats": [mats.index(m) for m in tri_mats],
        "matNames": mats,
        "schemes": schemes,
    }


# -- level geometry (scene.py: the same 3D scene the classic art is rendered from)

def export_scene(plan, out_dir):
    import scene as S
    sc = S.build_scene(plan, lambda *a: None)
    V = np.array(sc.v, np.float64)                    # (n, 3, 3)
    n = len(V)
    # Per-vertex normals, as scene.render computes them per pixel.
    FN = np.cross(V[:, 1] - V[:, 0], V[:, 2] - V[:, 0])
    FN /= np.maximum(np.linalg.norm(FN, axis=1, keepdims=True), 1e-12)
    FN[(FN @ S.VIEW) < 0] *= -1
    N = np.repeat(FN[:, None, :], 3, axis=1)
    kind = np.array(sc.kind)
    par = np.array(sc.par, np.float64)
    for t in np.nonzero(kind == 1)[0]:
        c, rr = par[t, 0:3], par[t, 3:6]
        N[t] = (V[t] - c) / (rr * rr)
    for t in np.nonzero(kind == 3)[0]:
        b, ax = par[t, 0:3], par[t, 3:6]
        rel = V[t] - b
        N[t] = rel - (rel @ ax)[:, None] * ax
    for t in np.nonzero(kind == 4)[0]:
        axis, qc, yc, a, bb = par[t, 0], par[t, 1], par[t, 2], par[t, 3], par[t, 4]
        for k in range(3):
            P = V[t, k]
            q = P[2] if axis == 0 else P[0]
            nq = (q - qc) / (a * a)
            ny = max(P[1] - yc, 0) / (bb * bb)
            N[t, k] = (0, ny, nq) if axis == 0 else (nq, ny, 0)
    # Kind 5: smooth normals welded over shared vertex positions per object.
    k5 = np.nonzero(kind == 5)[0]
    if len(k5):
        AN = np.cross(V[k5, 1] - V[k5, 0], V[k5, 2] - V[k5, 0])   # area-weighted, winding kept
        ob = np.array(sc.oid)[k5]
        key = np.round(V[k5] * 20).astype(np.int64)                  # (m, 3, 3)
        flat = np.concatenate([np.repeat(ob[:, None], 3, 1)[..., None], key], axis=2).reshape(-1, 4)
        _, inv = np.unique(flat, axis=0, return_inverse=True)
        inv = inv.reshape(-1)
        acc = np.zeros((inv.max() + 1, 3))
        np.add.at(acc, inv, np.repeat(AN, 3, axis=0))
        SN = acc[inv].reshape(-1, 3, 3)
        # Point welded normals outwards, away from the object's centre.
        cen = np.zeros((ob.max() + 1, 3)); cnt = np.zeros(ob.max() + 1)
        np.add.at(cen, ob, V[k5].mean(1)); np.add.at(cnt, ob, 1)
        cen = cen / np.maximum(cnt, 1)[:, None]
        flip = (np.einsum("mkj,mkj->mk", SN, V[k5] - cen[ob][:, None, :]) < 0)
        SN[flip] *= -1
        N[k5] = SN
    N /= np.maximum(np.linalg.norm(N, axis=2, keepdims=True), 1e-9)
    # Wind every triangle to face along its normals, so single-sided passes
    # (the renderer's ambient occlusion normals) see its front.
    GN = np.cross(V[:, 1] - V[:, 0], V[:, 2] - V[:, 0])
    back = np.einsum("nj,nj->n", GN, N.sum(1)) < 0
    V[back] = V[back][:, [0, 2, 1]]
    N[back] = N[back][:, [0, 2, 1]]
    mats = sorted(set(sc.mat))
    groups = sorted(set(o["group"] for o in sc.objects))
    col = np.clip(np.array(sc.col, np.float32), 0, 1)
    mid = np.array([mats.index(m) for m in sc.mat], np.uint8)
    gid = np.array([groups.index(sc.objects[o]["group"]) for o in sc.oid], np.uint8)
    oid = np.array(sc.oid, np.uint16)
    name = plan["name"]
    path = os.path.join(out_dir, "maps", name + ".scene.bin")
    with open(path, "wb") as f:
        f.write(V.astype(np.float32).tobytes())                    # n*9 floats
        f.write(N.astype(np.float32).tobytes())                    # n*9 floats
        f.write((col * 255).round().astype(np.uint8).tobytes())    # n*3
        f.write(mid.tobytes()); f.write(gid.tobytes())             # n, n
        f.write(oid.tobytes())                                     # n*2
    # Sign textures (the market sign).
    signs = []
    for i, im in enumerate(sc.images):
        p = "maps/%s.sign%d.png" % (name, i)
        Image.fromarray((np.clip(np.asarray(im), 0, 1) * 255).astype(np.uint8)).save(os.path.join(out_dir, p)) \
            if isinstance(im, np.ndarray) else im.save(os.path.join(out_dir, p))
        signs.append(p)
    return {"file": "maps/%s.scene.bin" % name, "tris": n, "mats": mats, "groups": groups,
            "objects": [{"group": o["group"], "front": round(float(o["front"]), 1)} for o in sc.objects],
            "signs": signs}


VEHICLE_KINDS = ["police", "ambulance"]


def export_vehicles(out_dir):
    """The vehicles that drive in during a fight, each built alone by
    scene.build_car, as a small scene file (same format as a map's)."""
    cars = []
    for i, k in enumerate(VEHICLE_KINDS):
        cars.append({"pos": (20 + i * 120, 70), "kind": k, "face": 1,
                     "size": {"ambulance": (88, 38)}.get(k, (70, 34))})
    plan = {"name": "vehicles", "size": (40 + 120 * len(cars), 110), "seed": 5, "cars": cars}
    meta = export_scene(plan, out_dir)
    meta["kinds"] = VEHICLE_KINDS
    return meta


def export_hd_ground(plan, out_dir, K=2):
    """Unlit ground maps at 2x: colour, normal (relief) and roughness."""
    import scene as S
    alb, nrm, rgh = S.ground_maps(plan, K)
    name = plan["name"]
    p = "maps/%s.ground.jpg" % name
    Image.fromarray(alb, "RGB").save(os.path.join(out_dir, p), quality=90, optimize=True)
    pn = "maps/%s.ground.n.webp" % name
    Image.fromarray(nrm, "RGB").save(os.path.join(out_dir, pn), quality=92, method=4)
    pr = "maps/%s.ground.r.jpg" % name
    Image.fromarray(rgh, "L").save(os.path.join(out_dir, pr), quality=90)
    return p, pn, pr


# -- the realm: what the classic level file holds ------------------------------

def parse_realm(spec_path, ids):
    names = {v: k for k, v in ids.items()}
    R = {"bouys": {}, "links": [], "persons": [], "powerups": [], "barrels": []}
    with open(spec_path) as f:
        for line in f:
            w = line.split()
            if not w:
                continue
            if w[0] == "bouy":
                R["bouys"][int(w[1])] = [float(w[2]), float(w[3])]
            elif w[0] == "link":
                R["links"].append([int(w[1]), int(w[2])])
            elif w[0] == "dude":
                R["dude"] = [float(w[1]), float(w[2]), float(w[3])]
            elif w[0] == "person":
                R["persons"].append({"type": int(w[1]), "x": float(w[2]), "z": float(w[3]), "rot": float(w[4]),
                                     "logic": os.path.splitext(os.path.basename(w[5]))[0],
                                     "weapon": names.get(int(w[6]), "None")})
            elif w[0] == "powerup":
                R["powerups"].append({"x": float(w[1]), "z": float(w[2]), "item": int(w[3]), "amount": int(w[4])})
            elif w[0] == "sentry":
                # sentry x z rot weapon rounds range delay
                R.setdefault("sentries", []).append({"x": float(w[1]), "z": float(w[2]), "rot": float(w[3]),
                                                     "weapon": w[4], "rounds": int(w[5]), "range": float(w[6]),
                                                     "delay": int(w[7])})
            elif w[0] == "pylon":
                # pylon id x z kind next-id
                R.setdefault("pylons", []).append({"id": int(w[1]), "x": float(w[2]), "z": float(w[3]),
                                                   "kind": w[4], "nextId": int(w[5])})
            elif w[0] == "dispenser":
                # dispenser x z logic p0 p1 p2 p3 max type rot logic-file weapon-id
                R.setdefault("dispensers", []).append({
                    "x": float(w[1]), "z": float(w[2]), "logic": w[3], "parms": [int(v) for v in w[4:8]],
                    "max": int(w[8]), "person": {"type": int(w[9]), "rot": float(w[10]),
                                                 "logic": os.path.splitext(os.path.basename(w[11]))[0],
                                                 "weapon": names.get(int(w[12]), "None")}})
            elif w[0] == "barrel":
                R["barrels"].append([float(w[1]), float(w[2])])
            elif w[0] == "goal":
                R["goal"] = {"mode": int(w[1]), "value": int(w[2])}
    return R


def export_terrain(plan, tmp, out_dir):
    W, H = plan["size"]
    raw = os.path.join(tmp, "hoods", plan["name"] + ".mp1.raw")
    t = np.fromfile(raw, dtype="<u2").reshape(H, W)
    rgba = np.zeros((H, W, 4), np.uint8)
    rgba[..., 0] = t & 0xFF           # height / 4 px
    rgba[..., 1] = (t >> 8) & 0xFF    # 1 = not walkable, 2 = lit
    rgba[..., 3] = 255
    p = "maps/%s.terrain.png" % plan["name"]
    Image.fromarray(rgba, "RGBA").save(os.path.join(out_dir, p), optimize=True)
    return p


def parse_personatorium():
    """Stats of every person type, from Personatorium.cpp (g_apersons order)."""
    import re
    from common import ROOT
    src = open(os.path.join(ROOT, "Personatorium.cpp"), encoding="latin-1").read()
    body = src[src.index("g_apersons"):]
    blocks = body.split("// pszDescription.")[1:]
    starts = [m.start() for m in re.finditer(r'"([^"]*)",\s*// pszDescription\.', body)]
    out = []
    for k, st in enumerate(starts):
        end = starts[k + 1] if k + 1 < len(starts) else len(body)
        blk = body[st:end]
        desc = re.match(r'"([^"]*)"', blk).group(1)
        base = re.search(r'"(3d/[^"]*)"', blk).group(1)
        weapon = re.search(r"Weapon to fallback on[^\n]*", blk)
        wm = re.search(r"\{\s*([A-Za-z_:]+),\s*// Weapon to fallback", blk)
        tex = re.search(r"^\s*(\d+),\s*// Texture", blk, re.M)
        life = "Civilian" if "Personatorium::Civilian" in blk else "Hostile"
        nums = re.findall(r"^\s*(-?\d+),\s*//", blk, re.M)
        nums = [int(x) for x in nums[-4:]]
        out.append({"desc": desc, "base": base.split("/")[-1], "life": life, "scheme": int(tex.group(1)) if tex else 0,
                    "weapon": (wm.group(1).split("::")[-1] if wm else "TotalIDs"),
                    "guardTimeout": nums[0], "runShootInterval": nums[1], "shotTimeout": nums[2], "hp": nums[3]})
    return out


_JOB = None


def _export_map_data(i):
    """Scene, ground maps, road curves, terrain and realm of map i."""
    out, tmp, ids = _JOB
    import realms
    import winding
    plan = (maps.MAPS + maps.PSYCHO_ONLY)[i]
    m = {"scene": export_scene(plan, out)}
    m["road_curves"] = [[[round(float(x), 1), round(float(y), 1)] for x, y in winding.curve(r["points"], 8)]
                        for r in plan.get("winding", []) if r.get("surface") != "dirt"]
    m["hd_ground"], m["ground_normal"], m["ground_rough"] = export_hd_ground(plan, out)
    if tmp:
        if any(plan is p for p in maps.PSYCHO_ONLY):
            # Not in the classic data build: make its terrain and realm here.
            from common import Out, write_u16_raw
            from hoods import hood_terrain
            o = Out(os.path.join(tmp, "psycho-only"), tmp)
            write_u16_raw(o.tmppath("hoods/%s.mp1.raw" % plan["name"]), hood_terrain(plan).flatten().tolist())
            realms.write_spec(o, plan, ids)
        m["realm"] = parse_realm(os.path.join(tmp, "realms", plan["name"] + ".txt"), ids)
        m["terrain"] = export_terrain(plan, tmp, out)
    return m


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", required=True)
    ap.add_argument("--tmp", help="forge scratch folder of a finished data build (realm specs, terrain)")
    args = ap.parse_args()
    out = os.path.abspath(args.out)
    os.makedirs(out, exist_ok=True)

    game = {
        "version": 1,
        "palette": [list(c) for c in palette.PALETTE],
        "ramps": {name: i for name, i in palette.RAMP.items()},
        "skeleton": [[n, p, r(list(off))] for n, p, off in humans.SKELETON.joints],
        "hand_to_weapon": r(humans.HAND_TO_WEAPON.tolist(), 4),
        "families": {name: export_family(look) for name, look in humans.FAMILIES.items()},
        "bodies": {name: export_family_skin(look) for name, look in humans.FAMILIES.items()},
        "clips": export_clips(CLIP_NAMES),
        "props": {**{k.split("/")[-1]: export_boxes(v) for k, v in {**props.WEAPONS, **props.PICKUPS}.items()},
                  **{k: export_boxes(v) for k, v in props.GOAL_PROPS.items()}},
        "barrel": export_boxes(props.BARREL),
        "maps": [export_map(p, out) for p in maps.MAPS + maps.PSYCHO_ONLY],
    }
    import realms
    ids = realms.class_ids()
    game["persons"] = parse_personatorium()
    game["logic"] = realms.LOGIC
    game["roster"] = realms.PERSON
    game["items"] = realms.ITEM
    game["vehicles"] = export_vehicles(out)
    # Each map's heavy exports run in parallel (one process per map).
    global _JOB
    _JOB = (out, args.tmp, ids)
    plans = maps.MAPS + maps.PSYCHO_ONLY
    import multiprocessing as mp
    n = min(len(plans), os.cpu_count() or 1)
    if n > 1:
        with mp.get_context("fork").Pool(n) as pool:
            extra = pool.map(_export_map_data, range(len(plans)))
    else:
        extra = [_export_map_data(i) for i in range(len(plans))]
    for m, e in zip(game["maps"], extra):
        m.update(e)
    with open(os.path.join(out, "game.json"), "w") as f:
        json.dump(game, f, separators=(",", ":"))
    print("webgame: %d maps, %d families, %d clips -> %s" % (len(game["maps"]), len(game["families"]),
                                                              len(game["clips"]), out))


if __name__ == "__main__":
    main()
