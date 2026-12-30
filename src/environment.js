/*
 * Siddique Kabab Centre: the night-time street and restaurant behind the ring.
 * Everything is real geometry with canvas-painted textures (no photos are shipped). Static parts
 * are merged per material, so the whole street costs only a few dozen draw calls.
 *
 * World layout: ring centre at the origin, shopfront at z = FRONT, street level at y = GROUND.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FontLoader } from 'three/examples/jsm/loaders/FontLoader.js';
import { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js';
import signFont from './signFont.json';

const FRONT = -6.5, BACK = -10.6, GROUND = -0.42, HALF = 7, PILLARS = [-7, -2.35, 2.35, 7], LINTEL = 2.5;

let seed = 20;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const between = (a, b) => a + rnd() * (b - a);

/* ---------- Canvas painting ---------- */
function paint(w, h, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}
function speckle(g, w, h, n, dark, light, size) {
  for (let i = 0; i < n; i++) { g.fillStyle = rnd() < 0.5 ? dark : light; const s = 1 + rnd() * size; g.fillRect(rnd() * w, rnd() * h, s, s); }
}
function grime(g, w, h, n, alpha) { // rain streaks running down from the top edge
  for (let i = 0; i < n; i++) {
    const x = rnd() * w, l = h * between(0.2, 0.9), q = g.createLinearGradient(0, 0, 0, l);
    q.addColorStop(0, `rgba(45,28,18,${alpha * rnd()})`); q.addColorStop(1, 'rgba(45,28,18,0)');
    g.fillStyle = q; g.fillRect(x, 0, between(3, 22), l);
  }
}
function blob(g, x, y, rx, ry, rot, inner, outer) {
  g.save(); g.translate(x, y); g.rotate(rot); g.scale(rx, ry);
  const q = g.createRadialGradient(-0.3, -0.4, 0.05, 0, 0, 1); q.addColorStop(0, inner); q.addColorStop(1, outer);
  g.fillStyle = q; g.beginPath(); g.arc(0, 0, 1, 0, 7); g.fill(); g.restore();
}
function platter(g, x, y, s) { // whole grilled chicken
  blob(g, x, y + s * 0.42, s * 1.15, s * 0.3, 0, '#f4ead8', '#cbbda4');
  for (let i = 0; i < 7; i++) blob(g, x - s * 0.9 + i * s * 0.3, y + s * 0.42, s * 0.2, s * 0.13, i, '#8bc34a', '#3f7d20');
  blob(g, x - s * 0.62, y + s * 0.1, s * 0.42, s * 0.2, -0.7, '#e8873a', '#7a2a0c');
  blob(g, x + s * 0.62, y + s * 0.1, s * 0.42, s * 0.2, 0.7, '#e8873a', '#7a2a0c');
  blob(g, x, y, s * 0.72, s * 0.48, 0, '#f09a45', '#8c300d');
}
function skewers(g, x, y, w) {
  for (let r = 0; r < 3; r++) {
    g.strokeStyle = '#d8c7a0'; g.lineWidth = 4; g.beginPath(); g.moveTo(x - w * 0.6, y + r * 27); g.lineTo(x + w * 0.6, y + r * 27); g.stroke();
    for (let i = 0; i < 7; i++) { const c = [['#d9702b', '#7c2a0b'], ['#7cb342', '#33691e'], ['#e8a13c', '#8a4310']][(i + r) % 3]; blob(g, x - w * 0.42 + i * w * 0.14, y + r * 27, w * 0.075, 12, 0, c[0], c[1]); }
  }
}
function legPiece(g, x, y, s) {
  g.strokeStyle = '#f2e6cf'; g.lineWidth = s * 0.16; g.lineCap = 'round'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + s * 1.3, y - s * 0.55); g.stroke();
  blob(g, x, y, s * 0.72, s * 0.46, -0.4, '#f2a24a', '#8a330e');
  for (let i = -1; i < 2; i++) { g.strokeStyle = 'rgba(60,20,5,.55)'; g.lineWidth = s * 0.07; g.beginPath(); g.moveTo(x + i * s * 0.25 - s * 0.1, y - s * 0.3); g.lineTo(x + i * s * 0.25 + s * 0.08, y + s * 0.3); g.stroke(); }
}
function curry(g, x, y, s) { blob(g, x, y, s, s * 0.8, 0, '#fff', '#b9b2a6'); blob(g, x, y, s * 0.78, s * 0.6, 0, '#ff8a2a', '#b3390a'); for (let i = 0; i < 5; i++) blob(g, x + Math.cos(i * 1.3) * s * 0.4, y + Math.sin(i * 1.3) * s * 0.28, s * 0.13, s * 0.1, 0, '#ffd08a', '#c4581a'); }
function label(g, text, x, y, size, color, maxW, align) {
  g.font = `800 ${size}px "Gill Sans MT","Trebuchet MS",Arial,sans-serif`; g.textAlign = align || 'center'; g.textBaseline = 'middle';
  g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowOffsetY = 4; g.shadowBlur = 4; g.fillStyle = color; g.fillText(text, x, y, maxW); g.shadowColor = 'transparent'; g.shadowOffsetY = 0; g.shadowBlur = 0;
}

export function createEnvironment(scene, renderer, glowTex) {
  const root = new THREE.Group();
  root.name = 'kabab-centre';
  scene.add(root);

  /* ---------- Material + merge helpers ---------- */
  const buckets = new Map();
  const std = (o) => new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.8, metalness: 0 }, o));
  const lit = (map, k, o) => std(Object.assign({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: k }, o));
  const put = (mat, geo, x, y, z, rx, ry, rz) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone(), m = new THREE.Matrix4();
    m.compose(new THREE.Vector3(x || 0, y || 0, z || 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0)), new THREE.Vector3(1, 1, 1));
    g.applyMatrix4(m);
    if (!buckets.has(mat)) buckets.set(mat, []);
    buckets.get(mat).push(g);
  };
  const box = (mat, w, h, d, x, y, z, rx, ry, rz) => put(mat, new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
  const plane = (mat, w, h, x, y, z, rx, ry, rz) => put(mat, new THREE.PlaneGeometry(w, h), x, y, z, rx, ry, rz);
  const cyl = (mat, r0, r1, h, x, y, z, rx, ry, rz, seg) => put(mat, new THREE.CylinderGeometry(r0, r1, h, seg || 14), x, y, z, rx, ry, rz);
  const rod = (mat, a, b, r) => { // straight cylinder between two points
    const d = new THREE.Vector3().subVectors(b, a), g = new THREE.CylinderGeometry(r, r, d.length(), 6);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
    const c = a.clone().add(b).multiplyScalar(0.5); put(mat, g, c.x, c.y, c.z);
  };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  /* ---------- Shared materials ---------- */
  const wallTex = paint(512, 512, (g, w, h) => {
    g.fillStyle = '#e6ddcb'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 6; x++) { const v = 216 + rnd() * 16 | 0; g.fillStyle = `rgb(${v},${v - 8},${v - 26})`; g.fillRect(x * w / 6 + 1.5, y * 64 + 1.5, w / 6 - 3, 61); }
  });
  const tileWall = lit(wallTex, 0.25, { roughness: 0.35 });
  const steel = std({ color: 0xa9adb0, metalness: 0.85, roughness: 0.32 });
  const darkSteel = std({ color: 0x33302e, metalness: 0.7, roughness: 0.45 });
  const white = std({ color: 0xd9d3c6, roughness: 0.75 });
  const red = std({ color: 0xa31f1c, roughness: 0.6 });
  const maroon = std({ color: 0x5b1414, roughness: 0.55, metalness: 0.2 });
  const black = std({ color: 0x16151a, roughness: 0.7 });
  const cable = std({ color: 0x0c0b0d, roughness: 0.9 });
  const concrete = std({ color: 0x5d5a57, roughness: 0.95 });
  const wood = std({ color: 0x8a4a22, roughness: 0.7 });
  const lamp = new THREE.MeshBasicMaterial({ color: 0xfff6e2 });
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffdf9a });
  [white, wood].forEach((m) => { m.userData.cast = true; });

  /* ---------- Street ---------- */
  const asphalt = std({ roughness: 0.62, metalness: 0.05, map: paint(1024, 1024, (g, w, h) => {
    g.fillStyle = '#35312f'; g.fillRect(0, 0, w, h); speckle(g, w, h, 26000, 'rgba(12,10,10,.4)', 'rgba(190,175,160,.12)', 2.4);
    for (let i = 0; i < 16; i++) blob(g, rnd() * w, rnd() * h, between(40, 150), between(20, 70), rnd() * 3, 'rgba(18,15,15,.5)', 'rgba(18,15,15,0)');
    g.strokeStyle = 'rgba(10,8,8,.6)'; g.lineWidth = 2;
    for (let i = 0; i < 9; i++) { let x = rnd() * w, y = rnd() * h; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 9; k++) { x += between(-40, 40); y += between(-10, 45); g.lineTo(x, y); } g.stroke(); }
  }, [7, 7]) });
  const street = new THREE.Mesh(new THREE.RingGeometry(5.2, 46, 64, 1), asphalt);
  street.rotation.x = -Math.PI / 2; street.position.y = GROUND; street.receiveShadow = true; root.add(street);
  const stepMat = std({ color: 0x4b4744, roughness: 0.7 }), nosing = std({ color: 0x77716b, roughness: 0.6 });
  box(stepMat, 14.4, 0.21, 0.42, 0, GROUND + 0.105, FRONT + 0.51); box(stepMat, 14.4, 0.42, 0.3, 0, GROUND + 0.21, FRONT + 0.15);
  box(nosing, 14.4, 0.025, 0.05, 0, GROUND + 0.21, FRONT + 0.7); box(nosing, 14.4, 0.025, 0.05, 0, 0, FRONT + 0.28);

  /* ---------- Shop shell ---------- */
  const floorMat = lit(paint(512, 512, (g, w, h) => {
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const v = 150 + rnd() * 22 | 0; g.fillStyle = `rgb(${v},${v - 5},${v - 14})`; g.fillRect(x * 64 + 1, y * 64 + 1, 62, 62); }
  }, [4, 1.4]), 0.16, { roughness: 0.3 });
  plane(floorMat, 14, FRONT - BACK, 0, 0.002, (FRONT + BACK) / 2, -Math.PI / 2);
  plane(tileWall, 4.65, 2.75, -4.68, 1.375, BACK); plane(tileWall, 4.7, 2.75, 0, 1.375, BACK); plane(tileWall, 4.65, 2.75, 4.68, 1.375, BACK);
  plane(tileWall, FRONT - BACK, 2.75, -HALF + 0.05, 1.375, (FRONT + BACK) / 2, 0, Math.PI / 2);
  plane(tileWall, FRONT - BACK, 2.75, HALF - 0.05, 1.375, (FRONT + BACK) / 2, 0, -Math.PI / 2);
  plane(std({ color: 0xe9e2d2, emissive: 0xfff0d6, emissiveIntensity: 0.2 }), 14, FRONT - BACK, 0, 2.75, (FRONT + BACK) / 2, Math.PI / 2);
  for (let i = 0; i < 12; i++) cyl(lamp, 0.09, 0.09, 0.02, -5.9 + (i % 6) * 2.36, 2.735, i < 6 ? -7.5 : -9.3);
  [-0.4, 4.6].forEach((x) => box(lamp, 1.3, 0.05, 0.06, x, 2.68, -8.4));

  /* pillars: white with the painted red bands */
  PILLARS.forEach((x, i) => {
    box(white, 0.34, 2.95, 0.36, x, 1.05, FRONT + 0.02);
    if (i === 1) box(red, 0.35, 0.5, 0.37, x, 1.75, FRONT + 0.02);
    if (i === 2) box(red, 0.35, 1.0, 0.37, x, 1.35, FRONT + 0.02);
  });
  const menuMat = lit(paint(128, 256, (g, w, h) => {
    g.fillStyle = '#17211f'; g.fillRect(0, 0, w, h); g.strokeStyle = '#c9a34e'; g.lineWidth = 5; g.strokeRect(6, 6, w - 12, h - 12);
    label(g, 'MENU', w / 2, 34, 28, '#f1d48a', 100); g.fillStyle = 'rgba(255,255,255,.6)'; for (let i = 0; i < 13; i++) { g.fillRect(18, 62 + i * 14, between(40, 60), 4); g.fillRect(92, 62 + i * 14, 18, 4); }
  }), 0.3);
  plane(menuMat, 0.27, 0.52, PILLARS[2], 1.52, FRONT + 0.215);

  /* rolled-up shutters under the signs */
  const shutter = std({ metalness: 0.35, roughness: 0.55, map: paint(64, 128, (g, w, h) => { for (let i = 0; i < 8; i++) { const q = g.createLinearGradient(0, i * 16, 0, i * 16 + 16); q.addColorStop(0, '#a02a25'); q.addColorStop(0.6, '#5d1512'); q.addColorStop(1, '#2a0807'); g.fillStyle = q; g.fillRect(0, i * 16, w, 16); } }) });
  for (let i = 0; i < 3; i++) box(shutter, 4.36, 0.24, 0.22, (PILLARS[i] + PILLARS[i + 1]) / 2, LINTEL - 0.1, FRONT + 0.02);

  /* ---------- Signboards ---------- */
  const redBoard = (g, w, h) => { const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, '#c12a2a'); q.addColorStop(1, '#8c1519'); g.fillStyle = q; g.fillRect(0, 0, w, h); };
  const lower = [
    (g, w, h) => { redBoard(g, w, h); platter(g, 190, h * 0.42, 88); label(g, 'INDIAN', w * 0.48, h * 0.53, 150, '#fbe6b4'); curry(g, w - 210, h / 2, 98); },
    (g, w, h) => { redBoard(g, w, h); platter(g, 260, h * 0.42, 92); label(g, 'GRILL', w / 2, h * 0.53, 156, '#fbe6b4'); platter(g, w - 260, h * 0.42, 92); },
    (g, w, h) => { redBoard(g, w, h); label(g, 'INDIAN CHINESE TANDOORI ARABIAN', w / 2, h * 0.27, 92, '#fff2d2', w - 80); [0, 1, 2, 3, 4, 5, 6, 7].forEach((i) => { const x = 150 + i * 250, y = h * 0.72; [() => platter(g, x, y - 12, 38), () => curry(g, x, y, 40), () => { g.save(); g.translate(x, y - 24); g.scale(0.85, 0.85); skewers(g, 0, 0, 130); g.restore(); }, () => legPiece(g, x - 15, y + 5, 42)][i % 4](); }); },
  ];
  lower.forEach((draw, i) => {
    const m = lit(paint(2048, 206, (g, w, h) => { draw(g, w, h); grime(g, w, h, 22, 0.4); }), 0.3, { roughness: 0.5 }), x = (PILLARS[i] + PILLARS[i + 1]) / 2;
    box(maroon, 4.62, 0.5, 0.1, x, LINTEL + 0.25, FRONT + 0.2); plane(m, 4.58, 0.46, x, LINTEL + 0.25, FRONT + 0.255);
  });
  const strip = lit(paint(4096, 128, (g, W, h) => {
    const w = 5040; g.scale(W / w, 1); // board is 39:1, so draw wide and squeeze
    g.fillStyle = '#b8492b'; g.fillRect(0, 0, w, h);
    [['ARABIAN', 480], ['TANDOORI', 1660], ['CHINESE', 2900], ['INDIAN', 4040]].forEach(([t, x]) => label(g, t, x, h * 0.54, 104, '#fff6e6'));
    skewers(g, 110, 38, 170); platter(g, 1000, 54, 56); skewers(g, 2300, 38, 260); legPiece(g, 3440, 78, 62); skewers(g, 4660, 38, 280); grime(g, w, h, 60, 0.45);
  }), 0.3, { roughness: 0.6 });
  const TILT = 0.07, signZ = FRONT + 0.62;
  box(maroon, 14.3, 0.4, 0.12, 0, 3.17, signZ - 0.02, TILT); plane(strip, 14.2, 0.36, 0, 3.17, signZ + 0.05, TILT);
  const boardTex = paint(2048, 128, (g, w, h) => { const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, '#f3efe6'); q.addColorStop(1, '#d8d0c0'); g.fillStyle = q; g.fillRect(0, 0, w, h); speckle(g, w, h, 500, 'rgba(90,70,50,.10)', 'rgba(255,255,255,.2)', 4); grime(g, w, h, 50, 0.3); });
  box(white, 14.4, 0.84, 0.16, 0, 3.8, signZ - 0.02, TILT); plane(lit(boardTex, 0.2, { roughness: 0.6 }), 14.3, 0.8, 0, 3.8, signZ + 0.066, TILT);
  [-6.9, -3.5, 0, 3.5, 6.9].forEach((x) => rod(black, V(x, 4.15, signZ - 0.1), V(x, 4.5, FRONT - 0.05), 0.02));
  plane(concrete, 14.4, 0.7, 0, 2.95, FRONT + 0.35, Math.PI / 2);
  /* raised slab-serif letters */
  const letters = new THREE.Group(); letters.position.set(0, 3.8, signZ + 0.07); letters.rotation.x = TILT; root.add(letters);
  {
    const g = new TextGeometry('SIDDIQUE KABAB CENTRE', { font: new FontLoader().parse(signFont), size: 0.5, depth: 0.07, curveSegments: 5, bevelEnabled: true, bevelThickness: 0.014, bevelSize: 0.016, bevelSegments: 1 });
    g.computeBoundingBox(); const b = g.boundingBox, k = 13.2 / (b.max.x - b.min.x);
    g.translate(-(b.max.x + b.min.x) / 2, -0.25, 0); g.scale(k, 1.08, 1); // the Q tail hangs below the cap line
    const m = new THREE.Mesh(g, [std({ color: 0x8c1d14, emissive: 0x7a160e, emissiveIntensity: 0.25, roughness: 0.45 }), std({ color: 0x2c0907, roughness: 0.6 })]);
    letters.add(m);
  }

  /* ---------- Interior ---------- */
  // left bay: prep counter, freezer, inner door, hanging tandoori chicken
  box(steel, 1.7, 0.92, 0.7, -5.7, 0.46, -7.3); box(white, 1.15, 0.72, 0.62, -4.25, 0.56, -7.2); box(darkSteel, 1.0, 0.2, 0.5, -4.25, 0.12, -7.2);
  cyl(darkSteel, 0.02, 0.34, 0.16, -5.95, 1.02, -7.3, 0, 0, 0, 20);
  plane(std({ color: 0x453a34, roughness: 1 }), 1.7, 2.05, -3.6, 1.03, BACK + 0.02);
  const door = lit(paint(128, 256, (g, w, h) => { g.fillStyle = '#d9cfb4'; g.fillRect(0, 0, w, h); g.strokeStyle = '#8b7a56'; g.lineWidth = 6; g.strokeRect(5, 5, w - 10, h - 10); for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(w / 2, 44 + i * 56, 20, 0, 7); g.stroke(); } }), 0.25);
  plane(door, 0.85, 1.95, -5.4, 0.98, BACK + 0.03);
  rod(steel, V(-6.6, 2.2, -7), V(-4.7, 2.2, -7), 0.018);

  // middle bay: counter, cold-drinks fridge, small signs
  box(steel, 2.2, 1.0, 0.65, 1.0, 0.5, -8.6); box(darkSteel, 2.3, 0.05, 0.75, 1.0, 1.02, -8.6);
  const fridge = lit(paint(256, 512, (g, w, h) => {
    g.fillStyle = '#b3181b'; g.fillRect(0, 0, w, h); label(g, 'COLD DRINKS', w / 2, 48, 34, '#fff', 220); g.fillStyle = '#dfeef2'; g.fillRect(18, 92, w - 36, h - 130);
    for (let r = 0; r < 5; r++) { for (let i = 0; i < 9; i++) { g.fillStyle = ['#c62828', '#ef6c00', '#2e7d32', '#1a1a1a', '#1565c0'][(i * 2 + r) % 5]; g.fillRect(26 + i * 23, 104 + r * 75, 15, 50); g.fillRect(30 + i * 23, 96 + r * 75, 7, 10); } g.fillStyle = '#8fa1a6'; g.fillRect(18, 155 + r * 75, w - 36, 4); }
  }), 0.55, { roughness: 0.2 });
  box(red, 0.86, 1.95, 0.6, 0.1, 0.98, -10.2); plane(fridge, 0.82, 1.9, 0.1, 0.98, -9.89);
  const smallSign = (text, bg, fg, w, h, k) => lit(paint(512, Math.round(512 * h / w), (g, W, Hh) => { g.fillStyle = bg; g.fillRect(0, 0, W, Hh); g.strokeStyle = fg; g.lineWidth = 8; g.strokeRect(8, 8, W - 16, Hh - 16); const L = text.split('|'); L.forEach((t, i) => label(g, t, W / 2, Hh * (i + 0.5) / L.length * 0.86 + Hh * 0.07, Math.min(92, Hh / L.length * 0.62), fg, W - 60)); }), k || 0.6);
  plane(smallSign('GRILLED CHICKEN', '#c4371c', '#ffe9a8', 1.0, 0.2), 1.0, 0.2, 1.3, 2.28, -7.6);
  box(darkSteel, 1.04, 0.24, 0.03, 1.3, 2.28, -7.63);
  plane(smallSign('NO|ARTIFICIAL|COLOURS USED', '#fdf1d7', '#c4204a', 0.95, 0.72), 0.95, 0.72, 1.75, 1.75, BACK + 0.04);

  // right bay: kitchen line with extractor hood, serving counter
  box(steel, 3.7, 0.5, 0.9, 4.7, 2.02, -9.7); box(darkSteel, 3.7, 0.55, 0.05, 4.7, 1.5, -10.5);
  box(steel, 3.7, 0.9, 0.75, 4.7, 0.45, -9.9); box(steel, 3.6, 0.05, 0.55, 4.75, 1.08, -7.5);
  [3.1, 4.75, 6.4].forEach((x) => cyl(steel, 0.035, 0.035, 1.06, x, 0.53, -7.5));
  for (let i = 0; i < 5; i++) cyl(i % 2 ? steel : darkSteel, 0.17, 0.13, 0.2, 3.3 + i * 0.66, 1.0, -9.8);
  for (let i = 0; i < 6; i++) { cyl(white, 0.13, 0.1, 0.03, 3.3 + i * 0.58, 1.12, -7.5); put(red, new THREE.SphereGeometry(0.06, 8, 6), 3.3 + i * 0.58, 1.15, -7.5); }

  /* ---------- Rotisserie: glowing grill cabinet by the middle pillar ---------- */
  const grill = V(-1.35, 0, FRONT + 0.02);
  const W2 = 0.72;
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([a, b]) => box(steel, 0.06, 2.2, 0.06, grill.x + a * W2, 1.1, grill.z + b * 0.3));
  box(steel, 1.54, 0.28, 0.7, grill.x, 0.2, grill.z); box(steel, 1.54, 0.16, 0.7, grill.x, 2.22, grill.z);
  const fireBack = std({ color: 0x3a1206, emissive: 0xff5a14, emissiveIntensity: 0.55, roughness: 0.6 });
  plane(fireBack, 1.4, 1.8, grill.x, 1.24, grill.z - 0.3);
  const flameMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, map: paint(512, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h); for (let i = 0; i < 70; i++) { const x = rnd() * w, t = between(14, 56), q = g.createLinearGradient(0, h, 0, h - t); q.addColorStop(0, 'rgba(255,236,160,.95)'); q.addColorStop(0.4, 'rgba(255,150,30,.75)'); q.addColorStop(1, 'rgba(255,70,0,0)'); g.fillStyle = q; g.beginPath(); g.moveTo(x - 9, h); g.quadraticCurveTo(x - 5, h - t * 0.6, x, h - t); g.quadraticCurveTo(x + 5, h - t * 0.6, x + 9, h); g.fill(); }
  }) });
  const flames = [];
  const bird = mergeGeometries([
    new THREE.SphereGeometry(0.115, 12, 9).scale(1, 0.86, 0.82), new THREE.SphereGeometry(0.05, 8, 6).scale(1.5, 0.9, 0.9).translate(0.09, -0.05, 0.06),
    new THREE.SphereGeometry(0.05, 8, 6).scale(1.5, 0.9, 0.9).translate(0.09, -0.05, -0.06), new THREE.SphereGeometry(0.036, 8, 6).scale(0.9, 0.7, 1.6).translate(-0.03, 0.02, 0.09), new THREE.SphereGeometry(0.036, 8, 6).scale(0.9, 0.7, 1.6).translate(-0.03, 0.02, -0.09),
  ]);
  const roast = std({ color: 0x7a2408, emissive: 0x7a1e04, emissiveIntensity: 0.45, roughness: 0.3 });
  const spits = [], mtx = new THREE.Matrix4();
  for (let r = 0; r < 4; r++) {
    const y = 0.62 + r * 0.42, m = new THREE.InstancedMesh(bird, roast, 5);
    for (let i = 0; i < 5; i++) m.setMatrixAt(i, mtx.makeRotationX(i * 1.1).setPosition(-0.52 + i * 0.26, 0, 0));
    m.position.set(grill.x, y, grill.z); root.add(m); spits.push(m);
    rod(darkSteel, V(grill.x - W2, y, grill.z), V(grill.x + W2, y, grill.z), 0.012);
    const f = new THREE.Mesh(new THREE.PlaneGeometry(1.36, 0.17), flameMat); f.position.set(grill.x, y - 0.17, grill.z - 0.16); root.add(f); flames.push(f);
  }
  const glass = std({ color: 0xffffff, transparent: true, opacity: 0.09, roughness: 0.05, metalness: 0.2, depthWrite: false });
  plane(glass, 1.38, 1.8, grill.x, 1.24, grill.z + 0.31); plane(glass, 1.7, 1.2, -5.7, 1.55, -6.95);
  // chicken hung on hooks in the left bay
  const hung = new THREE.InstancedMesh(bird, std({ color: 0x9a260c, emissive: 0x7d1c04, emissiveIntensity: 0.4, roughness: 0.4 }), 9);
  for (let i = 0; i < 9; i++) hung.setMatrixAt(i, mtx.makeRotationZ(-1.4 + rnd() * 0.3).setPosition(-6.5 + i * 0.21, 2.03, -7));
  root.add(hung);
  for (let i = 0; i < 5; i++) rod(darkSteel, V(-2.05 + i * 0.05, GROUND + 0.42, FRONT + 0.2 + i * 0.012), V(-2.32 + i * 0.03, 1.15, FRONT + 0.24), 0.011); // spare skewers

  /* ---------- Customers: soft painted figures, no recognisable people ---------- */
  const N = 8;
  const crowd = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, color: 0xb3a797, map: paint(2048, 640, (g, w, h) => {
    const cw = w / N; g.filter = 'blur(3px)'; g.lineCap = g.lineJoin = 'round';
    [['#2b3d5c', '#6b6257'], ['#6d3b4c', '#33333b'], ['#c9b7a6', '#3f5877'], ['#2b2c33', '#3c4d66'], ['#2f6f74', '#27364f'], ['#8f1f35', '#26272e'], ['#7fae98', '#44648a'], ['#a7552b', '#7c7467']].forEach(([shirt, legs], i) => {
      const x = cw * (i + 0.5), turn = [-1, 1, 0, -1, 1, 0, 1, -1][i], hip = x + turn * 7, skin = i % 3 ? '#8a5b40' : '#74482f';
      const limb = (c, wd, ...p) => { g.strokeStyle = c; g.lineWidth = wd; g.beginPath(); g.moveTo(p[0], p[1]); for (let k = 2; k < p.length; k += 2) g.lineTo(p[k], p[k + 1]); g.stroke(); };
      // legs with the weight on one side
      limb(legs, 37, hip - 17, 345, x - 21 - turn * 5, 470, x - 23, 592); limb(legs, 37, hip + 17, 345, x + 20 + turn * 9, 465, x + 24 + turn * 7, 592);
      limb('#1b1613', 20, x - 32, 612, x - 14, 612); limb('#1b1613', 20, x + 16 + turn * 7, 612, x + 36 + turn * 7, 612);
      // far arm, torso, near arm
      const ex = x + 58 + (turn > 0 ? 14 : 0), hold = i % 2; limb(shirt, 27, x + 42, 150, ex, 218); limb(skin, 18, ex, 226, hold ? x + 34 : ex + 2, hold ? 252 : 306);
      g.fillStyle = shirt; g.beginPath(); g.moveTo(x - 17, 112); g.bezierCurveTo(x - 62, 122, x - 60, 150, x - 52, 214); g.lineTo(hip - 41, 366); g.quadraticCurveTo(hip, 376, hip + 41, 366); g.lineTo(x + 52, 214); g.bezierCurveTo(x + 60, 150, x + 62, 122, x + 17, 112); g.fill();
      const e2 = x - 57 - (turn < 0 ? 14 : 0); limb(shirt, 27, x - 42, 150, e2, 220); limb(skin, 18, e2, 228, e2 + 3, 308);
      // head: nape and ear below the hair
      limb(skin, 25, x + turn * 3, 92, x, 116); blob(g, x + turn * 6, 66, 25, 33, 0, skin, '#54331f'); blob(g, x + turn * 3 - 1, 54, 28, 29, 0, '#2c211b', '#120d0a');
      if (i === 1) { g.fillStyle = '#8d8a83'; g.beginPath(); g.ellipse(x + 3, 44, 29, 19, 0, Math.PI, 7); g.fill(); }
      if (i === 3) { limb('#151318', 10, x - 28, 122, x - 26, 190); g.fillStyle = '#17151a'; g.beginPath(); g.roundRect(x - 36, 150, 72, 118, 18); g.fill(); }
      // creases and light from above
      g.globalCompositeOperation = 'source-atop';
      for (let k = 0; k < 9; k++) limb('rgba(0,0,0,.16)', 6, x + between(-42, 42), between(180, 330), x + between(-42, 42), between(200, 560));
      const q = g.createLinearGradient(0, 40, 0, 620); q.addColorStop(0, 'rgba(255,236,205,.20)'); q.addColorStop(0.35, 'rgba(0,0,0,.05)'); q.addColorStop(1, 'rgba(0,0,0,.5)'); g.fillStyle = q; g.fillRect(x - cw / 2, 0, cw, h);
      const v = g.createLinearGradient(x - 65, 0, x + 65, 0); v.addColorStop(0, 'rgba(0,0,0,.42)'); v.addColorStop(0.4, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.35)'); g.fillStyle = v; g.fillRect(x - cw / 2, 0, cw, h);
      g.globalCompositeOperation = 'source-over';
    });
  }) });
  const person = (k, x, z, s) => {
    const g = new THREE.PlaneGeometry(0.76, 1.9), uv = g.attributes.uv; for (let i = 0; i < 4; i++) uv.setX(i, (uv.getX(i) + k) / N);
    g.scale(s, Math.abs(s), 1); put(crowd, g, x, 0.95 * Math.abs(s), z);
  };
  crowd.side = THREE.DoubleSide;
  [[2, -4.9, -9.6, 0.95], [5, 1.9, -9.5, -0.96], [3, 3.5, -9.2, 0.95], [4, 5.9, -9.1, -0.93], [0, -0.35, -8.05, 0.98], [1, 0.25, -7.9, 0.95], [2, 0.95, -7.95, -0.97], [3, 1.6, -7.8, 0.93], [5, 3.15, -7.9, 0.98], [6, 4.1, -8.0, -1], [7, 5.0, -7.95, 0.95], [0, 6.05, -8.0, 0.98], [4, 2.85, -7.05, 0.99], [1, 5.55, -7.0, -0.97]].forEach((p) => person(...p));

  /* ---------- Apartment block above ---------- */
  const facade = std({ roughness: 0.95, map: paint(2048, 1536, (g, w, h) => {
    const q = g.createLinearGradient(0, h, 0, 0); q.addColorStop(0, '#b98f5f'); q.addColorStop(0.45, '#94704b'); q.addColorStop(1, '#5a4431'); g.fillStyle = q; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 9000, 'rgba(50,30,15,.08)', 'rgba(255,225,180,.05)', 7); grime(g, w, h, 90, 0.35);
    g.strokeStyle = '#6e2a1b'; g.lineWidth = 9; [330, 640, 1390, 1730].forEach((x) => { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); });
  }) });
  facade.emissive.set(0x9a6d3e); facade.emissiveIntensity = 0.22; facade.emissiveMap = facade.map;
  plane(facade, 14.4, 10.5, 0, 9.4, FRONT - 0.25);
  const chajja = std({ color: 0x7a3120, roughness: 0.8 }), frame = std({ color: 0xc9c1b0, roughness: 0.6 }), pipe = std({ color: 0xa88a66, roughness: 0.7 });
  const paneDark = std({ color: 0x0f1318, roughness: 0.12, metalness: 0.5 }), paneLit = new THREE.MeshBasicMaterial({ color: 0xcfe3df }), paneWarm = new THREE.MeshBasicMaterial({ color: 0xd9a65c });
  const acMat = std({ color: 0xcac6bb, roughness: 0.6 }), acFan = lit(paint(128, 96, (g, w, h) => { g.fillStyle = '#cfcabd'; g.fillRect(0, 0, w, h); g.fillStyle = '#33312e'; g.beginPath(); g.arc(50, 48, 37, 0, 7); g.fill(); g.strokeStyle = '#a7a297'; g.lineWidth = 2; for (let i = 1; i < 6; i++) { g.beginPath(); g.arc(50, 48, i * 6.5, 0, 7); g.stroke(); } g.fillStyle = '#8f8a7e'; for (let i = 0; i < 7; i++) g.fillRect(96, 14 + i * 10, 24, 4); }), 0.12);
  const fz = FRONT - 0.2;
  for (let f = 0; f < 4; f++) {
    const y = 5.45 + f * 2.35;
    [-4.9, -1.6, 4.0].forEach((x, i) => {
      const on = (f * 3 + i) % 4 === 0; box(frame, 0.98, 1.08, 0.08, x, y, fz); plane(on ? paneLit : (f + i) % 5 === 3 ? paneWarm : paneDark, 0.4, 0.94, x - 0.22, y, fz + 0.045); plane(on ? paneLit : paneDark, 0.4, 0.94, x + 0.22, y, fz + 0.045);
      box(chajja, 1.3, 0.07, 0.36, x, y + 0.66, fz + 0.15, 0.12);
      if (i < 2) { box(acMat, 0.72, 0.48, 0.3, x + (f % 2 ? 0.1 : -0.15), y - 0.84, fz + 0.24); plane(acFan, 0.7, 0.46, x + (f % 2 ? 0.1 : -0.15), y - 0.84, fz + 0.395); }
    });
    [1.0, 2.1].forEach((x) => { box(frame, 0.42, 0.3, 0.07, x, y + 0.2, fz); plane(paneLit, 0.34, 0.22, x, y + 0.2, fz + 0.04); box(chajja, 0.56, 0.05, 0.24, x, y + 0.43, fz + 0.08, 0.2); });
  }
  [1.5, 2.75, 5.6, 5.85].forEach((x) => cyl(pipe, 0.045, 0.045, 10, x, 9.4, fz + 0.06));

  /* ---------- Neighbours and street depth ---------- */
  const grey = std({ map: paint(512, 1024, (g, w, h) => { g.fillStyle = '#5f5a56'; g.fillRect(0, 0, w, h); speckle(g, w, h, 4000, 'rgba(0,0,0,.09)', 'rgba(255,240,220,.05)', 6); grime(g, w, h, 40, 0.5); for (let y = 0; y < 5; y++) for (let x = 0; x < 2; x++) { g.fillStyle = '#c4beb2'; g.fillRect(70 + x * 230, 60 + y * 200, 140, 120); g.fillStyle = (x + y) % 3 ? '#14181d' : '#d5b070'; g.fillRect(78 + x * 230, 68 + y * 200, 124, 104); } }), roughness: 0.95 });
  grey.emissive.set(0x5a4a3c); grey.emissiveIntensity = 0.25; grey.emissiveMap = grey.map;
  const closed = std({ roughness: 0.8, map: paint(64, 256, (g, w, h) => { for (let y = 0; y < h; y += 9) { const q = g.createLinearGradient(0, y, 0, y + 9); q.addColorStop(0, '#6d6964'); q.addColorStop(0.7, '#45413d'); q.addColorStop(1, '#1c1917'); g.fillStyle = q; g.fillRect(0, y, w, 9); } grime(g, w, h, 12, 0.5); }) });
  box(grey, 6, 15, 5, -10.4, 7, -8.6, 0, 0.12); box(closed, 5.6, 2.6, 0.1, -10.1, 0.9, -5.98, 0, 0.12);
  const hotel = lit(paint(512, 384, (g, w, h) => { g.fillStyle = '#dcd9d0'; g.fillRect(0, 0, w, h); g.fillStyle = '#d5a62c'; g.fillRect(0, h - 60, w, 60); label(g, 'HOTEL', w / 2, 95, 104, '#27406b', 440); label(g, 'ROOMS  ·  RESTAURANT', w / 2, 200, 38, '#27406b', 440); label(g, 'BANQUET HALL', w / 2, 256, 38, '#27406b', 440); }), 0.2);
  box(darkSteel, 2.5, 1.85, 0.12, -8.75, 3.7, -5.6, 0, 0.35); plane(hotel, 2.4, 1.75, -8.73, 3.7, -5.53, 0, 0.35);
  const billboard = lit(paint(512, 640, (g, w, h) => { const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, '#eef4f4'); q.addColorStop(1, '#b9cdd0'); g.fillStyle = q; g.fillRect(0, 0, w, h); ['FRESHEST', 'MEATS &', 'SEAFOOD', 'IN TOWN!'].forEach((t, i) => label(g, t, w / 2, 90 + i * 80, 74, '#26353a', 440)); platter(g, w / 2, 490, 115); }), 0.3);
  box(darkSteel, 3.0, 3.6, 0.15, 10.2, 3.5, -9, 0, -0.22); plane(billboard, 2.9, 3.5, 10.18, 3.5, -8.91, 0, -0.22);
  [9.2, 11.2].forEach((x) => cyl(darkSteel, 0.08, 0.08, 3, x, 0.6, -9.05));
  [9.3, 10.2, 11.1].forEach((x) => { rod(darkSteel, V(x, 5.3, -9), V(x, 5.6, -8.5), 0.015); put(lamp, new THREE.SphereGeometry(0.06, 8, 6), x, 5.6, -8.5); });
  // far street: blocky silhouettes with lit windows
  const cityMat = std({ roughness: 1, map: paint(1024, 256, (g, w, h) => { g.fillStyle = '#17141a'; g.fillRect(0, 0, w, h); for (let i = 0; i < 420; i++) { g.fillStyle = ['#f0b060', '#ffe0a0', '#9fc4d0', '#3a3034'][rnd() * 4 | 0]; g.globalAlpha = between(0.25, 0.9); g.fillRect((rnd() * 128 | 0) * 8, (rnd() * 25 | 0) * 10, 4, 6); } g.globalAlpha = 1; }) });
  cityMat.emissive.set(0xffffff); cityMat.emissiveIntensity = 0.5; cityMat.emissiveMap = cityMat.map;
  [[13, 7, -20], [17.5, 10, -23], [23, 6, -19], [-17, 9, -17], [-23, 7, -20], [29, 8, -14], [-28, 9, -12]].forEach(([x, h, z]) => box(cityMat, 5, h, 4, x, h / 2 - 0.5, z));
  // out-of-focus traffic and shop lights
  const boka = [], bokaCol = [], cc = new THREE.Color();
  for (let i = 0; i < 70; i++) { const s = i % 5 === 0 ? -1 : 1; boka.push(s * between(8.8, 22), between(-0.1, i % 3 ? 1.3 : 4.5), between(-18, -10)); cc.set([0xffb45a, 0xff3b22, 0xfff0c8, 0xff8a30, 0x7fd0c0][i % 5]); bokaCol.push(cc.r, cc.g, cc.b); }
  const bokaGeo = new THREE.BufferGeometry(); bokaGeo.setAttribute('position', new THREE.Float32BufferAttribute(boka, 3)); bokaGeo.setAttribute('color', new THREE.Float32BufferAttribute(bokaCol, 3));
  const bokaMat = new THREE.PointsMaterial({ map: glowTex, size: 0.55, vertexColors: true, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }); root.add(new THREE.Points(bokaGeo, bokaMat));

  /* ---------- Street props (all outside the ring) ---------- */
  const noPark = lit(paint(256, 420, (g, w, h) => { g.fillStyle = '#e9e2cf'; g.fillRect(0, 0, w, h); g.strokeStyle = '#2a2622'; g.lineWidth = 6; g.strokeRect(4, 4, w - 8, h - 8); g.font = '900 120px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#17130f'; g.fillText('P', w / 2, 122); g.strokeStyle = '#c22421'; g.lineWidth = 17; g.beginPath(); g.arc(w / 2, 118, 78, 0, 7); g.moveTo(w / 2 - 55, 63); g.lineTo(w / 2 + 55, 173); g.stroke(); label(g, 'NO PARKING', w / 2, 240, 38, '#17130f', 225); label(g, '100 MTS', w / 2, 284, 32, '#17130f', 200); g.fillStyle = '#a92320'; g.fillRect(14, 312, w - 28, 56); label(g, 'FINE ₹1000', w / 2, 341, 40, '#fff', 210); }), 0.3);
  cyl(steel, 0.045, 0.045, 3.2, 7.3, 1.18, -5.3); box(steel, 0.95, 1.5, 0.05, 7.3, 2.15, -5.25, 0, -0.18); plane(noPark, 0.9, 1.45, 7.3, 2.15, -5.215, 0, -0.18);
  cyl(concrete, 0.13, 0.17, 12, 8.3, 5.5, -5.9); // utility pole
  const wire = (a, b, sag, r) => { const c = a.clone().add(b).multiplyScalar(0.5); c.y -= sag; put(cable, new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, c, b), 18, r || 0.018, 5), 0, 0, 0); };
  wire(V(-13, 6.1, -5.6), V(8.3, 5.2, -5.9), 1.2, 0.025); wire(V(-13, 5.7, -5.6), V(8.3, 5.0, -5.9), 0.9); wire(V(8.3, 5.4, -5.9), V(17, 6.4, -8), 0.7, 0.025); wire(V(-7, 5.4, -6.3), V(8.3, 4.95, -5.9), 0.35);
  wire(V(-3.2, LINTEL, FRONT + 0.3), V(-2.4, LINTEL, FRONT + 0.3), 0.9, 0.01); put(cable, new THREE.TorusGeometry(0.1, 0.02, 6, 16), -2.95, 1.98, FRONT + 0.3);
  // water cans and stool on the steps
  const can = new THREE.MeshStandardMaterial({ color: 0x9cc7dc, transparent: true, opacity: 0.5, roughness: 0.12, metalness: 0.1 });
  const jar = (x, y, z) => { cyl(can, 0.15, 0.15, 0.36, x, y + 0.18, z); cyl(can, 0.05, 0.14, 0.09, x, y + 0.4, z); cyl(white, 0.05, 0.05, 0.05, x, y + 0.46, z, 0, 0, 0, 10); };
  for (let i = 0; i < 5; i++) jar(2.95 + i * 0.36, GROUND + 0.21, FRONT + 0.5); for (let i = 0; i < 4; i++) jar(3.1 + i * 0.36, 0, FRONT + 0.16);
  box(wood, 0.44, 0.04, 0.36, 2.35, 0.32, FRONT + 0.42); [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([a, b]) => box(wood, 0.05, 0.52, 0.05, 2.35 + a * 0.17, 0.05, FRONT + 0.42 + b * 0.13)); jar(2.35, 0.34, FRONT + 0.42);
  // parked scooters
  const scooter = (px, pz, yaw, body) => {
    const o = new THREE.Matrix4().makeRotationY(yaw).setPosition(px, GROUND, pz), at = (mat, g, x, y, z, rx, ry, rz) => { const k = g.index ? g.toNonIndexed() : g; k.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0)).setPosition(x, y, z)); k.applyMatrix4(o); put(mat, k); };
    [-0.62, 0.62].forEach((x) => { at(black, new THREE.TorusGeometry(0.2, 0.06, 8, 20), x, 0.25, 0); at(steel, new THREE.CylinderGeometry(0.12, 0.12, 0.07, 14), x, 0.25, 0, Math.PI / 2); });
    at(body, new THREE.SphereGeometry(0.36, 18, 12).scale(1.25, 0.62, 0.5), -0.42, 0.56, 0); at(black, new THREE.BoxGeometry(0.62, 0.05, 0.24), 0.1, 0.33, 0);
    at(body, new THREE.CapsuleGeometry(0.15, 0.42, 6, 12).scale(0.55, 1, 1.15), 0.48, 0.62, 0, 0, 0, 0.32); at(body, new THREE.SphereGeometry(0.22, 14, 8).scale(1.15, 0.5, 0.42), 0.64, 0.45, 0);
    at(black, new THREE.CapsuleGeometry(0.12, 0.52, 6, 12).scale(1, 0.95, 0.62), -0.4, 0.8, 0, 0, 0, Math.PI / 2);
    at(body, new THREE.SphereGeometry(0.15, 14, 10).scale(0.8, 0.8, 1), 0.4, 1.0, 0); at(lamp, new THREE.SphereGeometry(0.06, 10, 8).scale(0.6, 1, 1.4), 0.5, 1.0, 0);
    at(black, new THREE.CylinderGeometry(0.018, 0.018, 0.62, 8), 0.36, 1.06, 0, Math.PI / 2);
    [-1, 1].forEach((s) => { at(steel, new THREE.CylinderGeometry(0.008, 0.008, 0.22, 6), 0.36, 1.17, s * 0.23); at(black, new THREE.SphereGeometry(0.065, 10, 8).scale(0.35, 0.8, 1), 0.36, 1.3, s * 0.25); });
    at(red, new THREE.SphereGeometry(0.06, 8, 6).scale(0.6, 0.7, 1.6), -0.86, 0.62, 0);
  };
  const navy = std({ color: 0x1c2740, roughness: 0.25, metalness: 0.35 }), char = std({ color: 0x23232a, roughness: 0.25, metalness: 0.4 }); navy.userData.cast = char.userData.cast = true;
  scooter(-6.6, -4.3, -0.75, navy); scooter(-7.7, -3.8, -0.65, char); scooter(8.4, -4.0, -2.3, char);

  /* ---------- Bulbs and halos ---------- */
  const halo = (x, y, z, c, s, o) => { const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: c, transparent: true, opacity: o, depthWrite: false, blending: THREE.AdditiveBlending })); m.position.set(x, y, z); m.scale.set(s, s, 1); root.add(m); return m; };
  const bulbs = [[-3.0, LINTEL - 0.18], [6.75, LINTEL + 0.05]].map(([x, y]) => { put(bulbMat, new THREE.SphereGeometry(0.075, 12, 10), x, y, FRONT + 0.5); return halo(x, y, FRONT + 0.55, 0xffb560, 1.7, 0.6); });
  const grillHalo = halo(grill.x, 1.2, FRONT + 0.4, 0xff6a1c, 3.0, 0.24); halo(0.2, 2.1, -7.4, 0xfff0d0, 3.8, 0.13); halo(4.7, 2.1, -7.2, 0xfff0d0, 3.8, 0.13);
  // smoke drifting off the grill
  const smoke = []; if (true) for (let i = 0; i < 5; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xb9a48c, transparent: true, opacity: 0, depthWrite: false })); s.userData.t = i / 5; root.add(s); smoke.push(s); }

  let fireMat = fireBack;
  /* ---------- Merge static geometry ---------- */
  /* Only polished surfaces need PBR; everything matte is shaded with the cheaper Lambert model. */
  const shiny = new Set([steel, darkSteel, glass, can, navy, char, paneDark, floorMat, red]);
  /* Plain matte colours are baked into vertex colours, so they all share two draw calls. */
  const plain = [true, false].map((cast) => { const m = std({ vertexColors: true }); m.userData.cast = cast; return m; });
  [...buckets].forEach(([src, list]) => {
    if (!src.isMeshStandardMaterial || shiny.has(src) || src.map || src.transparent || src === fireBack) return;
    const c = src.color.clone().add(src.emissive.clone().multiplyScalar(src.emissiveIntensity)), into = plain[src.userData.cast ? 0 : 1];
    list.forEach((g) => { const a = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); });
    buckets.set(into, (buckets.get(into) || []).concat(list)); buckets.delete(src);
  });
  buckets.forEach((list, src) => {
    let mat = src;
    if (src.isMeshStandardMaterial && !shiny.has(src)) {
      mat = new THREE.MeshLambertMaterial({ color: src.color, map: src.map, emissive: src.emissive, emissiveMap: src.emissiveMap, emissiveIntensity: src.emissiveIntensity, side: src.side, vertexColors: src.vertexColors });
      mat.userData = src.userData;
      if (src === fireBack) fireMat = mat;
    }
    const m = new THREE.Mesh(mergeGeometries(list), mat); list.forEach((g) => g.dispose());
    m.castShadow = !!mat.userData.cast; m.receiveShadow = !(mat.isMeshBasicMaterial || mat.transparent); m.matrixAutoUpdate = false; if (mat === crowd) m.renderOrder = 1; root.add(m);
  });
  buckets.clear();

  /* Night grade. The key lights are tuned for the fighters, so the street's own surfaces are
     darkened instead: that keeps the players the brightest thing on screen. */
  const inside = new Set([tileWall, floorMat, fridge, door, menuMat, roast]);
  const insideMaps = new Set([tileWall.map, fridge.map, door.map, menuMat.map]);
  const graded = new Set();
  root.traverse((o) => [].concat(o.material || []).forEach((m) => {
    if (!(m.isMeshStandardMaterial || m.isMeshLambertMaterial) || graded.has(m) || m === glass || m === can) return;
    graded.add(m); m.color.multiplyScalar(inside.has(m) || insideMaps.has(m.map) ? 0.5 : m === asphalt ? 0.62 : 0.36);
  }));

  /* One capture of the street gives steel, glass, scooters and road believable reflections. */
  const pm = new THREE.PMREMGenerator(renderer), env = pm.fromScene(scene, 0.03, 0.1, 80).texture; pm.dispose();
  [[steel, 1], [darkSteel, 0.7], [glass, 1], [can, 1], [navy, 1], [char, 1], [paneDark, 0.8], [floorMat, 0.35], [asphalt, 0.45]].forEach(([m, k]) => { m.envMap = env; m.envMapIntensity = k; m.needsUpdate = true; });

  return {
    /* Keep the whole restaurant name on screen on narrow displays. */
    resize(aspect, fov) {
      const dist = (aspect < 0.75 ? 12.4 : aspect < 1.1 ? 6.8 : 4.9) - signZ, half = Math.tan(fov * Math.PI / 360) * dist * aspect, k = Math.min(1, half * 0.95 / 6.65);
      letters.scale.set(k, Math.max(k, 0.8), 1);
    },
    update(t, calm) {
      const fl = calm ? 1 : 0.9 + Math.sin(t * 11) * 0.05 + Math.sin(t * 17.3) * 0.05;
      fireMat.emissiveIntensity = 0.55 * fl; grillHalo.material.opacity = 0.24 * fl;
      flames.forEach((f, i) => { f.scale.y = calm ? 1 : 1 + Math.sin(t * 9 + i * 2) * 0.16; });
      if (!calm) spits.forEach((m, i) => { m.rotation.x = t * 0.5 * (i % 2 ? -1 : 1); });
      bulbs.forEach((b, i) => { b.material.opacity = 0.6 + (calm ? 0 : Math.sin(t * 2.1 + i) * 0.04); });
      smoke.forEach((s) => { const p = calm ? 0 : (t * 0.12 + s.userData.t) % 1; s.position.set(grill.x + Math.sin(p * 5 + s.userData.t * 9) * 0.22, 2.3 + p * 2.2, FRONT + 0.75); s.scale.setScalar(0.6 + p * 1.6); s.material.opacity = Math.sin(p * Math.PI) * 0.1; });
    },
  };
}
