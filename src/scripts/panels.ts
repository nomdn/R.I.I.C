import { D, VISUAL, CHAR, PROF, asset, avatar, portrait, itemIcon, roomName, richDesc, charBuffs, buffsFor, buffApplies, effFor, texStyle, fmtTime, DORM_WALLS, type RoomType } from './data';
import {
  S, emit, maxOps, setOps, removeOp, collect, deliver, accelerate, exchangeClues, build, upgrade, demolish, power, powerAfter, itemOf,
  canAfford, countOf, formula, manuCap, orderLimit, nextOrderTime, speedOf, roomEff, dormRecover, laborSpeed, laborMax,
  whereIs, MORALE_MAX, DRONE_SEC, clueTime, hireTime, autoAssign, rotateTired, tired, isWorkRoom, storeyUnlocked, controlLevel,
} from './state';
import { focusSlot, clearSel, enterFocus, focused, roomCode } from './map';

const $ = <T extends HTMLElement = HTMLElement>(s: string, r: ParentNode = document) => r.querySelector<T>(s)!;
let drawerSlot: string | null = null;

export function toast(msg: string) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  $('#toasts').appendChild(t);
  setTimeout(() => t.classList.add('out'), 2200);
  setTimeout(() => t.remove(), 2600);
}
const mood = (c: string) => {
  const m = S.morale[c] ?? 0;
  return `<div class="mood ${m <= 0 ? 'tired' : m < 8 ? 'low' : ''}"><i style="width:${(m / MORALE_MAX) * 100}%"></i><span>${m.toFixed(1)}</span></div>`;
};
const cost = (items: [string, number][], labor: number) =>
  `<span class="cost"><span class="${S.labor >= labor ? '' : 'bad'}"><img src="${asset('room/accel_labor')}" alt="">${labor}</span>${items
    .map(([i, n]) => `<span class="${(S.depot[i] ?? 0) >= n ? '' : 'bad'}" title="${D.items[i]?.name}"><img src="${itemIcon(i)}" alt="">${n}</span>`).join('')}</span>`;
const skillRow = (b: ReturnType<typeof charBuffs>[number], on: boolean) =>
  `<div class="skill ${on ? 'on' : 'off'}"><img src="${asset('bskill/' + b.icon)}" alt="" style="background:${b.color}"><div><b>${b.name}${b.eff ? `<em>${b.eff}</em>` : ''}</b><p>${richDesc(b.desc)}</p></div></div>`;

// ================= 房间详情 =================
export function openRoom(slot: string) {
  const r = S.rooms[slot];
  if (!r || r.type === 'EMPTY') { closeDrawer(); openBuild(slot); return; }
  enterFocus(slot);
  if ($('#drawer').classList.contains('open')) { drawerSlot = slot; renderDrawer(); }
  renderFocus();
}
export function openDrawer(slot: string) {
  drawerSlot = slot;
  $('#drawer').classList.add('open');
  renderDrawer();
}
export function closeDrawer() { drawerSlot = null; $('#drawer').classList.remove('open'); }
export const drawerOpen = () => $('#drawer').classList.contains('open');

/** 聚焦房间时的标题栏 + 左侧页签 + 左下状态卡；行动模式标题 */
export function renderFocus() {
  const id = focused();
  const title = $('#fh-title'), cardEl = $('#fh-card'), tabs = $('#fh-tabs'), at = $('#act-title');
  const set = (el: HTMLElement, h: string) => { if (el.dataset.h !== h) { el.dataset.h = h; el.innerHTML = h; } };
  if (!id || !S.rooms[id] || S.rooms[id].type === 'EMPTY') { set(title, ''); set(cardEl, ''); set(tabs, ''); return; }
  const r = S.rooms[id], def = D.rooms[r.type as RoomType], v = VISUAL[r.type];
  const out = ['MANUFACTURE', 'TRADING', 'POWER'].includes(r.type);
  const lc = out ? v.color : '#ffffff';
  const lv = def.phases.map((_, i) => `<i class="${i < r.level ? 'on' : ''}"></i>`).join('');
  const icon = `<img src="${asset(v.icon)}" alt="" style="${out ? '' : 'filter:brightness(0) invert(1)'}">`;
  set(title, `${icon}<b>${def.name}${roomCode(id)}</b><span class="lvb" style="--c:${lc}">${lv}</span><button data-f="info" class="fh-i">i</button>`);
  set(at, `${icon}<b>${def.name}${roomCode(id)}</b><span class="lvb" style="--c:${lc}">${lv}</span>`);
  const tab = (f: string, img: string, label: string) => `<button data-f="${f}"><img src="${asset(img)}" alt=""><span>${label}</span></button>`;
  set(tabs, r.type === 'PRIVATE'
    ? tab('info', 'room/icon_room_detail', '设施信息') + tab('act', 'ui/ctrl/icon_touch_char', '使用者') + tab('deco', 'room/icon_DIY', '装扮模式') + tab('shop', 'room/icon_DIY_shop', '装扮商店')
    : tab('info', 'room/icon_room_detail', '设施信息') + tab('ops', 'room/icon_station_info', '进驻信息'));
  const sp = speedOf(r);
  let body = '';
  if (r.type === 'MANUFACTURE') {
    const f = formula(r)!;
    const left = sp ? (f.time - (r.progress ?? 0)) / sp : 0;
    const st = (r.stock ?? 0) >= manuCap(r) ? '已停止' : sp ? '生产中' : '空闲中';
    body = `<div class="fc-main"><span class="fc-ico"><img src="${itemIcon(f.item)}" alt=""></span><div><b>${D.items[f.item].name}</b><em>${fmtTime(left)}<img src="${asset('ui/common/icon_labor')}" alt=""></em></div>
      <div class="fc-r"><span class="${sp ? 'go' : ''}">${st}</span><strong>${r.stock ?? 0}<small>/${manuCap(r)}</small></strong></div></div>
      <div class="fc-bar"><i style="width:${((r.progress ?? 0) / f.time) * 100}%"></i></div>`;
  } else if (r.type === 'TRADING') {
    const t = nextOrderTime(r);
    body = `<div class="fc-main"><span class="fc-ico"><img src="${itemIcon('4001')}" alt=""></span><div><b>龙门币订单</b><em>${fmtTime(sp ? (t - (r.progress ?? 0)) / sp : 0)}</em></div>
      <div class="fc-r"><span class="${sp ? 'go' : ''}">${sp ? '交易中' : '已停止'}</span><strong>${r.orders?.length ?? 0}<small>/${orderLimit(r)}</small></strong></div></div>
      <div class="fc-bar"><i style="width:${((r.progress ?? 0) / t) * 100}%"></i></div>`;
  } else if (r.type === 'PRIVATE') {
    const c = r.ops[0];
    const pct = c ? Math.round(((S.morale[c] ?? 0) / MORALE_MAX) * 20) : 0;
    set(cardEl, `<div class="fcard pv"><div class="fc-pv">${c ? `<img src="${portrait(c)}" alt="">` : ''}<div>
      <svg viewBox="0 0 40 40"><rect x="2" y="16" width="8" height="22" fill="#ffd23b"/><rect x="16" y="6" width="8" height="32" fill="#ffd23b"/><rect x="30" y="12" width="8" height="26" fill="#ffd23b"/></svg><span>${pct}%</span><span class="up">▲</span>
      <svg viewBox="0 0 40 40"><path d="M20 38V18M20 18c0-8 6-12 14-12-1 8-6 12-14 12zM20 24c0-7-5-10-12-10 1 7 5 10 12 10z" fill="#9bcf3c" stroke="#9bcf3c" stroke-width="2"/></svg><span>氛围值</span><span class="val">${(D.dorm[r.level - 1]?.decorationLimit ?? 1000) / 5}</span></div></div></div>`);
    return;
  } else {
    body = `<div class="fc-ops">${r.ops.map((c) => `<span><img src="${avatar(c)}" alt=""><b>${CHAR.get(c)?.name}</b>${mood(c)}</span>`).join('') || '<p class="hint">暂无进驻干员</p>'}</div>`;
  }
  set(cardEl, `<div class="fcard" style="--c:${v.color}">${body}</div>`);
}
let pressing = false;
addEventListener('pointerdown', () => (pressing = true), true);
addEventListener('pointerup', () => setTimeout(() => (pressing = false), 0), true);
export function refreshDrawer() { if (!pressing && drawerSlot && $('#drawer').classList.contains('open')) renderDrawer(true); }

function renderDrawer(soft = false) {
  const slot = drawerSlot!, r = S.rooms[slot];
  if (!r || r.type === 'EMPTY') { closeDrawer(); return; }
  const def = D.rooms[r.type], v = VISUAL[r.type], ph = def.phases[r.level - 1], next = def.phases[r.level];
  const sp = speedOf(r), eff = roomEff(r);
  const el = $('#drawer');
  const scroll = el.querySelector('.dw-scroll')?.scrollTop ?? 0;
  el.style.setProperty('--c', v.color);
  const stat = (icon: string, label: string, val: string) => `<div class="stat"><img src="${asset('room/' + icon)}" alt=""><span>${label}</span><b>${val}</b></div>`;
  let special = '';
  if (r.type === 'MANUFACTURE') {
    const f = formula(r)!;
    const avail = D.formulas.filter((x) => x.level <= r.level);
    const left = f ? (f.time - (r.progress ?? 0)) / Math.max(sp, 1e-9) : 0;
    special = `<section><h3>生产配方</h3><div class="formulas">${avail.map((x) => `<button data-act="formula" data-id="${x.id}" class="${x.id === r.formula ? 'cur' : ''}"><img src="${itemIcon(x.item)}" alt=""><span>${D.items[x.item].name}</span><small>${fmtTime(x.time)}</small>${x.costs.length ? `<small class="fc">${x.costs.filter(([i]) => i !== '4001').map(([i, n]) => `${D.items[i]?.name}×${n}`).join(' ')}</small>` : ''}</button>`).join('')}</div>
      <div class="prog"><div class="bar"><i style="width:${f ? ((r.progress ?? 0) / f.time) * 100 : 0}%"></i></div><span>${sp ? `剩余 ${fmtTime(left)}` : '无干员工作'}</span></div>
      <div class="row-btns"><span class="big"><img src="${itemIcon(f.item)}" alt="">${r.stock ?? 0}<small>/ ${manuCap(r)}</small></span>
      <button class="btn y" data-act="collect" ${r.stock ? '' : 'disabled'}>收取</button>
      <button class="btn" data-act="accel" ${S.labor && sp ? '' : 'disabled'}><img src="${asset('room/accel_labor')}" alt="">无人机加速 ×${Math.max(1, Math.ceil(((f.time - (r.progress ?? 0)) / Math.max(sp, 1)) / DRONE_SEC))}</button></div>
      ${f.costs.length ? `<p class="hint">消耗：${f.costs.map(([i, n]) => `${D.items[i].name}×${n}（库存 ${S.depot[i] ?? 0}）`).join('，')}</p>` : ''}</section>`;
  } else if (r.type === 'TRADING') {
    const t = nextOrderTime(r);
    special = `<section><h3>订单 <small>${r.orders?.length ?? 0}/${orderLimit(r)}</small></h3><div class="orders">${(r.orders ?? []).map((o) =>
      `<div class="order"><img src="${itemIcon('3003')}" alt="">×${o.gold}<span>→</span><img src="${itemIcon('4001')}" alt="">${o.lmd}</div>`).join('') || '<p class="hint">暂无订单</p>'}</div>
      <div class="prog"><div class="bar"><i style="width:${((r.progress ?? 0) / t) * 100}%"></i></div><span>${sp ? `下一单 ${fmtTime((t - (r.progress ?? 0)) / sp)}` : '无干员工作'}</span></div>
      <div class="row-btns"><span class="big"><img src="${itemIcon('3003')}" alt="">${S.depot['3003'] ?? 0}<small>赤金库存</small></span>
      <button class="btn y" data-act="deliver" ${r.orders?.length ? '' : 'disabled'}>交付订单</button>
      <button class="btn" data-act="accel" ${S.labor && sp ? '' : 'disabled'}><img src="${asset('room/accel_labor')}" alt="">无人机加速 ×${Math.max(1, Math.ceil((t - (r.progress ?? 0)) / Math.max(sp, 1) / DRONE_SEC))}</button></div></section>`;
  } else if (r.type === 'DORMITORY') {
    special = `<section><h3>宿舍</h3><div class="stats">${stat('stamina_recovery', '心情恢复', `+${dormRecover(r).toFixed(2)}/h`)}${stat('comfort_limit', '氛围上限', String(D.dorm[r.level - 1].decorationLimit))}</div>
      <div class="walls">${DORM_WALLS.map((w) => `<button data-act="wall" data-id="${w}" class="${r.wall === w ? 'cur' : ''}" style="${texStyle(VISUAL.DORMITORY, w)}"></button>`).join('')}</div></section>`;
  } else if (r.type === 'MEETING') {
    special = `<section><h3>线索搜集</h3><div class="clues">${[1, 2, 3, 4, 5, 6, 7].map((n) => `<span class="${r.clues?.includes(n) ? 'got' : ''}">${n}</span>`).join('')}</div>
      <div class="prog"><div class="bar"><i style="width:${((r.progress ?? 0) / clueTime()) * 100}%"></i></div><span>${sp ? `下一条 ${fmtTime((clueTime() - (r.progress ?? 0)) / sp)}` : '无干员工作'}</span></div>
      <div class="row-btns"><span class="big"><img src="${asset('room/SOCIAL_PT')}" alt="">${S.credit}<small>信用</small></span><button class="btn y" data-act="clue" ${(r.clues?.length ?? 0) >= 7 ? '' : 'disabled'}>开启线索交流</button></div></section>`;
  } else if (r.type === 'HIRE') {
    special = `<section><h3>人脉资源联络</h3><div class="prog"><div class="bar"><i style="width:${((r.progress ?? 0) / hireTime()) * 100}%"></i></div><span>${(r.contacts ?? 0) >= 3 ? '联络次数已满' : sp ? `下次 ${fmtTime((hireTime() - (r.progress ?? 0)) / sp)}` : '无干员工作'}</span></div>
      <div class="row-btns"><span class="big">${r.contacts ?? 0}<small>/ 3 公开招募刷新</small></span><button class="btn y" data-act="contact" ${r.contacts ? '' : 'disabled'}>使用一次</button></div></section>`;
  } else if (r.type === 'POWER') {
    const p = power();
    special = `<section><h3>电力与无人机</h3><div class="stats">${stat('provide_power', '基建电力', `${p.use}/${p.supply}`)}${stat('accel_labor', '无人机充能', `×${laborSpeed().toFixed(2)}`)}</div></section>`;
  } else if (r.type === 'CONTROL') {
    const all = r.ops.flatMap((c) => buffsFor(c, 'CONTROL').map((b) => ({ b, c })));
    special = `<section><h3>中枢效果</h3>${all.map(({ b }) => skillRow(b, true)).join('') || '<p class="hint">暂无进驻干员</p>'}
      <div class="storeys">${Object.values(D.storeys).map((s) => `<span class="${storeyUnlocked(s.id) ? 'ok' : ''}">${s.id}<small>Lv.${s.unlockControlLevel}</small></span>`).join('')}</div></section>`;
  }
  const opsHtml = Array.from({ length: maxOps(r) }, (_, i) => {
    const c = r.ops[i];
    if (!c) return `<button class="opcard empty" data-act="pick"><img src="${asset('room/icon_add')}" alt=""><span>进驻干员</span></button>`;
    const ch = CHAR.get(c)!;
    const all = charBuffs(c);
    return `<div class="opcard r${ch.rarity}"><div class="op-img"><img src="${portrait(c)}" alt="" loading="lazy"></div><div class="op-info">
      <div class="op-name"><b>${ch.name}</b><small>${PROF[ch.profession] ?? ''} ${'★'.repeat(ch.rarity)}</small><button class="x" data-act="remove" data-id="${c}" title="撤下">✕</button></div>
      ${mood(c)}${all.map((b) => skillRow(b, b.room === r.type && buffApplies(b, itemOf(r)))).join('')}</div></div>`;
  }).join('');

  const html = `<div class="dw-head"><img src="${asset(v.icon)}" alt=""><div><h2>${def.name}</h2><p>${v.en}</p></div><span class="lv">Lv.${r.level}</span><button class="close" data-act="close">✕</button></div>
  <div class="dw-scroll"><div class="dw-hero" style="${texStyle(v, r.type === 'DORMITORY' ? r.wall : undefined)}"><img src="${asset('select/bk_' + (r.type === 'PRIVATE' ? 'dormitory' : r.type.toLowerCase()))}" alt="" onerror="this.remove()"></div>
  <p class="desc">${def.desc}</p>
  <div class="stats">${stat(ph.electricity >= 0 ? 'provide_power' : 'cost_power', '电力', (ph.electricity > 0 ? '+' : '') + ph.electricity)}${stat('max_station', '进驻', `${r.ops.length}/${maxOps(r)}`)}
  ${isWorkRoom(r.type) && r.type !== 'CONTROL' ? stat('product_power', '效率', sp ? `${Math.round(sp * 100)}%` : '停工') + stat('spec_level', '技能加成', `+${eff}%`) : ''}</div>
  ${special}
  <section><h3>进驻信息 <span class="h-act"><button data-act="pick">更换</button><button data-act="clear">清空</button></span></h3><div class="opcards">${opsHtml}</div></section>
  <section class="upg"><h3>设施</h3>${next ? `<div class="row-btns"><span>升级至 Lv.${r.level + 1}：${cost(next.cost, next.labor)} <small>电力 ${next.electricity}</small></span><button class="btn y" data-act="upgrade">升级</button></div>` : '<p class="hint">已达最高等级</p>'}
  ${['CONTROL', 'MEETING'].includes(r.type) ? '' : '<button class="btn danger" data-act="demolish">拆除设施</button>'}</section></div>`;
  if (soft && html === lastHtml) return;
  lastHtml = html;
  el.innerHTML = html;
  if (soft) el.querySelector('.dw-scroll')!.scrollTop = scroll;
}
let lastHtml = '';

export function bindDrawer() {
  $('#drawer').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (!b || !drawerSlot) return;
    const slot = drawerSlot, r = S.rooms[slot], id = b.dataset.id!;
    const err = (m: string | null) => m && toast(m);
    switch (b.dataset.act) {
      case 'close': closeDrawer(); break;
      case 'pick': openPicker(slot); break;
      case 'clear': setOps(slot, []); break;
      case 'remove': removeOp(id); break;
      case 'formula': if (r.formula !== id) { collect(slot); r.formula = id; r.progress = 0; emit(); } break;
      case 'collect': toast(`收取 ${collect(slot)} 件产物`); break;
      case 'deliver': { const d = deliver(slot); toast(d.lmd ? `交付获得 ${d.lmd} 龙门币` : '赤金不足，无法交付'); break; }
      case 'accel': { const f = formula(r); const need = r.type === 'MANUFACTURE' && f ? Math.ceil((f.time - (r.progress ?? 0)) / Math.max(speedOf(r), 1) / DRONE_SEC) : Math.ceil((nextOrderTime(r) - (r.progress ?? 0)) / Math.max(speedOf(r), 1) / DRONE_SEC); const n = accelerate(slot, Math.max(1, need)); toast(n ? `消耗 ${n} 架无人机` : '无人机不足'); break; }
      case 'wall': r.wall = id; emit(); break;
      case 'clue': exchangeClues(slot) && toast('线索交流已开启！'); break;
      case 'contact': if (r.contacts) { r.contacts--; emit(); toast('已刷新公开招募标签'); } break;
      case 'upgrade': err(upgrade(slot)) || toast('升级完成'); break;
      case 'demolish': if (confirm('确定拆除该设施？')) { const m = demolish(slot); if (m) toast(m); else { closeDrawer(); } } break;
    }
  });
}

// ================= 通用弹窗 =================
function modal(html: string, cls = '') {
  const m = $('#modal');
  m.className = 'modal open ' + cls;
  m.innerHTML = `<div class="modal-card">${html}</div>`;
  return m;
}
export function closeModal() { const m = $('#modal'); m.className = 'modal'; m.innerHTML = ''; }

// ================= 干员选择 =================
export function openPicker(slot: string) {
  const r = S.rooms[slot];
  const type = r.type as RoomType;
  const max = maxOps(r);
  let sel = [...r.ops];
  let onlyRel = isWorkRoom(type) && type !== 'CONTROL' ? true : type === 'CONTROL';
  let q = '', sort: 'eff' | 'mood' | 'rarity' = type === 'DORMITORY' ? 'mood' : 'eff';
  const m = modal(`<header class="pk-head" style="--c:${VISUAL[type].color}"><img src="${asset(VISUAL[type].icon)}" alt=""><div><h2>${roomName(type)} · 选择干员</h2><p>OPERATOR SELECT</p></div>
    <input class="pk-q" placeholder="搜索干员 / 技能" />
    <label class="pk-rel"><input type="checkbox" ${onlyRel ? 'checked' : ''}/>仅显示本设施技能</label>
    <select class="pk-sort"><option value="eff">技能效率</option><option value="mood">心情</option><option value="rarity">稀有度</option></select>
    <span class="pk-count"></span><button class="btn" data-pk="clear">清空</button><button class="btn y" data-pk="ok">确认</button><button class="close" data-pk="cancel">✕</button></header>
    <div class="pk-body"><div class="pk-grid"></div><aside class="pk-side"></aside></div>`, 'picker');
  ($('.pk-sort', m) as HTMLSelectElement).value = sort;
  const grid = $('.pk-grid', m), side = $('.pk-side', m);
  const item = itemOf(r);
  const rel = (id: string) => buffsFor(id, type).filter((b) => buffApplies(b, item));
  const draw = () => {
    const list = D.chars.filter((c) => {
      if (q && !(c.name.includes(q) || c.appellation.toLowerCase().includes(q.toLowerCase()) || charBuffs(c.id).some((b) => b.name.includes(q)))) return false;
      if (onlyRel && type !== 'DORMITORY' && !rel(c.id).length && !sel.includes(c.id)) return false;
      return true;
    }).sort((a, z) => (sel.includes(z.id) ? 1 : 0) - (sel.includes(a.id) ? 1 : 0)
      || (sort === 'eff' ? effFor(z.id, type, item) - effFor(a.id, type, item) || rel(z.id).length - rel(a.id).length
        : sort === 'mood' ? (type === 'DORMITORY' ? S.morale[a.id] - S.morale[z.id] : S.morale[z.id] - S.morale[a.id]) : 0)
      || z.rarity - a.rarity);
    grid.innerHTML = list.slice(0, 240).map((c) => {
      const i = sel.indexOf(c.id);
      const w = whereIs(c.id);
      const skills = rel(c.id);
      return `<button class="pcard r${c.rarity} ${i >= 0 ? 'sel' : ''}" data-id="${c.id}"><img src="${avatar(c.id)}" alt="" loading="lazy">
        ${i >= 0 ? `<em class="no">${i + 1}</em>` : ''}${w && w !== slot ? `<span class="where">${roomName(S.rooms[w].type)}</span>` : ''}
        <div class="pc-skills">${skills.map((b) => `<img src="${asset('bskill/' + b.icon)}" style="background:${b.color}" alt="" title="${b.name}">`).join('')}</div>
        ${effFor(c.id, type, item) ? `<span class="pc-eff">+${effFor(c.id, type, item)}%</span>` : ''}<b>${c.name}</b>${mood(c.id)}</button>`;
    }).join('') + (list.length > 240 ? `<p class="hint">还有 ${list.length - 240} 名干员，请搜索</p>` : '') + (!list.length ? '<p class="hint">没有符合条件的干员</p>' : '');
    $('.pk-count', m).textContent = `${sel.length} / ${max}`;
    side.innerHTML = sel.length ? sel.map((c) => `<div class="ps-item"><div class="ps-top"><img src="${avatar(c)}" alt=""><b>${CHAR.get(c)!.name}</b>${mood(c)}</div>${charBuffs(c).map((b) => skillRow(b, b.room === type)).join('')}</div>`).join('')
      : '<p class="hint">点击左侧干员进驻。<br>最多 ' + max + ' 名。</p>';
  };
  draw();
  $('.pk-q', m).addEventListener('input', (e) => { q = (e.target as HTMLInputElement).value.trim(); draw(); });
  $('.pk-rel input', m).addEventListener('change', (e) => { onlyRel = (e.target as HTMLInputElement).checked; draw(); });
  $('.pk-sort', m).addEventListener('change', (e) => { sort = (e.target as HTMLSelectElement).value as typeof sort; draw(); });
  m.onclick = (e) => {
    const t = e.target as HTMLElement;
    const card = t.closest<HTMLElement>('.pcard');
    if (card) {
      const id = card.dataset.id!;
      if (sel.includes(id)) sel = sel.filter((x) => x !== id);
      else if (sel.length < max) sel.push(id);
      else if (max === 1) sel = [id];
      else toast(`最多进驻 ${max} 名干员`);
      draw(); return;
    }
    const act = t.closest<HTMLElement>('[data-pk]')?.dataset.pk;
    if (act === 'clear') { sel = []; draw(); }
    if (act === 'cancel' || t === m) closeModal();
    if (act === 'ok') { setOps(slot, sel); closeModal(); }
  };
}

// ================= 建造 =================
const BUILDABLE: Record<string, RoomType[]> = {
  OUTPUT: ['MANUFACTURE', 'TRADING', 'POWER'], CUSTOM: ['DORMITORY'], CUSTOM_P: ['PRIVATE'], FUNCTION: ['WORKSHOP', 'HIRE', 'TRAINING', 'RECYCLE'],
};
export function openBuild(slot: string) {
  const s = D.slots.find((x) => x.id === slot)!;
  focusSlot(slot);
  const opts = slot === D.meetingSlot ? ['MEETING' as RoomType] : BUILDABLE[s.category] ?? [];
  const m = modal(`<header class="pk-head" style="--c:#ffd800"><img src="${asset('room/icon_architecture_mode')}" alt=""><div><h2>建造设施</h2><p>CONSTRUCTION · ${s.storey || '1F'}</p></div><span class="grow"></span><button class="close" data-b="cancel">✕</button></header>
  <div class="build-list">${opts.map((t) => {
    const def = D.rooms[t], p = def.phases[0], pa = powerAfter(slot, t, 1), cnt = countOf(t);
    const why = cnt >= def.maxCount ? `数量已达上限 ${def.maxCount}` : !pa.ok ? '电力不足' : !canAfford(p.cost, p.labor) ? '无人机或材料不足' : '';
    return `<div class="bopt" style="--c:${VISUAL[t].color}"><div class="bo-img" style="${texStyle(VISUAL[t])}"><img src="${asset('select/bk_' + (t === 'PRIVATE' ? 'dormitory' : t.toLowerCase()))}" alt="" onerror="this.remove()"></div>
      <div class="bo-info"><h3><img src="${asset(VISUAL[t].icon)}" alt="">${def.name}<small>${VISUAL[t].en}</small></h3><p>${def.desc}</p>
      <div class="bo-meta"><span>数量 ${cnt}/${def.maxCount}</span><span>电力 ${p.electricity > 0 ? '+' : ''}${p.electricity}（${pa.use}/${pa.supply}）</span>${cost(p.cost, p.labor)}</div></div>
      <button class="btn y" data-b="build" data-t="${t}" ${why ? 'disabled' : ''}>${why || '建造'}</button></div>`;
  }).join('') || '<p class="hint">该区域暂不可建造</p>'}</div>`, 'build');
  m.onclick = (e) => {
    const t = e.target as HTMLElement;
    const b = t.closest<HTMLElement>('[data-b]');
    if (t === m || b?.dataset.b === 'cancel') { closeModal(); clearSel(); return; }
    if (b?.dataset.b === 'build') {
      const msg = build(slot, b.dataset.t as RoomType);
      if (msg) toast(msg); else { closeModal(); toast('建造完成'); openRoom(slot); }
    }
  };
}

// ================= 进驻总览 =================
export function openOverview() {
  const order = ['CONTROL', 'MANUFACTURE', 'TRADING', 'POWER', 'MEETING', 'HIRE', 'TRAINING', 'WORKSHOP', 'RECYCLE', 'DORMITORY', 'PRIVATE'];
  const draw = () => {
    const rows = Object.entries(S.rooms).filter(([, r]) => r.type !== 'EMPTY')
      .sort(([, a], [, z]) => order.indexOf(a.type) - order.indexOf(z.type));
    return `<header class="pk-head" style="--c:#21cdcb"><img src="${asset('room/icon_station')}" alt=""><div><h2>进驻总览</h2><p>STATION OVERVIEW</p></div><span class="grow"></span>
      <button class="btn" data-o="rotate">疲劳轮换</button><button class="btn" data-o="fill">补满空位</button><button class="btn y" data-o="auto">智能排班</button><button class="close" data-o="cancel">✕</button></header>
      <div class="ov-list">${rows.map(([id, r]) => {
        const v = VISUAL[r.type], sp = speedOf(r);
        return `<div class="ov-row" style="--c:${v.color}"><button class="ov-name" data-o="go" data-id="${id}"><img src="${asset(v.icon)}" alt=""><b>${roomName(r.type)}</b><small>Lv.${r.level} · ${D.slots.find((s) => s.id === id)?.storey || '1F'}</small></button>
          <div class="ov-ops">${Array.from({ length: maxOps(r) }, (_, i) => r.ops[i] ? `<span class="ov-op"><img src="${avatar(r.ops[i])}" alt="" loading="lazy"><b>${CHAR.get(r.ops[i])!.name}</b>${mood(r.ops[i])}</span>` : '<span class="ov-op none">空</span>').join('')}</div>
          <span class="ov-eff">${r.type === 'DORMITORY' ? `+${dormRecover(r).toFixed(2)}/h` : isWorkRoom(r.type) && r.type !== 'CONTROL' ? (sp ? Math.round(sp * 100) + '%' : '停工') : ''}</span>
          <button class="btn sm" data-o="pick" data-id="${id}">更换</button></div>`;
      }).join('')}</div>`;
  };
  const m = modal(draw(), 'overview');
  const redraw = () => { $('.modal-card', m).innerHTML = draw(); };
  m.onclick = (e) => {
    const t = e.target as HTMLElement;
    const b = t.closest<HTMLElement>('[data-o]');
    if (t === m || b?.dataset.o === 'cancel') return closeModal();
    switch (b?.dataset.o) {
      case 'auto': autoAssign(); toast('已按技能效率重新排班'); redraw(); break;
      case 'fill': autoAssign(false, true); toast('已补满空位'); redraw(); break;
      case 'rotate': toast(`轮换了 ${rotateTired()} 名干员`); redraw(); break;
      case 'go': closeModal(); openRoom(b.dataset.id!); break;
      case 'pick': openPicker(b.dataset.id!); break;
    }
  };
}

// ================= 待办 =================
export function todos() {
  const list: { text: string; act: string; icon: string }[] = [];
  const manu = Object.values(S.rooms).filter((r) => r.type === 'MANUFACTURE' && r.stock).length;
  const trade = Object.values(S.rooms).reduce((s, r) => s + (r.type === 'TRADING' ? r.orders?.length ?? 0 : 0), 0);
  const clue = Object.values(S.rooms).some((r) => r.type === 'MEETING' && (r.clues?.length ?? 0) >= 7);
  const t = tired().length;
  if (manu) list.push({ text: `${manu} 个制造站可收取`, act: 'collect', icon: 'bp/icon_manuf_product' });
  if (trade) list.push({ text: `${trade} 个订单可交付`, act: 'deliver', icon: 'bp/icon_trading' });
  if (clue) list.push({ text: '线索已集齐，可开启交流', act: 'clue', icon: 'bp/clue_hint' });
  if (t) list.push({ text: `${t} 名干员注意力涣散`, act: 'rotate', icon: 'bp/img_alert' });
  if (S.labor >= laborMax()) list.push({ text: '无人机已满', act: 'none', icon: 'room/accel_labor' });
  return list;
}
export function runTodo(act: string) {
  if (act === 'collect') toast(`收取 ${collect()} 件产物`);
  if (act === 'deliver') { const d = deliver(); toast(d.lmd ? `获得 ${d.lmd} 龙门币${d.pending ? `，${d.pending} 单赤金不足` : ''}` : '赤金不足'); }
  if (act === 'clue') { const id = Object.keys(S.rooms).find((k) => S.rooms[k].type === 'MEETING'); if (id) openRoom(id); }
  if (act === 'rotate') toast(`轮换了 ${rotateTired()} 名干员`);
}
