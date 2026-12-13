"""导出 DIY 家具（building/diy/prefabs/furnitures/*.ab）+ 宿舍 DIY 房间外壳
用法: scripts/.cache/venv/Scripts/python scripts/export-furni.py [bundle关键字...]
输出:
  public/ark/furni/<bundle>.json  {furni: {id: {meshes:[...], bbox}}, mats: {...}}
  public/ark/furni/<bundle>.bin   Float32 位置/UV + Uint32 索引
  public/ark/furni/<bundle>/<tex>.webp
  public/ark/room3d/room_dorm_diy.json
  src/data/furni.json             主题 → 家具摆放 + 家具 → 包
坐标: 家具局部 Unity 坐标，z 已取反（three 右手系）；占地 x∈[0,w]、z∈[0,d]（z 朝镜头）
"""
import os, sys, json, struct, re
sys.path.insert(0, os.path.dirname(__file__))
from arkab import load, AB
from UnityPy.helpers.MeshHelper import MeshHandler

PROJ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(PROJ, "public", "ark", "furni")
os.makedirs(OUT, exist_ok=True)
FDIR = os.path.join(AB, "building", "diy", "prefabs", "furnitures")
SHADERS = "[uc]shaders.c32628.ab"
only = [a for a in sys.argv[1:] if not a.startswith("-")]


def mat_trs(t, r, s):
    x, y, z, w = r.x, r.y, r.z, r.w
    m = [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), t.x],
         [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), t.y],
         [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y), t.z], [0, 0, 0, 1]]
    for i in range(3):
        m[i][0] *= s.x; m[i][1] *= s.y; m[i][2] *= s.z
    return m


def mul(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]


def det3(m):
    return (m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
            + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]))


I4 = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]


def comp(go, name):
    for c in go.m_Component:
        cc = c.component if hasattr(c, "component") else c
        if cc.type.name == name:
            try:
                return cc.read()
            except Exception:
                return None
    return None


class Exporter:
    def __init__(self, env, texdir, texprefix):
        self.env, self.texdir, self.texprefix = env, texdir, texprefix
        self.mats, self.texdone, self.sh = {}, set(), {}
        self.buf = bytearray()

    def material(self, pptr):
        try:
            m = pptr.read()
        except Exception:
            return None
        name = m.m_Name
        if name in self.mats:
            return name
        tex = None
        for k, v in m.m_SavedProperties.m_TexEnvs:
            if k == "_MainTex" and v.m_Texture.path_id:
                try:
                    t = v.m_Texture.read()
                except Exception:
                    continue
                tex = t.m_Name
                if tex not in self.texdone:
                    self.texdone.add(tex)
                    try:
                        img = t.image
                        if max(img.size) > 1024:
                            img = img.resize((img.size[0] // 2, img.size[1] // 2))
                        img.save(os.path.join(self.texdir, tex + ".webp"), "WEBP", quality=88, method=4)
                    except Exception as e:
                        print("  tex fail", tex, e); tex = None
        key = (m.m_Shader.file_id, m.m_Shader.path_id)
        if key not in self.sh:
            try:
                self.sh[key] = m.m_Shader.read().m_ParsedForm.m_Name
            except Exception:
                self.sh[key] = "?"
        color = None
        for k, v in m.m_SavedProperties.m_Colors:
            if k in ("_Color", "_TintColor", "_MainColor"):
                color = [round(v.r, 3), round(v.g, 3), round(v.b, 3), round(v.a, 3)]; break
        self.mats[name] = {"tex": (self.texprefix + tex) if tex else None, "shader": self.sh[key], "color": color, "queue": m.m_CustomRenderQueue}
        return name

    def push(self, fmt, arr):
        while len(self.buf) % 4:
            self.buf.append(0)
        off = len(self.buf)
        self.buf += struct.pack("<%d%s" % (len(arr), fmt), *arr)
        return [off, len(arr)]

    def walk(self, tr, pm, out, skip=()):
        go = tr.m_GameObject.read()
        if not go.m_IsActive or go.m_Name in skip or go.m_Name.endswith("_grid"):
            return
        m = mul(pm, mat_trs(tr.m_LocalPosition, tr.m_LocalRotation, tr.m_LocalScale))
        mf, mr = comp(go, "MeshFilter"), comp(go, "MeshRenderer")
        if mf and mr and mr.m_Enabled and mf.m_Mesh.path_id:
            try:
                h = MeshHandler(mf.m_Mesh.read()); h.process()
                verts, uv, tris = h.m_Vertices, h.m_UV0 or [], h.get_triangles()
            except Exception:
                verts = None
            if verts:
                flip = det3(m) < 0
                pos = []
                for v in verts:
                    x = m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2] + m[0][3]
                    y = m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2] + m[1][3]
                    z = m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2] + m[2][3]
                    pos += [x, y, -z]
                uvs = [c for u in uv for c in (u[0], u[1])] if len(uv) == len(verts) else []
                for si, tl in enumerate(tris):
                    if si >= len(mr.m_Materials) or not mr.m_Materials[si].path_id:
                        continue
                    mn = self.material(mr.m_Materials[si])
                    if not mn:
                        continue
                    idx = []
                    for a, b, c in tl:
                        idx += [a, b, c] if flip else [a, c, b]
                    out.append({"name": go.m_Name, "mat": mn, "pos": pos, "uv": uvs, "idx": idx})
        for ch in tr.m_Children:
            self.walk(ch.read(), m, out, skip)


def roots_of(env):
    r = {}
    for o in env.objects:
        if o.type.name == "GameObject":
            g = o.read()
            tr = comp(g, "Transform")
            if tr and not tr.m_Father.path_id:
                r.setdefault(g.m_Name, tr)
    return r


def bbox(meshes):
    xs = [p for o in meshes for p in o["pos"][0::3]]; ys = [p for o in meshes for p in o["pos"][1::3]]; zs = [p for o in meshes for p in o["pos"][2::3]]
    return [round(min(xs), 3), round(min(ys), 3), round(min(zs), 3), round(max(xs), 3), round(max(ys), 3), round(max(zs), 3)] if xs else None


# ---------- 家具包 ----------
shard = next((a.split("=")[1] for a in sys.argv if a.startswith("--shard=")), None)
merge = "--merge" in sys.argv
bundles = sorted(f for f in os.listdir(FDIR) if f.endswith(".ab"))
if shard:
    k, n = map(int, shard.split("/")); bundles = bundles[k::n]
if not merge:
    bundle_of = {}
    for i, fn in enumerate(bundles):
        bname = fn.split(".")[0]
        if only and not any(x.lower() in bname.lower() for x in only):
            continue
        if os.path.exists(os.path.join(OUT, bname + ".json")) and "--force" not in sys.argv:
            for name in json.load(open(os.path.join(OUT, bname + ".json"), encoding="utf-8"))["furni"]:
                bundle_of[name.lower()] = bname
            continue
        try:
            env = load(os.path.join("building", "diy", "prefabs", "furnitures", fn), SHADERS)
        except Exception as e:
            print("skip", fn, e, flush=True); continue
        texdir = os.path.join(OUT, bname); os.makedirs(texdir, exist_ok=True)
        ex = Exporter(env, texdir, bname + "/")
        furni = {}
        for name, tr in roots_of(env).items():
            meshes = []
            try:
                ex.walk(tr, I4, meshes, skip=("attach_points",))
            except Exception as e:
                print("  walk fail", name, e, flush=True)
            if not meshes:
                continue
            ent = [{"m": o["mat"], "p": ex.push("f", o["pos"]), "u": ex.push("f", o["uv"]) if o["uv"] else None,
                    "i": ex.push("I", o["idx"]), "n": o["name"]} for o in meshes]
            furni[name] = {"meshes": ent, "bbox": bbox(meshes)}
            bundle_of[name.lower()] = bname
        open(os.path.join(OUT, bname + ".bin"), "wb").write(bytes(ex.buf))
        json.dump({"furni": furni, "mats": ex.mats}, open(os.path.join(OUT, bname + ".json"), "w", encoding="utf-8"), separators=(",", ":"))
        print(f"[{i + 1}/{len(bundles)}] {bname}: {len(furni)} 件, {len(ex.buf) // 1024}KB, 贴图 {len(ex.texdone)}", flush=True)
    json.dump(bundle_of, open(os.path.join(OUT, f"_bundles.{(shard or 'all').replace('/', '_')}.json"), "w", encoding="utf-8"))
    if not merge:
        sys.exit(0)

# ---------- 合并：主题数据 ----------
bundle_of = {}
for f in os.listdir(OUT):
    if f.startswith("_bundles") and f.endswith(".json"):
        bundle_of.update(json.load(open(os.path.join(OUT, f), encoding="utf-8")))
bd = json.load(open(os.path.join(PROJ, "scripts", ".cache", "building_data.json"), encoding="utf-8"))
cd = bd["customData"]
diy = set(f[:-4] for f in os.listdir(os.path.join(PROJ, "public", "ark", "diy")))
def surf(fid, kind):
    k = re.sub(r"_(wallpaper|floor)_\d+$", "", fid.lower())
    return k if f"{k}_{kind}" in diy else None
themes = {}
for tid, t in cd["themes"].items():
    items, wall, floor = [], None, None
    for q in t["quickSetup"]:
        f = cd["furnitures"].get(q["furnitureId"])
        if not f:
            continue
        if f["type"] == "WALLPAPER":
            wall = surf(f["id"], "wallpaper"); continue
        if f["type"] == "FLOOR":
            floor = surf(f["id"], "floor"); continue
        b = bundle_of.get(f["id"].lower())
        if not b:
            continue
        items.append([f["id"], b, q["pos0"], q["pos1"], q["dir"], f["location"], f["width"], f["depth"], f["height"], f["interactType"]])
    themes[tid] = {"name": t["name"], "room": "MEETING" if t["enableRoomType"] & 32 else "DORM", "wall": wall, "floor": floor, "items": items}
json.dump(themes, open(os.path.join(PROJ, "src", "data", "furni.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print("主题", len(themes), "有家具", sum(1 for t in themes.values() if t["items"]), "家具", len(bundle_of))
