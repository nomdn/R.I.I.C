// 从本地《明日方舟》客户端解包目录提取基建素材 + 生成基建数据
// 用法: pnpm extract  (可用环境变量 ARK_AB 覆盖素材根目录)
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.env.ARK_AB ||
  'D:/chengxuanzhuangmulu/Hypergryph Launcher/games/Arknights/Arknights_Data/StreamingAssets/AB/Windows/Unpacked_1797156548';
const PROJ = path.resolve(import.meta.dirname, '..');
const PUB = path.join(PROJ, 'public', 'ark');
const CACHE = path.join(PROJ, 'scripts', '.cache');
const GAMEDATA = 'https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData/master/zh_CN/gamedata/excel/';

const b = (...p) => path.join(ROOT, 'building', ...p);
const sp = (...p) => path.join(ROOT, 'spritepack', ...p);
let copied = 0, missing = [];

function copy(src, dest) {
  const out = path.join(PUB, dest);
  if (!fs.existsSync(src)) { missing.push(path.relative(ROOT, src)); return false; }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.copyFileSync(src, out);
  copied++;
  return true;
}
function findDir(parent, prefix) {
  const hit = fs.readdirSync(parent).find((d) => d.startsWith(prefix));
  if (!hit) throw new Error(`找不到目录 ${prefix} in ${parent}`);
  return path.join(parent, hit);
}
async function table(name) {
  fs.mkdirSync(CACHE, { recursive: true });
  const f = path.join(CACHE, name);
  const alt = path.join(PROJ, '..', 'shenmi_preview', name);
  if (!fs.existsSync(f) && fs.existsSync(alt)) fs.copyFileSync(alt, f);
  if (!fs.existsSync(f)) {
    console.log('下载', name);
    const r = await fetch(GAMEDATA + name);
    if (!r.ok) throw new Error(`下载失败 ${name} ${r.status}`);
    fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()));
  }
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}

// ---------- 1. 固定 UI 素材 ----------
const BP = findDir(b('blueprint'), '[uc]rooms');
for (const n of ['img_manuf_bkg', 'img_center_bkg', 'img_dorm_bkg', 'img_power_bkg', 'img_shop_bkg', 'img_hire_bkg',
  'img_train_bkg', 'img_workshop_bkg', 'img_living_bkg', 'img_corridor_bkg', 'img_private_dorm_bkg', 'recycle_bkg',
  'room_bg_buildable', 'room_bg_ruin', 'img_select_frame', 'img_room_hilight', 'img_room_light', 'icon_working',
  'product_note', 'clue_hint', 'train_finish', 'can_levelup_note', 'icon_trading', 'icon_manuf_product', 'buildable',
  'img_complete_bg_2x4', 'img_alert', 'message_board', 'ruin'])
  copy(path.join(BP, n + '.png'), `bp/${n}.png`);

const PK = findDir(b(), '[pack]room');
for (const n of ['GOLD', 'SOCIAL_PT', 'bkg_manufact', 'bkg_trading', 'bkg_training', 'bkg_workshop', 'bkg_recycle',
  'bkg_hiring', 'bars_hiring', 'bars_meeting', 'bkg_private', 'room_detail_bg', 'room_info_grid', 'img_info_bar',
  'station_manage_engine', 'icon_title_dorm', 'icon_title_hire', 'icon_title_manufact', 'icon_title_meeting',
  'icon_title_power', 'icon_title_private', 'icon_title_recycle', 'icon_title_trading', 'icon_training', 'icon_workshop',
  'icon_control_overview', 'icon_station', 'icon_station_info', 'icon_room_detail', 'icon_todo', 'icon_add', 'img_add',
  'icon_architecture_mode', 'icon_assist', 'icon_favor', 'icon_recycle', 'cost_power', 'provide_power', 'comfort',
  'comfort_limit', 'accel_labor', 'img_char_bkg', 'img_progress_bkg', 'levelup_time', 'stamina_recovery',
  'product_power', 'order_num', 'order_quality', 'manu_max', 'sell_max', 'max_station', 'spec_level', 'hire_speed',
  'icon_manuf_plus', 'icon_order_gold', 'icon_order_diamond', 'icon_manuf_product', 'img_level_1', 'img_level_2',
  'img_level_3', 'room_max_level', 'transferring', 'btn_remove', 'icon_DIY', 'icon_overview_clue', 'dorm_lock_bg',
  'icon_dorm_lock', 'img_mask', 'tag_activity', 'icon_namecard', 'uid_bg', 'formula_count', 'mp_cost', 'img_emer', 'img_normal'])
  copy(path.join(PK, n + '.png'), `room/${n}.png`);

const SEL = findDir(sp(), 'building_select_room_icon_bkg');
for (const n of ['control', 'dormitory', 'hire', 'manufacture', 'meeting', 'none', 'power', 'recycle', 'trading', 'training', 'workshop'])
  copy(path.join(SEL, `bk_${n}.png`), `select/bk_${n}.png`);

const CLUE = findDir(b('ui', 'meeting'), 'meeting_clue_item');
for (const n of ['clue_info_bg', 'icon_clock', 'icon_social_active', 'recycle_clue'])
  copy(path.join(CLUE, n + '.png'), `clue/${n}.png`);

// 房间 3D 贴图（用于剖面视图墙面）
const ARTS = findDir(b('vault'), '[uc]arts');
const VROOMS = findDir(b('vault'), '[uc]rooms');
for (const n of ['TX_room_manufacture_4x2_01', 'TX_room_shop_4x2_01', 'TX_room_power_4x2_01', 'TX_room_control_8x4_01',
  'TX_room_meeting_6x2_01', 'TX_room_hire_4x2_01', 'TX_room_training_4x2_01', 'TX_room_workshop_4x2_01',
  'TX_room_corridor_2x2_01', 'TX_room_elevator_1x2_01', 'TX_room_empty_6x2_4x2'])
  copy(path.join(ARTS, n + '.png'), `tex/${n}.png`);
copy(path.join(VROOMS, 'TX_recycle_room_01.png'), 'tex/TX_recycle_room_01.png');
const WALL = b('diy', 'materials');
const dormWalls = ['furni_dormw', 'furni_cafe', 'furni_bookshop', 'furni_classroom', 'furni_beach', 'furni_cabin', 'furni_airship', 'furni_eastern'];
for (const w of dormWalls) {
  const d = fs.readdirSync(WALL).find((x) => x.startsWith(w + '_wallpaper_01'));
  if (!d) { missing.push(w); continue; }
  const png = fs.readdirSync(path.join(WALL, d)).find((x) => x.endsWith('.png') && !x.includes('$'));
  copy(path.join(WALL, d, png), `wall/${w}.png`);
}

// ---------- 2. 游戏数据 ----------
const bd = await table('building_data.json');
const ct = await table('character_table.json');
const it = (await table('item_table.json')).items;

const rarityNum = (r) => (typeof r === 'number' ? r + 1 : Number(String(r).replace('TIER_', '')));

// 头像 / 半身像 / 技能图标 / 道具图标索引
function indexDirs(parent, prefix) {
  const map = new Map();
  for (const d of fs.readdirSync(parent).filter((x) => x.startsWith(prefix))) {
    for (const f of fs.readdirSync(path.join(parent, d))) if (!f.includes('$')) map.set(f, path.join(parent, d, f));
  }
  return map;
}
const avatars = indexDirs(sp(), 'ui_char_avatar_');
const portraits = indexDirs(sp(), 'char_portrait_');
const skills = indexDirs(sp(), 'building_ui_buff_skills');
const itemIcons = indexDirs(path.join(ROOT, 'arts'), 'ui_item_icons_');

const plain = (s) => String(s || '').replace(/<[@$][^>]*>|<\/>/g, '');
const EFF = {
  MANUFACTURE: /生产力(?:首小时)?\+(\d+)%/,
  TRADING: /订单获取效率\+(\d+)%/,
  POWER: /无人机充能速度\+(\d+)%/,
  DORMITORY: /心情每小时恢复\+([\d.]+)/,
  MEETING: /线索搜集速度\+(\d+)%/,
  HIRE: /联络速度\+(\d+)%/,
  TRAINING: /训练速度\+(\d+)%/,
  WORKSHOP: /副产品的概率提升(\d+)%/,
  CONTROL: /心情每小时(?:消耗)?(?:恢复)?\+?([\d.]+)/,
};

const usedBuffs = new Set();
const chars = [];
for (const [cid, c] of Object.entries(bd.chars)) {
  const info = ct[cid];
  if (!info || ['TOKEN', 'TRAP'].includes(info.profession)) continue;
  if (!avatars.has(cid + '.png')) continue;
  const slots = c.buffChar.map((s) => s.buffData.map((x) => ({ id: x.buffId, phase: Number(String(x.cond.phase).replace('PHASE_', '')), level: x.cond.level })))
    .filter((s) => s.length);
  slots.flat().forEach((x) => usedBuffs.add(x.id));
  const p = portraits.get(cid + '_2.png') || portraits.get(cid + '_1.png') || portraits.get(cid + '_1+.png');
  copy(avatars.get(cid + '.png'), `avatar/${cid}.png`);
  if (p) copy(p, `portrait/${cid}.png`);
  chars.push({ id: cid, name: info.name, appellation: info.appellation, rarity: rarityNum(info.rarity), profession: info.profession, portrait: !!p, slots });
}
chars.sort((a, z) => z.rarity - a.rarity || a.id.localeCompare(z.id));

const buffs = {};
for (const id of usedBuffs) {
  const x = bd.buffs[id];
  if (!x) continue;
  const m = EFF[x.roomType] && plain(x.description).match(EFF[x.roomType]);
  if (copy(skills.get(x.skillIcon + '.png') ?? '', `bskill/${x.skillIcon}.png`) === false) missing.pop();
  buffs[id] = { name: x.buffName, room: x.roomType, desc: x.description, icon: x.skillIcon, color: x.buffColor, text: x.textColor, eff: m ? Number(m[1]) : 0 };
}

const roomColor = {};
for (const x of Object.values(bd.buffs)) {
  roomColor[x.roomType] ??= {};
  roomColor[x.roomType][x.buffColor] = (roomColor[x.roomType][x.buffColor] || 0) + 1;
}
const colors = Object.fromEntries(Object.entries(roomColor).map(([k, v]) => [k, Object.entries(v).sort((a, z) => z[1] - a[1])[0][0]]));

const ITEM_IDS = ['4001', '3003', '2001', '2002', '2003', '2004', '3141', '30012', '3401', '3131', '3132', '3133', '3112', '3113', '3114', '3105', '4006', '3301', '3302', '3303', '32001'];
const rooms = {};
for (const [id, r] of Object.entries(bd.rooms)) {
  rooms[id] = {
    id, name: r.name, desc: r.description, category: r.category, size: r.size, maxCount: r.maxCount,
    phases: r.phases.map((p) => ({ electricity: p.electricity, max: p.maxStationedNum, labor: p.buildCost.labor, cost: p.buildCost.items.map((i) => [i.id, i.count]) })),
  };
  r.phases.forEach((p) => p.buildCost.items.forEach((i) => ITEM_IDS.includes(i.id) || ITEM_IDS.push(i.id)));
}
const formulas = Object.values(bd.manufactFormulas).filter((f) => ['2002', '2003', '2004', '3003', '3141'].includes(f.itemId))
  .map((f) => ({ id: f.formulaId, item: f.itemId, count: f.count, time: f.costPoint, cap: f.weight, costs: f.costs.map((c) => [c.id, c.count]), level: f.requireRooms[0]?.roomLevel ?? 1 }));
formulas.forEach((f) => f.costs.forEach(([i]) => ITEM_IDS.includes(i) || ITEM_IDS.push(i)));

const items = {};
for (const id of ITEM_IDS) {
  const x = it[id];
  if (!x) continue;
  copy(itemIcons.get(x.iconId + '.png') ?? '', `item/${x.iconId}.png`);
  items[id] = { name: x.name, icon: x.iconId, rarity: rarityNum(x.rarity) };
}

const layout = bd.layouts.v0;
const out = {
  rooms, colors, formulas, items, chars, buffs,
  slots: Object.values(layout.slots).map((s) => ({ id: s.id, category: s.category, size: s.size, offset: s.offset, storey: s.storeyId })),
  storeys: layout.storeys,
  controlSlot: bd.controlSlotId, meetingSlot: bd.meetingSlotId,
  laborMax: bd.initMaxLabor, laborRecover: bd.laborRecoverTime,
  dorm: bd.dormData.phases, trading: bd.tradingData.phases, powerBuff: bd.powerData.basicSpeedBuff,
  manufactCapacity: bd.manufactInputCapacity, shopCapacity: bd.shopCounterCapacity,
};
fs.mkdirSync(path.join(PROJ, 'src', 'data'), { recursive: true });
fs.writeFileSync(path.join(PROJ, 'src', 'data', 'base.json'), JSON.stringify(out));
console.log(`完成: ${chars.length} 名干员, ${Object.keys(buffs).length} 个基建技能, 复制 ${copied} 个文件`);
if (missing.length) console.log('缺失:', missing.slice(0, 30), missing.length);
