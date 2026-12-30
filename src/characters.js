/*
 * Semi-realistic fighters for SUSU and YOGI.
 *
 * Heads (geometry, skin, normal/roughness maps, morph targets) are reconstructed offline from
 * the reference photo sheets and live in src/assets/characters. Bodies are smooth skinned lofts
 * sharing one skeleton. Interface used by the game:
 *   { root, joints, dim, setHand, mats, face, height }; animation.js drives the joints
 */
import * as THREE from 'three';

/* file name -> hashed URL, so browsers can keep the files forever; index.html preloads them */
const FILES = import.meta.glob('./assets/characters/*', { eager: true, query: '?url', import: 'default' });
const url = (name) => FILES['./assets/characters/' + name];
const TOTAL = Object.keys(FILES).length;
let loaded = 0;
const arrived = (x) => { window.dispatchEvent(new CustomEvent('game-progress', { detail: ++loaded / TOTAL })); return x; };

async function get(name) {
  const r = await fetch(url(name));
  if (!r.ok) throw new Error(name + ': HTTP ' + r.status);
  return r;
}

async function loadHead(id) {
  const tl = new THREE.TextureLoader();
  const tex = async (n, srgb) => {
    const t = await tl.loadAsync(url(id + n)); arrived();
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };
  const [meta, buf, map, nrm, orm, earL, earR] = await Promise.all([
    get(id + '_head.json').then((r) => r.json()).then(arrived),
    get(id + '_head.bin').then((r) => r.arrayBuffer()).then(arrived),
    tex('_head.webp', true), tex('_head_n.jpg'), tex('_head_orm.jpg'), tex('_earL.webp', true), tex('_earR.webp', true),
  ]);
  return { meta, buf, map, nrm, orm, earL, earR };
}
const [SUSU_HEAD, YOGI_HEAD] = await Promise.all([loadHead('susu'), loadHead('yogi')]);

/* ---------- Per-friend build. Metres, y relative to the hip line (0.92 m up). ---------- */
const BUILD = {
  susu: {
    head: SUSU_HEAD, headY: 0.602, headScale: 0.94, shoulderX: 0.172, shoulderY: 0.474, upper: 0.275, fore: 0.245,
    /* y, half width, depth to front, depth to back */
    torso: [[0.612, 0.082, 0.074, 0.076], [0.588, 0.098, 0.076, 0.084], [0.564, 0.142, 0.086, 0.095], [0.536, 0.183, 0.096, 0.104], [0.485, 0.192, 0.112, 0.112],
      [0.42, 0.184, 0.12, 0.112], [0.33, 0.176, 0.121, 0.105], [0.23, 0.165, 0.118, 0.098], [0.13, 0.163, 0.118, 0.1], [0.05, 0.165, 0.117, 0.106]],
    arm: [0.068, 0.058, 0.05, 0.041, 0.028], hipX: 0.088, leg: [0.094, 0.084, 0.064, 0.063, 0.055], pelvis: [0.167, 0.12, 0.112], hand: 1,
  },
  yogi: {
    head: YOGI_HEAD, headY: 0.608, headScale: 0.97, shoulderX: 0.208, shoulderY: 0.468, upper: 0.275, fore: 0.24,
    torso: [[0.615, 0.09, 0.092, 0.084], [0.59, 0.112, 0.094, 0.096], [0.564, 0.172, 0.106, 0.112], [0.536, 0.216, 0.122, 0.124], [0.485, 0.232, 0.15, 0.134],
      [0.41, 0.23, 0.182, 0.138], [0.31, 0.232, 0.222, 0.141], [0.21, 0.24, 0.25, 0.146], [0.13, 0.236, 0.24, 0.146], [0.05, 0.22, 0.2, 0.141]],
    arm: [0.086, 0.074, 0.064, 0.051, 0.034], hipX: 0.108, leg: [0.122, 0.108, 0.08, 0.077, 0.066], pelvis: [0.222, 0.2, 0.147], hand: 1.1,
  },
};

/* ---------- Procedural cloth ---------- */
function rng(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}
function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}
function normalMap(c, strength) {
  const w = c.width, h = c.height, src = c.getContext('2d').getImageData(0, 0, w, h).data;
  const [o, g] = canvas(w, h), out = g.createImageData(w, h), d = out.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const row = y * w, i = (row + x) * 4;
    const nx = (src[(row + (x ? x - 1 : w - 1)) * 4] - src[(row + (x + 1 < w ? x + 1 : 0)) * 4]) * strength;
    const ny = (src[((y + 1 < h ? row + w : 0) + x) * 4] - src[((y ? row - w : (h - 1) * w) + x) * 4]) * strength;
    const l = Math.sqrt(nx * nx + ny * ny + 65025);
    d[i] = 127.5 + (nx / l) * 127.5; d[i + 1] = 127.5 + (ny / l) * 127.5; d[i + 2] = 127.5 + (255 / l) * 127.5; d[i + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  const t = new THREE.CanvasTexture(o);
  t.anisotropy = 8;
  return t;
}
const css = (c, k) => { const q = new THREE.Color(c).multiplyScalar(k == null ? 1 : k); return '#' + q.getHexString(); };

/* paints matching colour + height canvases: woven cloth, soft folds, then a custom layer */
function cloth(W, H, color, seed, folds, paint) {
  const [c, g] = canvas(W, H), [hc, hg] = canvas(W, H), r = rng(seed);
  g.fillStyle = css(color); g.fillRect(0, 0, W, H);
  hg.fillStyle = '#808080'; hg.fillRect(0, 0, W, H);
  folds.forEach(([x, y, len, ang, wid, amp]) => {
    const dx = Math.cos(ang) * len * 0.5 * H, dy = Math.sin(ang) * len * 0.5 * H, bend = (r() - 0.5) * 0.35 * len * H;
    const line = (ctx, off, style, lw, blur) => {
      const nx = -Math.sin(ang) * off, ny = Math.cos(ang) * off;
      /* blur only the area around the fold: a full-canvas blur per line took seconds */
      const cx = x * W + nx, cy = y * H + ny, m = lw + blur * 3 + Math.abs(bend) + 2, ex = Math.abs(dx) + m, ey = Math.abs(dy) + m;
      ctx.save(); ctx.beginPath(); ctx.rect(cx - ex, cy - ey, ex * 2, ey * 2); ctx.clip(); ctx.filter = 'blur(' + blur + 'px)'; ctx.strokeStyle = style; ctx.lineWidth = lw; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x * W - dx + nx, y * H - dy + ny);
      ctx.quadraticCurveTo(x * W + nx - Math.sin(ang) * bend, y * H + ny + Math.cos(ang) * bend, x * W + dx + nx, y * H + dy + ny);
      ctx.stroke(); ctx.restore();
    };
    const w = wid * H;
    line(hg, -w * 0.6, 'rgba(255,255,255,' + amp + ')', w, w * 0.45); line(hg, w * 0.6, 'rgba(0,0,0,' + amp + ')', w, w * 0.45);
    line(g, w * 0.6, 'rgba(0,0,0,' + amp * (new THREE.Color(color).getHSL({}).l > 0.5 ? 0.13 : 0.42) + ')', w * 1.5, w * 0.9); line(g, -w * 0.6, 'rgba(255,255,255,' + amp * 0.1 + ')', w, w * 0.5);
  });
  if (paint) paint(g, hg, W, H);
  const a = g.getImageData(0, 0, W, H), b = hg.getImageData(0, 0, W, H);
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) {
    const n = (r() - 0.5) * 9 + ((x >> 1) + (y >> 1)) % 2 * 3 - 1.5;
    a.data[i] += n; a.data[i + 1] += n; a.data[i + 2] += n; b.data[i] += n * 0.7;
  }
  g.putImageData(a, 0, 0); hg.putImageData(b, 0, 0);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  return { map, normalMap: normalMap(hc, 2.4) };
}
const stitch = (g, hg, pts, light) => {
  [[g, light || 'rgba(255,255,255,.20)', 1.5, [6, 4]], [hg, 'rgba(0,0,0,.55)', 2.5, []]].forEach(([k, st, lw, dash]) => {
    k.save(); k.strokeStyle = st; k.lineWidth = lw; k.setLineDash(dash); k.beginPath();
    pts.forEach((p, i) => (i ? k.lineTo(p[0], p[1]) : k.moveTo(p[0], p[1]))); k.stroke(); k.restore();
  });
};

/* ---------- Skinned loft: elliptical rings, listed top to bottom ---------- */
function loft(rings, seg) {
  const pos = [], uv = [], si = [], sw = [], idx = [], nR = rings.length;
  rings.forEach((r, j) => {
    for (let i = 0; i <= seg; i++) {
      const u = i / seg, a = (u - 0.5) * Math.PI * 2, s = Math.sin(a), c = Math.cos(a), n = r.n || 2.3;
      const d = c >= 0 ? r.zf : r.zb;
      const k = Math.pow(Math.pow(Math.abs(s / r.rx), n) + Math.pow(Math.abs(c / d), n), -1 / n);
      pos.push(r.x + s * k, r.y, (r.z || 0) + c * k); uv.push(u, 1 - (r.v == null ? j / (nR - 1) : r.v));
      si.push(r.b[0], r.b[1] || 0, 0, 0); sw.push(1 - (r.t || 0), r.t || 0, 0, 0);
      if (j < nR - 1 && i < seg) { const p = j * (seg + 1) + i, q = p + seg + 1; idx.push(p, q, p + 1, p + 1, q, q + 1); }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(idx); g.computeVertexNormals();
  const N = g.attributes.normal; // close the shading seam at the back
  for (let j = 0; j < nR; j++) {
    const p = j * (seg + 1), q = p + seg, v = new THREE.Vector3(N.getX(p) + N.getX(q), N.getY(p) + N.getY(q), N.getZ(p) + N.getZ(q)).normalize();
    N.setXYZ(p, v.x, v.y, v.z); N.setXYZ(q, v.x, v.y, v.z);
  }
  return g;
}
/* smooth interpolation through control rows of equal length */
function spline(rows, t) {
  const f = t * (rows.length - 1), i = Math.min(rows.length - 2, Math.floor(f)), k = f - i;
  const P = (n) => rows[Math.max(0, Math.min(rows.length - 1, n))];
  return rows[0].map((_, c) => {
    const a = P(i - 1)[c], b = P(i)[c], d = P(i + 1)[c], e = P(i + 2)[c];
    return 0.5 * (2 * b + (d - a) * k + (2 * a - 5 * b + 4 * d - e) * k * k + (3 * b - a - 3 * d + e) * k * k * k);
  });
}
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const B = { rig: 0, body: 1, head: 2, shL: 3, elL: 4, wrL: 5, shR: 6, elR: 7, wrR: 8, hipL: 9, knL: 10, anL: 11, hipR: 12, knR: 13, anR: 14 };
const THIGH = 0.43, SHIN = 0.405, ANKLE = 0.085, HIP = 0.92;

export function makeFighterModel(_three, cfg) {
  const id = cfg.id, D = BUILD[id], yogi = id === 'yogi', H = D.head, meta = H.meta;
  const mats = [];
  const M = (o, glow) => {
    const m = new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.8, metalness: 0 }, o));
    if (glow) { m.emissiveMap = m.map || null; m.userData.eb = glow; m.emissive.setScalar(glow); }
    mats.push(m); return m;
  };
  const root = new THREE.Group(), rig = new THREE.Bone();
  root.add(rig);

  /* ===== Skeleton ===== */
  const bones = [rig];
  const bone = (i, parent, x, y, z) => { const b = new THREE.Bone(); b.position.set(x, y, z || 0); parent.add(b); bones[i] = b; return b; };
  const body = bone(B.body, rig, 0, HIP);
  const head = bone(B.head, body, 0, D.headY - 0.02);
  [[-1, 'L'], [1, 'R']].forEach(([s, n]) => {
    const sh = bone(B['sh' + n], body, s * D.shoulderX, D.shoulderY), el = bone(B['el' + n], sh, 0, -D.upper);
    bone(B['wr' + n], el, 0, -D.fore);
    const hip = bone(B['hip' + n], rig, s * D.hipX, HIP), kn = bone(B['kn' + n], hip, 0, -THIGH);
    bone(B['an' + n], kn, 0, -SHIN);
  });
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones), I = new THREE.Matrix4();
  const skinned = (geo, mat) => {
    const m = new THREE.SkinnedMesh(geo, mat);
    m.castShadow = m.receiveShadow = true; m.frustumCulled = false; root.add(m); m.bind(skeleton, I); return m;
  };
  const solid = (geo, mat, parent, x, y, z) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x || 0, y || 0, z || 0); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
  };
  const skinCss = 'rgb(' + meta.skin.join(',') + ')';
  const skinCol = new THREE.Color().setRGB(meta.skin[0] / 255, meta.skin[1] / 255, meta.skin[2] / 255, THREE.SRGBColorSpace);

  /* ===== Shirt ===== */
  const R = rng(yogi ? 91 : 17), folds = [];
  for (let i = 0; i < 9; i++) folds.push([0.3 + R() * 0.4, 0.62 + R() * 0.3, 0.18 + R() * 0.25, (R() - 0.5) * 0.7, 0.014 + R() * 0.014, 0.22]);
  [[0.3, 0.9], [0.7, Math.PI - 0.9], [0.2, 2.2], [0.8, 0.94]].forEach(([u, a]) => {
    for (let k = 0; k < 4; k++) folds.push([u + (R() - 0.5) * 0.05, 0.3 + k * 0.07 + R() * 0.03, 0.2 + R() * 0.12, a + (R() - 0.5) * 0.4, 0.014 + R() * 0.01, 0.3]);
  });
  for (let i = 0; i < 8; i++) folds.push([R(), 0.35 + R() * 0.5, 0.25 + R() * 0.2, Math.PI / 2 + (R() - 0.5) * 0.5, 0.016 + R() * 0.014, 0.2]);
  const shirtTex = cloth(2048, 1024, cfg.shirt, yogi ? 5 : 9, folds, (g, hg, W, Hh) => {
    const cx = W / 2;
    if (yogi) {
      const y0 = Hh * 0.505; // chest stripe and script, as on the reference shirt
      g.fillStyle = '#e9eaee'; g.fillRect(cx - W * 0.235, y0, W * 0.47, 15);
      g.fillStyle = '#6f7683'; g.fillRect(cx - W * 0.235, y0 + 21, W * 0.47, 17);
      g.fillStyle = '#e9eaee'; g.fillRect(cx - W * 0.235, y0 + 44, W * 0.47, 6);
      g.font = 'italic 700 104px "Segoe Script","Brush Script MT",cursive'; g.textAlign = 'center'; g.lineJoin = 'round';
      const word = (t, x, y) => { g.strokeStyle = css(cfg.shirt); g.lineWidth = 16; g.strokeText(t, x, y); g.fillStyle = '#f3f4f6'; g.fillText(t, x, y); };
      word('Posite', cx + 235, y0 + 40); g.font = 'italic 700 78px "Segoe Script","Brush Script MT",cursive'; word('vibes', cx + 270, y0 + 118);
    } else {
      const x = cx + 118, y = Hh * 0.33, w = 150, h = 165; // chest pocket
      hg.fillStyle = 'rgba(255,255,255,.22)'; const box = [[x, y], [x + w, y], [x + w, y + h - 24], [x + w / 2, y + h], [x, y + h - 24], [x, y]];
      hg.beginPath(); box.forEach((p, i) => (i ? hg.lineTo(p[0], p[1]) : hg.moveTo(p[0], p[1]))); hg.fill();
      g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 3; g.beginPath(); box.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.stroke();
      stitch(g, hg, box.map(([a, b]) => [a + (x + w / 2 - a) * 0.06, b + (y + h / 2 - b) * 0.05])); stitch(g, hg, [[x + 4, y + 24], [x + w - 4, y + 24]]);
    }
    // placket
    hg.fillStyle = 'rgba(255,255,255,.2)'; hg.fillRect(cx - 26, 0, 52, Hh); g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(cx + 25, 0, 4, Hh);
    stitch(g, hg, [[cx - 21, 0], [cx - 21, Hh]]); stitch(g, hg, [[cx + 20, 0], [cx + 20, Hh]]);
    // back yoke seam
    [[0, W * 0.2], [W * 0.8, W]].forEach(([a, b]) => { g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(a, Hh * 0.25, b - a, 3); stitch(g, hg, [[a, Hh * 0.25 + 8], [b, Hh * 0.25 + 8]]); });
    // open collar: skin shows in a V
    g.fillStyle = skinCss; g.beginPath(); g.moveTo(cx - 150, -2); g.lineTo(cx + 150, -2); g.lineTo(cx + 6, Hh * 0.17); g.lineTo(cx - 6, Hh * 0.17); g.fill();
    g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 7; g.beginPath(); g.moveTo(cx - 152, -2); g.lineTo(cx - 6, Hh * 0.17); g.lineTo(cx + 152, -2); g.stroke();
  });
  const shirtM = M({ map: shirtTex.map, normalMap: shirtTex.normalMap, roughness: 0.86 }, 0.1);
  const NT = 56, yTop = D.torso[0][0], yBot = D.torso[D.torso.length - 1][0], torso = [];
  for (let j = 0; j <= NT; j++) {
    const [y, rx, zf, zb] = spline(D.torso, j / NT);
    const sag = 0.004 * Math.exp(-Math.pow((y - 0.09) / 0.03, 2)); // cloth blousing over the belt
    torso.push({ x: 0, y: HIP + y, z: 0, rx: rx + sag, zf: zf + sag * 1.5, zb: zb + sag, n: 2.35, b: [B.body], v: (yTop - y) / (yTop - yBot) });
  }
  skinned(loft(torso, 72), shirtM);
  const frontAt = (y) => { let b = torso[0]; torso.forEach((r) => { if (Math.abs(r.y - HIP - y) < Math.abs(b.y - HIP - y)) b = r; }); return b.zf; };
  const btnM = M({ color: yogi ? 0x23262e : 0xb9bcc6, roughness: 0.35 }), btnG = new THREE.CylinderGeometry(0.0062, 0.0062, 0.003, 14); btnG.rotateX(Math.PI / 2);
  for (let i = 0; i < 5; i++) { const y = 0.485 - i * 0.082; solid(btnG, btnM, body, 0, y, frontAt(y) + 0.0015); }

  /* collar: a stand that folds over into two points */
  const plain = cloth(256, 256, cfg.shirt, 31, [[0.5, 0.5, 0.8, 0.2, 0.05, 0.12]]);
  const collarM = M({ map: plain.map, normalMap: plain.normalMap, roughness: 0.86, side: THREE.DoubleSide }, 0.1);
  {
    const n = 56, pos = [], uv = [], idx = [], r0 = D.torso[0][1] + 0.004, zf = D.torso[0][2] + 0.004, zb = D.torso[0][3] + 0.004;
    for (let i = 0; i <= n; i++) {
      const u = i / n, a = 0.3 + u * (Math.PI * 2 - 0.6), s = Math.sin(a), c = Math.cos(a), fr = sstep(0.25, 1, c), tip = Math.pow(fr, 3);
      const drop = 0.012 * fr; // collar dips towards the open front
      const prof = [[0, yTop - 0.022 - drop * 2], [0.002, yTop + 0.008 - drop], [0.007, yTop + 0.014 - drop], [0.015, yTop + 0.003 - drop], [0.026 - tip * 0.004, yTop - 0.024 - tip * 0.04 - drop]];
      prof.forEach(([o, y], k) => {
        const spread = k === 4 ? tip * 0.026 : 0;
        pos.push(s * (r0 + o) + Math.sign(s) * spread, y, (c > 0 ? zf : zb) * c + o * c - (k === 4 ? tip * 0.004 : 0)); uv.push(u * 4, k / 4);
        if (i < n && k < 4) { const p = i * 5 + k; idx.push(p, p + 1, p + 5, p + 1, p + 6, p + 5); }
      });
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    solid(g, collarM, body);
  }

  /* ===== Sleeves, forearms, hands ===== */
  const sf = [];
  for (let i = 0; i < 16; i++) sf.push([R(), 0.5 + R() * 0.32, 0.25 + R() * 0.25, (R() - 0.5) * 0.9, 0.02 + R() * 0.015, 0.34]);
  for (let i = 0; i < 7; i++) sf.push([R(), 0.12 + R() * 0.3, 0.3, Math.PI / 2 + (R() - 0.5) * 0.7, 0.02, 0.2]);
  const sleeveTex = cloth(1024, 512, cfg.shirt, 77, sf, (g, hg, W, Hh) => { stitch(g, hg, [[0, Hh * 0.115], [W, Hh * 0.115]]); });
  const sleeveM = M({ map: sleeveTex.map, normalMap: sleeveTex.normalMap, roughness: 0.86 }, 0.1);
  const skinTex = (() => {
    const [c, g] = canvas(256, 512), r = rng(3); g.fillStyle = skinCss; g.fillRect(0, 0, 256, 512);
    for (let i = 0; i < 5000; i++) { g.fillStyle = r() < 0.5 ? 'rgba(60,20,5,.05)' : 'rgba(255,215,180,.05)'; g.fillRect(r() * 256, r() * 512, 2, 2); }
    g.strokeStyle = 'rgba(18,10,8,.42)'; g.lineWidth = 0.8;
    for (let i = 0; i < (yogi ? 900 : 520); i++) { const x = r() * 256, y = r() * 440, a = (r() - 0.5) * 7; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + a * 0.2, y + 5, x + a, y + 11); g.stroke(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  })();
  const foreM = M({ map: skinTex, roughness: 0.6 }, 0.1), handM = M({ color: skinCol, roughness: 0.58 }), nailM = M({ color: skinCol.clone().lerp(new THREE.Color(0xf0c4b0), 0.45), roughness: 0.35 });
  const [a0, a1, a2, a3, a4] = D.arm;
  const hands = {};
  [[-1, 'L'], [1, 'R']].forEach(([s, n]) => {
    const x = s * D.shoulderX, sy = HIP + D.shoulderY, sh = B['sh' + n], el = B['el' + n], wr = B['wr' + n], ey = sy - D.upper;
    const at = (y, r, o) => { const e = sstep(ey + 0.055, ey - 0.055, y); return Object.assign({ x, y, z: 0, rx: r, zf: r * 1.04, zb: r * 1.04, n: 2.1, b: [sh, el], t: e }, o); };
    const sl = [], end = ey - D.fore * 0.34;
    for (let j = 0; j <= 7; j++) { const q = j / 7 * Math.PI / 2; sl.push(at(sy + a0 * 0.8 * Math.cos(q), Math.max(0.0015, a0 * Math.sin(q)), { v: 0.1 * j / 7, b: [B.body, sh], t: 0.75 + 0.25 * j / 7 })); }
    const ctr = [[a0], [(a0 + a1) / 2], [a1], [a1 * 0.97], [a2 * 1.08], [a2 * 1.07], [a2 * 1.03]];
    for (let j = 1; j <= 30; j++) { const t = j / 30, y = sy + (end - sy) * t; sl.push(at(y, spline(ctr, t)[0] + 0.0016 * Math.sin(t * 34 + s) * sstep(0.45, 0.8, t), { v: 0.1 + 0.9 * t })); }
    skinned(loft(sl, 36), sleeveM);
    // rolled cuff: two overlapping turns
    const cuff = [], cr = a2 * 1.03;
    [[0.006, 0.0], [0.006, 0.0075], [0.002, 0.0105], [-0.02, 0.011], [-0.024, 0.0085], [-0.025, 0.0115], [-0.043, 0.0115], [-0.047, 0.008], [-0.047, -0.004]].forEach(([dy, dr], k, l) => cuff.push(at(end + dy, cr + dr, { v: k / (l.length - 1) })));
    skinned(loft(cuff, 36), collarM);
    const fa = [], top = end + 0.03, wy = ey - D.fore;
    const fr = [[a2 * 0.94, a2 * 0.94], [a3 * 1.12, a3 * 1.08], [a3 * 0.95, a3 * 0.86], [a4 * 1.16, a4 * 0.92], [a4 * 1.12, a4 * 0.8]];
    for (let j = 0; j <= 18; j++) { const t = j / 18, y = top + (wy - 0.012 - top) * t, q = spline(fr, t); fa.push({ x, y, z: 0, rx: q[0], zf: q[1], zb: q[1], n: 2.1, b: [el, wr], t: sstep(wy + 0.03, wy - 0.02, y) * 0.6, v: t }); }
    skinned(loft(fa, 28), foreM);
    if (yogi && s < 0) for (let k = 0; k < 4; k++) { // red thread bracelet
      const t = solid(new THREE.TorusGeometry(a4 * 1.17, 0.0035, 8, 30), M({ color: 0xc81e1e, roughness: 0.75 }), bones[el], 0, -D.fore + 0.022 + k * 0.0055, 0);
      t.rotation.x = Math.PI / 2; t.rotation.y = (k % 2 - 0.5) * 0.14; t.scale.y = 0.86;
    }
    if (yogi && s > 0) { // watch
      const st = solid(new THREE.CylinderGeometry(a4 * 1.19, a4 * 1.17, 0.02, 30, 1, true), M({ color: 0x191a1e, roughness: 0.5, side: THREE.DoubleSide }), bones[el], 0, -D.fore + 0.032, 0); st.scale.z = 0.84;
      const dial = solid(new THREE.CylinderGeometry(0.0195, 0.021, 0.009, 32), M({ color: 0xc7ccd4, roughness: 0.25, metalness: 0.8 }), bones[el], 0, -D.fore + 0.032, a4 * 0.98 + 0.004); dial.rotation.x = Math.PI / 2;
      const fc = solid(new THREE.CircleGeometry(0.0165, 28), M({ color: 0xf2f4f7, roughness: 0.3 }), bones[el], 0, -D.fore + 0.032, a4 * 0.98 + 0.0088); fc.castShadow = false;
    }
    /* hand: arm hangs along -y, palm faces -z */
    const hd = new THREE.Group(); hd.scale.setScalar(D.hand); bones[wr].add(hd);
    const pr = [[0.024, 0.0165], [0.03, 0.018], [0.038, 0.018], [0.0405, 0.0165], [0.039, 0.0145], [0.033, 0.009]], pal = [];
    for (let j = 0; j <= 14; j++) { const t = j / 14, q = spline(pr, t); pal.push({ x: 0, y: 0.014 - t * 0.104, z: 0, rx: q[0], zf: q[1] * 0.85, zb: q[1], n: 2.6, b: [0] }); }
    solid(loft(pal, 24), handM, hd);
    const fingers = [], capG = {};
    const seg = (parent, y, r, len, last) => {
      const j = new THREE.Group(); j.position.y = y; parent.add(j);
      const key = r + '_' + len; const g = capG[key] || (capG[key] = new THREE.CapsuleGeometry(r, len, 5, 12));
      const m = solid(g, handM, j, 0, -len / 2, 0); m.scale.z = 0.92;
      if (last) { const nl = solid(new THREE.SphereGeometry(r * 0.72, 10, 8), nailM, j, 0, -len * 0.85, r * 0.62); nl.scale.set(0.95, 1.25, 0.42); nl.castShadow = false; }
      return j;
    };
    [[-0.0285, 0.036, 0.0092], [-0.0095, 0.041, 0.0097], [0.0095, 0.038, 0.0093], [0.0275, 0.029, 0.0082]].forEach(([fx, L, r]) => {
      const base = new THREE.Group(); base.position.set(fx * s, -0.079, 0); base.rotation.z = fx * s * 1.6; hd.add(base);
      const j1 = seg(base, 0, r, L), j2 = seg(j1, -L, r * 0.95, L * 0.64), j3 = seg(j2, -L * 0.64, r * 0.87, L * 0.46, true);
      fingers.push([j1, j2, j3]);
    });
    const tb = new THREE.Group(); tb.position.set(-0.03 * s, -0.018, -0.004); hd.add(tb);
    const t1 = seg(tb, 0, 0.0125, 0.034), t2 = seg(t1, -0.034, 0.0108, 0.027), t3 = seg(t2, -0.027, 0.0097, 0.018, true);
    hands[n] = { s, wrist: bones[wr], fingers, thumb: [tb, t2, t3], curl: 1, target: 1, spread: 0 };
  });

  /* ===== Trousers, belt, shoes ===== */
  const pf = [];
  for (let i = 0; i < 12; i++) pf.push([R(), 0.46 + R() * 0.14, 0.12 + R() * 0.12, (R() - 0.5) * 0.8, 0.008, 0.3]);
  for (let i = 0; i < 10; i++) pf.push([R(), 0.88 + R() * 0.1, 0.12 + R() * 0.1, (R() - 0.5) * 0.5, 0.009, 0.36]);
  for (let i = 0; i < 8; i++) pf.push([0.35 + R() * 0.3, 0.06 + R() * 0.12, 0.12, (R() - 0.5) * 1.6, 0.008, 0.26]);
  const pantTex = cloth(1024, 1024, cfg.pants, 41, pf, (g, hg, W, Hh) => { [0.25, 0.75].forEach((u) => stitch(g, hg, [[W * u, 0], [W * u, Hh]], 'rgba(0,0,0,.16)')); stitch(g, hg, [[0, Hh * 0.975], [W, Hh * 0.975]], 'rgba(0,0,0,.2)'); });
  const pantM = M({ map: pantTex.map, normalMap: pantTex.normalMap, roughness: 0.88 }, yogi ? 0.03 : 0.1);
  const [px, pzf, pzb] = D.pelvis, pel = [];
  [[0.075, 0.985, 0.985], [0.045, 1.0, 0.99], [0.01, 0.985, 0.95], [-0.03, 0.9, 0.86], [-0.065, 0.7, 0.74], [-0.09, 0.42, 0.55], [-0.1, 0.12, 0.2]].forEach(([y, k, d], i, l) => pel.push({ x: 0, y: HIP + y, z: 0, rx: px * k, zf: pzf * d * (yogi ? 1 - 0.18 * sstep(0.03, -0.07, y) : 1), zb: pzb * d * 1.06, n: 2.4, b: [B.body], v: 0.12 * i / (l.length - 1) }));
  skinned(loft(pel, 56), pantM);
  const [l0, l1, l2, l3, l4] = D.leg, lrows = [[l0 * 0.97, 1.2], [l0 * 1.02, 1.17], [l1, 1.1], [(l1 + l2) / 2, 1.08], [l2, 1.05], [l3 * 1.02, 1.08], [l3 * 0.96, 1.08], [l4, 1.1], [l4 * 1.03, 1.16]];
  const shoeM = M({ color: cfg.shoe, roughness: 0.38 }), soleM = M({ color: yogi ? 0xd9d2c4 : 0x17171a, roughness: 0.8 }), laceM = M({ color: 0x1d120c, roughness: 0.8 });
  [[-1, 'L'], [1, 'R']].forEach(([s, n]) => {
    const x = s * D.hipX, hip = B['hip' + n], kn = B['kn' + n], rows = [], y0 = HIP + 0.045, y1 = ANKLE - 0.025;
    for (let j = 0; j <= 48; j++) {
      const t = j / 48, y = y0 + (y1 - y0) * t, [r, k] = spline(lrows, t), ky = HIP - THIGH;
      const up = y > HIP - 0.2, e = up ? sstep(HIP - 0.15, HIP + 0.03, y) * 0.8 : sstep(ky + 0.07, ky - 0.07, y);
      rows.push({ x: x + s * 0.004 * (1 - t), y, z: -0.004 - 0.012 * sstep(0.45, 0.75, t), rx: r, zf: r * k, zb: r * k * (t < 0.2 ? 1.08 : 1.02), n: 2.15, b: up ? [hip, B.body] : [hip, kn], t: e, v: 0.12 + 0.88 * t });
    }
    skinned(loft(rows, 36), pantM);
    /* shoe: rings run heel to toe */
    const an = bones[B['an' + n]], w = yogi ? 1.1 : 1, shoe = (rowsS, y0s, mat) => {
      const pos = [], idx = [], S = 28;
      rowsS.forEach(([z, hw, top], j) => {
        for (let i = 0; i <= S; i++) {
          const a = i / S * Math.PI * 2, c = Math.cos(a), q = Math.sin(a), k = Math.pow(Math.pow(Math.abs(c), 2.8) + Math.pow(Math.abs(q), 2.8), -1 / 2.8), h = (top - y0s) / 2;
          pos.push(c * k * hw * w * (q > 0 ? 1 - 0.3 * q * Math.min(1, h / 0.03) : 1) + s * 0.012 * sstep(0.02, 0.17, z), y0s + h + q * k * h - ANKLE, z);
          if (j < rowsS.length - 1 && i < S) { const p = j * (S + 1) + i, b = p + S + 1; idx.push(p, p + 1, b, p + 1, b + 1, b); }
        }
      });
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); mat.side = THREE.DoubleSide; solid(g, mat, an);
    };
    const S2 = (rows, m) => Array.from({ length: m + 1 }, (_, i) => spline(rows, i / m));
    shoe(S2([[-0.082, 0.004, 0.03], [-0.078, 0.024, 0.08], [-0.05, 0.036, 0.105], [0.0, 0.039, 0.108], [0.045, 0.041, 0.088], [0.09, 0.046, 0.064], [0.14, 0.046, 0.052], [0.175, 0.034, 0.044], [0.192, 0.006, 0.026]], 30), 0.012, shoeM);
    shoe(S2([[-0.09, 0.004, 0.018], [-0.085, 0.028, 0.0205], [-0.05, 0.04, 0.0205], [0.0, 0.041, 0.019], [0.05, 0.044, 0.018], [0.1, 0.05, 0.018], [0.145, 0.05, 0.018], [0.183, 0.037, 0.018], [0.201, 0.006, 0.017]], 30), 0, soleM);
    for (let k = 0; k < 4; k++) { const lc = solid(new THREE.CapsuleGeometry(0.0022, 0.03, 3, 6), laceM, an, s * 0.004, 0.094 - k * 0.0085 - ANKLE, 0.047 + k * 0.0125); lc.rotation.z = Math.PI / 2; }
  });
  const beltR = [0.082, 0.08, 0.05, 0.048].map((y, i) => ({ x: 0, y: HIP + y, z: 0, rx: px + (i % 3 ? 0.007 : 0.003), zf: pzf + (i % 3 ? 0.007 : 0.003), zb: pzb + (i % 3 ? 0.007 : 0.003), n: 2.4, b: [B.body] }));
  skinned(loft(beltR, 56), M({ color: 0x2c1810, roughness: 0.42 }));
  const bkM = M({ color: 0xb8bcc4, roughness: 0.28, metalness: 0.75 });
  [[0, 0.016, 0.044, 0.004], [0, -0.016, 0.044, 0.004], [-0.02, 0, 0.004, 0.036], [0.02, 0, 0.004, 0.036]].forEach(([x, y, w, h]) => solid(new THREE.BoxGeometry(w, h, 0.005), bkM, body, x, 0.065 + y, pzf + 0.009));

  /* ===== Head ===== */
  const hd = new THREE.Group(); hd.scale.setScalar(D.headScale); hd.position.y = 0.02; head.add(hd);
  const nV = meta.verts, nI = meta.tris * 3; let off = 0;
  let block = 0;
  const f32 = (n) => { const q = new Int16Array(H.buf, off, n), s = meta.scales[block++]; off += n * 2; return Float32Array.from(q, (v) => v * s); }; // packed as scaled int16
  const hg = new THREE.BufferGeometry();
  hg.setAttribute('position', new THREE.BufferAttribute(f32(nV * 3), 3)); hg.setAttribute('uv', new THREE.BufferAttribute(f32(nV * 2), 2));
  hg.setIndex(new THREE.BufferAttribute(new Uint16Array(H.buf, off, nI), 1)); off += nI * 2;
  hg.morphAttributes.position = meta.morphs.map((n) => { const a = new THREE.BufferAttribute(f32(nV * 3), 3); a.name = n; return a; });
  { // three more expressions on the same mesh: one-eyed blink, smile and pucker
    const P = hg.attributes.position, bl = hg.morphAttributes.position[meta.morphs.indexOf('blink')], mo = meta.mouth, add = {};
    ['wink', 'smile', 'pucker'].forEach((n) => { const a = new THREE.BufferAttribute(new Float32Array(nV * 3), 3); a.name = n; hg.morphAttributes.position.push(a); add[n] = a; });
    for (let i = 0; i < nV; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i), k = sstep(0.008, -0.008, x);
      add.wink.setXYZ(i, bl.getX(i) * k, bl.getY(i) * k, bl.getZ(i) * k);
      if (z < 0.04) continue;
      const dx = x - mo.p[0], dy = y - mo.p[1], s = Math.sign(dx), cx = Math.abs(dx) - mo.w, g = Math.exp(-(cx * cx) / 0.00042 - (dy * dy) / 0.00042), ch = Math.exp(-((Math.abs(dx) - mo.w * 1.35) ** 2) / 0.0006 - ((dy - 0.034) ** 2) / 0.0006);
      add.smile.setXYZ(i, s * 0.0085 * g, 0.0105 * g + 0.004 * ch, -0.004 * g + 0.005 * ch);
      const p = Math.exp(-(dx * dx) / 0.0019 - (dy * dy) / 0.00055);
      add.pucker.setXYZ(i, -dx * 0.5 * p, -dy * 0.12 * p, 0.0125 * Math.exp(-(dx * dx) / 0.0005 - (dy * dy) / 0.0004));
    }
  }
  hg.morphTargetsRelative = true; hg.computeVertexNormals();
  { // weld the shading seam at the back of the head
    const N = hg.attributes.normal, C = 177;
    for (let r = 0; r < nV / C; r++) { const p = r * C, q = p + C - 1, v = new THREE.Vector3(N.getX(p) + N.getX(q), N.getY(p) + N.getY(q), N.getZ(p) + N.getZ(q)).normalize(); N.setXYZ(p, v.x, v.y, v.z); N.setXYZ(q, v.x, v.y, v.z); }
  }
  const faceM = M({ map: H.map, normalMap: H.nrm, roughnessMap: H.orm, roughness: 1, normalScale: new THREE.Vector2(0.7, 0.7), alphaTest: 0.5, side: THREE.DoubleSide }, 0.13);
  const faceMesh = solid(hg, faceM, hd); faceMesh.frustumCulled = false; faceMesh.updateMorphTargets();
  const mi = faceMesh.morphTargetDictionary, mw = faceMesh.morphTargetInfluences;

  /* hair shells: strands break up the smooth outline of the scalp */
  {
    const [sc, sg] = canvas(256, 256); sg.drawImage(H.map.image, 0, 0, 256, 256);
    const px4 = sg.getImageData(0, 0, 256, 256).data, P = hg.attributes.position, U = hg.attributes.uv, N = hg.attributes.normal, ix = hg.index.array, keep = [], eyeY = meta.eyes[0].p[1];
    const hair = new Float32Array(nV);
    for (let i = 0; i < nV; i++) {
      const q = (Math.min(255, Math.floor((1 - U.getY(i)) * 256)) * 256 + Math.min(255, Math.floor(U.getX(i) * 256))) * 4, l = (px4[q] + px4[q + 1] + px4[q + 2]) / 3;
      hair[i] = l < 62 && (P.getY(i) > eyeY + 0.045 || (P.getZ(i) < -0.02 && P.getY(i) > eyeY - 0.05)) ? 1 : 0;
    }
    for (let i = 0; i < ix.length; i += 3) if (hair[ix[i]] && hair[ix[i + 1]] && hair[ix[i + 2]]) keep.push(ix[i], ix[i + 1], ix[i + 2]);
    const [ac, ag] = canvas(256, 256), r = rng(8); ag.fillStyle = '#000'; ag.fillRect(0, 0, 256, 256); ag.lineCap = 'round';
    for (let i = 0; i < 420; i++) { const x = r() * 256, y = r() * 256, v = 90 + r() * 165 | 0; ag.strokeStyle = 'rgb(' + v + ',' + v + ',' + v + ')'; ag.lineWidth = 1.2 + r() * 1.6; [0, 256].forEach((o) => { ag.beginPath(); ag.moveTo(x, y - o); ag.lineTo(x + (r() - 0.5) * 7, y - o + 26 + r() * 30); ag.stroke(); }); }
    const at = new THREE.CanvasTexture(ac); at.wrapS = at.wrapT = THREE.RepeatWrapping; at.repeat.set(9, 5); at.anisotropy = 4;
    for (let k = 1; k <= 5; k++) {
      const p = new Float32Array(P.array); for (let i = 0; i < nV; i++) { const o = 0.0017 * k; p[i * 3] += N.getX(i) * o; p[i * 3 + 1] += N.getY(i) * o + k * k * 0.00008; p[i * 3 + 2] += N.getZ(i) * o; }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('uv', U); g.setAttribute('normal', N); g.setIndex(keep);
      const m = solid(g, M({ map: H.map, alphaMap: at, alphaTest: 0.28 + k * 0.1, roughness: 0.58, side: THREE.DoubleSide }, 0.1), hd); m.castShadow = false;
    }
  }
  [['L', H.earL], ['R', H.earR]].forEach(([n, t]) => {
    const e = meta.ears[n], g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(e.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(e.uv, 2)); g.setIndex(e.idx); g.computeVertexNormals();
    solid(g, M({ map: t, alphaTest: 0.5, roughness: 0.6, side: THREE.DoubleSide }, 0.13), hd);
  });

  /* eyes: polar-mapped iris so the texture stays crisp */
  const eyes = meta.eyes.map((e) => {
    const [c, g] = canvas(256, 256), ia = Math.asin(Math.min(0.9, e.iris * 1.14 / e.r)) / Math.PI * 256, r = rng(5);
    g.fillStyle = '#c9beb4'; g.fillRect(0, 0, 256, 256);
    const gr = g.createLinearGradient(0, 0, 0, ia); gr.addColorStop(0.36, '#070403'); gr.addColorStop(0.42, yogi ? '#2a160b' : '#38200f'); gr.addColorStop(0.8, yogi ? '#3a2010' : '#4d2d16'); gr.addColorStop(0.93, '#170b05'); gr.addColorStop(1, '#0d0705');
    g.fillStyle = gr; g.fillRect(0, 0, 256, ia);
    for (let i = 0; i < 160; i++) { g.strokeStyle = r() < 0.5 ? 'rgba(150,95,50,.22)' : 'rgba(0,0,0,.25)'; const x = r() * 256; g.beginPath(); g.moveTo(x, ia * 0.42); g.lineTo(x + (r() - 0.5) * 3, ia * 0.9); g.stroke(); }
    const ed = g.createLinearGradient(0, ia, 0, ia + 7); ed.addColorStop(0, 'rgba(20,10,6,.8)'); ed.addColorStop(1, 'rgba(20,10,6,0)'); g.fillStyle = ed; g.fillRect(0, ia, 256, 7);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const geo = new THREE.SphereGeometry(e.r, 40, 40); geo.rotateX(Math.PI / 2);
    { // lid shadow and darker corners
      const p = geo.attributes.position, col = []; for (let i = 0; i < p.count; i++) { const v = (0.38 + 0.62 * sstep(0.42, -0.12, p.getY(i) / e.r)) * (1 - 0.45 * sstep(0.55, 0.95, Math.abs(p.getX(i)) / e.r)); col.push(v, v * 0.97, v * 0.95); }
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    }
    const piv = new THREE.Group(); piv.position.set(e.p[0], e.p[1], e.p[2]); hd.add(piv);
    const ball = solid(geo, M({ map: t, roughness: 0.16, vertexColors: true }), piv); ball.castShadow = false;
    const gl = new THREE.Mesh(new THREE.SphereGeometry(e.iris * 0.15, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff })); gl.position.set(e.look[0] + e.iris * 0.3, e.look[1] + e.iris * 0.34, Math.sqrt(e.r * e.r - e.iris * e.iris * 0.2)); piv.add(gl);
    return { ball, rx: -Math.asin(e.look[1] / e.r), ry: Math.asin(e.look[0] / e.r) };
  });

  /* mouth: cavity, two rows of teeth, tongue */
  const mo = meta.mouth, jaw = new THREE.Group(); hd.add(jaw);
  const cav = solid(new THREE.SphereGeometry(1, 24, 16), M({ color: 0x2a0b0a, roughness: 0.7, side: THREE.DoubleSide }), hd, mo.p[0], mo.p[1] - 0.008, mo.p[2] - 0.036); cav.scale.set(mo.w * 0.98, 0.03, 0.024); cav.castShadow = false;
  const teethTex = (() => {
    const [c, g] = canvas(512, 64); g.fillStyle = '#4a201c'; g.fillRect(0, 0, 512, 64);
    const ws = [30, 34, 38, 36, 44, 56, 56, 44, 36, 38, 34, 30], tot = ws.reduce((a, b) => a + b); let x = (512 - tot) / 2;
    ws.forEach((w, i) => { const e = Math.abs(i - 5.5) / 5.5, q = g.createLinearGradient(0, 0, 0, 64), v = 236 - e * 60; q.addColorStop(0, `rgb(${v - 28},${v - 44},${v - 58})`); q.addColorStop(0.35, `rgb(${v},${v - 6},${v - 18})`); q.addColorStop(1, `rgb(${v - 4},${v - 9},${v - 18})`); g.fillStyle = q; g.beginPath(); g.roundRect(x + 0.8, -10, w - 1.6, 70 - e * 8, 9); g.fill(); x += w; });
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  })();
  const teethM = M({ map: teethTex, roughness: 0.28, side: THREE.DoubleSide }, 0.1);
  const row = (y0, y1, dz, parent, flip) => {
    const g = new THREE.PlaneGeometry(2, 1, 24, 1), p = g.attributes.position, depth = mo.p[2] - mo.corner[2];
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), v = p.getY(i) + 0.5; p.setXYZ(i, mo.p[0] + x * mo.w * 0.96, y0 + (y1 - y0) * (flip ? 1 - v : v), mo.p[2] - dz - depth * x * x * 0.95); }
    g.computeVertexNormals(); const m = solid(g, teethM, parent); m.castShadow = false; return m;
  };
  const upperTeeth = row(mo.p[1] - mo.h * 0.24, mo.p[1] + mo.h * 0.95, 0.0055, hd, false);
  const lowerTeeth = row(mo.p[1] - mo.h * 1.1, mo.p[1] - mo.h * 0.33, 0.009, jaw, true);
  const tongue = solid(new THREE.SphereGeometry(1, 18, 12), M({ color: 0x9a4a45, roughness: 0.45 }), jaw, mo.p[0], mo.p[1] - mo.h * 1.25, mo.p[2] - 0.028); tongue.scale.set(mo.w * 0.62, 0.007, 0.02); tongue.castShadow = false;

  /* ===== Expressions: blends of the photo-fitted morph targets ===== */
  const face = (() => {
    const E = {
      idle: { close: 0.15, blink: 0.1 }, walk: { close: 0.45, angry: 0.15, blink: 0.1 }, jump: { open: 0.35, browUp: 0.5 },
      punch: { open: 0.35, angry: 1, squint: 0.6, frown: 0.4 }, kick: { open: 0.5, angry: 1, squint: 0.5, frown: 0.4 }, special: { open: 1, angry: 1.15, squint: 0.3 },
      block: { close: 1, angry: 0.9, frown: 0.8, squint: 0.5 }, hit: { open: 0.6, blink: 0.9, browUp: 0.5, frown: 0.9 }, ko: { open: 0.35, blink: 1, frown: 0.6 }, win: { open: 0.5, squint: 1, browUp: 0.5 },
      smile: { smile: 0.9, squint: 0.45, open: 0.12, blink: 0.05 }, kiss: { pucker: 1, wink: 1, browUp: 0.35, close: 1.1 }, laugh: { open: 0.95, smile: 1, squint: 0.35, blink: 0.4, browUp: 1 },
      flex: { close: 0.7, angry: 0.75, squint: 0.4, smile: 0.35 }, cheer: { open: 0.9, smile: 0.8, squint: 0.5, browUp: 0.4 },
    };
    const keys = meta.morphs.concat('wink', 'smile', 'pucker'), cur = Object.fromEntries(keys.map((k) => [k, 0]));
    let state = 'idle', blinkT = 0, next = 1.5 + Math.random() * 3, gaze = 0, gt = 0, gx = 0;
    return {
      setState(s) { state = E[s] ? s : 'idle'; },
      get state() { return state; }, weights: cur,
      update(dt) {
        const tg = E[state], k = 1 - Math.exp(-(state === 'hit' ? 30 : 14) * dt);
        keys.forEach((n) => { cur[n] += ((tg[n] || 0) - cur[n]) * k; mw[mi[n]] = cur[n]; });
        if ((next -= dt) <= 0) { blinkT = 0.16; next = 2 + Math.random() * 3.5; }
        if (cur.wink > 0.02) mw[mi.wink] = Math.max(0, cur.wink * (1 - cur.blink));
        upperTeeth.scale.x = lowerTeeth.scale.x = 1 - 0.45 * cur.pucker; upperTeeth.position.z = lowerTeeth.position.z = -0.014 * cur.pucker;
        if (blinkT > 0) { blinkT -= dt; mw[mi.blink] = Math.max(cur.blink, Math.sin(Math.PI * Math.max(0, Math.min(1, 1 - blinkT / 0.16)))); }
        if ((gt -= dt) <= 0) { gt = 0.8 + Math.random() * 2; gaze = state === 'idle' ? (Math.random() - 0.5) * 0.22 : 0; }
        gx += (gaze - gx) * (1 - Math.exp(-25 * dt));
        eyes.forEach((e) => e.ball.rotation.set(e.rx, e.ry + gx, 0));
        jaw.position.y = -cur.open * mo.h * 1.35 + cur.close * mo.h * 0.3;
      },
    };
  })();

  /* Fingers: curl 1 is a fist, 0 an open hand; point 1 keeps the index finger out */
  function setHand(n, c0, point) {
    const q = hands[n], c = c0 + (1 - c0) * point;
    for (let i = 0; i < 4; i++) { const [a, b, d] = q.fingers[i], k = i === 0 ? c0 * (1 - point) : c; a.rotation.x = 1.42 * k + 0.04 + i * 0.02; b.rotation.x = 1.75 * k + 0.05; d.rotation.x = 1.15 * k + 0.04; }
    const [a, b, d] = q.thumb; a.rotation.set(0.95 * c + 0.15, 0, -q.s * 0.75 * (1 - c)); b.rotation.set(0.25 * c, 0, q.s * 0.95 * c); d.rotation.set(0.2 * c, 0, q.s * 0.65 * c);
  }
  setHand('L', 1, 0); setHand('R', 1, 0);

  /* What animation.js needs to know about this skeleton */
  const joints = { rig, body, head };
  ['L', 'R'].forEach((n) => { joints['shoulder' + n] = bones[B['sh' + n]]; joints['elbow' + n] = bones[B['el' + n]]; joints['wrist' + n] = bones[B['wr' + n]]; joints['hip' + n] = bones[B['hip' + n]]; joints['knee' + n] = bones[B['kn' + n]]; joints['ankle' + n] = bones[B['an' + n]]; });
  const size = [0, 0, 0];
  const dim = {
    hip: HIP, thigh: THIGH, shin: SHIN, ankle: ANKLE, hipX: D.hipX, shoulderX: D.shoulderX, shoulderY: D.shoulderY, upper: D.upper, fore: D.fore,
    lips: [D.headY + meta.mouth.p[1] * D.headScale - D.shoulderY, meta.mouth.p[2] * D.headScale], // above the shoulders, in front of the spine
    belly: frontAt(D.shoulderY - 0.24),
    bodyRadius(y) { // half width, front and back depth of the torso at a height above the hips
      const T = D.torso; if (y >= T[0][0]) { size[0] = size[1] = size[2] = 0; return size; }
      let i = 1; while (i < T.length - 1 && T[i][0] > y) i++;
      const a = T[i - 1], b = T[i], k = Math.max(0, Math.min(1, (a[0] - y) / (a[0] - b[0]))); for (let c = 0; c < 3; c++) size[c] = a[c + 1] + (b[c + 1] - a[c + 1]) * k; return size;
    },
  };

  root.scale.setScalar(1.2);
  return { root, joints, dim, setHand, mats, face, height: (HIP + D.headY + meta.top * D.headScale) * 1.2 };
}
