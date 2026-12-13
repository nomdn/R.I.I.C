# 罗德岛基建 · RIIC 复刻

用 Astro 7 + Tailwind 4 + TypeScript 复刻《明日方舟》基建，界面素材全部来自本地客户端解包目录。

## 运行

```sh
pnpm extract      # 2D 素材 + 数据 + 基建小人 Spine + 宿舍墙纸/地板 → public/ark、src/data
pnpm extract:3d   # 从原始 AB 包导出 3D 房间模型 → public/ark/room3d（需要 Python 环境，见下）
pnpm dev          # http://localhost:4321
```

3D 导出依赖 UnityPy：`python -m venv scripts/.cache/venv && scripts/.cache/venv/Scripts/pip install UnityPy`。
明日方舟 AB 包使用自定义的 LZ4AK 压缩，`scripts/arkab.py` 会给 UnityPy 注册对应解压（算法参考 Ark-Unpacker，BSD-3）。

## 视图

- **3D 视角**（默认 / 放大时）：three.js 渲染客户端里的房间 prefab（网格、变换、材质都是原数据，按 Torappu shader 名还原叠加 / 正片叠底 / 半透明），宿舍和活动室用 DIY 墙纸 + 地板搭盒子房间
- **基建小人**：`chararts/*/Building/build_char_*` 的 Spine 3.8 骨骼，叠加在独立 WebGL 画布上，与 3D 相机共用投影矩阵；工作间走动/站立，宿舍睡觉/坐下
- **全览卡片**（缩小 / 主页 / 建造模式）：仿游戏的灰色网格底 + 设施卡片、底部待办栏
- **房间特写**：点击设施镜头推近，白色框选、左侧「设施信息 / 进驻信息」、左下产物卡

素材根目录默认是
`D:/chengxuanzhuangmulu/Hypergryph Launcher/games/Arknights/Arknights_Data/StreamingAssets/AB/Windows/Unpacked_1797156548`
（ArkUnpacker 输出），可用环境变量 `ARK_AB` 覆盖。
游戏数据表在客户端里是加密的，脚本改用公开解密版 `ArknightsGameData`（building / character / item 表），首次运行时下载并缓存到 `scripts/.cache`。

## 内容

- **布局**：按 `building_data.layouts.v0` 的 slot 坐标还原 B4–1F 全部设施、电梯和走廊，控制中枢等级决定楼层是否解锁
- **快捷键**：`Esc` 返回 / 退出特写、`B` 建造模式（卡片视图）、`O` 进驻总览、`H` 隐藏界面、`1–4` 时间流速
- **设施**：制造站（配方、产物、无人机加速）、贸易站（订单、交付）、发电站（电力 / 无人机充能）、宿舍（心情恢复、墙纸）、会客室（线索搜集与交流）、办公室、训练室、加工站、回收站、活动室
- **干员**：441 名干员的头像、半身像与基建技能（按精英二满级计算），技能效率解析自原文描述
- **进驻**：干员选择（按本设施技能筛选、按效率 / 心情 / 稀有度排序）、进驻总览、智能排班、疲劳轮换
- **建造**：建造 / 升级 / 拆除，校验数量上限、电力、无人机和材料消耗
- **模拟**：心情消耗与恢复、产出、订单、无人机充能；可调时间流速（1× / 60× / 600× / 1h/s），存档在 localStorage，离线按 1× 补算最多 24 小时

数值做了简化（订单耗时、仓库容量、心情消耗等为近似值），不是游戏真实公式。

## 结构

```text
scripts/extract-assets.mjs   素材 + 数据提取
src/data/base.json           生成的基建数据
src/scripts/data.ts          类型、贴图裁切、技能富文本
src/scripts/state.ts         存档、模拟、建造 / 进驻逻辑
src/scripts/map.ts           剖面地图渲染、平移缩放
src/scripts/panels.ts        设施详情、干员选择、建造、总览、待办
src/scripts/main.ts          HUD、主循环、快捷键
```

快捷键：`B` 蓝图、`O` 进驻总览、`1–4` 时间流速、`Esc` 关闭面板。
