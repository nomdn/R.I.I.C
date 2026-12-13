// 拷贝基建小人 Spine（chararts/<id>/Building/build_<id>）和宿舍地板/墙纸贴图
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.env.ARK_AB ||
  'D:/chengxuanzhuangmulu/Hypergryph Launcher/games/Arknights/Arknights_Data/StreamingAssets/AB/Windows/Unpacked_1797156548';
const PROJ = path.resolve(import.meta.dirname, '..');
const PUB = path.join(PROJ, 'public', 'ark');
const base = JSON.parse(fs.readFileSync(path.join(PROJ, 'src/data/base.json'), 'utf8'));

let n = 0, miss = [];
const chibi = {};
for (const c of base.chars) {
  const dir = path.join(ROOT, 'chararts', c.id, 'Building', 'build_' + c.id);
  if (!fs.existsSync(path.join(dir, `build_${c.id}.skel`))) { miss.push(c.id); continue; }
  const out = path.join(PUB, 'chibi', c.id);
  fs.mkdirSync(out, { recursive: true });
  const files = fs.readdirSync(dir).filter((f) => !f.includes('$'));
  for (const f of files) fs.copyFileSync(path.join(dir, f), path.join(out, f));
  const atlas = fs.readFileSync(path.join(dir, `build_${c.id}.atlas`), 'utf8');
  const skel = fs.readFileSync(path.join(dir, `build_${c.id}.skel`)).toString('latin1');
  const anims = ['Move', 'Relax', 'Sit', 'Sleep', 'Interact', 'Special', 'Idle', 'Default'].filter((a) => new RegExp(`[^A-Za-z]${a}[^A-Za-z]`).test(skel));
  chibi[c.id] = { pages: atlas.split(/\r?\n/).filter((l) => /\.png$/i.test(l.trim())).map((l) => l.trim()), anims };
  n++;
}
fs.writeFileSync(path.join(PROJ, 'src/data/chibi.json'), JSON.stringify(chibi));

// 宿舍/活动室主题：墙纸 + 地板
const WALL = path.join(ROOT, 'building', 'diy', 'materials');
const themes = {};
for (const d of fs.readdirSync(WALL)) {
  const m = d.match(/^(furnim?_[a-z0-9]+)_(wallpaper|floor)_01\./i);
  if (!m) continue;
  const png = fs.readdirSync(path.join(WALL, d)).find((x) => x.endsWith('.png') && !x.includes('$'));
  if (!png) continue;
  const key = m[1];
  fs.mkdirSync(path.join(PUB, 'diy'), { recursive: true });
  fs.copyFileSync(path.join(WALL, d, png), path.join(PUB, 'diy', `${key}_${m[2]}.png`));
  (themes[key] ??= {})[m[2]] = true;
}
const full = Object.keys(themes).filter((k) => themes[k].wallpaper && themes[k].floor);
fs.writeFileSync(path.join(PROJ, 'src/data/themes.json'), JSON.stringify(full));
console.log(`小人 ${n} 个，缺 ${miss.length}；宿舍主题 ${full.length} 套`);
