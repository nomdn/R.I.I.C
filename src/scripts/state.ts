import { D, SLOT, CHAR, effFor, buffsFor, buffApplies, type RoomType, DORM_WALLS } from './data';
import chibiIndex from '../data/chibi.json';

export interface Order { gold: number; lmd: number }
export interface Room {
  type: RoomType | 'EMPTY'; level: number; ops: string[];
  formula?: string; progress?: number; stock?: number;     // 制造站
  orders?: Order[];                                         // 贸易站
  clues?: number[];                                         // 会客室
  contacts?: number;                                        // 办公室
  wall?: string;                                            // 宿舍墙纸
}
export interface State {
  v: number; time: number; last: number; speed: number;
  rooms: Record<string, Room>;
  morale: Record<string, number>;
  labor: number; laborProg: number;
  depot: Record<string, number>;
  credit: number; log: string[];
}

export const MORALE_MAX = 24;
export const DRONE_SEC = 180;           // 1 架无人机 = 3 分钟
const KEY = 'riic-save-v2';
const TRADE_ORDERS = [
  { gold: 2, lmd: 1000, time: 2.4 * 3600 },
  { gold: 3, lmd: 1500, time: 3.5 * 3600 },
  { gold: 4, lmd: 2000, time: 4.6 * 3600 },
];
const CLUE_TIME = 20 * 3600;
const HIRE_TIME = 12 * 3600;

export let S: State;
const listeners = new Set<() => void>();
export const onChange = (f: () => void) => listeners.add(f);
export const emit = () => listeners.forEach((f) => f());

// ---------------- 初始化 ----------------
const isWorkRoom = (t: string) => !['DORMITORY', 'PRIVATE', 'EMPTY', 'CORRIDOR', 'ELEVATOR'].includes(t);
export const maxOps = (r: Room) => (r.type === 'EMPTY' ? 0 : r.type === 'PRIVATE' ? 1 : D.rooms[r.type].phases[r.level - 1]?.max ?? 0);
export const controlLevel = () => S.rooms[D.controlSlot]?.level ?? 1;
export const storeyUnlocked = (storey: string) => !storey || (D.storeys[storey]?.unlockControlLevel ?? 0) <= controlLevel();

function fresh(): State {
  const rooms: Record<string, Room> = {};
  const preset: Record<string, [RoomType, number]> = {
    slot_34: ['CONTROL', 5], slot_36: ['MEETING', 3],
    slot_24: ['TRADING', 3], slot_25: ['MANUFACTURE', 3], slot_26: ['POWER', 3],
    slot_14: ['MANUFACTURE', 3], slot_15: ['MANUFACTURE', 3], slot_16: ['POWER', 3],
    slot_5: ['TRADING', 3], slot_6: ['MANUFACTURE', 3], slot_7: ['POWER', 3],
    slot_28: ['DORMITORY', 5], slot_20: ['DORMITORY', 5], slot_9: ['DORMITORY', 5], slot_3: ['DORMITORY', 5],
    slot_32: ['WORKSHOP', 3], slot_23: ['TRAINING', 3], slot_13: ['HIRE', 3], slot_53: ['RECYCLE', 1],
    slot_47: ['PRIVATE', 3], slot_44: ['PRIVATE', 3], slot_41: ['PRIVATE', 3], slot_51: ['PRIVATE', 3], slot_50: ['PRIVATE', 3], slot_49: ['PRIVATE', 3],
  };
  let dormI = 0;
  for (const s of D.slots) {
    if (s.category === 'ELEVATOR' || s.category === 'CORRIDOR') continue;
    const p = preset[s.id];
    rooms[s.id] = p ? makeRoom(p[0], p[1]) : { type: 'EMPTY', level: 0, ops: [] };
    if (p?.[0] === 'DORMITORY') rooms[s.id].wall = DORM_WALLS[dormI++ % DORM_WALLS.length];
  }
  rooms.slot_25.formula = rooms.slot_6.formula = formulaOf('3003');
  const st: State = {
    v: 1, time: 8 * 3600, last: Date.now(), speed: 60, rooms, morale: {},
    labor: 120, laborProg: 0,
    depot: { '4001': 50000, '3003': 40, '30012': 300, '30062': 200, '2003': 20, '3131': 200, '3132': 200, '3133': 200, '3112': 200, '3113': 200, '3114': 200, '3105': 50, '3401': 0, '3141': 10 },
    credit: 0, log: [],
  };
  for (const c of D.chars) st.morale[c.id] = MORALE_MAX;
  return st;
}
function formulaOf(item: string) { return D.formulas.find((f) => f.item === item)?.id; }
export function makeRoom(type: RoomType, level: number): Room {
  const r: Room = { type, level, ops: [] };
  if (type === 'MANUFACTURE') Object.assign(r, { formula: formulaOf('2003'), progress: 0, stock: 0 });
  if (type === 'TRADING') Object.assign(r, { progress: 0, orders: [] });
  if (type === 'MEETING') Object.assign(r, { progress: 0, clues: [] });
  if (type === 'HIRE') Object.assign(r, { progress: 0, contacts: 1 });
  return r;
}

export function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s?.v === 1) { S = s; return true; }
  } catch { /* ignore */ }
  S = fresh();
  autoAssign(true);
  assignPrivate();
  return false;
}
export function save() { S.last = Date.now(); localStorage.setItem(KEY, JSON.stringify(S)); }
export function reset() { localStorage.removeItem(KEY); S = fresh(); autoAssign(true); assignPrivate(); emit(); }
export function log(msg: string) { S.log.unshift(msg); S.log.length = Math.min(S.log.length, 40); }

// ---------------- 查询 ----------------
export function whereIs(cid: string): string | null {
  for (const [id, r] of Object.entries(S.rooms)) if (r.ops.includes(cid)) return id;
  return null;
}
export function power() {
  let supply = 0, use = 0;
  for (const r of Object.values(S.rooms)) {
    if (r.type === 'EMPTY') continue;
    const e = D.rooms[r.type].phases[r.level - 1]?.electricity ?? 0;
    if (e > 0) supply += e; else use -= e;
  }
  return { supply, use };
}
export const laborMax = () => D.laborMax || 200;
const active = (cid: string) => (S.morale[cid] ?? 0) > 0;
export const itemOf = (r: Room) => (r.type === 'MANUFACTURE' ? D.formulas.find((f) => f.id === r.formula)?.item : undefined);
export function roomEff(r: Room): number {
  if (r.type === 'EMPTY') return 0;
  const working = r.ops.filter(active);
  return working.reduce((s, c) => s + effFor(c, r.type as RoomType, itemOf(r)), 0);
}
export function speedOf(r: Room): number {
  const working = r.ops.filter(active).length;
  if (!working) return 0;
  return 1 + working * 0.01 + roomEff(r) / 100;
}
export const formula = (r: Room) => D.formulas.find((f) => f.id === r.formula);
export const manuCap = (r: Room) => Math.floor(([24, 36, 54][r.level - 1] ?? 24) / Math.max(1, formula(r)?.cap ?? 1));
export const orderLimit = (r: Room) => D.trading[r.level - 1]?.orderLimit ?? 6;
export function nextOrderTime(r: Room) { return TRADE_ORDERS[Math.min(r.level, 3) - 1].time; }
export const clueTime = () => CLUE_TIME;
export const hireTime = () => HIRE_TIME;
export function dormRecover(r: Room) {
  const base = (D.dorm[r.level - 1]?.manpowerRecover ?? 150) / 100;
  return base + Math.min(1.5, r.ops.reduce((s, c) => s + effFor(c, 'DORMITORY'), 0));
}
export function laborSpeed() {
  let k = 1;
  for (const r of Object.values(S.rooms)) if (r.type === 'POWER' && r.ops.some(active)) k += D.powerBuff + roomEff(r) / 100;
  return k;
}

// ---------------- 模拟 ----------------
/** 推进 dt 游戏秒 */
export function tick(dt: number) {
  S.time += dt;
  const h = dt / 3600;
  const inRoom = new Set<string>();
  for (const [id, r] of Object.entries(S.rooms)) {
    if (r.type === 'EMPTY') continue;
    r.ops.forEach((c) => inRoom.add(c));
    if (r.type === 'DORMITORY') {
      const rec = dormRecover(r) * h;
      for (const c of r.ops) S.morale[c] = Math.min(MORALE_MAX, (S.morale[c] ?? 0) + rec);
      continue;
    }
    if (isWorkRoom(r.type)) for (const c of r.ops) S.morale[c] = Math.max(0, (S.morale[c] ?? 0) - h * (r.type === 'CONTROL' ? 0.5 : 1));
    const sp = speedOf(r);
    if (!sp) continue;
    if (r.type === 'MANUFACTURE') produce(id, r, dt * sp);
    else if (r.type === 'TRADING') trade(r, dt * sp);
    else if (r.type === 'MEETING') {
      r.progress = (r.progress ?? 0) + dt * sp;
      while (r.progress >= CLUE_TIME && (r.clues?.length ?? 0) < 7) {
        r.progress -= CLUE_TIME;
        const left = [1, 2, 3, 4, 5, 6, 7].filter((x) => !r.clues!.includes(x));
        const got = left[Math.floor(Math.random() * left.length)];
        r.clues!.push(got);
        log(`会客室搜集到 线索 ${got}`);
      }
      if ((r.clues?.length ?? 0) >= 7) r.progress = Math.min(r.progress, CLUE_TIME);
    } else if (r.type === 'HIRE') {
      r.progress = (r.progress ?? 0) + dt * sp;
      while (r.progress >= HIRE_TIME && (r.contacts ?? 0) < 3) { r.progress -= HIRE_TIME; r.contacts = (r.contacts ?? 0) + 1; }
      if ((r.contacts ?? 0) >= 3) r.progress = 0;
    }
  }
  // 未进驻干员缓慢恢复
  for (const c of D.chars) if (!inRoom.has(c.id) && S.morale[c.id] < MORALE_MAX) S.morale[c.id] = Math.min(MORALE_MAX, S.morale[c.id] + h * 0.5);
  // 无人机
  if (S.labor < laborMax()) {
    S.laborProg += dt * laborSpeed();
    while (S.laborProg >= D.laborRecover && S.labor < laborMax()) { S.laborProg -= D.laborRecover; S.labor++; }
  } else S.laborProg = 0;
}
function produce(_id: string, r: Room, work: number) {
  const f = formula(r);
  if (!f) return;
  r.progress = (r.progress ?? 0) + work;
  while (r.progress >= f.time) {
    if ((r.stock ?? 0) + f.count > manuCap(r) || !f.costs.every(([i, n]) => (S.depot[i] ?? 0) >= n)) { r.progress = f.time; return; }
    f.costs.forEach(([i, n]) => (S.depot[i] -= n));
    r.progress -= f.time;
    r.stock = (r.stock ?? 0) + f.count;
  }
}
function trade(r: Room, work: number) {
  r.orders ??= [];
  if (r.orders.length >= orderLimit(r)) { r.progress = 0; return; }
  r.progress = (r.progress ?? 0) + work;
  const t = nextOrderTime(r);
  while (r.progress >= t && r.orders.length < orderLimit(r)) {
    r.progress -= t;
    const max = D.trading[r.level - 1]?.orderRarity ?? 1;
    const roll = Math.random();
    const tier = max >= 3 && roll > 0.7 ? 2 : max >= 2 && roll > 0.35 ? 1 : 0;
    r.orders.push({ gold: TRADE_ORDERS[tier].gold, lmd: TRADE_ORDERS[tier].lmd });
  }
}

// ---------------- 操作 ----------------
export function setOps(slot: string, ops: string[]) {
  const r = S.rooms[slot];
  ops = ops.slice(0, maxOps(r));
  for (const c of ops) { const w = whereIs(c); if (w && w !== slot) S.rooms[w].ops = S.rooms[w].ops.filter((x) => x !== c); }
  r.ops = ops;
  emit();
}
export function removeOp(cid: string) {
  const w = whereIs(cid);
  if (w) { S.rooms[w].ops = S.rooms[w].ops.filter((x) => x !== cid); emit(); }
}
export function collect(slot?: string): number {
  let n = 0;
  for (const [id, r] of Object.entries(S.rooms)) {
    if (slot && id !== slot) continue;
    if (r.type === 'MANUFACTURE' && r.stock) {
      const f = formula(r)!;
      S.depot[f.item] = (S.depot[f.item] ?? 0) + r.stock; n += r.stock; r.stock = 0;
    }
  }
  if (n) emit();
  return n;
}
export function deliver(slot?: string): { lmd: number; pending: number } {
  let lmd = 0, pending = 0;
  for (const [id, r] of Object.entries(S.rooms)) {
    if ((slot && id !== slot) || r.type !== 'TRADING' || !r.orders) continue;
    r.orders = r.orders.filter((o) => {
      if ((S.depot['3003'] ?? 0) < o.gold) { pending++; return true; }
      S.depot['3003'] -= o.gold; S.depot['4001'] = (S.depot['4001'] ?? 0) + o.lmd; lmd += o.lmd;
      return false;
    });
  }
  if (lmd) emit();
  return { lmd, pending };
}
export function accelerate(slot: string, drones: number): number {
  const r = S.rooms[slot];
  drones = Math.min(drones, S.labor);
  if (drones <= 0) return 0;
  if (r.type === 'MANUFACTURE') produce(slot, r, drones * DRONE_SEC);
  else if (r.type === 'TRADING') trade(r, drones * DRONE_SEC);
  else return 0;
  S.labor -= drones; emit();
  return drones;
}
export function exchangeClues(slot: string): boolean {
  const r = S.rooms[slot];
  if ((r.clues?.length ?? 0) < 7) return false;
  r.clues = []; S.credit += 200 + r.level * 50; log('线索交流开启，获得信用'); emit();
  return true;
}
export function canAfford(cost: [string, number][], labor: number) {
  return S.labor >= labor && cost.every(([i, n]) => (S.depot[i] ?? 0) >= n);
}
function pay(cost: [string, number][], labor: number) { S.labor -= labor; cost.forEach(([i, n]) => (S.depot[i] -= n)); }
export function powerAfter(slot: string, type: RoomType, level: number) {
  const { supply, use } = power();
  const cur = S.rooms[slot];
  const curE = cur.type === 'EMPTY' ? 0 : D.rooms[cur.type].phases[cur.level - 1].electricity;
  const nextE = D.rooms[type].phases[level - 1].electricity;
  const s2 = supply - Math.max(curE, 0) + Math.max(nextE, 0);
  const u2 = use - Math.max(-curE, 0) + Math.max(-nextE, 0);
  return { supply: s2, use: u2, ok: u2 <= s2 };
}
export const countOf = (t: RoomType) => Object.values(S.rooms).filter((r) => r.type === t).length;
export function build(slot: string, type: RoomType): string | null {
  const def = D.rooms[type], p = def.phases[0];
  if (countOf(type) >= def.maxCount) return `${def.name}数量已达上限`;
  if (!powerAfter(slot, type, 1).ok) return '电力不足';
  if (!canAfford(p.cost, p.labor)) return '无人机或材料不足';
  pay(p.cost, p.labor);
  S.rooms[slot] = makeRoom(type, 1);
  if (type === 'DORMITORY') S.rooms[slot].wall = DORM_WALLS[Math.floor(Math.random() * DORM_WALLS.length)];
  log(`建造了 ${def.name}`); emit();
  return null;
}
export function upgrade(slot: string): string | null {
  const r = S.rooms[slot];
  if (r.type === 'EMPTY') return '无设施';
  const def = D.rooms[r.type], p = def.phases[r.level];
  if (!p) return '已达最高等级';
  if (!powerAfter(slot, r.type, r.level + 1).ok) return '电力不足';
  if (!canAfford(p.cost, p.labor)) return '无人机或材料不足';
  pay(p.cost, p.labor);
  r.level++;
  log(`${def.name} 升级至 Lv.${r.level}`); emit();
  return null;
}
export function demolish(slot: string): string | null {
  const r = S.rooms[slot];
  if (r.type === 'EMPTY' || r.type === 'CONTROL' || r.type === 'MEETING') return '该设施无法拆除';
  if (r.type === 'POWER') {
    const { supply, use } = power();
    if (use > supply - D.rooms.POWER.phases[r.level - 1].electricity) return '拆除后电力不足';
  }
  collect(slot);
  S.rooms[slot] = { type: 'EMPTY', level: 0, ops: [] };
  log(`拆除了 ${D.rooms[r.type].name}`); emit();
  return null;
}

/** 智能排班：按技能效率为每个设施挑选干员 */
export function autoAssign(initial = false, onlyEmpty = false) {
  const taken = new Set<string>();
  if (onlyEmpty) Object.values(S.rooms).forEach((r) => r.ops.forEach((c) => taken.add(c)));
  else Object.values(S.rooms).forEach((r) => { if (r.type !== 'PRIVATE') r.ops = []; });
  Object.values(S.rooms).forEach((r) => { if (r.type === 'PRIVATE') r.ops.forEach((c) => taken.add(c)); });
  const order: RoomType[] = ['CONTROL', 'TRADING', 'MANUFACTURE', 'POWER', 'MEETING', 'HIRE', 'TRAINING', 'WORKSHOP', 'DORMITORY'];
  for (const t of order) {
    for (const r of Object.values(S.rooms)) {
      if (r.type !== t) continue;
      const need = maxOps(r) - r.ops.length;
      if (need <= 0) continue;
      const pool = D.chars.filter((c) => !taken.has(c.id) && (t === 'DORMITORY' ? S.morale[c.id] < MORALE_MAX - 1 || initial : S.morale[c.id] > 4));
      const scored = pool.map((c) => {
        const rel = buffsFor(c.id, t).filter((b) => buffApplies(b, itemOf(r)));
        return { c, rel: rel.length, s: effFor(c.id, t, itemOf(r)) + rel.length * 3 + c.rarity * 0.01 + (S.morale[c.id] ?? 0) * 0.02 };
      })
        .filter((x) => t === 'DORMITORY' ? true : x.rel > 0)
        .sort((a, z) => z.s - a.s);
      const pick = (t === 'DORMITORY' && !initial ? pool.sort((a, z) => S.morale[a.id] - S.morale[z.id]).map((c) => ({ c })) : scored)
        .slice(0, t === 'DORMITORY' && initial ? 3 : need);
      for (const { c } of pick) { r.ops.push(c.id); taken.add(c.id); }
    }
  }
  if (!initial) emit();
}
/** 疲劳干员进宿舍，宿舍满心情干员出宿舍 */
export function rotateTired(): number {
  let moved = 0;
  const dorms = Object.values(S.rooms).filter((r) => r.type === 'DORMITORY');
  for (const d of dorms) d.ops = d.ops.filter((c) => { const keep = S.morale[c] < MORALE_MAX - 0.01; if (!keep) moved++; return keep; });
  for (const r of Object.values(S.rooms)) {
    if (!isWorkRoom(r.type)) continue;
    r.ops = r.ops.filter((c) => {
      if (S.morale[c] > 0) return true;
      const d = dorms.find((x) => x.ops.length < maxOps(x));
      if (d) d.ops.push(c);
      moved++;
      return false;
    });
  }
  autoAssign(false, true);
  return moved;
}
export const tired = () => Object.values(S.rooms).flatMap((r) => (isWorkRoom(r.type) ? r.ops.filter((c) => S.morale[c] <= 0) : []));
export { isWorkRoom, CHAR, SLOT };

/** 活动室使用者：每间安排一名未进驻、有基建小人的干员 */
export function assignPrivate() {
  const used = new Set(Object.values(S.rooms).flatMap((r) => r.ops));
  const pool = D.chars.filter((c) => !used.has(c.id) && (chibiIndex as Record<string, unknown>)[c.id] && c.rarity >= 5);
  let i = 0;
  for (const r of Object.values(S.rooms)) if (r.type === 'PRIVATE' && !r.ops.length && pool[i]) r.ops = [pool[i++].id];
}
