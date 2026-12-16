// 基建小人：Spine 3.8 (build_char_*)，直接作为 three.js 网格画进 3D 场景，和房间模型一起做深度测试（前后遮挡）
import * as THREE from 'three';
import { addObject, G, markDirty, camera } from './scene3d';
import type { Slot } from './data';

declare const spine: any;
export const H_TARGET = 4.4;            // 小人高度（房间高 12）
const SPEED = 1.7;                      // 行走速度 单位/秒
const LANE: [number, number] = [-3.4, -1.6];   // 行走深度区间（门所在深度附近），越大越靠前
const SLOT_DZ = 0.0016;                 // 同一骨骼内每个插槽的前后偏移，避免 z-fighting

export interface Chibi {
  id: string; slot: string; skel: any; state: any; scale: number;
  x: number; z: number; target: number; targetZ: number; dir: 1 | -1; mode: 'idle' | 'walk' | 'rest' | 'act'; t: number;
  minX: number; maxX: number; minZ: number; maxZ: number; floor: number; anim: Record<string, string>; dorm: boolean;
  special: string | null;                       // 基建特殊动画（皮肤 spine 里的 Special 等），没有就不显示按钮
  mesh: THREE.Mesh; shadow: THREE.Mesh; geo: THREE.BufferGeometry; cap: number;
  controlled: boolean; hold: 0 | 1 | -1; holdZ: 0 | 1 | -1;
}

interface Loaded { data: any; tex: THREE.Texture }
const live = new Map<string, Chibi>();
const cache = new Map<string, Promise<Loaded | null>>();
const QUAD = [0, 1, 2, 2, 3, 0];
let clipper: any;
let enabled = true;
const shadowGeo = new THREE.CircleGeometry(1, 24);
const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false });

export function initChibi() { clipper = new spine.SkeletonClipping(); }
export function setChibiEnabled(on: boolean) { enabled = on; for (const c of live.values()) { c.mesh.visible = on; c.shadow.visible = on; } }

const pick = (names: string[], ...want: string[]) => {
  for (const w of want) { const hit = names.find((n) => n.toLowerCase() === w.toLowerCase()); if (hit) return hit; }
  for (const w of want) { const hit = names.find((n) => n.toLowerCase().includes(w.toLowerCase())); if (hit) return hit; }
  return names[0];
};

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = src; });
}
function load(id: string): Promise<Loaded | null> {
  let p = cache.get(id);
  if (p) return p;
  const base = `/ark/chibi/${id}/build_${id}`;
  p = (async () => {
    try {
      const [atlasText, skelBuf] = await Promise.all([
        fetch(base + '.atlas').then((r) => r.text()),
        fetch(base + '.skel').then((r) => r.arrayBuffer()),
      ]);
      const page = atlasText.split(/\r?\n/).map((l) => l.trim()).find((l) => /\.png$/i.test(l))!;
      const img = await loadImage(`/ark/chibi/${id}/${page}`);
      const tex = new THREE.Texture(img);
      tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.needsUpdate = true;
      const atlas = new spine.TextureAtlas(atlasText, () => ({ getImage: () => img, setFilters() {}, setWraps() {}, dispose() {}, three: tex }));
      const data = new spine.SkeletonBinary(new spine.AtlasAttachmentLoader(atlas)).readSkeletonData(new Uint8Array(skelBuf));
      return { data, tex };
    } catch (e) { console.warn('chibi load', id, e); return null; }
  })();
  cache.set(id, p);
  return p;
}

function makeGeo(cap: number) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(cap * 2), 2).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(cap * 3), 1).setUsage(THREE.DynamicDrawUsage));
  return g;
}

function create(id: string, slot: Slot, dorm: boolean, L: Loaded) {
  const skel = new spine.Skeleton(L.data);
  skel.setToSetupPose(); skel.updateWorldTransform();
  const names: string[] = L.data.animations.map((a: any) => a.name);
  const special = names.find((n) => /(^|_)special(?:_|$)/i.test(n)) ?? null;   // 波登可皮肤 / 薄绿月宵 等皮肤带的基建特殊动画
  const anim = {
    move: pick(names, 'Move', 'Walk', 'Relax'),
    idle: pick(names, 'Relax', 'Idle', 'Default'),
    sit: pick(names, 'Sit', 'Relax'),
    sleep: pick(names, 'Sleep', 'Sit', 'Relax'),
    interact: pick(names, 'Interact', 'Special', 'Relax'),
  };
  const st = new spine.AnimationState(new spine.AnimationStateData(L.data));
  st.data.defaultMix = 0.18;
  st.setAnimation(0, anim.idle, true); st.apply(skel); skel.updateWorldTransform();
  const off = new spine.Vector2(), size = new spine.Vector2();
  skel.getBounds(off, size, []);
  const h = L.data.height > 10 ? Math.min(L.data.height, size.y || L.data.height) : size.y || 200;
  const x0 = slot.offset.col * G, W = slot.size.col * G;
  const geo = makeGeo(4096);
  const mat = new THREE.MeshBasicMaterial({ map: L.tex, vertexColors: true, transparent: true, alphaTest: 0.04, side: THREE.DoubleSide, depthWrite: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.rotation.x = -Math.PI / 2; shadow.renderOrder = 2400;
  const c: Chibi = {
    id, slot: slot.id, skel, state: st, scale: H_TARGET / Math.max(60, h),
    minX: x0 + 2.2, maxX: x0 + W - 2.2, floor: slot.offset.row * G + 1.02,
    x: 0, z: LANE[0] + Math.random() * (LANE[1] - LANE[0]), target: 0, targetZ: 0, dir: Math.random() < 0.5 ? 1 : -1,
    minZ: -9, maxZ: -1,
    mode: 'idle', t: Math.random() * 3, anim, dorm, special, mesh, shadow, geo, cap: 4096, controlled: false, hold: 0, holdZ: 0,
  };
  c.x = c.minX + Math.random() * (c.maxX - c.minX);
  c.targetZ = c.z;
  if (dorm) { c.mode = 'rest'; st.setAnimation(0, Math.random() < 0.6 ? anim.sleep : anim.sit, true); c.t = 8 + Math.random() * 10; }
  st.update(Math.random() * 2);
  mesh.visible = shadow.visible = enabled;
  addObject(mesh); addObject(shadow);
  live.set(id, c);
}
function destroy(c: Chibi) {
  c.mesh.removeFromParent(); c.shadow.removeFromParent();
  c.geo.dispose(); (c.mesh.material as THREE.Material).dispose();
  live.delete(c.id);
}

/** 根据进驻情况增删小人 */
export function syncChibis(list: { slot: Slot; ops: string[]; dorm: boolean }[]) {
  const want = new Map<string, { slot: Slot; dorm: boolean }>();
  for (const r of list) for (const id of r.ops) want.set(id, { slot: r.slot, dorm: r.dorm });
  for (const [id, c] of live) { const w = want.get(id); if (!w || w.slot.id !== c.slot) destroy(c); }
  for (const [id] of want) {
    if (live.has(id)) continue;
    load(id).then((L) => { const cur = want.get(id); if (L && cur && !live.has(id)) { create(id, cur.slot, cur.dorm, L); markDirty(); } });
  }
}

function setAnim(c: Chibi, name: string, loop = true) {
  const cur = c.state.getCurrent(0);
  if (!cur || cur.animation.name !== name) c.state.setAnimation(0, name, loop);
}

function think(c: Chibi, dt: number) {
  if (c.controlled) {
    if (c.mode === 'act') { c.t -= dt; if (c.t <= 0) c.mode = 'idle'; return; }  // 特殊动画播完前不响应移动
    if (c.hold) { c.mode = 'walk'; c.dir = c.hold; c.target = c.hold > 0 ? c.maxX : c.minX; }
    if (c.holdZ) { c.mode = 'walk'; c.targetZ = c.holdZ > 0 ? c.maxZ : c.minZ; }
    if (c.mode === 'walk') {
      const step = SPEED * 1.25 * dt;
      const dx = c.target - c.x, dz = c.targetZ - c.z;
      const mx = Math.abs(dx) <= step ? dx : Math.sign(dx) * step;
      const mz = Math.abs(dz) <= step ? dz : Math.sign(dz) * step;
      c.x += mx; c.z += mz;
      if (mx && c.hold) c.dir = mx > 0 ? 1 : -1;
      if (mx || mz) setAnim(c, c.anim.move);
      else if (!c.hold && !c.holdZ) { c.mode = 'idle'; setAnim(c, c.anim.idle); }
    }
    return;
  }
  c.t -= dt;
  if (c.mode === 'walk') {
    const d = c.target - c.x, step = SPEED * dt;
    if (Math.abs(d) <= step) { c.x = c.target; c.mode = 'idle'; c.t = 1.5 + Math.random() * 4; setAnim(c, c.anim.idle); }
    else c.x += Math.sign(d) * step;
    return;
  }
  if (c.t > 0) return;
  if (c.dorm && Math.random() < 0.55) {
    c.mode = 'rest'; c.t = 6 + Math.random() * 12;
    setAnim(c, Math.random() < 0.5 ? c.anim.sleep : c.anim.sit);
    return;
  }
  c.mode = 'walk';
  c.target = c.minX + Math.random() * (c.maxX - c.minX);
  if (Math.random() < 0.3) c.z = LANE[0] + Math.random() * (LANE[1] - LANE[0]);
  c.dir = c.target > c.x ? 1 : -1;
  setAnim(c, c.anim.move);
}

const tmp = new Float32Array(2 * 8192);
const color = { r: 1, g: 1, b: 1, a: 1 };
/** 把骨骼当前姿态写进网格（世界坐标），支持裁剪附件 */
function build(c: Chibi) {
  const sk = c.skel;
  let pos = c.geo.attributes.position.array as Float32Array, uv = c.geo.attributes.uv.array as Float32Array;
  let col = c.geo.attributes.color.array as Float32Array, idx = c.geo.index!.array as Uint32Array;
  let nv = 0, ni = 0;
  const grow = (vNeed: number, iNeed: number) => {
    if (nv + vNeed <= c.cap && ni + iNeed <= c.cap * 3) return;
    const cap = Math.max(c.cap * 2, nv + vNeed + 64, Math.ceil((ni + iNeed) / 3) + 64);
    const g = makeGeo(cap);
    (g.attributes.position.array as Float32Array).set(pos.subarray(0, nv * 3));
    (g.attributes.uv.array as Float32Array).set(uv.subarray(0, nv * 2));
    (g.attributes.color.array as Float32Array).set(col.subarray(0, nv * 4));
    (g.index!.array as Uint32Array).set(idx.subarray(0, ni));
    c.geo.dispose(); c.geo = g; c.mesh.geometry = g; c.cap = cap;
    pos = g.attributes.position.array as Float32Array; uv = g.attributes.uv.array as Float32Array;
    col = g.attributes.color.array as Float32Array; idx = g.index!.array as Uint32Array;
  };
  const order = sk.drawOrder;
  for (let s = 0; s < order.length; s++) {
    const slot = order[s];
    const att = slot.getAttachment();
    if (!slot.bone.active || !att) { clipper.clipEndWithSlot(slot); continue; }
    let verts: Float32Array, n: number, tris: number[], uvs: ArrayLike<number>, ac: any;
    if (att instanceof spine.RegionAttachment) {
      att.computeWorldVertices(slot.bone, tmp, 0, 2); n = 4; tris = QUAD; uvs = att.uvs; ac = att.color; verts = tmp;
    } else if (att instanceof spine.MeshAttachment) {
      n = att.worldVerticesLength >> 1;
      if (n * 2 > tmp.length) { clipper.clipEndWithSlot(slot); continue; }
      att.computeWorldVertices(slot, 0, att.worldVerticesLength, tmp, 0, 2); tris = att.triangles; uvs = att.uvs; ac = att.color; verts = tmp;
    } else if (att instanceof spine.ClippingAttachment) {
      clipper.clipStart(slot, att); continue;
    } else { clipper.clipEndWithSlot(slot); continue; }
    const sc = slot.color, kc = sk.color;
    color.a = kc.a * sc.a * ac.a;
    if (color.a <= 0.001) { clipper.clipEndWithSlot(slot); continue; }
    color.r = kc.r * sc.r * ac.r; color.g = kc.g * sc.g * ac.g; color.b = kc.b * sc.b * ac.b;
    const z = c.z + s * SLOT_DZ;
    let vx: ArrayLike<number>, vt: ArrayLike<number>;
    if (clipper.isClipping()) {
      clipper.clipTriangles(verts, n * 2, tris, tris.length, uvs, color, null, false);
      vx = clipper.clippedVertices; vt = clipper.clippedTriangles;
      const cnt = vx.length / 8;
      grow(cnt, vt.length);
      for (let i = 0; i < cnt; i++) {
        const o = i * 8, v = nv + i;
        pos[v * 3] = vx[o]; pos[v * 3 + 1] = vx[o + 1]; pos[v * 3 + 2] = z;
        col[v * 4] = vx[o + 2]; col[v * 4 + 1] = vx[o + 3]; col[v * 4 + 2] = vx[o + 4]; col[v * 4 + 3] = vx[o + 5];
        uv[v * 2] = vx[o + 6]; uv[v * 2 + 1] = vx[o + 7];
      }
      for (let i = 0; i < vt.length; i++) idx[ni + i] = nv + vt[i];
      nv += cnt; ni += vt.length;
    } else {
      grow(n, tris.length);
      for (let i = 0; i < n; i++) {
        const v = nv + i;
        pos[v * 3] = verts[i * 2]; pos[v * 3 + 1] = verts[i * 2 + 1]; pos[v * 3 + 2] = z;
        col[v * 4] = color.r; col[v * 4 + 1] = color.g; col[v * 4 + 2] = color.b; col[v * 4 + 3] = color.a;
        uv[v * 2] = uvs[i * 2]; uv[v * 2 + 1] = uvs[i * 2 + 1];
      }
      for (let i = 0; i < tris.length; i++) idx[ni + i] = nv + tris[i];
      nv += n; ni += tris.length;
    }
    clipper.clipEndWithSlot(slot);
  }
  clipper.clipEnd();
  const g = c.geo;
  g.attributes.position.needsUpdate = true; g.attributes.uv.needsUpdate = true; g.attributes.color.needsUpdate = true; g.index!.needsUpdate = true;
  g.setDrawRange(0, ni);
}

let last = performance.now();
/** 每帧推进动画并重建网格；返回是否有小人需要重绘 */
export function updateChibis(): boolean {
  const now = performance.now();
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!enabled || !live.size) return false;
  const list = [...live.values()].sort((a, z) => a.z - z.z);
  list.forEach((c, i) => {
    think(c, dt);
    const sk = c.skel;
    sk.x = c.x; sk.y = c.floor;
    sk.scaleX = c.scale * c.dir; sk.scaleY = c.scale;
    c.state.update(dt); c.state.apply(sk); sk.updateWorldTransform();
    build(c);
    c.mesh.renderOrder = 2500 + i;
    c.shadow.position.set(c.x, c.floor + 0.02, c.z);
    c.shadow.scale.set(1.25, 0.45, 1);
  });
  return true;
}

// ---------- 行动模式接口 ----------
export const getChibi = (id: string) => live.get(id);
export function control(id: string | null) {
  for (const c of live.values()) {
    if (c.controlled && c.id !== id) { c.controlled = false; c.hold = 0; c.holdZ = 0; c.mode = 'idle'; c.t = 1; setAnim(c, c.anim.idle); }
  }
  const c = id ? live.get(id) : null;
  if (c) { c.controlled = true; c.mode = 'idle'; c.hold = 0; c.holdZ = 0; c.z = -2.2; c.targetZ = c.z; setAnim(c, c.anim.idle); }
}
export function walkTo(id: string, x: number) {
  const c = live.get(id); if (!c) return;
  c.target = Math.min(c.maxX, Math.max(c.minX, x)); c.mode = 'walk';
}
/** dirX / dirZ 各自为 -1 / 0 / 1；dirZ = 1 向前（靠近镜头、屏幕下方），-1 向后（屏幕上方） */
export function hold(id: string, dirX: 0 | 1 | -1, dirZ: 0 | 1 | -1 = 0) {
  const c = live.get(id); if (!c) return;
  c.hold = dirX; c.holdZ = dirZ;
  if (!dirX && c.mode === 'walk') { c.target = c.x; }
  if (!dirZ && c.mode === 'walk') { c.targetZ = c.z; }
}
export function doAction(id: string, kind: 'sit' | 'interact' | 'idle') {
  const c = live.get(id); if (!c) return;
  c.hold = 0; c.holdZ = 0; c.target = c.x; c.targetZ = c.z; c.mode = kind === 'idle' ? 'idle' : 'act';
  setAnim(c, kind === 'sit' ? c.anim.sit : kind === 'interact' ? c.anim.interact : c.anim.idle, kind !== 'interact');
  if (kind === 'interact') c.state.addAnimation(0, c.anim.idle, true, 0);
}
/** 播放皮肤自带的基建特殊动画（一次性，结束回到待机） */
export function playSpecial(id: string) {
  const c = live.get(id);
  if (!c?.special) return false;
  c.hold = 0; c.holdZ = 0; c.target = c.x; c.targetZ = c.z; c.mode = 'act';
  c.state.setAnimation(0, c.special, false);
  c.state.addAnimation(0, c.anim.idle, true, 0);
  c.t = (c.state.getCurrent(0)?.animation?.duration ?? 2) + 0.1;
  return true;
}
export const hasSpecial = (id: string) => !!live.get(id)?.special;
/** 世界坐标 → 屏幕像素（相对视口） */
export function project(x: number, y: number, z: number, w: number, h: number) {
  const v = new THREE.Vector3(x, y, z).project(camera);
  return { x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h, vis: v.z < 1 };
}
export const chibiCount = () => live.size;
