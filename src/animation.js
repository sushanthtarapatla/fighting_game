/*
 * Character animation: layered procedural poses driven through damped springs.
 *
 * Each frame a pose function writes targets into a flat channel array (hips, torso, head, hands, feet).
 * Every channel is a damped spring solved in closed form, so motion keeps its momentum when the state
 * changes and looks the same at any frame rate. Hands and feet are positions, turned into joint
 * rotations by two-bone IK, so elbows and knees can never come apart.
 *
 * Nothing here feeds back into gameplay: it only reads the fighter's x, y, state and stateT.
 *
 * Sides follow the rig: 'L' is -x (the lead, camera-side hand when facing right), 'R' is +x.
 * Hand targets are in torso space: out from the centre line, up from the shoulders, forward from the spine.
 */
import * as THREE from 'three';

/* ================= Channels ================= */
export const C = {
  hipX: 0, hipY: 1, hipZ: 2, lean: 3, twist: 4, sway: 5, nod: 6, turn: 7, tilt: 8, hunch: 9,
  handL: 10, handR: 22, // each arm: hand xyz, elbow direction xyz, palm direction xyz, wrist bend, curl, point
  footL: 34, footR: 40, // each foot: x, lift, z, pitch, free (0 planted, 1 follows the pose), spare
};
const N = 46, SCALE = 1.2, STANCE_YAW = Math.PI / 2 - 0.38;
const SIDES = [['L', -1, C.handL, C.footL], ['R', 1, C.handR, C.footR]];

/* Spring settings per state: [frequency (rad/s), damping ratio] for torso, head, arms, feet */
export const TUNING = {
  idle: { body: [11, 0.8], head: [10, 0.7], arm: [14, 0.72], foot: [24, 0.9] },
  walk: { body: [15, 0.85], head: [12, 0.8], arm: [15, 0.75], foot: [26, 0.9] },
  jump: { body: [24, 0.75], head: [15, 0.75], arm: [17, 0.7], foot: [30, 0.85] },
  punch: { body: [46, 0.8], head: [30, 0.8], arm: [78, 0.88], foot: [30, 0.9] },
  kick: { body: [34, 0.78], head: [22, 0.75], arm: [22, 0.7], foot: [72, 0.9] },
  special: { body: [32, 0.78], head: [24, 0.75], arm: [48, 0.82], foot: [30, 0.9] },
  block: { body: [18, 0.7], head: [18, 0.65], arm: [30, 0.72], foot: [30, 0.9] },
  hit: { body: [34, 0.6], head: [30, 0.5], arm: [22, 0.6], foot: [30, 0.9] },
  ko: { body: [14, 0.8], head: [12, 0.6], arm: [11, 0.65], foot: [14, 0.8] },
  victory: { body: [10, 0.75], head: [9, 0.75], arm: [11, 0.82], foot: [16, 0.9] },
};

/* ================= Helpers ================= */
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
export const ease = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
/* Eased keyframes: k = [time, value, time, value, ...] */
export function keys(t, k) {
  if (t <= k[0]) return k[1];
  for (let i = 2; i < k.length; i += 2) if (t < k[i]) return lerp(k[i - 1], k[i + 1], ease((t - k[i - 2]) / (k[i] - k[i - 2])));
  return k[k.length - 1];
}
/* Exact solution of a damped spring over dt: stable and frame-rate independent */
function springs(x, v, to, from, end, cfg, dt) {
  const w = cfg[0], z = Math.min(cfg[1], 0.999), wd = w * Math.sqrt(1 - z * z), e = Math.exp(-z * w * dt), c = Math.cos(wd * dt), s = Math.sin(wd * dt);
  for (let i = from; i < end; i++) {
    const d = x[i] - to[i], b = (v[i] + z * w * d) / wd;
    x[i] = to[i] + e * (d * c + b * s);
    v[i] = e * ((b * wd - z * w * d) * c - (d * wd + z * w * b) * s);
  }
}

/* Pose writers used by the combat poses below and by emotes.js */
export function hand(P, side, out, up, fwd) { const s = side === 'L' ? -1 : 1, i = side === 'L' ? C.handL : C.handR; P[i] = s * out; P[i + 1] = up; P[i + 2] = fwd; }
export function elbow(P, side, out, up, fwd) { const s = side === 'L' ? -1 : 1, i = (side === 'L' ? C.handL : C.handR) + 3; P[i] = s * out; P[i + 1] = up; P[i + 2] = fwd; }
export function palm(P, side, out, up, fwd) { const s = side === 'L' ? -1 : 1, i = (side === 'L' ? C.handL : C.handR) + 6; P[i] = s * out; P[i + 1] = up; P[i + 2] = fwd; }
export function fist(P, side, bend, curl, point) { const i = (side === 'L' ? C.handL : C.handR) + 9; P[i] = bend; P[i + 1] = curl; P[i + 2] = point || 0; }
export function foot(P, side, out, lift, fwd, pitch, free) { const s = side === 'L' ? -1 : 1, i = side === 'L' ? C.footL : C.footR; P[i] = s * out; P[i + 1] = lift; P[i + 2] = fwd; P[i + 3] = pitch || 0; P[i + 4] = free || 0; }
/* Aim a hand straight ahead of the feet even though the torso is twisted */
function aim(P, side, x, up, fwd) {
  const a = P[C.twist], c = Math.cos(a), s = Math.sin(a), i = side === 'L' ? C.handL : C.handR;
  P[i] = x * c - fwd * s; P[i + 1] = up; P[i + 2] = x * s + fwd * c;
}

/* ================= Base layers ================= */
function guard(P, t, dim) {
  hand(P, 'L', 0.115, 0.085 + 0.016 * Math.sin(t * 4.1 + 0.6), 0.315 + 0.018 * Math.sin(t * 2.9));
  hand(P, 'R', 0.085, 0.105 + 0.016 * Math.sin(t * 4.1 + 2.9), 0.225 + 0.016 * Math.sin(t * 3.3 + 1));
  elbow(P, 'L', 0.45, -1, 0); elbow(P, 'R', 0.5, -1, -0.05);
  palm(P, 'L', -1, 0, -0.35); palm(P, 'R', -1, 0, -0.35);
  fist(P, 'L', 0.05, 1); fist(P, 'R', 0.05, 1);
}
function stance(P, t, dim) { // bladed boxing stance; weight drifts from leg to leg over a light bounce
  const w = Math.sin(t * 1.55), b = Math.sin(t * 4.1 + 0.5 * Math.sin(t * 0.7)), br = Math.sin(t * 2.1);
  P[C.hipX] = 0.034 * w; P[C.hipY] = -0.062 + 0.013 * b - 0.008 * Math.abs(w); P[C.hipZ] = 0.012 * Math.sin(t * 1.1);
  P[C.lean] = 0.12 + 0.014 * br; P[C.twist] = 0.17 + 0.05 * w; P[C.sway] = -0.03 * w;
  P[C.nod] = 0.02 + 0.02 * Math.sin(t * 4.1 - 0.7); P[C.turn] = -0.13 - 0.04 * w; P[C.tilt] = 0.03 * w;
  P[C.hunch] = 0.012 + 0.008 * br;
  foot(P, 'L', dim.hipX + 0.025, 0, 0.17, 0); foot(P, 'R', dim.hipX + 0.035, 0.022 + 0.01 * w, -0.17, 0.2 + 0.08 * w);
}

/* ================= State poses =================
 * a: animator, f: fighter. Attack curves peak at the unchanged hit times (punch 0.13 s, kick 0.22 s). */
const POSES = {
  idle() {},
  walk(P, a) {
    const v = a.forward, k = clamp(v / 3, -1, 1);
    P[C.hipY] -= 0.03 * Math.abs(k) - 0.018 * a.stepLift; P[C.lean] += 0.075 * k + clamp(a.accel * 0.05, -0.12, 0.12); P[C.twist] += 0.05 * a.stepSide;
    P[C.hipX] += 0.02 * a.stepSide; P[C.handL + 1] -= 0.012 * a.stepLift; P[C.handR + 1] -= 0.012 * a.stepLift;
  },
  punch(P, a, f) {
    const t = f.stateT, wind = keys(t, [0, 0, 0.04, 1, 0.085, 0]), e = keys(t, [0, 0, 0.035, 0, 0.1, 1, 0.165, 1, 0.33, 0]), out = keys(t, [0.2, 0, 0.3, 1, 0.38, 0]);
    P[C.twist] = 0.17 - 0.26 * wind + 0.42 * e - 0.06 * out; P[C.lean] = 0.12 - 0.05 * wind + 0.1 * e; P[C.hipY] -= 0.03 * wind + 0.02 * e;
    P[C.hipZ] = -0.03 * wind + 0.085 * e; P[C.turn] = -0.75 * P[C.twist]; P[C.nod] = 0.06 + 0.08 * e; P[C.hunch] = 0.012 + 0.02 * e;
    const z = lerp(0.3, 0.8, e) - 0.09 * wind;
    aim(P, 'L', lerp(-0.1, -0.02, e), lerp(0.085, 0.17, e) - 0.02 * wind, z);
    elbow(P, 'L', lerp(0.45, 0.75, e), -1, 0); palm(P, 'L', lerp(-1, -0.1, e), lerp(0, -1, e), -0.35 * (1 - e)); fist(P, 'L', 0, 1);
    hand(P, 'R', 0.075, 0.15, 0.18); // the other hand tucks to the chin
    P[C.footR + 1] += 0.025 * e; P[C.footR + 3] += 0.3 * e;
  },
  kick(P, a, f) {
    const t = f.stateT, ch = keys(t, [0, 0, 0.1, 1, 0.16, 0.4, 0.27, 0.4, 0.36, 1, 0.52, 0]), e = keys(t, [0.09, 0, 0.18, 1, 0.25, 1, 0.35, 0]), air = f.y > 0.02;
    foot(P, 'L', 0.03, keys(t, [0, 0, 0.03, 0.03, 0.105, 0.5, 0.185, 1.0, 0.25, 0.98, 0.35, 0.5, 0.49, 0.05, 0.56, 0]),
      keys(t, [0, 0.17, 0.03, 0.08, 0.105, 0.2, 0.185, 0.9, 0.25, 0.86, 0.35, 0.25, 0.49, 0.17]), keys(t, [0, 0, 0.1, 0.45, 0.185, -1.15, 0.25, -1.1, 0.35, 0.3, 0.5, 0]), t < 0.5 || air ? 1 : 0);
    P[C.lean] = 0.1 + 0.05 * ch - 0.4 * e; P[C.twist] = 0.12 + 0.4 * e; P[C.hipZ] = -0.03 * ch + 0.07 * e; P[C.hipX] = 0.05 * Math.max(ch, e);
    P[C.hipY] = -0.05 + 0.02 * e; P[C.sway] = -0.05 * e; P[C.turn] = -0.7 * P[C.twist]; P[C.nod] = 0.05 + 0.26 * e;
    hand(P, 'L', lerp(0.13, 0.4, e), lerp(0.05, -0.2, e), lerp(0.3, 0.02, e)); elbow(P, 'L', 0.6, -0.8, -0.4 * e); // arms counterswing
    hand(P, 'R', lerp(0.1, 0.16, e), lerp(0.09, 0.08, e), lerp(0.23, 0.33, e));
    if (!air) { P[C.footR + 1] = 0.02 + 0.025 * e; P[C.footR + 2] = -0.06; P[C.footR + 3] = 0.15 + 0.15 * e; }
  },
  special(P, a, f) {
    const t = f.stateT, wind = keys(t, [0, 0, 0.11, 1, 0.19, 0]), e = keys(t, [0.11, 0, 0.215, 1, 0.38, 1, 0.55, 0]);
    P[C.hipY] = -0.06 - 0.09 * wind - 0.03 * e; P[C.hipZ] = -0.06 * wind + 0.09 * e; P[C.lean] = 0.1 + 0.02 * wind + 0.12 * e;
    P[C.twist] = 0.17 - 0.42 * wind - 0.15 * e; P[C.turn] = -0.8 * P[C.twist]; P[C.nod] = 0.05 + 0.1 * e; P[C.hunch] = 0.02 + 0.02 * e;
    SIDES.forEach(([n, s]) => {
      if (e > 0) aim(P, n, s * 0.075, 0.12, lerp(0.28, 0.75, e)); else hand(P, n, lerp(0.1, 0.2, wind), lerp(0.09, -0.2, wind), lerp(0.28, 0.16, wind));
      elbow(P, n, 0.6, -0.9, -0.3 * wind); palm(P, n, -1 + e, 0, e); fist(P, n, -1.05 * e, 1 - Math.max(e, wind * 0.6));
    });
  },
  block(P, a, f, t) {
    const br = Math.sin(t * 2.3), w = Math.sin(t * 1.3);
    P[C.hipY] = -0.115 + 0.006 * br; P[C.hipX] = 0.018 * w; P[C.hipZ] = -0.02; P[C.lean] = 0.17 + 0.01 * br; P[C.twist] = 0.08 + 0.02 * w;
    P[C.nod] = 0.24; P[C.turn] = -0.06; P[C.tilt] = 0; P[C.hunch] = 0.045 + 0.006 * br;
    hand(P, 'L', 0.075, 0.2 + 0.006 * br, 0.275); hand(P, 'R', 0.07, 0.215 + 0.006 * br, 0.225);
    elbow(P, 'L', 0.12, -1, 0.15); elbow(P, 'R', 0.14, -1, 0.12); palm(P, 'L', -0.5, 0, -1); palm(P, 'R', -0.5, 0, -1);
    P[C.footL + 2] = 0.19; P[C.footR + 2] = -0.2;
  },
  hit(P, a, f) {
    const e = keys(f.stateT, [0, 0, 0.07, 1, 0.13, 0.9, 0.3, 0]);
    P[C.lean] = 0.1 - 0.36 * e; P[C.twist] = 0.15 - 0.3 * e; P[C.hipZ] = -0.06 * e; P[C.hipY] -= 0.04 * e; P[C.nod] = 0.02 - 0.34 * e; P[C.turn] = 0.22 * e; P[C.tilt] = 0.12 * e;
    hand(P, 'L', lerp(0.13, 0.36, e), lerp(0.06, -0.1, e), lerp(0.3, 0.3, e)); hand(P, 'R', lerp(0.1, 0.38, e), lerp(0.08, -0.16, e), lerp(0.22, 0.22, e));
    fist(P, 'L', 0, 1 - 0.55 * e); fist(P, 'R', 0, 1 - 0.55 * e);
  },
  ko(P, a, f, t, dim) {
    P[C.hipX] = 0; P[C.hipY] = -0.012; P[C.hipZ] = 0; P[C.lean] = -0.04; P[C.twist] = 0; P[C.sway] = 0; P[C.nod] = -0.18; P[C.turn] = 0.35; P[C.tilt] = 0; P[C.hunch] = 0.01;
    hand(P, 'L', 0.52, -0.2, -0.03); hand(P, 'R', 0.44, 0.24, -0.03); elbow(P, 'L', 0.2, 1, -0.3); elbow(P, 'R', 1, -0.6, -0.3);
    palm(P, 'L', 0, 0, 1); palm(P, 'R', 0, 0, 1); fist(P, 'L', 0, 0.35); fist(P, 'R', 0, 0.35);
    foot(P, 'L', dim.hipX + 0.09, 0.01, 0.03, 0.35, 1); foot(P, 'R', dim.hipX + 0.05, 0.14, 0.09, 0.3, 1);
  },
};
/* Legs in the air, whatever the upper body is doing */
function airborne(P, a, f, dim) {
  const tuck = ease(1 - Math.abs(f.vy) / 7.4), push = keys(a.airT, [0, 1, 0.05, 1, 0.13, 0]), ground = -f.y / SCALE;
  foot(P, 'L', dim.hipX + 0.02, lerp(0.05 + 0.33 * tuck, ground, push), lerp(0.1 + 0.08 * tuck, 0.17, push), 0.35 * (1 - push), 1);
  foot(P, 'R', dim.hipX + 0.03, lerp(0.03 + 0.24 * tuck, ground, push), lerp(-0.08 - 0.12 * tuck, -0.17, push), 0.5 * (1 - push) + 0.3 * push, 1);
  P[C.hipY] = -0.01 - 0.17 * push; P[C.hipX] = 0;
}
function jumpArms(P, a, f) {
  const up = keys(a.airT, [0, 0, 0.06, 0, 0.2, 1]), fall = ease(-f.vy / 6), push = keys(a.airT, [0, 1, 0.05, 1, 0.13, 0]);
  P[C.lean] = 0.1 + 0.16 * push + 0.06 * up - 0.05 * fall; P[C.nod] = 0.05 - 0.08 * up + 0.16 * fall; P[C.twist] = 0.1;
  hand(P, 'L', lerp(0.2, 0.36, up), lerp(-0.16, 0.13 + 0.08 * fall, up), lerp(0.12, 0.26, up)); hand(P, 'R', lerp(0.22, 0.42, up), lerp(-0.2, 0.05 + 0.12 * fall, up), lerp(0.02, 0.14, up));
  elbow(P, 'L', 0.8, -0.8, -0.2); elbow(P, 'R', 0.8, -0.8, -0.3); fist(P, 'L', 0, 0.85); fist(P, 'R', 0, 0.85);
}
/* Relaxed winner's stance, square to the camera: the base that every emote starts from and returns to */
export function victoryStance(P, t, dim) {
  const br = Math.sin(t * 1.9), w = Math.sin(t * 0.9);
  P[C.hipX] = 0.025 * w; P[C.hipY] = -0.018 + 0.003 * br; P[C.hipZ] = 0; P[C.lean] = -0.02 + 0.012 * br; P[C.twist] = 0.04 * w; P[C.sway] = -0.025 * w;
  P[C.nod] = -0.04 + 0.02 * br; P[C.turn] = -0.03 * w; P[C.tilt] = 0.03 * w; P[C.hunch] = 0.004 + 0.006 * br;
  SIDES.forEach(([n]) => { hand(P, n, dim.shoulderX + 0.1, -0.44 + 0.006 * br, 0.1); elbow(P, n, 0.7, -0.2, -1); palm(P, n, -1, 0, -0.3); fist(P, n, 0, 0.55); foot(P, n, dim.hipX + 0.05, 0, n === 'L' ? 0.03 : -0.02, 0); });
}
function roundCheer(P, t, dim) { // short pump of the fist between rounds
  victoryStance(P, t, dim);
  const k = 0.5 + 0.5 * Math.sin(t * 9);
  hand(P, 'L', dim.shoulderX + 0.08, 0.24 + 0.1 * k, 0.16); elbow(P, 'L', 1, -0.5, 0.2); palm(P, 'L', -1, 0, 0); fist(P, 'L', 0, 1); P[C.hipY] -= 0.02 * (1 - k); P[C.tilt] = -0.06;
}

/* ================= Two-bone IK ================= */
const vD = new THREE.Vector3(), vP = new THREE.Vector3(), vS = new THREE.Vector3(), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), m1 = new THREE.Matrix4(), m2 = new THREE.Matrix4();
/* Rotates `upper` and bends `lower` (hinge on x) so the limb ends at `target`; the joint points along `pole`.
 * bend: -1 folds like an elbow, 1 like a knee. All in the parent space of `upper`. */
function solveLimb(upper, lower, target, l1, l2, pole, bend) {
  vD.copy(target).sub(upper.position);
  const d = clamp(vD.length(), Math.abs(l1 - l2) + 0.06, (l1 + l2) * 0.998);
  if (vD.lengthSq() < 1e-8) vD.set(0, -1, 0);
  vD.normalize();
  const a = Math.PI - Math.acos(clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1)), y = -(l1 + l2 * Math.cos(a)) / d, z = -bend * l2 * Math.sin(a) / d;
  vP.copy(pole).addScaledVector(vD, -pole.dot(vD)); if (vP.lengthSq() < 1e-6) vP.set(0, 0, bend).addScaledVector(vD, -bend * vD.z); vP.normalize();
  vS.crossVectors(vD, vP); m1.makeBasis(vD, vP, vS);
  // the same frame for the unrotated limb: along = (0,y,z), joint side = (0, bend*z, -bend*y)
  vD.set(0, y, z); vP.set(0, bend * z, -bend * y); vS.crossVectors(vD, vP); m2.makeBasis(vD, vP, vS).transpose();
  upper.quaternion.setFromRotationMatrix(m1.multiply(m2)); lower.rotation.x = bend * a;
}

/* ================= Animator: one per fighter ================= */
export function createAnimator(model) {
  const J = model.joints, dim = model.dim, root = model.root;
  const x = new Float64Array(N), v = new Float64Array(N), P = new Float64Array(N);
  const target = new THREE.Vector3(), pole = new THREE.Vector3(), n = new THREE.Vector3();
  const feet = { L: { x: 0, z: 0, fx: 0, fz: 0, t: -1, dur: 0.15 }, R: { x: 0, z: 0, fx: 0, fz: 0, t: -1, dur: 0.15 } }, roll = { L: 0, R: 0 };
  let fall = 0, prevX = null, wasAir = false;
  J.wristL.rotation.order = J.wristR.rotation.order = 'YXZ';

  const a = {
    dim, forward: 0, accel: 0, airT: 0, stepLift: 0, stepSide: 0, vx: 0, landings: 0,
    channels: x, feet,
    /* Sudden forces: they add velocity, the springs absorb it */
    impulse(kind) {
      if (kind === 'land') { v[C.hipY] -= 6.2; v[C.lean] += 3.6; v[C.nod] += 2.6; v[C.handL + 1] -= 2.6; v[C.handR + 1] -= 2.6; a.landings++; }
      else if (kind === 'block') { v[C.lean] -= 5.5; v[C.hipZ] -= 1.3; v[C.nod] -= 4; v[C.hunch] += 0.9; v[C.handL + 2] -= 6; v[C.handR + 2] -= 4.5; v[C.handL + 1] += 2; v[C.tilt] += 1.6; }
      else if (kind === 'hit' || kind === 'heavy') { const k = kind === 'heavy' ? 1.6 : 1; v[C.lean] -= 5 * k; v[C.nod] -= 7 * k; v[C.turn] += 5 * k; v[C.hipZ] -= 1.2 * k; }
    },
    reset() { prevX = null; },
    update(f, dt, ctx) {
      const t = ctx.time + f.phase, first = prevX === null, air = f.y > 0.02, ko = f.state === 'ko';
      /* actual velocity, including knockback and pushes */
      const vx = first ? 0 : (f.x - prevX) / dt, vPrev = a.vx; prevX = f.x;
      a.vx = first ? 0 : a.vx + (clamp(vx, -9, 9) - a.vx) * (1 - Math.exp(-28 * dt)); a.forward = a.vx * f.facing;
      a.accel += ((a.vx - vPrev) * f.facing / dt * 0.05 - a.accel) * (1 - Math.exp(-12 * dt));
      a.airT = air ? (wasAir ? a.airT + dt : 0) : 0;
      if (wasAir && !air && !first) a.impulse('land');
      wasAir = air;

      /* 1. choose layers: KO and victory override everything, then the action, then movement */
      let mode = f.state;
      if (mode === 'win') mode = 'victory';
      else if (!ko && ctx.phase === 'roundEnd' && ctx.roundWinner === f && ctx.phaseT > 0.45 && !air) mode = 'cheer';
      else if (mode === 'jump' || (air && (mode === 'idle' || mode === 'walk' || mode === 'block'))) mode = 'jump';
      else if (ctx.phase !== 'fight' && (mode === 'walk' || mode === 'block')) mode = 'idle';
      let tune = TUNING[mode] || TUNING.victory;
      if (mode === 'victory') { victoryStance(P, t, dim); const e = f.emoteController && f.emoteController.pose(P, dim, t); if (e) tune = e; }
      else if (mode === 'cheer') roundCheer(P, t, dim);
      else {
        stance(P, t, dim); guard(P, t, dim);
        if (air && !ko) airborne(P, a, f, dim);
        if (mode === 'jump') jumpArms(P, a, f); else POSES[mode](P, a, f, t, dim);
      }

      /* 2. springs */
      if (first) { x.set(P); v.fill(0); }
      else {
        springs(x, v, P, 0, 6, tune.body, dt); springs(x, v, P, 6, 10, tune.head, dt);
        springs(x, v, P, C.handL, C.footL, tune.arm, dt); springs(x, v, P, C.footL, N, tune.foot, dt);
      }

      /* 3. root and torso */
      let yaw = f.facing > 0 ? STANCE_YAW : -STANCE_YAW;
      if (ctx.phase === 'menu') yaw = f.facing * 0.55; else if (mode === 'victory') yaw = f.facing * 0.12;
      root.position.set(f.x, f.y, 0);
      root.rotation.y = first ? yaw : root.rotation.y + (yaw - root.rotation.y) * (1 - Math.exp(-10 * dt));
      fall += ((ko ? 1 : 0) - fall) * (first ? 1 : 1 - Math.exp(-(ko ? 9 : 14) * dt));
      J.rig.rotation.x = -1.5 * fall; J.rig.position.y = 0.13 * fall;
      J.body.position.set(x[C.hipX], dim.hip + x[C.hipY], x[C.hipZ]); J.body.rotation.set(x[C.lean], x[C.twist], x[C.sway]);
      J.head.rotation.set(x[C.nod], x[C.turn], x[C.tilt]);

      /* 4. limbs */
      steps(f, dt, first);
      for (let i = 0; i < 2; i++) { arm(SIDES[i], dt); leg(SIDES[i]); }
    },
  };

  function arm([side, s, h], dt) {
    const sh = J['shoulder' + side], el = J['elbow' + side], wr = J['wrist' + side];
    sh.position.set(s * dim.shoulderX, dim.shoulderY + x[C.hunch], 0);
    target.set(x[h], dim.shoulderY + x[h + 1], x[h + 2]);
    // keep the wrist outside the torso: matters for the belly on the heavier build
    const r = dim.bodyRadius(target.y), q = (target.x / (r[0] + 0.045)) ** 2 + (target.z / ((target.z > 0 ? r[1] : r[2]) + 0.045)) ** 2;
    if (q < 1) { const k = 1 / Math.sqrt(Math.max(q, 0.05)); target.x *= k; target.z *= k; }
    solveLimb(sh, el, target, dim.upper, dim.fore, pole.set(x[h + 3], x[h + 4], x[h + 5]), -1);
    // roll the wrist until the palm faces the requested way
    q1.copy(sh.quaternion).multiply(q2.setFromAxisAngle(n.set(1, 0, 0), el.rotation.x)).invert();
    n.set(x[h + 6], x[h + 7], x[h + 8]).applyQuaternion(q1);
    if (n.x * n.x + n.z * n.z > 0.02) { let d = Math.atan2(-n.x, -n.z) - roll[side]; d -= Math.PI * 2 * Math.round(d / (Math.PI * 2)); roll[side] += d * (1 - Math.exp(-22 * dt)); }
    wr.rotation.set(x[h + 9], roll[side], 0);
    model.setHand(side, clamp(x[h + 10], 0, 1), clamp(x[h + 11], 0, 1));
  }

  /* Planted feet stay fixed in the world. When the body moves far enough from one, it takes a step. */
  function steps(f, dt, first) {
    const c = Math.cos(root.rotation.y), sn = Math.sin(root.rotation.y), speed = Math.abs(a.vx), L = feet.L, R = feet.R;
    let worst = null, worstErr = speed > 0.4 ? 0.1 : 0.075; a.stepLift = 0; a.stepSide = 0;
    for (let i = 0; i < 2; i++) {
      const [side, s, , k] = SIDES[i], F = feet[side], hx = P[k] * SCALE, hz = P[k + 2] * SCALE;
      const homeX = f.x + hx * c + hz * sn, homeZ = -hx * sn + hz * c;
      if (first || x[k + 4] > 0.5) { // carried by the pose: land wherever the foot actually is
        const px = (first ? P[k] : x[k]) * SCALE, pz = (first ? P[k + 2] : x[k + 2]) * SCALE;
        F.x = f.x + px * c + pz * sn; F.z = -px * sn + pz * c; F.t = -1; continue;
      }
      if (F.t >= 0) {
        F.t += dt; const u = Math.min(1, F.t / F.dur), left = Math.max(0, F.dur - F.t), e = ease(u);
        F.x = lerp(F.fx, homeX + a.vx * (left + F.dur * 0.5), e); F.z = lerp(F.fz, homeZ, e);
        F.lift = Math.sin(Math.PI * u); a.stepLift = Math.max(a.stepLift, F.lift); a.stepSide += s * F.lift;
        if (u >= 1) { F.t = -1; F.lift = 0; }
        continue;
      }
      F.lift = 0;
      const err = Math.hypot(homeX - F.x, homeZ - F.z);
      if (err > 1.1) { F.x = homeX; F.z = homeZ; } else if (err > worstErr) { worst = F; worstErr = err; }
    }
    if (worst && (worst === L ? R : L).t < 0) { worst.t = 0; worst.fx = worst.x; worst.fz = worst.z; worst.dur = clamp(0.17 - 0.02 * speed, 0.1, 0.17); }
  }

  function leg([side, s, , k], i) {
    const hip = J['hip' + side], kn = J['knee' + side], an = J['ankle' + side], F = feet[side], free = clamp(x[k + 4], 0, 1);
    const c = Math.cos(root.rotation.y), sn = Math.sin(root.rotation.y), dx = F.x - root.position.x, lift = (F.lift || 0) * (1 - free), hy = x[C.twist] * 0.75;
    hip.position.set(x[C.hipX] + s * dim.hipX * Math.cos(hy), dim.hip + x[C.hipY], x[C.hipZ] - s * dim.hipX * Math.sin(hy));
    const px = (dx * c - F.z * sn) / SCALE, pz = (dx * sn + F.z * c) / SCALE;
    target.set(lerp(px, x[k], free), dim.ankle + Math.max(x[k + 1], free > 0.5 ? -9 : 0) + 0.06 * lift, lerp(pz, x[k + 2], free));
    solveLimb(hip, kn, target, dim.thigh, dim.shin, pole.set(s * 0.16, 0.45, 1), 1);
    // the foot keeps its own angle to the ground
    q1.copy(hip.quaternion).multiply(q2.setFromAxisAngle(n.set(1, 0, 0), kn.rotation.x)).invert();
    q2.setFromAxisAngle(n.set(0, 1, 0), s * 0.14); an.quaternion.copy(q1).multiply(q2); q2.setFromAxisAngle(n.set(1, 0, 0), x[k + 3] + 0.3 * lift); an.quaternion.multiply(q2);
  }
  return a;
}
