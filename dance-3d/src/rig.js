// 骨架：所有關節在綁定姿勢（T 字）時旋轉都是 0，世界座標旋轉直接存在 q 裡。
// 座標：Y 朝上，人物面向 +Z，人物自己的左邊是 +X。單位是公尺。
import { Vector3, Quaternion, Matrix4 } from 'three';

const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
export const SIDES = ['L', 'R'];
export const sgn = (s) => (s === 'L' ? 1 : -1);

// 每根手指：掌指關節位置（相對手腕）、張開角度、三節長度、半徑
export const FINGERS = [
  { n: 'th', o: [0.022, -0.008, 0.024], d: [0.62, -0.16, 0.77], len: [0.040, 0.030, 0.024], r: [0.0128, 0.0112, 0.0096] },
  { n: 'ix', o: [0.088, 0, 0.031], a: 9, len: [0.040, 0.025, 0.020], r: [0.0098, 0.0093, 0.0085] },
  { n: 'md', o: [0.092, 0, 0.0095], a: 2.5, len: [0.044, 0.028, 0.021], r: [0.0099, 0.0094, 0.0086] },
  { n: 'rg', o: [0.088, 0, -0.0115], a: -4, len: [0.041, 0.026, 0.020], r: [0.0096, 0.009, 0.0082] },
  { n: 'pk', o: [0.080, 0, -0.031], a: -12, len: [0.032, 0.020, 0.018], r: [0.0087, 0.0081, 0.0074] },
];
export const fingerDir = (f, k) => {
  if (f.d) return V(f.d[0] * k, f.d[1], f.d[2]).normalize();
  const a = (f.a * Math.PI) / 180;
  return V(Math.cos(a) * k, 0, Math.sin(a));
};

export const REST = { hips: V(0, 0.92, 0), spine: V(0, 1.0, 0), chest: V(0, 1.14, 0), neck: V(0, 1.4, -0.005), head: V(0, 1.485, 0.008) };
export const PARENT = { spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck' };
for (const s of SIDES) {
  const k = sgn(s);
  const add = (n, p, v) => { REST[n + s] = v; PARENT[n + s] = p; };
  add('clav', 'chest', V(0.025 * k, 1.355, 0));
  add('arm', 'clav' + s, V(0.165 * k, 1.36, 0));
  add('fore', 'arm' + s, V(0.43 * k, 1.36, 0));
  add('hand', 'fore' + s, V(0.67 * k, 1.36, 0));
  for (const f of FINGERS) {
    let p = V(0.67 * k + f.o[0] * k, 1.36 + f.o[1], f.o[2]);
    const d = fingerDir(f, k);
    let par = 'hand' + s;
    for (let i = 0; i < 3; i++) {
      add(f.n + i, par, p.clone());
      par = f.n + i + s;
      p = p.clone().addScaledVector(d, f.len[i]);
    }
  }
  add('thigh', 'hips', V(0.088 * k, 0.875, 0));
  add('shin', 'thigh' + s, V(0.088 * k, 0.478, 0));
  add('foot', 'shin' + s, V(0.088 * k, 0.082, 0));
  add('toe', 'foot' + s, V(0.088 * k, 0.022, 0.125));
}
// 半角輔助骨，減少手肘、肩膀、膝蓋彎曲時的塌陷
export const HALF = {};
for (const s of SIDES) {
  HALF['hSho' + s] = ['clav' + s, 'arm' + s];
  HALF['hElb' + s] = ['arm' + s, 'fore' + s];
  HALF['hWri' + s] = ['fore' + s, 'hand' + s];
  HALF['hHip' + s] = ['hips', 'thigh' + s];
  HALF['hKne' + s] = ['thigh' + s, 'shin' + s];
  HALF['hAnk' + s] = ['shin' + s, 'foot' + s];
}
export const MAIN = Object.keys(REST);
export const BONES = [...MAIN, ...Object.keys(HALF)];
export const restOf = (n) => (HALF[n] ? REST[HALF[n][1]] : REST[n]);
const OFF = {};
for (const n of MAIN) if (PARENT[n]) OFF[n] = REST[n].clone().sub(REST[PARENT[n]]);

const m0 = new Matrix4(), m1 = new Matrix4(), ta = V(), tb = V(), tc = V();
export function align(a0, b0, a1, b1, out) {
  ta.copy(a0); tb.copy(b0).addScaledVector(ta, -tb.dot(ta)).normalize(); tc.crossVectors(ta, tb);
  m0.makeBasis(ta, tb, tc).transpose();
  ta.copy(a1).normalize(); tb.copy(b1).addScaledVector(ta, -tb.dot(ta));
  if (tb.lengthSq() < 1e-8) tb.set(ta.y, ta.z, ta.x).addScaledVector(ta, -(ta.y * ta.x + ta.z * ta.y + ta.x * ta.z));
  tb.normalize(); tc.crossVectors(ta, tb);
  m1.makeBasis(ta, tb, tc).multiply(m0);
  return out.setFromRotationMatrix(m1);
}
export function ik2(S, T, l1, l2, pole, E) {
  const d = T.clone().sub(S);
  const L = Math.min(Math.max(d.length(), Math.abs(l1 - l2) + 0.02), (l1 + l2) * 0.998);
  d.normalize();
  const a = (l1 * l1 - l2 * l2 + L * L) / (2 * L);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const p = pole.clone().addScaledVector(d, -pole.dot(d));
  if (p.lengthSq() < 1e-6) p.set(0, -1, -0.2).addScaledVector(d, d.y + 0.2 * d.z);
  p.normalize();
  E.copy(S).addScaledVector(d, a).addScaledVector(p, h);
  T.copy(S).addScaledVector(d, L);
  return p;
}
const AX = { L: V(1, 0, 0), R: V(-1, 0, 0) }, FZ = V(0, 0, 1), BZ = V(0, 0, -1), DN = V(0, -1, 0), XX = V(1, 0, 0), YY = V(0, 1, 0);
const rad = Math.PI / 180;
export const LEN = { arm: 0.265, fore: 0.24, thigh: 0.397, shin: 0.396 };

export class Rig {
  constructor() {
    this.p = {}; this.q = {};
    for (const n of BONES) { this.p[n] = restOf(n).clone(); this.q[n] = new Quaternion(); }
  }
  place(n) { this.p[n].copy(OFF[n]).applyQuaternion(this.q[PARENT[n]]).add(this.p[PARENT[n]]); return this.p[n]; }
  body(root, hipQ, chestQ, headQ) {
    const { p, q } = this;
    p.hips.copy(root); q.hips.copy(hipQ);
    q.spine.slerpQuaternions(hipQ, chestQ, 0.5); q.chest.copy(chestQ);
    q.neck.slerpQuaternions(chestQ, headQ, 0.45); q.head.copy(headQ);
    ['spine', 'chest', 'neck', 'head', 'thighL', 'thighR'].forEach((n) => this.place(n));
  }
  // lift：手臂抬高時肩胛跟著往上
  clav(s, lift, fwd = 0) {
    const k = sgn(s);
    const r = new Quaternion().setFromAxisAngle(FZ, lift * k).multiply(new Quaternion().setFromAxisAngle(YY, -fwd * k));
    this.q['clav' + s].copy(this.q.chest).multiply(r);
    this.place('clav' + s); return this.place('arm' + s);
  }
  // up/fo：上臂、前臂方向；bend：前臂往哪邊彎；fd/pn：手指方向、掌心方向（可省略）
  arm(s, up, fo, bend, fd, pn) {
    const { q } = this, a0 = AX[s];
    align(a0, FZ, up, bend, q['arm' + s]);
    const fb = bend.clone().addScaledVector(up, -bend.dot(up)).normalize();
    const fbend = fb.addScaledVector(up, 0).clone();
    const cos = up.dot(fo);
    const inPlane = up.clone().multiplyScalar(-Math.sqrt(Math.max(0, 1 - cos * cos))).addScaledVector(fbend, cos);
    align(a0, FZ, fo, inPlane, q['fore' + s]);
    this.place('fore' + s);
    const h = q['hand' + s];
    const natF = fo, natP = DN.clone().applyQuaternion(q['fore' + s]);
    const f = natF.clone(), pp = natP.clone();
    if (fd) { const w = Math.min(1, fd.length()); f.multiplyScalar(1 - w).add(fd).normalize(); }
    if (pn) { const w = Math.min(1, pn.length()); pp.multiplyScalar(1 - w).add(pn); }
    align(a0, DN, f, pp, h);
    const rel = q['fore' + s].clone().invert().multiply(h);
    let tw = 2 * Math.atan2(rel.x, rel.w);
    if (tw > Math.PI) tw -= 2 * Math.PI; if (tw < -Math.PI) tw += 2 * Math.PI;
    q['fore' + s].multiply(new Quaternion().setFromAxisAngle(XX, tw * 0.55));
    this.place('hand' + s);
  }
  // c：[拇指, 食指, 中指, 無名指, 小指, 張開]，0 伸直、1 握緊
  fingers(s, c) {
    const k = sgn(s), { q } = this;
    FINGERS.forEach((f, i) => {
      let par = 'hand' + s;
      const cv = Math.max(-0.12, Math.min(1.1, c[i]));
      for (let j = 0; j < 3; j++) {
        const n = f.n + j + s, r = new Quaternion();
        if (i === 0) {
          const t0 = fingerDir(f, k), tgt = V(0.55 * k, -0.62, -0.75).normalize();
          const ax = V().crossVectors(t0, tgt).normalize();
          r.setFromAxisAngle(ax, cv * [48, 42, 55][j] * rad);
        } else {
          r.setFromAxisAngle(FZ, -k * cv * [82, 98, 62][j] * rad);
          if (j === 0) {
            const sp = (c[5] - 0.45) * [0, 9, 1, -7, -15][i] * (1 - Math.max(0, cv));
            r.premultiply(new Quaternion().setFromAxisAngle(YY, -k * sp * rad));
          }
        }
        q[n].copy(q[par]).multiply(r); this.place(n); par = n;
      }
    });
  }
  leg(s, up, lo, bend, footQ, toeQ) {
    const { q } = this;
    align(DN, BZ, up, bend, q['thigh' + s]);
    const cos = up.dot(lo), b = bend.clone().addScaledVector(up, -bend.dot(up)).normalize();
    const ip = up.clone().multiplyScalar(-Math.sqrt(Math.max(0, 1 - cos * cos))).addScaledVector(b, cos);
    this.place('shin' + s);
    align(DN, BZ, lo, ip, q['shin' + s]);
    this.place('foot' + s);
    q['foot' + s].copy(footQ); this.place('toe' + s); q['toe' + s].copy(toeQ);
  }
  finish() {
    for (const n in HALF) {
      const [a, b] = HALF[n];
      this.p[n].copy(this.p[b]); this.q[n].slerpQuaternions(this.q[a], this.q[b], 0.5);
    }
  }
}
