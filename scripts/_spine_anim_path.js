// 从 skel 文件路径解析动画名，输出 "<path>: anim1, anim2, ..."
const fs = require('fs'), vm = require('vm');
const src = fs.readFileSync('public/vendor/spine-webgl.js', 'utf8');
const ctx = { console, setTimeout, clearTimeout, Image: function(){}, document: { createElement: () => ({ getContext: () => ({}), style: {} }) }, navigator: { userAgent: 'node' } };
ctx.window = ctx; ctx.globalThis = ctx; vm.createContext(ctx); vm.runInContext(src, ctx);
const S = ctx.spine;
const loader = {
  newRegionAttachment: (sk, n) => { const a = new S.RegionAttachment(n); a.updateOffset = () => {}; return a; },
  newMeshAttachment: (sk, n) => { const a = new S.MeshAttachment(n); a.updateUVs = () => {}; return a; },
  newBoundingBoxAttachment: (sk, n) => new S.BoundingBoxAttachment(n),
  newPathAttachment: (sk, n) => new S.PathAttachment(n),
  newPointAttachment: (sk, n) => new S.PointAttachment(n),
  newClippingAttachment: (sk, n) => new S.ClippingAttachment(n),
};
for (const f of process.argv.slice(2)) {
  try {
    const d = new S.SkeletonBinary(loader).readSkeletonData(new Uint8Array(fs.readFileSync(f)));
    console.log(f + ': ' + d.animations.map(a => a.name).join(', '));
  } catch (e) { console.log(f + ': ERR ' + e.message); }
}
