// three.js 3D 基建场景：房间模型来自客户端 AB 包导出的 prefab（scripts/export-rooms.py）
import * as THREE from 'three';
import type { Slot } from './data';

export const G = 6;                         // Unity 中 1 格 = 6 单位
export const CHIBI_Z = -2.6;                // 小人行走深度（门所在深度）
const BASE = '/ark/room3d/';

export const PREFAB: Record<string, string> = {
  CONTROL: 'room_control_8x4', MANUFACTURE: 'room_manufacture_4x2', TRADING: 'room_trading_4x2', POWER: 'room_power_4x2',
  MEETING: 'room_meeting_8x2', HIRE: 'room_hire_4x2', WORKSHOP: 'room_workshop_4x2', TRAINING: 'room_training_4x2',
  RECYCLE: 'room_recycle_4x2', ELEVATOR: 'room_elevator_1x2', CORRIDOR: 'room_corridor_2x2',
  EMPTY4: 'empty_4x2', EMPTY6: 'empty_6x2', EMPTY8: 'empty_8x2',
};

interface MeshJ { name: string; mat: string; pos: number[]; uv: number[]; idx: number[] }
interface MatJ { tex: string | null; shader: string; color: number[] | null; queue: number }
interface RoomJ { bbox: number[]; meshes: MeshJ[]; materials: Record<string, MatJ> }

let renderer: THREE.WebGLRenderer, scene: THREE.Scene;
export let camera: THREE.PerspectiveCamera;
const FOV = 22;
const loader = new THREE.TextureLoader();
const texCache = new Map<string, THREE.Texture>();
const tplCache = new Map<string, Promise<{ group: THREE.Group; shell: THREE.Box3 }>>();
const slotGroups = new Map<string, { key: string; group: THREE.Object3D }>();
let dirty = true;

function tex(file: string, repeat = false) {
  const k = file + repeat;
  let t = texCache.get(k);
  if (!t) {
    t = loader.load(file, () => (dirty = true));
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    texCache.set(k, t);
  }
  return t;
}

/** 按原版 Torappu shader 名还原混合方式 */
function material(name: string, m: MatJ): THREE.Material {
  const map = m.tex ? tex(`${BASE}tex/${m.tex}.png`) : null;
  const sh = m.shader;
  const p: THREE.MeshBasicMaterialParameters = { map, side: THREE.FrontSide };
  let order = m.queue > 0 ? m.queue : 2000;
  if (/Tag Hidden/.test(sh)) { const h = new THREE.MeshBasicMaterial({ visible: false }); (h as any).__order = 0; return h; }
  if (/Additive|Add Light/.test(sh) || (sh === '?' && /light/i.test(name))) {
    Object.assign(p, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    if (m.color) { p.color = new THREE.Color(m.color[0] * 2, m.color[1] * 2, m.color[2] * 2); p.opacity = m.color[3]; }
    order = Math.max(order, 3100);
  } else if (/Multiply/.test(sh) || /shadow/i.test(name)) {
    const mat = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, blending: THREE.CustomBlending });
    mat.blendSrc = THREE.DstColorFactor; mat.blendDst = THREE.ZeroFactor;
    (mat as any).__order = Math.max(order, 3050);
    return mat;
  } else if (/AlphaBlend/.test(sh)) {
    Object.assign(p, { transparent: true, depthWrite: false, side: THREE.DoubleSide });
    order = Math.max(order, 3000);
  } else if (/Cutout/.test(sh)) {
    p.alphaTest = 0.5;
  } else if (sh === '?') {
    p.alphaTest = 0.3;
  }
  const mat = new THREE.MeshBasicMaterial(p);
  (mat as any).__order = order;
  return mat;
}

function loadTemplate(prefab: string) {
  let pr = tplCache.get(prefab);
  if (pr) return pr;
  pr = fetch(BASE + prefab + '.json').then((r) => r.json()).then((j: RoomJ) => {
    const mats = new Map<string, THREE.Material>();
    const group = new THREE.Group();
    const shell = new THREE.Box3();
    for (const mj of j.meshes) {
      if (!mats.has(mj.mat)) mats.set(mj.mat, material(mj.mat, j.materials[mj.mat]));
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(mj.pos, 3));
      if (mj.uv.length) g.setAttribute('uv', new THREE.Float32BufferAttribute(mj.uv, 2));
      g.setIndex(mj.idx);
      g.computeBoundingBox();
      const mat = mats.get(mj.mat)!;
      const mesh = new THREE.Mesh(g, mat);
      mesh.renderOrder = (mat as any).__order;
      group.add(mesh);
      if (mj.name === 'room_02') shell.union(g.boundingBox!);
    }
    if (shell.isEmpty()) shell.set(new THREE.Vector3(j.bbox[0], j.bbox[1], j.bbox[2]), new THREE.Vector3(j.bbox[3], j.bbox[4], j.bbox[5]));
    return { group, shell };
  });
  tplCache.set(prefab, pr);
  return pr;
}

// ---------- 宿舍 / 活动室：墙纸 + 地板的盒子房间 ----------
const frameMat = new THREE.MeshBasicMaterial({ color: 0x14161a });
const ceilMat = new THREE.MeshBasicMaterial({ color: 0x23262b });
function plane(w: number, h: number, mat: THREE.Material, rep?: [number, number]) {
  const g = new THREE.PlaneGeometry(w, h);
  if (rep) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * rep[0], uv.getY(i) * rep[1]); }
  return new THREE.Mesh(g, mat);
}
function boxRoom(cols: number, rows: number, theme: string | null, dark = false, openL = false, openR = false): THREE.Group {
  const W = cols * G, H = rows * G, D = 10, t = 1;
  const g = new THREE.Group();
  const iw = W - 2 * t, ih = H - 2 * t;
  let wall: THREE.Material, floor: THREE.Material;
  if (theme && !dark) {
    wall = new THREE.MeshBasicMaterial({ map: tex(`/ark/diy/${theme}_wallpaper.png`, true) });
    floor = new THREE.MeshBasicMaterial({ map: tex(`/ark/diy/${theme}_floor.png`, true) });
  } else {
    wall = new THREE.MeshBasicMaterial({ color: dark ? 0x1b1d21 : 0x2e3238 });
    floor = new THREE.MeshBasicMaterial({ color: dark ? 0x15171a : 0x24272c });
  }
  const sideMat = theme && !dark ? (wall as THREE.MeshBasicMaterial).clone() : wall;
  if (sideMat !== wall) (sideMat as THREE.MeshBasicMaterial).color = new THREE.Color(0.72, 0.72, 0.72);
  const back = plane(iw, ih, wall, [iw / ih, 1]); back.position.set(W / 2, H / 2, -D); g.add(back);
  const fl = plane(iw, D, floor, [iw / D / 1.5, 1 / 1.5]); fl.rotation.x = -Math.PI / 2; fl.position.set(W / 2, t, -D / 2); g.add(fl);
  const ce = plane(iw, D, ceilMat); ce.rotation.x = Math.PI / 2; ce.position.set(W / 2, H - t, -D / 2); g.add(ce);
  // 侧墙：有相邻活动室且对方也建好时，这一侧常开不封墙，能直接看进隔壁房间
  if (!openL) { const l = plane(D, ih, sideMat, [D / ih, 1]); l.rotation.y = Math.PI / 2; l.position.set(t, H / 2, -D / 2); g.add(l); }
  if (!openR) { const r = plane(D, ih, sideMat, [D / ih, 1]); r.rotation.y = -Math.PI / 2; r.position.set(W - t, H / 2, -D / 2); g.add(r); }
  const edges: [number, number, number, number][] = [[W, t, W / 2, t / 2], [W, t, W / 2, H - t / 2]];
  if (!openL) edges.push([t, H, t / 2, H / 2]);
  if (!openR) edges.push([t, H, W - t / 2, H / 2]);
  for (const [w, h, x, y] of edges) { const f = plane(w, h, frameMat); f.position.set(x, y, 0.01); g.add(f); }
  return g;
}

export function initScene(canvas: HTMLCanvasElement) {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(FOV, 1, 1, 4000);
}
let lastW = 0, lastH = 0;
export function resize(w: number, h: number) {
  if (!renderer || w < 1 || h < 1) return;      // 布局尺寸为 0 时不要把画布设成 0x0
  lastW = w; lastH = h;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  dirty = true;
}
/** 每帧调用：视口尺寸变了才重设画布（首帧布局为 0 时的自愈） */
export function ensureSize(w: number, h: number) {
  if (w < 1 || h < 1) return;
  if (w === lastW && h === lastH) return;
  resize(w, h);
}
/** 让 z=0 平面（房间前沿）与 HTML 卡片层完全对齐：cx,cy 为视口中心的世界坐标，unitsH 为可见高度 */
export function setView(cx: number, cy: number, unitsH: number) {
  const d = unitsH / 2 / Math.tan((FOV * Math.PI) / 360);
  camera.position.set(cx, cy, d);
  camera.lookAt(cx, cy, 0);
  camera.near = Math.max(1, d - 60); camera.far = d + 60;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  dirty = true;
}

/** 同步每个 slot 的房间模型 */
export function syncRooms(list: { slot: Slot; key: string; theme?: string | null; openL?: boolean; openR?: boolean }[]) {
  for (const { slot, key, theme, openL, openR } of list) {
    const k = `${key}|${theme ?? ''}|${openL ? 1 : 0}${openR ? 1 : 0}`;
    const cur = slotGroups.get(slot.id);
    if (cur?.key === k) continue;
    if (cur) scene.remove(cur.group);
    const x0 = slot.offset.col * G, y0 = slot.offset.row * G, W = slot.size.col * G, H = slot.size.row * G;
    const holder = new THREE.Group();
    holder.position.set(x0, y0, 0);
    holder.visible = !isoId || isoId === slot.id;
    scene.add(holder);
    slotGroups.set(slot.id, { key: k, group: holder });
    if (key === 'DORMITORY' || key === 'PRIVATE' || key === 'LOCKED') {
      holder.add(boxRoom(slot.size.col, slot.size.row, theme ?? null, key === 'LOCKED', openL, openR));
      dirty = true;
      continue;
    }
    const prefab = PREFAB[key] ?? PREFAB['EMPTY' + Math.min(8, slot.size.col)] ?? PREFAB.EMPTY4;
    loadTemplate(prefab).then(({ group, shell }) => {
      if (slotGroups.get(slot.id)?.group !== holder) return;
      const inst = group.clone();
      const sw = shell.max.x - shell.min.x, shh = shell.max.y - shell.min.y;
      inst.scale.set(W / sw, H / shh, 1);
      inst.position.set(-shell.min.x * (W / sw), -shell.min.y * (H / shh), -shell.max.z);
      holder.add(inst);
      dirty = true;
    }).catch((e) => console.warn('room load', prefab, e));
  }
}
export function markDirty() { dirty = true; }
export function addObject(o: THREE.Object3D) { scene.add(o); dirty = true; }
/** 行动模式：只显示一个房间 */
let isoId: string | null = null;
export function isolate(id: string | null) {
  isoId = id;
  for (const [sid, g] of slotGroups) g.group.visible = !id || sid === id;
  dirty = true;
}
const ray = new THREE.Raycaster();
const zPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
/** 视口归一化坐标(-1..1) → z 平面上的世界坐标 */
export function screenToPlane(nx: number, ny: number, z: number) {
  ray.setFromCamera(new THREE.Vector2(nx, ny), camera);
  zPlane.constant = -z;
  const out = new THREE.Vector3();
  return ray.ray.intersectPlane(zPlane, out) ? out : null;
}
export function draw(force = false) {
  if (!dirty && !force) return;
  dirty = false;
  renderer.render(scene, camera);
}
export const viewProj = () => new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
