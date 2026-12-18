"""导出宿舍 / 活动室共用的通用房间外壳（building/diy/prefabs/dormitory/default_room），
真实的 floor/room/frame/LDoor/RDoor 几何体 + UV（这几个网格自己的材质贴图依赖的
外部 cab 包目前定位不到，所以不读材质，直接按网格名分组，运行时套用对应 DIY
主题的墙纸/地板贴图）
用法: python scripts/export-dorm-shell.py
输出: public/ark/room3d/room_dorm_shell.json
"""
import os, sys, json
sys.path.insert(0, os.path.dirname(__file__))
from arkab import load
from UnityPy.helpers.MeshHelper import MeshHandler

PROJ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(PROJ, "public", "ark", "room3d")
os.makedirs(OUT, exist_ok=True)

env = load(os.path.join("building", "diy", "prefabs", "dormitory", "default_room.c86376.ab"),
           os.path.join("building", "diy", "arts", "models", "room", "s_room_dormitory_6x2.8cda49.ab"),
           "[uc]shaders.c32628.ab")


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
            try:
                return cc.read()
            except Exception:
                return None
    return None


# 这几个网格名直接对应角色：floor→铺地板贴图，room→铺墙纸（含天花板/侧墙/背墙），
# frame→画框式镶边，不贴主题图，LDoor/RDoor→可开关的门板
KEEP = {"floor", "room", "frame", "LDoor", "RDoor"}
out = []
I = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]


def walk(tr, m):
    go = tr.m_GameObject.read()
    m = mul(m, mat_trs(tr.m_LocalPosition, tr.m_LocalRotation, tr.m_LocalScale))
    if not go.m_IsActive:
        return
    if go.m_Name in KEEP:
        mf, mr = comp(go, "MeshFilter"), comp(go, "MeshRenderer")
        if mf and mr and mr.m_Enabled and mf.m_Mesh.path_id:
            h = MeshHandler(mf.m_Mesh.read()); h.process()
            verts, uv, tris_by_sub = h.m_Vertices, h.m_UV0 or [], h.get_triangles()
            flip = det3(m) < 0
            pos = []
            for v in verts:
                x, y, z = apply(m, v)
                pos += [round(x, 4), round(y, 4), round(-z, 4)]
            uvs = [round(c, 5) for u in uv for c in (u[0], u[1])]
            idx = []
            for tl in tris_by_sub:
                for a, b, c in tl:
                    idx += [a, b, c] if flip else [a, c, b]
            out.append({"name": go.m_Name, "pos": pos, "uv": uvs, "idx": idx})
    for ch in tr.m_Children:
        walk(ch.read(), m)


roots = {}
for o in env.objects:
    if o.type.name == "GameObject":
        g = o.read()
        tr = comp(g, "Transform")
        if tr and not tr.m_Father.path_id:
            roots.setdefault(g.m_Name, tr)
walk(roots["default_room"], I)

xs = [p for o in out for p in o["pos"][0::3]]
bbox = [min(xs), max(xs)]
json.dump({"name": "room_dorm_shell", "bbox": bbox, "meshes": out},
          open(os.path.join(OUT, "room_dorm_shell.json"), "w", encoding="utf-8"), separators=(",", ":"))
for o in out:
    xs2 = o["pos"][0::3]
    print(o["name"], "verts", len(xs2), "x", round(min(xs2), 2), round(max(xs2), 2))
print("整体 x 范围", bbox)
