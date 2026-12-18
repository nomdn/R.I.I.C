import { D, VISUAL, asset, avatar, roomName, itemIcon, type Slot } from './data';
import { S, maxOps, storeyUnlocked, formula, manuCap, orderLimit, speedOf, MORALE_MAX, isWorkRoom } from './state';
import * as S3 from './scene3d';
import { initChibi, syncChibis, updateChibis, setChibiEnabled, control, getChibi, walkTo, project, H_TARGET } from './chibi';
import themes from '../data/themes.json';

export const U = 50;                        // 卡片层：1 格 = 50px
const ROWS = 12, COLS = 45, TOP = 40, PAD = 40;
export const WORLD_W = COLS * U + PAD * 2, WORLD_H = ROWS * U + TOP + 40;
const MAX_SC = 9;
const CARD_ZOOM_MAX = 1.3;                  // 卡片视图缩放上限（相对适配比例）；到顶后不再响应缩放
const MIN_ZOOM = 0.9;                       // 缩放下限（相对适配比例）
const OUTPUT = new Set(['MANUFACTURE', 'TRADING', 'POWER']);

let world: HTMLElement, viewport: HTMLElement;
let tx = 0, ty = 0, sc = 1, fitSc = 1;
export let blueprint = false;               // 建造模式：强制卡片视图
let mode: 'card' | '3d' = 'card';           // 只有聚焦房间 / 行动模式才进 3D
let focus: string | null = null;
let action: { slot: string; cid: string; camX: number } | null = null;
let prevView: [number, number, number] | null = null;
let onPick: (slot: string) => void = () => {};
let onMode: (m: 'card' | '3d', focus: string | null) => void = () => {};
const THEMES = themes as string[];

export const rectOf = (s: Slot) => ({
  x: PAD + s.offset.col * U,
  y: TOP + (ROWS - s.offset.row - s.size.row) * U,
  w: s.size.col * U, h: s.size.row * U,
});
/** 房间编号，如 B301 */
export const roomCode = (() => {
  const map = new Map<string, string>();
  const by: Record<string, Slot[]> = {};
  for (const s of D.slots) if (!['ELEVATOR', 'CORRIDOR'].includes(s.category) && s.storey) (by[s.storey] ??= []).push(s);
  for (const [st, list] of Object.entries(by)) list.sort((a, z) => a.offset.col - z.offset.col).forEach((s, i) => map.set(s.id, `${st}${String(i + 1).padStart(2, '0')}`));
  return (id: string) => map.get(id) ?? '';
})();

export function initMap(vp: HTMLElement, pick: (slot: string) => void, modeCb: typeof onMode) {
  viewport = vp; onPick = pick; onMode = modeCb;
  const c3 = document.createElement('canvas'); c3.className = 'layer-3d';
  vp.append(c3);
  S3.initScene(c3); initChibi();
  world = document.createElement('div');
  world.className = 'world';
  world.style.width = WORLD_W + 'px'; world.style.height = WORLD_H + 'px';
  vp.appendChild(world);
  for (const s of D.slots) {
    const el = document.createElement('div');
    const r = rectOf(s);
    el.className = 'slot';
    el.dataset.slot = s.id;
    el.dataset.cat = s.category;
    Object.assign(el.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
    el.innerHTML = '<div class="cell"></div><div class="card"></div><div class="frame"></div><div class="bubble"></div>';
    world.appendChild(el);
  }
  bindPanZoom();
  S3.resize(vp.clientWidth, vp.clientHeight);   // 首帧直接同步一次，别等 ResizeObserver
  const ro = new ResizeObserver(() => { S3.resize(vp.clientWidth, vp.clientHeight); computeFit(); apply(); });
  ro.observe(vp);
  computeFit();
  // 开局：卡片视图按适配尺寸居中（3D 只能通过点击房间卡片进入）
  sc = fitSc;
  tx = (vp.clientWidth - WORLD_W * sc) / 2;
  ty = (vp.clientHeight - WORLD_H * sc) / 2 + vp.clientHeight * 0.03;
  apply();
}

// ---------- 渲染 ----------
export function setBlueprint(on: boolean) { blueprint = on; if (on && focus) exitFocus(); apply(); }
export const isCard = () => mode === 'card';
export const focused = () => focus;
export const inAction = () => action;

const slotKey = (s: Slot) => {
  if (s.category === 'ELEVATOR') return 'ELEVATOR';
  if (s.category === 'CORRIDOR') return 'CORRIDOR';
  if (!storeyUnlocked(s.storey)) return 'LOCKED';
  return S.rooms[s.id]?.type ?? 'EMPTY';
};
const themeOf = (id: string) => {
  const r = S.rooms[id];
  if (!r) return null;
  if (r.type === 'DORMITORY') return THEMES.includes(r.wall ?? '') ? r.wall! : 'furni_dormw';
  if (r.type === 'PRIVATE') { const h = [...id].reduce((a, c) => a + c.charCodeAt(0), 0); return THEMES.includes(r.wall ?? '') ? r.wall! : THEMES[h % THEMES.length]; }
  return null;
};

/** 活动室两两紧挨着：同层、左右格恰好相接的那一侧墙，只要两边都建好就常开（原版就是这样，没有开合动画） */
const privateNeighbor = (() => {
  const map = new Map<string, { l?: string; r?: string }>();
  const rooms = D.slots.filter((s) => s.category === 'CUSTOM_P');
  for (const s of rooms) {
    const l = rooms.find((o) => o.storey === s.storey && o.offset.row === s.offset.row && o.offset.col + o.size.col === s.offset.col);
    const r = rooms.find((o) => o.storey === s.storey && o.offset.row === s.offset.row && s.offset.col + s.size.col === o.offset.col);
    map.set(s.id, { l: l?.id, r: r?.id });
  }
  return map;
})();
const isBuiltPrivate = (id?: string) => !!id && S.rooms[id]?.type === 'PRIVATE';

export function render() {
  const rooms3d: { slot: Slot; key: string; theme?: string | null; openL?: boolean; openR?: boolean }[] = [];
  const chibis: { slot: Slot; ops: string[]; dorm: boolean }[] = [];
  for (const s of D.slots) {
    const el = world.querySelector<HTMLElement>(`[data-slot="${s.id}"]`)!;
    const key = slotKey(s);
    const r = S.rooms[s.id];
    const v = VISUAL[key === 'LOCKED' ? 'EMPTY' : key];
    el.dataset.type = key;
    el.classList.toggle('out', OUTPUT.has(key));
    el.classList.toggle('working', !!r && r.type !== 'EMPTY' && OUTPUT.has(key) && speedOf(r) > 0);
    el.style.setProperty('--c', OUTPUT.has(key) ? v?.color ?? '#fff' : '#ffffff');
    const html = card(s, key);
    if (el.dataset.html !== html) { el.dataset.html = html; el.querySelector('.card')!.innerHTML = html; }
    const bub = bubble(s);
    const be = el.querySelector<HTMLElement>('.bubble')!;
    if (be.dataset.h !== bub) { be.dataset.h = bub; be.innerHTML = bub; }
    const nb = key === 'PRIVATE' ? privateNeighbor.get(s.id) : undefined;
    rooms3d.push({ slot: s, key, theme: themeOf(s.id), openL: nb && isBuiltPrivate(nb.l), openR: nb && isBuiltPrivate(nb.r) });
    if (r && r.ops.length && key !== 'LOCKED') chibis.push({ slot: s, ops: r.ops, dorm: r.type === 'DORMITORY' });
  }
  S3.syncRooms(rooms3d);
  syncChibis(chibis);
}

/** 待办高亮：列表中的房间发白光，其余压暗；null 取消 */
export function setHighlight(ids: Set<string> | null) {
  viewport.classList.toggle('hl-on', !!ids);
  world.querySelectorAll<HTMLElement>('.slot').forEach((e) => e.classList.toggle('hl', !!ids?.has(e.dataset.slot!)));
}

function stateText(id: string): [string, string] {
  const r = S.rooms[id];
  if (!r || r.type === 'EMPTY') return ['', ''];
  const work = speedOf(r) > 0;
  switch (r.type) {
    case 'MANUFACTURE': return (r.stock ?? 0) >= manuCap(r) || !r.ops.length ? ['bad', '已停止'] : work ? ['go', '生产中 ▸▸▸'] : ['', '空闲中'];
    case 'TRADING': return (r.orders?.length ?? 0) >= orderLimit(r) ? ['bad', '已饱和'] : work ? ['go', '交易中 ▸▸▸'] : ['bad', '已停止'];
    case 'POWER': return work ? ['go', '发电中 ▸▸▸'] : ['', '空闲中'];
    case 'MEETING': return (r.clues?.length ?? 0) >= 7 ? ['', '线索已满'] : work ? ['', '招待中'] : ['', '空闲中'];
    case 'HIRE': return (r.contacts ?? 0) >= 3 ? ['', '联络完成'] : work ? ['', '联络中'] : ['', '空闲中'];
    case 'DORMITORY': return r.ops.length ? ['', '休整中'] : ['', '空闲中'];
    case 'PRIVATE': return r.ops.length ? ['', '使用中'] : ['', '空闲中'];
    case 'TRAINING': return ['', r.ops.length ? '空闲中' : '空闲中'];
    default: return ['', work ? '工作中' : '空闲中'];
  }
}

function bubble(s: Slot): string {
  const r = S.rooms[s.id];
  if (!r) return '';
  if (r.type === 'MANUFACTURE' && r.stock) return `<i class="bb y"><img src="${asset('ui/common/icon_manuf_product')}" alt=""></i>`;
  if (r.type === 'TRADING' && r.orders?.length) return `<i class="bb b"><img src="${asset('ui/common/icon_trading_product')}" alt=""></i>`;
  if (r.type === 'MEETING' && (r.clues?.length ?? 0) >= 7) return `<i class="bb o"><img src="${asset('bp/clue_hint')}" alt=""></i>`;
  return '';
}

const RUNNER = `<svg viewBox="0 0 64 32" class="exit"><path d="M4 16l7-5.5v11zM13 16l7-5.5v11zM60 16l-7-5.5v11zM51 16l-7-5.5v11z" fill="#36c785"/><circle cx="34" cy="6" r="3" fill="#36c785"/><path d="M33 10l-6 6 3 2 4-4 1 6-6 9 3 2 6-8 4 5 3-2-5-7-1-7 4 3 4-1-1-3-5 0-4-3z" fill="#36c785"/></svg>`;
const PERSON = `<svg viewBox="0 0 10 22" class="pi"><circle cx="5" cy="3" r="2.6" fill="currentColor"/><path d="M1.6 7h6.8v8H7v7H3v-7H1.6z" fill="currentColor"/></svg>`;
const STACK = `<svg viewBox="0 0 40 24" class="stk"><path d="M12 2h16l3 6H9zM4 12h14l2 5H2zM22 12h14l2 5H20z" fill="#fff"/><rect x="2" y="19" width="36" height="3" fill="#fff"/></svg>`;

function card(s: Slot, key: string): string {
  if (key === 'ELEVATOR') return '<i class="cross"></i>';
  if (key === 'CORRIDOR') return `<div class="chip">${RUNNER}</div>`;
  if (key === 'LOCKED' || key === 'EMPTY') {
    const r = S.rooms[s.id];
    if (key === 'EMPTY' && r) return `<div class="blk">${STACK}<span>${s.category === 'CUSTOM_P' ? '可建造活动室' : '可建造'}</span></div>`;
    return `<div class="blk">${STACK}</div>`;
  }
  const r = S.rooms[s.id];
  const def = D.rooms[r.type as keyof typeof D.rooms];
  if (r.type === 'CONTROL') {
    return `<div class="ctrl"><img class="tree" src="${asset('select/bk_control')}" alt=""><div class="ctrl-t"><i class="par l"></i><div><b>控制中枢</b><small>LEVEL OF CONTROL_INTERFACE</small>
      <div class="ver"><i></i><em>VER</em><strong>${r.level}.0</strong></div></div><i class="par r"></i></div></div>`;
  }
  const lv = def.phases.map((_, i) => `<i class="${i < r.level ? 'on' : ''}"></i>`).join('');
  const [cls, txt] = stateText(s.id);
  const cap = maxOps(r);
  const seg = Array.from({ length: Math.max(cap, 1) }, (_, i) => `<i class="${i < r.ops.length ? 'on' : ''}"></i>`).join('');
  const wm = r.type === 'PRIVATE' ? 'dormitory' : r.type.toLowerCase();
  const head = r.type === 'PRIVATE' && r.ops[0] ? `<span class="pv"><img src="${avatar(r.ops[0])}" alt=""></span>` : '';
  const tired = isWorkRoom(r.type) && r.ops.some((c) => (S.morale[c] ?? 0) <= 0);
  const hire = r.type === 'HIRE' ? `<img class="hi" src="${asset('room/icon_assist')}" alt="">` : '';
  return `${OUTPUT.has(r.type) ? '<i class="lbar"></i>' : ''}<div class="in"><img class="wm" src="${asset('select/bk_' + wm)}" alt="" onerror="this.remove()">${head}
    <div class="ttl"><b>${roomName(r.type)}</b><span class="lvb">${lv}</span></div>
    <div class="st ${tired ? 'bad' : cls}">${tired ? '注意力涣散' : txt}</div>${hire}
    ${r.type === 'RECYCLE' ? '' : `<div class="cnt">${PERSON}<b class="${r.ops.length < cap ? 'lack' : ''}">${r.ops.length}</b><small>/${cap}</small></div>`}
    ${r.type === 'PRIVATE' || r.type === 'RECYCLE' ? '' : `<div class="seg">${seg}</div>`}</div>`;
}

// ---------- 视图 ----------
function computeFit() {
  const vw = viewport.clientWidth, vh = viewport.clientHeight;
  fitSc = Math.min(vw / WORLD_W, (vh * 0.82) / WORLD_H);
}
/** 缩放上下限：卡片视图有上限，到顶即不再响应；特写 / 行动模式用整档位 */
const scCap = () => (focus || action ? MAX_SC : fitSc * CARD_ZOOM_MAX);
const scFloor = () => fitSc * MIN_ZOOM;
function apply() {
  const vw = viewport.clientWidth, vh = viewport.clientHeight;
  sc = Math.min(scCap(), Math.max(scFloor(), sc));
  const w = WORLD_W * sc, h = WORLD_H * sc;
  if (!animating) {
    tx = w < vw ? (vw - w) / 2 : Math.min(vw * 0.4, Math.max(vw * 0.6 - w, tx));
    ty = h < vh ? (vh - h) / 2 : Math.min(vh * 0.4, Math.max(vh * 0.6 - h, ty));
  }
  world.style.transform = `translate(${tx}px,${ty}px) scale(${sc})`;
  if (!action) {
    const wx = (vw / 2 - tx) / sc, wy = (vh / 2 - ty) / sc;
    const k = S3.G / U;
    S3.setView((wx - PAD) * k, (TOP + ROWS * U - wy) * k, (vh / sc) * k);
  }
  // 模式只由「是否聚焦房间 / 行动模式」决定：缩放不再把卡片视图切成 3D
  const m = focus || action ? '3d' : 'card';
  if (m !== mode) { mode = m; setChibiEnabled(m === '3d'); onMode(mode, focus); }
  viewport.classList.toggle('mode-card', mode === 'card');
  viewport.classList.toggle('mode-3d', mode === '3d');
}

/** 每帧：行动模式镜头跟随 + 小人动画 + 3D 绘制 */
export function frame() {
  const vw = viewport.clientWidth, vh = viewport.clientHeight;
  if (vw > 0 && vh > 0) S3.ensureSize(vw, vh);   // 首帧布局为 0 时自愈，别停在 300×150
  if (mode !== '3d') return;
  if (action) {
    const s = slotOf(action.slot)!, c = getChibi(action.cid);
    if (!vw || !vh) return;                    // 尺寸未就绪：别把 NaN 写进镜头
    const unitsH = (s.size.row * S3.G) / 0.72;
    const x0 = s.offset.col * S3.G, W = s.size.col * S3.G;
    const halfW = (unitsH * vw / vh) / 2;
    // 镜头中心跟住小人（房间边缘允许露到画外），只在整间房比视野还窄时锁房间中心
    const want = !c ? x0 + W / 2 : W <= halfW * 2 ? x0 + W / 2 : Math.min(x0 + W - halfW * 0.35, Math.max(x0 + halfW * 0.35, c.x));
    if (!Number.isFinite(action.camX)) action.camX = c?.x ?? x0 + W / 2;
    action.camX += (want - action.camX) * 0.12;
    S3.setView(action.camX, s.offset.row * S3.G + s.size.row * S3.G * 0.5 - 0.6, unitsH);
  }
  const moving = updateChibis();
  S3.draw(moving || !!action);
  if (action) placeActionTags();
}

function placeActionTags() {
  const c = getChibi(action!.cid);
  const tag = document.getElementById('act-tag'), emo = document.getElementById('act-emo');
  if (!c || !tag || !emo) return;
  const vw = viewport.clientWidth, vh = viewport.clientHeight;
  const ui = viewport.getBoundingClientRect();
  const k = 1920 / ui.width;
  const feet = project(c.x, c.floor, c.z, vw, vh), head = project(c.x, c.floor + H_TARGET + 0.4, c.z, vw, vh);
  tag.style.transform = `translate(${feet.x * k}px,${feet.y * k}px)`;
  emo.style.transform = `translate(${head.x * k}px,${head.y * k}px)`;
}

let animating = false;
function animateTo(ntx: number, nty: number, nsc: number, ms = 450) {
  const [a, b, c] = [tx, ty, sc];
  const t0 = performance.now();
  animating = true;
  const step = (now: number) => {
    const p = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - p, 3);
    sc = Math.exp(Math.log(c) + (Math.log(nsc) - Math.log(c)) * e);
    tx = a + (ntx - a) * e; ty = b + (nty - b) * e;
    apply();
    if (p < 1) requestAnimationFrame(step); else animating = false;
  };
  requestAnimationFrame(step);
}
export function fit() {
  if (action) exitAction();
  if (focus) exitFocus(false);
  const vw = viewport.clientWidth, vh = viewport.clientHeight;
  animateTo((vw - WORLD_W * fitSc) / 2, (vh - WORLD_H * fitSc) / 2 + vh * 0.03, fitSc);
}
export function zoomBy(k: number, cx = viewport.clientWidth / 2, cy = viewport.clientHeight / 2) {
  const next = Math.min(scCap(), Math.max(scFloor(), sc * k));
  if (Math.abs(next / sc - 1) < 1e-4) return;   // 已到上限 / 下限：不再响应缩放请求
  const wx = (cx - tx) / sc, wy = (cy - ty) / sc;
  sc = next;
  tx = cx - wx * sc; ty = cy - wy * sc;
  apply();
}
const slotOf = (id: string) => D.slots.find((x) => x.id === id);
/** 电梯间 / 走廊：没有设施状态，只有静态 3D 模型，点击只进特写不开抽屉 */
export const isPassage = (id: string) => { const c = slotOf(id)?.category; return c === 'ELEVATOR' || c === 'CORRIDOR'; };

/** 聚焦一个房间（游戏里点击房间后的特写） */
export function enterFocus(id: string) {
  const s = slotOf(id);
  if (!s) return;
  if (!focus) prevView = [tx, ty, sc];
  focus = id;
  const r = rectOf(s), vw = viewport.clientWidth, vh = viewport.clientHeight;
  const nsc = Math.min(MAX_SC, (vw * 0.72) / r.w, (vh * 0.64) / r.h);
  const cx = vw * 0.5, cy = vh * 0.5;
  setSel(id);
  viewport.classList.add('focusing');
  animateTo(cx - (r.x + r.w / 2) * nsc, cy - (r.y + r.h / 2) * nsc, nsc);
  onMode('3d', focus);
}
export function exitFocus(restore = true) {
  if (!focus) return;
  if (action) exitAction();
  focus = null;
  viewport.classList.remove('focusing');
  setSel(null);
  if (restore && prevView) animateTo(...prevView);
  else apply();                               // 没有回放视角时也要同步模式 / 缩放下限
  prevView = null;
  onMode('card', null);
}

/** 行动模式：操控活动室使用者 */
export function enterAction(id: string): boolean {
  const r = S.rooms[id], s = slotOf(id);
  const cid = r?.ops[0];
  if (!s || !cid || !getChibi(cid)) return false;
  if (focus !== id) enterFocus(id);
  action = { slot: id, cid, camX: getChibi(cid)!.x };
  control(cid);
  // 不再隐藏其它房间：行动模式只把镜头推近，周围设施照常渲染
  setSel(null);
  document.body.classList.add('in-action');
  apply();
  onMode('3d', focus);
  return true;
}
export function exitAction() {
  if (!action) return;
  control(null);
  S3.isolate(null);
  const id = action.slot;
  action = null;
  document.body.classList.remove('in-action');
  if (focus === id) setSel(id);
  apply();
  onMode(focus ? '3d' : 'card', focus);
}

function setSel(id: string | null) {
  world.querySelectorAll('.slot.sel').forEach((e) => e.classList.remove('sel'));
  if (id) world.querySelector(`[data-slot="${id}"]`)?.classList.add('sel');
}
export function focusSlot(id: string) { setSel(id); }
export function clearSel() { if (!focus) setSel(null); }

/** 行动模式：点击地面让受控小人走到该屏幕坐标（client 坐标系） */
export function walkToScreen(clientX: number, clientY: number) {
  if (!action) return;
  const rc = viewport.getBoundingClientRect();
  const c = getChibi(action.cid);
  const p = S3.screenToPlane(((clientX - rc.left) / rc.width) * 2 - 1, -((clientY - rc.top) / rc.height) * 2 + 1, c?.z ?? -2.2);
  if (p) walkTo(action.cid, p.x);
}

function bindPanZoom() {
  let down = false, moved = 0, sx = 0, sy = 0;
  const pts = new Map<number, { x: number; y: number }>();
  let pinch = 0;
  viewport.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement).closest('.no-pan')) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    down = true; moved = 0; sx = e.clientX; sy = e.clientY;
    viewport.setPointerCapture(e.pointerId);
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); }
  });
  viewport.addEventListener('pointermove', (e) => {
    if (!down || animating || action) return;
    const prev = pts.get(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch) zoomBy(d / pinch, (a.x + b.x) / 2, (a.y + b.y) / 2);
      pinch = d; moved = 99; return;
    }
    if (!prev) return;
    tx += e.clientX - prev.x; ty += e.clientY - prev.y;
    moved = Math.max(moved, Math.hypot(e.clientX - sx, e.clientY - sy));
    viewport.classList.toggle('dragging', moved > 4);
    apply();
  });
  const up = (e: PointerEvent) => {
    pts.delete(e.pointerId);
    if (pts.size) return;
    down = false; pinch = 0;
    viewport.classList.remove('dragging');
    if (moved >= 5) return;
    if (action) { walkToScreen(e.clientX, e.clientY); return; }
    const slot = (document.elementsFromPoint(e.clientX, e.clientY) as HTMLElement[]).find((x) => x.classList?.contains('slot'));
    if (slot && slot.dataset.type !== 'LOCKED') onPick(slot.dataset.slot!);
  };
  viewport.addEventListener('pointerup', up);
  viewport.addEventListener('pointercancel', up);
  viewport.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (action) return;
    if (focus && e.deltaY > 0) { exitFocus(); return; }
    const rect = viewport.getBoundingClientRect();
    zoomBy(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX - rect.left, e.clientY - rect.top);
  }, { passive: false });
}
export { MORALE_MAX };
