// 骨架：控制用的姿勢以 T 字為 0，世界座標旋轉直接存在 q 裡；網格是照人物原始姿勢（BIND）綁的。
// 座標：Y 朝上，人物面向 +Z，人物自己的左邊是 +X。單位是公尺。
import { Vector3, Quaternion, Matrix4 } from 'three';
import { JOINTS } from './joints.js';

const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
export const SIDES = ['L', 'R'];
export const sgn = (s) => (s === 'L' ? 1 : -1);
const J = {}; for (const n in JOINTS) J[n] = V(...JOINTS[n]);

// 每根手指張開的角度；拇指方向和各節長度由模型算
export const FINGERS = [{ n: 'th', d: [0.62, -0.16, 0.77] }, { n: 'ix', a: 8 }, { n: 'md', a: 1.5 }, { n: 'rg', a: -4 }, { n: 'pk', a: -11 }];
FINGERS.forEach((f) => { f.len = [0, 1, 2].map((i) => J[f.n + i + 'L'].distanceTo(J[f.n + (i + 1) + 'L'])); });
export const fingerDir = (f, k) => {
  if (f.d) return V(f.d[0] * k, f.d[1], f.d[2]).normalize();
  const a = (f.a * Math.PI) / 180;
  return V(Math.cos(a) * k, 0, Math.sin(a));
};

export const REST = {}, PARENT = { spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck' };
export const MAIN = ['hips', 'spine', 'chest', 'neck', 'head'];
for (const s of SIDES) {
  const add = (n, p) => { MAIN.push(n + s); PARENT[n + s] = p; };
  add('clav', 'chest'); add('arm', 'clav' + s); add('fore', 'arm' + s); add('hand', 'fore' + s);
  for (const f of FINGERS) for (let i = 0; i < 3; i++) add(f.n + i, i ? f.n + (i - 1) + s : 'hand' + s);
  add('thigh', 'hips'); add('shin', 'thigh' + s); add('foot', 'shin' + s); add('toe', 'foot' + s);
}
// 輔助骨：關節取一半角度，手臂和大腿的扭轉分段，彎曲和轉動時才不會塌
export const HALF = {}, TWIST = {};
for (const s of SIDES) {
  HALF['hSho' + s] = ['clav' + s, 'arm' + s];
  HALF['hElb' + s] = ['arm' + s, 'fore' + s];
  HALF['hWri' + s] = ['twF' + s, 'hand' + s];
  HALF['hHip' + s] = ['hips', 'thigh' + s];
  HALF['hKne' + s] = ['thigh' + s, 'shin' + s];
  HALF['hAnk' + s] = ['shin' + s, 'foot' + s];
  TWIST['twA' + s] = ['clav' + s, 'arm' + s, 'x']; TWIST['twF' + s] = null; TWIST['twT' + s] = ['hips', 'thigh' + s, 'y'];
}
export const BONES = [...MAIN]; for (const s of SIDES) BONES.push(...[...Object.keys(HALF), ...Object.keys(TWIST)].filter((n) => n.endsWith(s)));
const OFF = {}; for (const n of MAIN) OFF[n] = V();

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
export const LEN = { arm: J.armL.distanceTo(J.foreL), fore: J.foreL.distanceTo(J.handL), thigh: J.thighL.distanceTo(J.shinL), shin: J.shinL.distanceTo(J.footL) };
export const ANKLE = J.footL.y;

export class Rig {
  constructor() {
    this.p = {}; this.q = {};
    for (const n of BONES) { this.p[n] = (REST[n] || V()).clone(); this.q[n] = new Quaternion(); }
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
    tw = Math.max(-1.9, Math.min(1.9, tw));
    q['twF' + s].copy(q['fore' + s]).multiply(new Quaternion().setFromAxisAngle(XX, tw * 0.62));
    q['fore' + s].multiply(new Quaternion().setFromAxisAngle(XX, tw * 0.18));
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
    const { p, q } = this;
    for (const s of SIDES) p['twF' + s].copy(p['fore' + s]);
    for (const n in TWIST) if (TWIST[n]) {
      const [a, b, x] = TWIST[n], r = t0.copy(q[a]).invert().multiply(q[b]);
      let w = 2 * Math.atan2(r[x], r.w); if (w > Math.PI) w -= 2 * Math.PI; if (w < -Math.PI) w += 2 * Math.PI;
      p[n].copy(p[b]); q[n].copy(q[b]).multiply(t0.setFromAxisAngle(x === 'x' ? XX : YY, -w * 0.55));
    }
    for (const n in HALF) { const [a, b] = HALF[n]; p[n].copy(p[b]); q[n].slerpQuaternions(q[a], q[b], 0.5); }
  }
}
const t0 = new Quaternion();
// 手臂垂下來時肩膀跟著放鬆，y 是上臂方向的高低
export const drop = (y) => { const w = Math.min(1, Math.max(0, (-0.55 - y) / 0.45)); return -0.24 * w * w * (3 - 2 * w); };
export function stand(rig) {
  const I = new Quaternion(); rig.body(REST.hips.clone(), I, I, I);
  for (const s of SIDES) {
    const k = sgn(s); rig.clav(s, drop(-0.985));
    rig.arm(s, V(0.17 * k, -1, 0).normalize(), V(0.08 * k, -1, 0.2).normalize(), V(-0.1 * k, 0, 1).normalize(), V(0.02 * k, -1, 0.2).normalize(), V(-k, 0, -0.15).normalize()); rig.fingers(s, [0.2, 0.16, 0.2, 0.26, 0.3, 0.15]);
    const y = new Quaternion().setFromAxisAngle(YY, 0.16 * k); rig.leg(s, V(0.04 * k, -1, 0.02).normalize(), V(0.04 * k, -1, -0.03).normalize(), BZ, y, y);
  }
  const d = ANKLE - rig.p.footL.y; for (const n in rig.p) rig.p[n].y += d; rig.finish();
}

// 從模型原始姿勢的關節位置，反推每根骨頭的綁定旋轉和 T 字姿勢的位置
export const BIND = new Rig();
{
  const { p, q } = BIND, d = (a, b) => J[b].clone().sub(J[a]).normalize();
  for (const s of SIDES) {
    const k = sgn(s), up = d('arm' + s, 'fore' + s), fo = d('fore' + s, 'hand' + s), bend = fo.clone().addScaledVector(up, -fo.dot(up)).normalize();
    const fd = d('hand' + s, 'md0' + s), ac = d('pk0' + s, 'ix0' + s), pn = (k > 0 ? fd.clone().cross(ac) : ac.clone().cross(fd)).normalize();
    BIND.arm(s, up, fo, bend, fd, pn);
    const hi = q['hand' + s].clone().invert();
    for (const f of FINGERS) for (let i = 0; i < 3; i++) {
      const dir = d(f.n + i + s, f.n + (i + 1) + s).applyQuaternion(hi);
      if (f.d && !i && s === 'L') f.d = dir.toArray();
      q[f.n + i + s].copy(q['hand' + s]).multiply(t0.setFromUnitVectors(fingerDir(f, k), dir));
    }
    const ft = J['toe' + s].clone().sub(J['foot' + s]).setY(0).normalize(), fq = align(FZ, YY, ft, YY, new Quaternion());
    BIND.leg(s, d('thigh' + s, 'shin' + s), d('shin' + s, 'foot' + s), BZ, fq, fq);
  }
  REST.hips = J.hips.clone(); p.hips.copy(J.hips);
  for (const n of MAIN) if (PARENT[n]) {
    const a = PARENT[n]; OFF[n].copy(J[n]).sub(J[a]).applyQuaternion(t0.copy(q[a]).invert());
    REST[n] = REST[a].clone().add(OFF[n]); p[n].copy(J[n]);
  }
  const dy = ANKLE - REST.footL.y; for (const n in REST) REST[n].y += dy;
  BIND.finish();
}
