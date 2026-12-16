"""把基建独立门 prefab 从 [uc]doors 包导出为 three.js 可读 JSON（烘焙世界变换）
用法: python scripts/export-door.py
输出: public/ark/room3d/room_door_01.json / room_door_elevator_01.json + tex/*.png
门的开合动画由代码控制这里只导出静态门板几何；Animator/MonoBehaviour 无法直接还原。
"""
import os, sys, json
sys.path.insert(0, os.path.dirname(__file__))
os.environ.setdefault("ARK_AB_RAW", r"F:\chengxu\Hypergryph Launcher\games\Arknights\Arknights_Data\StreamingAssets\AB\Windows")
from arkab import load
from UnityPy.helpers.MeshHelper import MeshHandler

PROJ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(PROJ, "public", "ark", "room3d")
os.makedirs(os.path.join(OUT, "tex"), exist_ok=True)

env = load(os.path.join("building", "vault", "[uc]doors.353c85.ab"),
           os.path.join("building", "vault", "[uc]arts.b21e5d.ab"),
           "[uc]shaders.c32628.ab")


# ---------- 矩阵 ----------
def mat_trs(t, r, s):
    x, y, z, w = r.x, r.y, r.z, r.w
    m = [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), t.x],
         [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), t.y],
         [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y), t.z],
         [0, 0, 0, 1]]
    for i in range(3):
        m[i][0] *= s.x; m[i][1] *= s.y; m[i][2] *= s.z
    return m


def mul(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]


def apply(m, v):
    return (m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2] + m[0][3],
            m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2] + m[1][3],
            m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2] + m[2][3])


def det3(m):
    return (m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
            + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]))


def comp(go, name):
    for c in go.m_Component:
        cc = c.component if hasattr(c, "component") else c
        if cc.type.name == name:
            return cc.read()
    return None


# ---------- 材质 / 贴图 ----------
mats, texdone, missing = {}, set(), set()


def material(pptr):
    try:
        m = pptr.read()
    except FileNotFoundError as e:
        missing.add(str(e).split()[1]); return None
    if m.m_Name in mats:
        return m.m_Name
    tex = None
    for k, v in m.m_SavedProperties.m_TexEnvs:
        if k == "_MainTex" and v.m_Texture.path_id:
            try:
                t = v.m_Texture.read()
            except FileNotFoundError as e:
                missing.add(str(e).split()[1]); continue
            tex = t.m_Name
            if tex not in texdone:
                texdone.add(tex)
                try:
                    t.image.save(os.path.join(OUT, "tex", tex + ".png"))
                except Exception as e:
                    print("tex fail", tex, e)
    color = None
    for k, v in m.m_SavedProperties.m_Colors:
        if k in ("_Color", "_TintColor", "_MainColor"):
            color = [round(v.r, 3), round(v.g, 3), round(v.b, 3), round(v.a, 3)]
            break
    mats[m.m_Name] = {"tex": tex, "color": color, "queue": m.m_CustomRenderQueue}
    return m.m_Name


# ---------- 网格遍历 ----------
def walk(tr, parent_m, out, depth=0):
    go = tr.m_GameObject.read()
    m = mul(parent_m, mat_trs(tr.m_LocalPosition, tr.m_LocalRotation, tr.m_LocalScale))
    if not go.m_IsActive:
        return
    # Outline 是选中态黄色描边，游戏里默认不显示，跳过
    if go.m_Name == "Outline":
        return
    mf, mr = comp(go, "MeshFilter"), comp(go, "MeshRenderer")
    if mf and mr and mr.m_Enabled and mf.m_Mesh.path_id:
        try:
            mesh = mf.m_Mesh.read()
            h = MeshHandler(mesh); h.process()
            verts = h.m_Vertices; uv = h.m_UV0 or []; tris = h.get_triangles()
        except Exception as e:
            print("mesh fail", go.m_Name, e); verts = None
        if verts:
            flip = det3(m) < 0
            pos = []
            for v in verts:
                x, y, z = apply(m, v)
                pos += [round(x, 4), round(y, 4), round(-z, 4)]
            uvs = []
            for u in uv:
                uvs += [round(u[0], 5), round(u[1], 5)]
            for si, tl in enumerate(tris):
                if si >= len(mr.m_Materials) or not mr.m_Materials[si].path_id:
                    continue
                mname = material(mr.m_Materials[si])
                if not mname:
                    continue
                idx = []
                for t in tl:
                    a, b, c = t
                    idx += ([a, b, c] if flip else [a, c, b])
                out.append({"name": go.m_Name, "mat": mname, "pos": pos, "uv": uvs, "idx": idx,
                            "order": mr.m_SortingOrder})
    for ch in tr.m_Children:
        walk(ch.read(), m, out, depth + 1)


I = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]
roots = {}
for o in env.objects:
    if o.type.name == "GameObject":
        g = o.read()
        tr = comp(g, "Transform")
        if tr and not tr.m_Father.path_id:
            roots.setdefault(g.m_Name, tr)

for name in ("room_door_01", "room_door_elevator_01"):
    if name not in roots:
        print("缺少 prefab", name); continue
    out = []
    walk(roots[name], I, out)
    if not out:
        print("空 prefab", name); continue
    xs = [p for o in out for p in o["pos"][0::3]]
    ys = [p for o in out for p in o["pos"][1::3]]
    zs = [p for o in out for p in o["pos"][2::3]]
    bbox = [min(xs), min(ys), min(zs), max(xs), max(ys), max(zs)]
    used = sorted({o["mat"] for o in out})
    json.dump({"name": name, "bbox": bbox, "meshes": out,
               "materials": {k: mats[k] for k in used}},
              open(os.path.join(OUT, name + ".json"), "w", encoding="utf-8"), separators=(",", ":"))
    print(name, "bbox", [round(b, 2) for b in bbox], "meshes", len(out), "mats", used)

print("贴图", sorted(texdone))
print("缺失依赖", sorted(missing))
