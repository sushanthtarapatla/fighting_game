/*
 * Victory emotes: a registry of animations plus one independent controller per fighter.
 *
 * To add one, call registerEmote(id, { name, key, icon, duration, animation, effects }) and list the id in a
 * fighter's `emotes`. `animation(P, t, dim, noise)` writes pose targets over the relaxed victory stance; the
 * springs in animation.js blend into it from whatever the fighter was doing. Times are in seconds.
 */
import * as THREE from 'three';
import { C, keys, hand, elbow, palm, fist, foot } from './animation.js';

export const EMOTES = {};
export function registerEmote(id, def) {
  EMOTES[id] = Object.assign({ id, name: id, key: '', icon: '', duration: 3, loop: false, tuning: null, face: [], effects: [] }, def);
  return EMOTES[id];
}

/* ================= The three emotes ================= */
const mix = (P, i, to, k) => { P[i] += (to - P[i]) * k; };
const armTo = (P, side, k, h, e, p) => { // blend one arm from the stance towards a pose
  const o = side === 'L' ? C.handL : C.handR, s = side === 'L' ? -1 : 1;
  for (let i = 0; i < 3; i++) { const m = i ? 1 : s; mix(P, o + i, h[i] * m, k); mix(P, o + 3 + i, e[i] * m, k); mix(P, o + 6 + i, p[i] * m, k); }
};

registerEmote('flying_kiss', {
  name: 'Flying Kiss', key: '1', icon: '💋', duration: 3, tuning: { body: [10, 0.75], head: [11, 0.72], arm: [15, 0.85], foot: [16, 0.9] },
  face: [[0, 'smile'], [0.6, 'kiss'], [1.35, 'smile']],
  animation(P, t, dim) {
    const lips = keys(t, [0.25, 0, 0.62, 1, 1.12, 1, 1.4, 0]), wind = keys(t, [1.0, 0, 1.14, 1, 1.26, 0]), blow = keys(t, [1.12, 0, 1.42, 1, 2.15, 1, 2.75, 0]), sweep = keys(t, [1.35, 0, 1.95, 1]);
    const l = dim.lips;
    armTo(P, 'L', lips, [0.085, l[0] - 0.088, l[1] + 0.085 - 0.03 * wind], [0.8, -0.8, -0.1], [-0.25, 0.1, -1]);
    armTo(P, 'L', blow, [0.06 + 0.34 * sweep, 0.1 + 0.03 * sweep, 0.5 - 0.1 * sweep], [0.7, -1, -0.1], [-0.1, 1, 0.25]);
    fist(P, 'L', 0.5 * lips - 0.35 * blow, 0.55 * (1 - Math.max(lips, blow)) + 0.03);
    P[C.tilt] += 0.17 * lips - 0.1 * blow; P[C.nod] += 0.05 * lips - 0.06 * blow; P[C.lean] += 0.09 * blow - 0.05 * wind; P[C.twist] += -0.12 * lips + 0.22 * blow - 0.12 * sweep * blow;
    P[C.hipX] += 0.035 * lips - 0.03 * blow; P[C.sway] -= 0.05 * lips; P[C.turn] -= 0.15 * blow - 0.1 * lips;
    hand(P, 'R', dim.shoulderX + 0.08, -0.35, 0.05); elbow(P, 'R', 1, 0, -0.6); palm(P, 'R', -1, 0, 0); // other hand on the hip
  },
  effects: [{ kind: 'heart', from: 1.24, to: 2.1, every: 0.075, at: 'handL' }],
});

registerEmote('laughing', {
  name: 'Laughing', key: '2', icon: '😂', duration: 3.6, tuning: { body: [15, 0.7], head: [14, 0.6], arm: [15, 0.78], foot: [16, 0.9] },
  face: [[0, 'smile'], [0.2, 'laugh'], [3.0, 'smile']],
  animation(P, t, dim, noise) {
    const on = keys(t, [0.05, 0, 0.4, 1, 3.0, 1, 3.5, 0]), back = keys(t, [0.05, 0, 0.5, 1, 1.65, 1, 2.0, 0]), fold = keys(t, [1.65, 0, 2.05, 1, 2.75, 1, 3.25, 0]);
    // uneven bursts of "ha", never the same rhythm twice
    const breath = 0.55 + 0.45 * Math.sin(t * 2.7 + noise), ha = on * breath * Math.sin(t * 23 + 1.6 * Math.sin(t * 3.1 + noise)), slap = Math.max(0, Math.sin((t - 1.95) * 13)) * fold;
    P[C.lean] += -0.24 * back + 0.44 * fold + 0.02 * ha; P[C.hipY] -= 0.015 * back + 0.09 * fold; P[C.hipZ] += 0.05 * back - 0.09 * fold; P[C.hunch] += -0.012 * on + 0.017 * ha;
    P[C.nod] += -0.2 * back + 0.06 * fold + 0.07 * ha; P[C.tilt] += 0.08 * Math.sin(t * 3.4 + noise) * on; P[C.twist] += 0.05 * Math.sin(t * 2.2) * on; P[C.sway] += 0.03 * Math.sin(t * 2.6 + noise) * on;
    armTo(P, 'R', on, [0.0, -0.24 + 0.012 * ha, dim.belly + 0.055], [1, -0.35, 0.1], [-0.1, 0, -1]); fist(P, 'R', 0.15, 0.25);
    armTo(P, 'L', back, [0.2, 0.06 + 0.02 * ha, 0.47], [0.8, -1, 0], [-0.6, -0.8, 0]); // point at the camera
    armTo(P, 'L', fold, [dim.hipX + 0.05, -0.55 + 0.13 * slap, 0.3 + 0.05 * slap], [1, 0.1, -0.5], [0, -1, -0.3]); // slap the knee
    fist(P, 'L', -0.15 * back, 0.55 - 0.35 * fold + 0.45 * back, back);
  },
  effects: [{ kind: 'ha', from: 0.4, to: 2.9, every: 0.24, at: 'head' }],
});

registerEmote('flex', {
  name: 'Champion Flex', key: '3', icon: '💪', duration: 3.2, tuning: { body: [17, 0.62], head: [12, 0.7], arm: [17, 0.72], foot: [24, 0.85] },
  face: [[0, 'smile'], [0.3, 'flex'], [2.05, 'cheer'], [2.7, 'smile']],
  animation(P, t, dim) {
    const crouch = keys(t, [0, 0, 0.24, 1, 0.38, 0]), hop = keys(t, [0.3, 0, 0.46, 1, 0.66, 0]), up = keys(t, [0.3, 0, 0.62, 1, 1.95, 1, 2.1, 0]);
    const squeeze = keys(t, [0.8, 0, 0.95, 1, 1.15, 0.2, 1.4, 1, 1.85, 0.8, 2.05, 0]), load = keys(t, [1.9, 0, 2.06, 1, 2.16, 0]), pump = keys(t, [2.06, 0, 2.22, 1, 2.62, 1, 3.0, 0]);
    P[C.hipY] += -0.17 * crouch + 0.03 * hop - 0.05 * load + 0.012 * squeeze; P[C.lean] += 0.24 * crouch - 0.1 * up - 0.035 * squeeze - 0.05 * pump; P[C.nod] += 0.1 * crouch - 0.05 * up - 0.1 * pump; P[C.hunch] += 0.022 * squeeze + 0.02 * pump;
    ['L', 'R'].forEach((n) => {
      armTo(P, n, crouch, [dim.shoulderX + 0.04, -0.3, 0.22], [1, 0, -0.6], [-1, 0, 0]);
      armTo(P, n, up, [dim.shoulderX + 0.235 - 0.05 * squeeze, 0.275 + 0.01 * squeeze, 0.03], [1, -0.62 + 0.12 * squeeze, 0.05], [-1, 0, -0.35]);
      fist(P, n, 0.45 * squeeze, 1);
      foot(P, n, dim.hipX + 0.09, 0.075 * hop + 0.03 * pump, n === 'L' ? 0.03 : -0.02, 0.55 * hop + 0.25 * pump);
    });
    armTo(P, 'L', load, [dim.shoulderX + 0.1, 0.02, 0.2], [0.7, -1, -0.3], [-1, 0, 0]);
    armTo(P, 'L', pump, [dim.shoulderX + 0.04, 0.5, 0.08], [1, 0, 0.2], [-1, 0, 0]); // fist to the sky
    armTo(P, 'R', pump, [dim.shoulderX + 0.09, -0.3, 0.02], [1, 0, -0.6], [-1, 0, 0]);
    P[C.twist] += 0.12 * pump; P[C.tilt] += 0.05 * squeeze - 0.05 * pump;
  },
  effects: [{ kind: 'spark', from: 0.42, to: 1.9, every: 0.06, at: 'around' }, { kind: 'burst', from: 0.62, to: 0.63, every: 1, at: 'hands' }, { kind: 'burst', from: 2.2, to: 2.21, every: 1, at: 'handL' }],
});

/* ================= Per-fighter controller ================= */
export class EmoteController {
  /* config: { emotes: [ids], defaultEmote: id }; allowed(): whether emotes may play right now */
  constructor(fighter, fx, config, allowed) {
    this.fighter = fighter; this.fx = fx; this.allowed = allowed; this.emotes = config.emotes; this.defaultEmote = config.defaultEmote;
    this.current = null; this.t = 0; this.rest = 0; this.auto = false; this.noise = 0; this.next = [];
  }
  play(id) {
    const def = EMOTES[id];
    if (!def || this.emotes.indexOf(id) < 0 || !this.allowed(this.fighter)) return false;
    this.current = def; this.t = 0; this.rest = 0; this.noise = Math.random() * 6;
    this.next.length = 0; def.effects.forEach((e) => this.next.push(e.from));
    return true;
  }
  /* auto: keep choosing emotes by itself (used when the CPU wins) */
  start(auto) { this.auto = auto; this.play(this.defaultEmote); }
  stop() { this.current = null; this.t = this.rest = 0; this.auto = false; }
  update(dt) {
    const d = this.current;
    if (!d) {
      if (this.auto && (this.rest += dt) > 1.1) { this.last = (this.last || 0) + 1; this.play(this.emotes[(this.emotes.indexOf(this.defaultEmote) + this.last) % this.emotes.length]); }
      return;
    }
    this.t += dt;
    d.effects.forEach((e, i) => { while (this.next[i] <= Math.min(this.t, e.to)) { this.fx.emit(e.kind, this.fighter, e.at); this.next[i] += e.every; } });
    if (this.t >= d.duration) { if (d.loop) this.play(d.id); else { this.current = null; this.rest = 0; } }
  }
  /* called by the animator; returns the emote's spring tuning */
  pose(P, dim) { const d = this.current; if (!d) return null; d.animation(P, this.t, dim, this.noise); return d.tuning; }
  get face() {
    if (!this.current) return 'smile';
    let s = 'smile'; const f = this.current.face; for (let i = 0; i < f.length; i++) if (this.t >= f[i][0]) s = f[i][1]; return s;
  }
}

/* ================= Pooled particles ================= */
function drawn(size, paint) {
  const c = document.createElement('canvas'); c.width = c.height = size; paint(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const heartTex = () => drawn(128, (g) => {
  g.shadowColor = 'rgba(255,60,110,.95)'; g.shadowBlur = 20; const q = g.createLinearGradient(0, 26, 0, 104); q.addColorStop(0, '#ff8fb0'); q.addColorStop(1, '#f0144f'); g.fillStyle = q;
  g.beginPath(); g.moveTo(64, 102); g.bezierCurveTo(10, 66, 22, 24, 46, 26); g.bezierCurveTo(56, 27, 62, 34, 64, 42); g.bezierCurveTo(66, 34, 72, 27, 82, 26); g.bezierCurveTo(106, 24, 118, 66, 64, 102); g.fill();
  g.shadowBlur = 0; g.fillStyle = 'rgba(255,255,255,.6)'; g.beginPath(); g.ellipse(44, 44, 8, 5, -0.7, 0, 7); g.fill();
});
const haTex = (text, color) => drawn(160, (g, s) => {
  g.translate(s / 2, s / 2); g.rotate(-0.1); g.font = 'italic 900 58px "Arial Black",Arial,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.lineWidth = 16; g.strokeStyle = '#2a0f08'; g.strokeText(text, 0, 0, 140); g.fillStyle = color; g.fillText(text, 0, 0, 140);
});
const sparkTex = () => drawn(64, (g) => {
  const q = g.createRadialGradient(32, 32, 0, 32, 32, 16); q.addColorStop(0, 'rgba(255,255,255,1)'); q.addColorStop(1, 'rgba(255,220,120,0)'); g.fillStyle = q; g.fillRect(0, 0, 64, 64);
  g.fillStyle = 'rgba(255,250,225,.95)'; g.beginPath(); for (let i = 0; i < 8; i++) { const r = i % 2 ? 4 : 30, a = i * Math.PI / 4; g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r); } g.fill();
});

export class EmoteParticles {
  constructor(scene, glowTex, max = 64) {
    this.tex = { heart: [heartTex()], ha: [haTex('HA!', '#ffd23e'), haTex('HA!', '#ffffff'), haTex('HE!', '#ff9d5c')], spark: [sparkTex()], burst: [glowTex] };
    this.pool = []; this.cursor = 0; this.count = 0; this.pos = new THREE.Vector3();
    for (let i = 0; i < max; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, opacity: 0 }));
      s.visible = false; scene.add(s); this.pool.push({ s, life: 0, max: 1, vx: 0, vy: 0, vz: 0, drag: 0, size: 1, wob: 0, spin: 0 });
    }
  }
  emit(kind, f, at) {
    const J = f.joints, p = this.pos, R = Math.random;
    const many = kind === 'burst' ? 9 : 1, both = at === 'hands';
    for (let i = 0; i < many * (both ? 2 : 1); i++) {
      if (at === 'around') { const a = R() * Math.PI * 2; p.set(f.x + Math.cos(a) * (0.55 + R() * 0.35), f.y + 0.5 + R() * 1.7, Math.sin(a) * 0.45 + 0.15); }
      else (at === 'head' ? J.head : at === 'handR' || (both && i % 2) ? J.wristR : J.wristL).getWorldPosition(p);
      this.spawn(kind, p, f);
    }
  }
  spawn(kind, p, f) {
    const q = this.pool[this.cursor], R = Math.random, tex = this.tex[kind], m = q.s.material; this.cursor = (this.cursor + 1) % this.pool.length;
    const map = tex[Math.floor(R() * tex.length)]; m.map = map; m.blending = kind === 'spark' || kind === 'burst' ? THREE.AdditiveBlending : THREE.NormalBlending; m.color.setHex(kind === 'burst' ? 0xffc24a : 0xffffff);
    m.rotation = kind === 'spark' ? R() * 1.5 : (R() - 0.5) * 0.5; q.spin = kind === 'spark' ? (R() - 0.5) * 3 : (R() - 0.5) * 0.5; q.wob = R() * 6; q.kind = kind;
    q.s.position.copy(p);
    if (kind === 'heart') { q.s.position.z += 0.06; q.s.position.y += 0.1; q.max = 1.2 + R() * 0.7; q.vx = -0.3 + (R() - 0.5) * 0.7; q.vy = 0.25 + R() * 0.4; q.vz = 0.7 + R() * 0.5; q.drag = 0.9; q.size = 0.09 + R() * 0.11; }
    else if (kind === 'ha') { const side = R() < 0.5 ? -1 : 1; q.s.position.x += side * (0.26 + R() * 0.22); q.s.position.y += 0.1 + R() * 0.22; q.s.position.z += 0.12; q.max = 1 + R() * 0.45; q.vx = side * (0.12 + R() * 0.22); q.vy = 0.42 + R() * 0.3; q.vz = 0.1; q.drag = 0.6; q.size = 0.24 + R() * 0.16; }
    else if (kind === 'spark') { q.max = 0.45 + R() * 0.5; q.vx = 0; q.vy = 0.25 + R() * 0.3; q.vz = 0; q.drag = 0; q.size = 0.07 + R() * 0.12; }
    else { const a = R() * 6.28, v = 0.9 + R() * 1.5; q.max = 0.4 + R() * 0.35; q.vx = Math.cos(a) * v; q.vy = Math.sin(a) * v + 0.4; q.vz = R() * 0.6; q.drag = 3.2; q.size = 0.1 + R() * 0.1; }
    q.life = q.max; q.s.visible = true; m.opacity = 0; q.s.scale.setScalar(0.001);
  }
  update(dt) {
    this.count = 0;
    for (let i = 0; i < this.pool.length; i++) {
      const q = this.pool[i]; if (q.life <= 0) continue;
      q.life -= dt; if (q.life <= 0) { q.life = 0; q.s.visible = false; continue; }
      this.count++;
      const u = 1 - q.life / q.max, k = Math.exp(-q.drag * dt), o = q.s.position; q.vx *= k; q.vy *= k; q.vz *= k;
      const w = q.kind === 'heart' || q.kind === 'ha' ? 0.16 * Math.sin(u * 7 + q.wob) : 0;
      o.x += (q.vx + w) * dt; o.y += q.vy * dt; o.z += q.vz * dt; q.s.material.rotation += q.spin * dt;
      q.s.material.opacity = Math.min(1, u * 9) * (u < 0.55 ? 1 : 1 - (u - 0.55) / 0.45);
      q.s.scale.setScalar(q.size * (Math.min(1, u * 6) + 0.35 * u));
    }
  }
  clear() { this.pool.forEach((q) => { q.life = 0; q.s.visible = false; }); this.count = 0; }
}
