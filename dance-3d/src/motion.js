// 自編舞蹈的動作引擎：關鍵姿勢 + 反向運動學
import { Vector3, Quaternion, Euler } from 'three';
import { REST, SIDES, sgn, ik2, LEN } from './rig.js';

export const SH = {
  open: [0, 0, 0, 0, 0, 0.7], fan: [-0.05, -0.05, -0.05, -0.05, -0.05, 1.3], flat: [0.25, 0, 0, 0, 0, 0.1],
  relax: [0.2, 0.16, 0.2, 0.26, 0.3, 0.15], fist: [0.75, 0.95, 0.98, 1, 1, 0], point: [0.75, 0, 0.95, 1, 1, 0],
  peace: [0.85, 0, 0, 1, 1, 1.3], heart: [0.55, 0.62, 1, 1, 1, 0], phone: [0, 1, 1, 1, 0, 0.6], round: [0.3, 0.38, 0.38, 0.38, 0.38, 0.2],
};
const NEUTRAL = {
  hip: [0, 0, 0], hr: [0, 0, 0], cr: [0, 0, 0], hd: [0, 0, 0], bn: [0],
  rh: [-0.25, 0.86, 0.07], lh: [0.25, 0.86, 0.07], re: [-0.3, -0.2, -1], le: [0.3, -0.2, -1],
  rw: [0, 0, 0], lw: [0, 0, 0], rp: [0, 0, 0], lp: [0, 0, 0], rs: SH.relax, ls: SH.relax,
  rf: [-0.11, 0, 8, 0, 0], lf: [0.11, 0, -8, 0, 0],
};
const SWAP = { rh: 'lh', re: 'le', rw: 'lw', rp: 'lp', rs: 'ls', rf: 'lf', lh: 'rh', le: 're', lw: 'rw', lp: 'rp', ls: 'rs', lf: 'rf' };
const FLIP = { hip: [-1, 1, 1], hr: [-1, 1, -1], cr: [-1, 1, -1], hd: [-1, 1, -1], rh: [-1, 1, 1], re: [-1, 1, 1], rw: [-1, 1, 1], rp: [-1, 1, 1], rf: [-1, 1, -1, 1, 1], lh: [-1, 1, 1], le: [-1, 1, 1], lw: [-1, 1, 1], lp: [-1, 1, 1], lf: [-1, 1, -1, 1, 1] };
export function flip(o) {
  const r = {};
  for (const n in o) { const f = FLIP[n]; r[SWAP[n] || n] = f ? o[n].map((v, i) => (v ? v * f[i] : v)) : o[n]; }
  return r;
}
const rad = Math.PI / 180, YY = new Vector3(0, 1, 0);
const eq = (a) => new Quaternion().setFromEuler(new Euler(a[1] * rad, a[0] * rad, a[2] * rad, 'YXZ'));
const v3 = (a) => new Vector3(a[0], a[1], a[2]);

export class Motion {
  constructor(bpm) { this.bpm = bpm; this.tr = {}; for (const n in NEUTRAL) this.tr[n] = [{ b: -99, d: 0, v: NEUTRAL[n] }]; this.sections = []; this.end = 0; }
  key(b, o, d = 0.62, e = 0) {
    for (const n in o) { const t = this.tr[n]; if (!t) throw new Error(n);
      let i = t.length; while (t[i - 1].b >= b) i--;
      if (t[i] && t[i].b === b) t.splice(i, 1);
      t.splice(i, 0, { b, d: Math.min(d, b - t[i - 1].b), v: o[n], e }); }
    this.end = Math.max(this.end, b);
  }
  get(n, b) {
    const t = this.tr[n]; let i = this['_' + n] || 0;
    if (i >= t.length || t[i].b - t[i].d > b) i = 0;
    while (i + 1 < t.length && t[i + 1].b - t[i + 1].d <= b) i++;
    this['_' + n] = i;
    const k = t[i]; if (!i) return { v: k.v, u: 1, a: k.v, c: k.v };
    let u = k.d ? Math.min(1, (b - k.b + k.d) / k.d) : 1;
    u = k.e === 1 ? u : k.e === 2 ? 1 - (1 - u) ** 3 : u * u * (3 - 2 * u);
    const a = t[i - 1].v, c = k.v;
    if (n === 'rh' || n === 'lh') { // 手繞著肩膀走弧線
      const o = REST[n === 'rh' ? 'armR' : 'armL'], A = v3(a).sub(o), B = v3(c).sub(o), la = A.length(), lb = B.length();
      const q = new Quaternion().setFromUnitVectors(A.clone().normalize(), B.clone().normalize());
      const r = A.normalize().applyQuaternion(new Quaternion().slerp(q, u)).multiplyScalar(la + (lb - la) * u).add(o);
      return { v: [r.x, r.y, r.z], u, a, c };
    }
    return { v: c.map((x, j) => a[j] + (x - a[j]) * u), u, a, c };
  }
  pose(b, rig) {
    const g = (n) => this.get(n, b).v;
    const hip = g('hip'), hr = g('hr'), cr = g('cr'), hd = g('hd'), bn = g('bn')[0];
    const yaw = new Quaternion().setFromAxisAngle(YY, hr[0] * rad);
    const hq = eq(hr), cq = yaw.clone().multiply(eq([cr[0], cr[1] + hr[1] * 0.4, cr[2] + hr[2] * 0.15])), dq = yaw.clone().multiply(eq([cr[0] * 0.35 + hd[0], hd[1] + cr[1] * 0.3, hd[2] + cr[2] * 0.4]));
    const root = new Vector3(hip[0], REST.hips.y - 0.012 + hip[1] - bn * (0.5 + 0.5 * Math.cos(2 * Math.PI * b)), hip[2]);
    // 腳
    const feet = {};
    for (const s of SIDES) {
      const F = this.get(s === 'R' ? 'rf' : 'lf', b), f = F.v;
      const dist = Math.hypot(F.c[0] - F.a[0], F.c[1] - F.a[1]), pv = Math.abs(F.c[2] - F.a[2]) / 400;
      const lift = f[4] + Math.sin(Math.PI * F.u) * (dist + pv > 0.03 ? Math.min(0.075, 0.018 + dist * 0.16 + pv * 0.1) : 0);
      const y = new Quaternion().setFromAxisAngle(YY, f[2] * rad), px = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), f[3] * rad), q = y.clone().multiply(px);
      const piv = f[3] >= 0 ? new Vector3(0, -0.06, 0.125) : new Vector3(0, -0.08, -0.045);
      const an = new Vector3(f[0], REST.footL.y + lift, f[1]).add(piv.clone().applyQuaternion(y)).sub(piv.clone().applyQuaternion(q));
      feet[s] = { an, q, tq: f[3] > 0 ? y.clone().multiply(px.clone().slerp(new Quaternion(), 1 - Math.min(1, Math.max(0, lift - 0.02) * 12))) : q, fw: new Vector3(0, 0, 1).applyQuaternion(y) };
    }
    const off = {}; for (const s of SIDES) off[s] = REST['thigh' + s].clone().sub(REST.hips).applyQuaternion(hq);
    const Lm = (LEN.thigh + LEN.shin) * 0.9965;
    for (const s of SIDES) { const h = root.clone().add(off[s]), dx = h.x - feet[s].an.x, dz = h.z - feet[s].an.z, m = Math.sqrt(Math.max(0.01, Lm * Lm - dx * dx - dz * dz)) + feet[s].an.y; if (h.y > m) root.y -= h.y - m; }
    rig.body(root, hq, cq, dq);
    const hf = new Vector3(0, 0, 1).applyQuaternion(yaw);
    for (const s of SIDES) {
      const f = feet[s], S = rig.p['thigh' + s], E = new Vector3(), T = f.an.clone();
      const pole = f.fw.clone().multiplyScalar(0.75).add(hf.clone().multiplyScalar(0.35)).add(new Vector3(sgn(s) * 0.08, 0, 0).applyQuaternion(yaw));
      const p = ik2(S, T, LEN.thigh, LEN.shin, pole, E);
      rig.leg(s, E.clone().sub(S).normalize(), T.clone().sub(E).normalize(), p.negate(), f.q, f.tq);
    }
    // 手
    const base = new Vector3(root.x, 0, root.z), dy = (root.y - REST.hips.y) * 0.85;
    for (const s of SIDES) {
      const l = s === 'R' ? 'r' : 'l', T = v3(g(l + 'h')); T.y += dy; T.applyQuaternion(yaw).add(base);
      const s0 = rig.clav(s, 0), el = Math.max(-0.12, Math.min(1, (T.y - s0.y) / 0.5));
      const loc = T.clone().sub(s0).applyQuaternion(rig.q.chest.clone().invert());
      const S = rig.clav(s, el * 0.42, Math.max(-0.1, Math.min(0.3, -loc.x * sgn(s) * 0.7 + 0.1)));
      const E = new Vector3(), p = ik2(S, T, LEN.arm, LEN.fore, v3(g(l + 'e')).applyQuaternion(yaw), E);
      rig.arm(s, E.clone().sub(S).normalize(), T.clone().sub(E).normalize(), p.negate(), v3(g(l + 'w')).applyQuaternion(yaw), v3(g(l + 'p')).applyQuaternion(yaw));
      rig.fingers(s, g(l + 's'));
    }
    rig.finish();
  }
  // 一個八拍：cues 是每拍的提示，fn 用 k(拍, 姿勢) 寫動作（拍從 1 開始）
  eight(name, tip, cues, fn, mirror = false, n = 8) {
    const b0 = this.sections.length ? this.sections.at(-1).b1 : 0;
    fn((c, o, d, e) => this.key(b0 + c - 1, mirror ? flip(o) : o, d, e));
    this.sections.push({ name, tip, cues, b0, b1: b0 + n });
  }
}
