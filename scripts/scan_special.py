"""扫描客户端全部 chararts + skinpack 的基建 Spine，列出带特殊动画的干员/皮肤
用法: python scripts/scan_special.py
需要 UnityPy（venv site-packages）和 Node 的 spine runtime（child_process 调用）
"""
import os, sys, json, subprocess, tempfile, re
sys.path.insert(0, os.path.dirname(__file__))
BASE = r"F:\chengxu\Hypergryph Launcher\games\Arknights\Arknights_Data"
os.environ.setdefault("ARK_AB_RAW", os.path.join(BASE, "StreamingAssets", "AB", "Windows"))
from arkab import load

HERE = os.path.dirname(os.path.abspath(__file__))
NODE = r"C:/Users/nomdn/AppData/Roaming/uv/python/cpython-3.12-windows-x86_64-none/python.exe"  # 占位，下面用 node
NODE = "node"
SPINE_JS = "/tmp/spine-anim-path.js"  # 接受 skel 文件路径，输出 "id: anims"

# 收集所有 AB：StreamingAssets 初始 + PersistentData 热更
abs_to_scan = []
for root in (os.path.join(BASE, "StreamingAssets", "AB", "Windows", "skinpack"),
             os.path.join(BASE, "StreamingAssets", "AB", "Windows", "chararts"),
             os.path.join(BASE, "PersistentData", "Bundles", "skinpack")):
    if os.path.isdir(root):
        for f in os.listdir(root):
            if f.endswith(".ab"):
                abs_to_scan.append(os.path.join(root, f))
print("AB 总数", len(abs_to_scan), flush=True)

# 提取每个 AB 里的 build_*.skel（基建 spine）到临时目录
tmp = tempfile.mkdtemp(prefix="ark_skel_")
skels = {}   # 路径 -> (来源AB, TextAsset名)
for idx, ab in enumerate(abs_to_scan):
    try:
        env = load(ab)
    except Exception as e:
        continue
    for o in env.objects:
        if o.type.name != "TextAsset":
            continue
        try:
            t = o.read()
            name = t.m_Name
        except Exception:
            continue
        if not re.match(r"^build_.*\.skel$", name):
            continue
        raw = t.m_Script if isinstance(t.m_Script, bytes) else bytes(t.m_Script)
        out = os.path.join(tmp, name.replace("/", "_"))
        with open(out, "wb") as f:
            f.write(raw)
        skels[out] = (os.path.basename(ab), name)
    if (idx + 1) % 100 == 0:
        print("  已读", idx + 1, "个 AB，累计 skel", len(skels), flush=True)

print("基建 skel 总数", len(skels), flush=True)

# 用 node spine runtime 批量解析动画名
args = [NODE, SPINE_JS] + list(skels.keys())
try:
    res = subprocess.run(args, capture_output=True, text=True, timeout=600)
except Exception as e:
    print("node 调用失败", e); sys.exit(1)

hits = []
std = {"Default", "Interact", "Move", "Relax", "Sit", "Sleep"}
for line in res.stdout.splitlines():
    m = re.match(r"^(.*?):\s*(.*)$", line)
    if not m:
        continue
    path, anims = m.group(1).strip(), m.group(2)
    names = [a.strip() for a in anims.split(",")]
    extra = [a for a in names if a and a not in std]
    if extra:
        hits.append((skels.get(path, ("?", path))[0], os.path.basename(path), extra))

print("\n=== 带非标准动画的基建 Spine ===")
for ab, name, extra in sorted(hits):
    print(f"{ab:42} {name:52} {extra}")
print("\n命中数", len(hits))
