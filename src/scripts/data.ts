import raw from '../data/base.json';

export type RoomType = 'CONTROL' | 'POWER' | 'MANUFACTURE' | 'TRADING' | 'DORMITORY' | 'PRIVATE' | 'WORKSHOP' | 'HIRE'
  | 'TRAINING' | 'RECYCLE' | 'MEETING' | 'ELEVATOR' | 'CORRIDOR';
export interface Phase { electricity: number; max: number; labor: number; cost: [string, number][] }
export interface RoomDef { id: RoomType; name: string; desc: string; category: string; size: { row: number; col: number }; maxCount: number; phases: Phase[] }
export interface Slot { id: string; category: string; size: { row: number; col: number }; offset: { row: number; col: number }; storey: string }
export interface Buff { name: string; room: RoomType; desc: string; icon: string; color: string; text: string; eff: number }
export interface Char { id: string; name: string; appellation: string; rarity: number; profession: string; portrait: boolean; slots: { id: string; phase: number; level: number }[][] }
export interface Formula { id: string; item: string; count: number; time: number; cap: number; costs: [string, number][]; level: number }

export const D = raw as unknown as {
  rooms: Record<RoomType, RoomDef>; colors: Record<string, string>; formulas: Formula[];
  items: Record<string, { name: string; icon: string; rarity: number }>;
  chars: Char[]; buffs: Record<string, Buff>; slots: Slot[];
  storeys: Record<string, { id: string; yOffset: number; unlockControlLevel: number; type: string }>;
  controlSlot: string; meetingSlot: string; laborMax: number; laborRecover: number;
  dorm: { manpowerRecover: number; decorationLimit: number }[];
  trading: { orderSpeed: number; orderLimit: number; orderRarity: number }[];
  powerBuff: number; manufactCapacity: number; shopCapacity: number;
};

export const CHAR = new Map(D.chars.map((c) => [c.id, c]));
export const SLOT = new Map(D.slots.map((s) => [s.id, s]));
export const PROF: Record<string, string> = {
  PIONEER: '先锋', WARRIOR: '近卫', TANK: '重装', SNIPER: '狙击', CASTER: '术师', MEDIC: '医疗', SUPPORT: '辅助', SPECIAL: '特种',
};

/** 每个房间的视觉：3D 贴图裁切区域（1024 贴图坐标）+ 蓝图底板 + 图标 */
export interface Visual { tex: string; rect: [number, number, number, number]; bp: string; icon: string; en: string; color: string; repeat?: boolean }
const V = (tex: string, rect: Visual['rect'], bp: string, icon: string, en: string, color: string): Visual => ({ tex, rect, bp, icon, en, color });
export const VISUAL: Record<string, Visual> = {
  CONTROL: V('tex/TX_room_control_8x4_01', [0, 560, 1024, 400], 'bp/img_center_bkg', 'room/icon_control_overview', 'CONTROL CENTER', '#21cdcb'),
  MANUFACTURE: V('tex/TX_room_manufacture_4x2_01', [0, 110, 720, 400], 'bp/img_manuf_bkg', 'room/icon_title_manufact', 'FACTORY', '#ffd800'),
  TRADING: V('tex/TX_room_shop_4x2_01', [0, 150, 800, 410], 'bp/img_shop_bkg', 'room/icon_title_trading', 'TRADING POST', '#0098dc'),
  POWER: V('tex/TX_room_power_4x2_01', [0, 70, 590, 540], 'bp/img_power_bkg', 'room/icon_title_power', 'POWER PLANT', '#8fc31f'),
  DORMITORY: V('wall/furni_dormw', [0, 0, 1024, 520], 'bp/img_dorm_bkg', 'room/icon_title_dorm', 'DORMITORY', '#21cdcb'),
  PRIVATE: V('wall/furni_airship', [0, 0, 1024, 520], 'bp/img_private_dorm_bkg', 'room/icon_title_private', 'ACTIVITY ROOM', '#d58cff'),
  MEETING: V('tex/TX_room_meeting_6x2_01', [0, 230, 840, 290], 'bp/img_living_bkg', 'room/icon_title_meeting', 'RECEPTION ROOM', '#dd653f'),
  HIRE: V('tex/TX_room_hire_4x2_01', [0, 110, 1000, 480], 'bp/img_hire_bkg', 'room/icon_title_hire', 'OFFICE', '#b9b9b9'),
  TRAINING: V('tex/TX_room_training_4x2_01', [0, 40, 960, 560], 'bp/img_train_bkg', 'room/icon_training', 'TRAINING ROOM', '#e5374f'),
  WORKSHOP: V('tex/TX_room_workshop_4x2_01', [0, 40, 960, 520], 'bp/img_workshop_bkg', 'room/icon_workshop', 'WORKSHOP', '#e3eb00'),
  RECYCLE: V('tex/TX_recycle_room_01', [0, 60, 940, 540], 'bp/recycle_bkg', 'room/icon_title_recycle', 'RECYCLING STATION', '#62c3a5'),
  CORRIDOR: V('tex/TX_room_corridor_2x2_01', [0, 0, 420, 340], 'bp/img_corridor_bkg', '', 'CORRIDOR', '#5a6472'),
  ELEVATOR: V('tex/TX_room_elevator_1x2_01', [540, 270, 140, 400], 'bp/img_corridor_bkg', '', 'ELEVATOR', '#5a6472'),
  EMPTY: V('tex/TX_room_empty_6x2_4x2', [0, 180, 830, 420], 'bp/room_bg_buildable', 'room/img_add', 'CONSTRUCTION SITE', '#8a8a8a'),
};
export const DORM_WALLS = ['furni_dormw', 'furni_cafe', 'furni_bookshop', 'furni_classroom', 'furni_beach', 'furni_cabin', 'furni_airship', 'furni_eastern'];

export const asset = (p: string) => `/ark/${p}.png`;
export const avatar = (id: string) => asset(`avatar/${id}`);
export const portrait = (id: string) => (CHAR.get(id)?.portrait ? asset(`portrait/${id}`) : avatar(id));
export const itemIcon = (id: string) => asset(`item/${D.items[id]?.icon ?? 'GOLD'}`);

/** 用 CSS 背景从 1024 贴图中截取一块区域铺满元素 */
export function texStyle(v: Visual, wallOverride?: string): string {
  const [x, y, w, h] = v.rect;
  const T = 1024;
  const px = w >= T ? 0 : (x / (T - w)) * 100;
  const py = h >= T ? 0 : (y / (T - h)) * 100;
  const src = wallOverride ? asset(`wall/${wallOverride}`) : asset(v.tex);
  return `background-image:url(${src});background-size:${(T / w) * 100}% ${(T / h) * 100}%;background-position:${px}% ${py}%`;
}

/** 基建技能描述富文本：<@cc.vup>xx</> → span */
export function richDesc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '\u0001').replace(/>/g, '\u0002')
    .replace(/\u0001@cc\.([\w.]+)\u0002/g, '<span class="t-$1">')
    .replace(/\u0001\$[^\u0002]*\u0002/g, '<span class="t-term">')
    .replace(/\u0001\/\u0002/g, '</span>')
    .replace(/\u0001/g, '&lt;').replace(/\u0002/g, '&gt;')
    .replace(/class="t-([\w.]+)"/g, (_, k) => `class="t-${k.replace(/\./g, '-')}"`)
    .replace(/\n/g, '<br>');
}

/** 精英二满级视角下，干员当前生效的基建技能 */
export function charBuffs(id: string): (Buff & { id: string })[] {
  const c = CHAR.get(id);
  if (!c) return [];
  return c.slots.map((s) => s[s.length - 1]).map((x) => ({ ...D.buffs[x.id], id: x.id })).filter((b) => b.name);
}
export function buffsFor(id: string, room: RoomType) {
  return charBuffs(id).filter((b) => b.room === room);
}
/** 制造站配方专属技能（作战记录 / 贵金属 / 源石类）只对对应配方生效 */
export function buffApplies(b: Buff, item?: string) {
  if (!item) return true;
  if (b.desc.includes('作战记录</>类配方') || b.desc.includes('作战记录类配方')) return item.startsWith('200');
  if (b.desc.includes('贵金属')) return item === '3003';
  if (b.desc.includes('源石</>类配方') || b.desc.includes('源石类配方')) return item === '3141';
  return true;
}
export function effFor(id: string, room: RoomType, item?: string): number {
  return buffsFor(id, room).filter((b) => buffApplies(b, item)).reduce((s, b) => s + (b.eff || 0), 0);
}
export const roomName = (t: string) => (t === 'EMPTY' ? '空置区域' : D.rooms[t as RoomType]?.name ?? t);
export const fmtTime = (sec: number) => {
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};
export const stars = (n: number) => '★'.repeat(n);
