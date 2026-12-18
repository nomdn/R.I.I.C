import { D, asset, fmtTime } from './data';
import { S, load, save, reset, tick, onChange, power, laborMax, laborSpeed, tired, collect, deliver, rotateTired, MORALE_MAX, manuCap, orderLimit, speedOf, isWorkRoom } from './state';
import { initMap, render, setBlueprint, blueprint, fit, frame, exitFocus, enterFocus, focused, isCard, setHighlight, enterAction, exitAction, inAction, walkToScreen, isPassage } from './map';
import { openRoom, openDrawer, bindDrawer, refreshDrawer, closeDrawer, drawerOpen, openOverview, openPicker, closeModal, runTodo, toast, renderFocus } from './panels';
import { hold, playSpecial, hasSpecial } from './chibi';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const SPEEDS = [1, 60, 600, 3600];
const set = (el: HTMLElement | null, html: string) => { if (el && el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; } };

// ---------- HUD 等比缩放（1920×1080 设计稿） ----------
function fitUI() { document.documentElement.style.setProperty('--s', String(innerWidth / 1920)); }
addEventListener('resize', fitUI); fitUI();

// ---------- 待办（EMERGENCY / NOTIFICATION） ----------
interface Todo { act: string; n: number; name: string; icon: string; slots: string[]; tip?: string; on?: boolean }
const roomsOf = (pred: (r: (typeof S.rooms)[string]) => boolean) => Object.entries(S.rooms).filter(([, r]) => pred(r)).map(([id]) => id);
function emergencies(): Todo[] {
  const manu = roomsOf((r) => r.type === 'MANUFACTURE' && ((r.stock ?? 0) >= manuCap(r) || !speedOf(r)));
  const trade = roomsOf((r) => r.type === 'TRADING' && ((r.orders?.length ?? 0) >= orderLimit(r) || !speedOf(r)));
  const tiredRooms = roomsOf((r) => isWorkRoom(r.type) && r.ops.some((c) => (S.morale[c] ?? 0) <= 0));
  return [
    { act: 'harvest', n: manu.length, name: '制造停工', icon: 'room/icon_title_manufact', slots: manu },
    { act: 'harvest', n: trade.length, name: '贸易停工', icon: 'room/icon_title_trading', slots: trade },
    { act: 'rotate', n: tired().length, name: '干员疲劳', icon: 'ui/station/icon_rest', slots: tiredRooms },
  ].filter((t) => t.n);
}
function notifications(): Todo[] {
  const harvest = roomsOf((r) => (r.type === 'MANUFACTURE' && !!r.stock) || (r.type === 'TRADING' && !!r.orders?.length));
  const dorms = roomsOf((r) => r.type === 'DORMITORY' && r.ops.some((c) => S.morale[c] >= MORALE_MAX - 0.01));
  const rested = Object.values(S.rooms).reduce((n, r) => n + (r.type === 'DORMITORY' ? r.ops.filter((c) => S.morale[c] >= MORALE_MAX - 0.01).length : 0), 0);
  const clue = roomsOf((r) => r.type === 'MEETING' && (r.clues?.length ?? 0) >= 7);
  return [
    { act: 'harvest', n: harvest.length, name: '可收获', icon: 'ui/common/icon_manuf_product', slots: harvest, tip: `${harvest.length}点击全部收获` },
    { act: 'rotate', n: rested, name: '干员休整', icon: 'ui/station/icon_rest', slots: dorms, tip: `${rested}个干员`, on: true },
    { act: 'clue', n: clue.length, name: '线索搜集', icon: 'bp/clue_hint', slots: clue },
  ].filter((t) => t.n);
}
let todoKind: '' | 'em' | 'nt' = '';
function setTodo(k: typeof todoKind) {
  todoKind = k;
  document.body.dataset.todo = k;
  document.querySelectorAll('.al').forEach((b) => b.classList.toggle('cur', (b as HTMLElement).dataset.ui === k));
  hud();
}

function hud() {
  const p = power();
  set($('#hud-labor'), `<i class="ic"><img src="${asset('ui/common/icon_labor')}" alt=""></i><span><b>${S.labor}</b><small>/${laborMax()}</small></span><em></em>`);
  $('#hud-labor').title = `无人机 · 充能速度 ×${laborSpeed().toFixed(2)}`;
  set($('#hud-power'), `<i class="ic"><img src="${asset('ui/common/icon_electric')}" alt=""></i><span><b class="${p.use > p.supply ? 'bad' : ''}">${p.use}</b><small>/${p.supply}</small></span>`);
  set($('#hud-lmd'), `<i class="ic"><img src="${asset('ui/common/icon_gold')}" alt=""></i><span><b>${S.depot['4001'] ?? 0}</b></span>`);
  set($('#hud-clock'), `<b>DAY ${Math.floor(S.time / 86400) + 1}</b><span>${fmtTime(S.time % 86400)}</span>`);
  document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) => b.classList.toggle('cur', Number(b.dataset.speed) === S.speed));
  const em = emergencies(), nt = notifications();
  $('#al-em').textContent = String(em.reduce((n, t) => n + t.n, 0));
  $('#al-nt').textContent = String(nt.reduce((n, t) => n + t.n, 0));
  const items = todoKind === 'em' ? em : todoKind === 'nt' ? nt : [];
  set($('#todo-bar'), `<span class="tb-h"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="2"/><path d="M7 12l3.5 3.5L17 9" fill="none" stroke="currentColor" stroke-width="2.4"/></svg>待办事项</span>`
    + items.map((t) => `<button data-todo="${t.act}" class="${t.on ? 'on' : ''}"><img src="${asset(t.icon)}" alt=""><em class="${t.tip ? '' : 'red'}">${t.tip ?? t.n}</em><b>${t.name}</b></button>`).join(''));
  if (todoKind && isCard()) setHighlight(new Set(items.flatMap((t) => t.slots)));
  else setHighlight(null);
  $('[data-ui="bp"]').classList.toggle('on', blueprint);
  $('[data-ui="bp"] b').textContent = blueprint ? 'ON' : 'OFF';
  renderFocus();
}

function onMode(mode: 'card' | '3d', focus: string | null) {
  document.body.dataset.mode = mode;
  document.body.classList.toggle('in-focus', !!focus);
  if (!document.body.classList.contains('in-action')) {
    const k = document.getElementById('pad-knob'); if (k) k.style.transform = '';
    const p = document.getElementById('pad'); if (p) p.hidden = true;
  }
  if (!focus && drawerOpen()) closeDrawer();
  if (mode !== 'card' && todoKind) setTodo('');
  renderFocus();
  hud();
}

function back() {
  if (document.querySelector('.modal.open')) return closeModal();
  if (!$('#emo-pick').hidden) { $('#emo-pick').hidden = true; return; }
  if (inAction()) return exitAction();
  if (drawerOpen()) return closeDrawer();
  if (focused()) return exitFocus();
  if (todoKind) return setTodo('');
  return fit();
}

function pick(slot: string) {
  if (isPassage(slot)) { enterFocus(slot); return; }   // 电梯间 / 走廊：只看 3D 模型，没有设施面板
  const r = S.rooms[slot];
  if (focused() === slot && r?.type === 'PRIVATE' && r.ops.length) { if (!enterAction(slot)) toast('干员小人加载中…'); return; }
  openRoom(slot);
}

function emote(n: number) {
  const el = $('#act-emo');
  el.classList.add('on');
  el.innerHTML = `<img src="/ark/ui/ctrl/emoji_${n}.png" alt="">`;
  clearTimeout((emote as any).t);
  (emote as any).t = setTimeout(() => el.classList.remove('on'), 2400);
}

function boot() {
  const resumed = load();
  if (resumed) {
    let off = Math.min((Date.now() - S.last) / 1000, 86400);
    const gained = off;
    while (off > 0) { const d = Math.min(off, 60); tick(d); off -= d; }
    if (gained > 120) setTimeout(() => toast(`离线期间基建运行了 ${fmtTime(gained)}`), 600);
  }
  initMap($('#viewport'), pick, onMode);
  bindDrawer();
  render(); hud();
  onChange(() => { render(); hud(); refreshDrawer(); });

  let last = performance.now(), acc = 0, slow = 0;
  const loop = (now: number) => {
    const dt = Math.min(0.5, (now - last) / 1000);
    last = now;
    acc += dt * S.speed;
    slow += dt;
    if (slow >= 0.5) {
      while (acc > 0) { const d = Math.min(acc, 120); tick(d); acc -= d; }
      slow = 0;
      render(); hud(); refreshDrawer();
    }
    frame();
    const act = inAction();
    const spBtn = document.querySelector<HTMLElement>('#act-special');   // 特殊动画按钮：只在小人有 Special spine 动画时出现
    if (spBtn) spBtn.hidden = !act || !hasSpecial(act.cid);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  setInterval(save, 5000);
  addEventListener('beforeunload', save);

  document.body.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const sp = t.closest<HTMLElement>('[data-speed]');
    if (sp) { S.speed = Number(sp.dataset.speed); hud(); return; }
    const todo = t.closest<HTMLElement>('[data-todo]');
    if (todo) {
      const a = todo.dataset.todo!;
      if (a === 'harvest') { const n = collect(); const d = deliver(); toast(`收取 ${n} 件产物${d.lmd ? `，交付获得 ${d.lmd} 龙门币` : ''}`); }
      else if (a === 'rotate') toast(`轮换了 ${rotateTired()} 名干员`);
      else runTodo(a);
      return;
    }
    const emo = t.closest<HTMLElement>('[data-emo]');
    if (emo) { emote(Number(emo.dataset.emo)); $('#emo-pick').hidden = true; return; }
    const ac = t.closest<HTMLElement>('[data-a]')?.dataset.a;
    const act = inAction();
    if (ac && act) {
      if (ac === 'emo') $('#emo-pick').hidden = !$('#emo-pick').hidden;
      if (ac === 'special') playSpecial(act.cid);
      return;
    }
    const f = t.closest<HTMLElement>('[data-f]')?.dataset.f;
    const fid = focused();
    if (f && fid) {
      if (f === 'info') (drawerOpen() ? closeDrawer() : openDrawer(fid));
      else if (f === 'ops') openPicker(fid);
      else if (f === 'act') { if (!S.rooms[fid].ops.length) openPicker(fid); else if (!enterAction(fid)) toast('干员小人加载中…'); }
      else toast('装扮模式随家具系统一起开放');
      return;
    }
    const a = t.closest<HTMLElement>('[data-ui]')?.dataset.ui;
    if (!a) return;
    if (a === 'overview') openOverview();
    if (a === 'bp') { setBlueprint(!blueprint); hud(); }
    if (a === 'back') back();
    if (a === 'home') { closeDrawer(); fit(); }
    if (a === 'info') toast('拖拽平移 · 滚轮缩放 · 点击设施进入特写 · 活动室点击使用者进入行动模式');
    if (a === 'em' || a === 'nt') setTodo(todoKind === a ? '' : a);
    if (a === 'act-exit') { $('#emo-pick').hidden = true; exitAction(); }
    if (a === 'eye') document.body.classList.toggle('hide-ui');
    if (a === 'reset' && confirm('重置基建存档？所有进度将清空。')) { closeDrawer(); exitFocus(false); reset(); toast('存档已重置'); }
  });
  const keys = new Set<string>();
  // 触控摇杆当前方向（键盘按下时以键盘为准）
  const padDir: { x: 0 | 1 | -1; z: 0 | 1 | -1 } = { x: 0, z: 0 };
  // 行动模式方向：键盘与触控摇杆共用，上/下 = z 负/正（远离/靠近镜头）
  const steer = () => {
    const act = inAction(); if (!act) return;
    const dx = keys.has('r') ? 1 : keys.has('l') ? -1 : padDir.x;
    const dz = keys.has('down') ? 1 : keys.has('up') ? -1 : padDir.z;
    hold(act.cid, dx as 0 | 1 | -1, dz as 0 | 1 | -1);
  };

  // ---------- 触控摇杆：按下处就地呼出，拖动四向移动 ----------
  const padEl = $('#pad'), knob = $('#pad-knob'), actEl = $('.act'), uiEl = $('#ui');
  const PAD_DEAD = 0.16, TAP_DIST = 6;
  let padId: number | null = null, padDownX = 0, padDownY = 0, padMoved = 0;
  let padCx = 0, padCy = 0, padR = 120, padMax = 72;  // 盘心（CSS px，相对 ui-root）/ 半径 / 满偏距离
  const setPad = (e: PointerEvent) => {
    const s = uiEl.getBoundingClientRect().width / 1920 || 1;   // ui-root 的等比缩放
    // 旋钮贴住手指（限制在盘内）；transform 在设计稿坐标系里，要除掉 --s
    const ox = e.clientX - padCx, oy = e.clientY - padCy;
    const k = Math.min(1, padR / (Math.hypot(ox, oy) || 1));
    knob.style.transform = `translate(${(ox * k) / s}px, ${(oy * k) / s}px)`;
    // 方向按「离按下点多远」判定：贴边呼出时盘心被夹进屏幕，不会一按下就误走
    const nx = (e.clientX - padDownX) / padMax, ny = (e.clientY - padDownY) / padMax;
    padDir.x = Math.abs(nx) < PAD_DEAD ? 0 : nx > 0 ? 1 : -1;
    padDir.z = Math.abs(ny) < PAD_DEAD ? 0 : ny > 0 ? 1 : -1;
    steer();
  };
  const padDown = (e: PointerEvent) => {
    if (!inAction() || padId !== null) return;
    // 顶部栏 / 侧边按钮 / 表情选择器等 UI 上按下不呼出摇杆
    if ((e.target as HTMLElement).closest('button, .act-top, .act-side, .emo-pick, .act-hint')) return;
    const ur = uiEl.getBoundingClientRect(), s = ur.width / 1920 || 1;
    // 按 CSS 像素定尺寸：手机上 --s 只有 0.2 左右，设计稿 320px 会缩成 60 多像素
    const d = Math.round(Math.max(180, Math.min(240, Math.min(innerWidth, innerHeight) * 0.5)));
    padR = d / 2; padMax = d * 0.3;
    padEl.style.setProperty('--pad-d', `${d / s}px`);
    // 盘心贴住按下点，并夹进屏幕
    padCx = Math.min(ur.width - padR, Math.max(padR, e.clientX - ur.left));
    padCy = Math.min(ur.height - padR, Math.max(padR, e.clientY - ur.top));
    padEl.style.left = `${padCx / s}px`;
    padEl.style.top = `${padCy / s}px`;
    padEl.hidden = false;
    padId = e.pointerId; padDownX = e.clientX; padDownY = e.clientY; padMoved = 0;
    actEl.setPointerCapture(e.pointerId);
    setPad(e);
    e.preventDefault();
  };
  const padMove = (e: PointerEvent) => {
    if (e.pointerId !== padId) return;
    padMoved = Math.max(padMoved, Math.hypot(e.clientX - padDownX, e.clientY - padDownY));
    setPad(e);
  };
  const padUp = (e: PointerEvent, tap: boolean) => {
    if (e.pointerId !== padId) return;
    padId = null; padDir.x = 0; padDir.z = 0;
    knob.style.transform = '';
    padEl.hidden = true;
    steer();
    // 几乎没位移＝轻点：让小人走到该点
    if (tap && padMoved < TAP_DIST) walkToScreen(e.clientX, e.clientY);
  };
  actEl.addEventListener('pointerdown', padDown);
  actEl.addEventListener('pointermove', padMove);
  actEl.addEventListener('pointerup', (e) => padUp(e, true));
  actEl.addEventListener('pointercancel', (e) => padUp(e, false));
  // 老一点的移动端浏览器不认 touch-action，再兜一层；按钮区除外，否则点不到
  const touchGuard = (e: TouchEvent) => {
    if (!inAction()) return;
    if ((e.target as HTMLElement).closest('button, .act-top, .act-side, .emo-pick, .act-hint')) return;
    e.preventDefault();
  };
  actEl.addEventListener('touchstart', touchGuard, { passive: false });
  actEl.addEventListener('touchmove', touchGuard, { passive: false });

  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') back();
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    if (inAction()) {
      const dir: Record<string, string> = { a: 'l', A: 'l', ArrowLeft: 'l', d: 'r', D: 'r', ArrowRight: 'r', w: 'up', W: 'up', ArrowUp: 'up', s: 'down', S: 'down', ArrowDown: 'down' };
      const k = dir[e.key];
      if (k) { if (k === 'r' || k === 'l') { keys.delete(k === 'r' ? 'l' : 'r'); } if (k === 'up' || k === 'down') { keys.delete(k === 'up' ? 'down' : 'up'); } keys.add(k); steer(); e.preventDefault(); return; }
    }
    if (e.key === 'b') $('[data-ui="bp"]').click();
    if (e.key === 'o') openOverview();
    if (e.key === 'h') document.body.classList.toggle('hide-ui');
    if (e.key === '`') $('#dbg').hidden = !$('#dbg').hidden;
    if (e.key >= '1' && e.key <= '4') { S.speed = SPEEDS[Number(e.key) - 1]; hud(); }
  });
  addEventListener('keyup', (e) => {
    const dir: Record<string, string> = { a: 'l', A: 'l', ArrowLeft: 'l', d: 'r', D: 'r', ArrowRight: 'r', w: 'up', W: 'up', ArrowUp: 'up', s: 'down', S: 'down', ArrowDown: 'down' };
    const k = dir[e.key]; if (k) keys.delete(k);
    steer();
  });
}
// 禁止复制 / 剪切 / 拖拽文字和右键菜单（输入框除外）
const editable = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest('input, textarea, select, [contenteditable]');
for (const ev of ['copy', 'cut', 'selectstart', 'dragstart', 'contextmenu'] as const)
  document.addEventListener(ev, (e) => { if (!editable(e.target)) e.preventDefault(); });
boot();
