/* Neutral studio sheet: front, three-quarter, side, back, face. ?id=yogi|susu  &face=<state>  &only=face */
import * as THREE from 'three';
import { makeFighterModel } from './characters.js';
import { OUTFITS } from './outfits.js';
import { createAnimator } from './animation.js';

const q = new URLSearchParams(location.search), id = q.get('id') || 'susu', state = q.get('face') || 'idle', only = q.get('only');
const W = 1600, H = 900, r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
r.setSize(W, H); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.15; r.shadowMap.enabled = true;
document.body.appendChild(r.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0xc9ccd1);
scene.add(new THREE.HemisphereLight(0xffffff, 0x8d8680, 1.7));
const key = new THREE.DirectionalLight(0xfff3e4, 2.3), rim = new THREE.DirectionalLight(0xdfeaff, 1.2); scene.add(key, rim);
key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.01; Object.assign(key.shadow.camera, { left: -2, right: 2, top: 3, bottom: -1 });
key.position.set(2, 4, 5); rim.position.set(-3, 3, -4);
const m = makeFighterModel(THREE, Object.assign({ id }, OUTFITS[id])); scene.add(m.root);
const anim = createAnimator(m), still = { x: 0, y: 0, vy: 0, facing: 1, phase: 0, state: 'win', stateT: 0 };
m.face.setState(state); for (let i = 0; i < 30; i++) { m.face.update(0.02); anim.update(still, 0.05, { time: 0, phase: 'matchEnd' }); }
const shot = (x, y, w, h, yaw, cy, dist, fov) => {
  const c = new THREE.PerspectiveCamera(fov, w / h, 0.05, 50); c.position.set(0, cy + 0.02, dist); c.lookAt(0, cy, 0);
  m.root.rotation.y = yaw; r.setViewport(x, y, w, h); r.setScissor(x, y, w, h); r.setScissorTest(true); r.render(scene, c);
};
const f = m.height - 0.2;
if (only) [[0, 0], [1, -0.75], [2, -1.57], [3, Math.PI]].slice(0, 4).forEach(([i, a]) => shot(i * W / 4, 0, W / 4, H, a, f, 3.4, only === 'face' ? 17 : 30));
else { [0, -0.75, -1.57, Math.PI].forEach((a, i) => shot(i * 270, 0, 270, H, a, 1.15, 9, 17)); shot(1080, 0, 520, H, -0.25, f, 3.4, 13); }
document.title = 'ready';
