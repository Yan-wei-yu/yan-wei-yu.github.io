// 產生人物模型 body.bin（用距離場雕出平滑的身體，再算每個點跟哪根骨頭走）
import fs from 'fs';
import { REST, FINGERS, BONES, SIDES, sgn, fingerDir } from './rig.js';
const S = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const ell = (c, r) => (x, y, z) => {
  const X = x - c[0], Y = y - c[1], Z = z - c[2];
  const k0 = Math.hypot(X / r[0], Y / r[1], Z / r[2]), k1 = Math.hypot(X / r[0] ** 2, Y / r[1] ** 2, Z / r[2] ** 2);
  return k1 < 1e-9 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
};
const cone = (a, b, r1, r2) => { const d = b.map((v, i) => v - a[i]), L = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
  return (x, y, z) => { const X = x - a[0], Y = y - a[1], Z = z - a[2]; const h = Math.min(1, Math.max(0, (X * d[0] + Y * d[1] + Z * d[2]) / L));
    return Math.hypot(X - h * d[0], Y - h * d[1], Z - h * d[2]) - (r1 + (r2 - r1) * h); }; };
const A = (v) => [v.x, v.y, v.z];
const union = (list) => (x, y, z) => { let d = 9; for (const [f, k] of list) d = d > 8 ? f(x, y, z) : smin(d, f(x, y, z), k); return d; };

function nets(sdf, lo, hi, h) {
  const n = [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i]) / h) + 1), id = (i, j, k) => i + n[0] * (j + n[1] * k);
  const g = new Float32Array(n[0] * n[1] * n[2]);
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) g[id(i, j, k)] = sdf(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h);
  const vid = new Int32Array(g.length).fill(-1), P = [], I = [];
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    let c = 0, s = [0, 0, 0];
    const at = (a, b, d) => g[id(i + a, j + b, k + d)];
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
      for (let ax = 0; ax < 3; ax++) {
        const p = [0, 0, 0], q = [0, 0, 0], o = [0, 1, 2].filter((v) => v !== ax);
        p[o[0]] = q[o[0]] = a; p[o[1]] = q[o[1]] = b; q[ax] = 1;
        const u = at(...p), v = at(...q);
        if (u < 0 !== v < 0) { const t = u / (u - v); c++; for (let m = 0; m < 3; m++) s[m] += p[m] + (q[m] - p[m]) * t; }
      }
    }
    if (c) { vid[id(i, j, k)] = P.length; P.push([lo[0] + (i + s[0] / c) * h, lo[1] + (j + s[1] / c) * h, lo[2] + (k + s[2] / c) * h]); }
  }
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) {
    const u = g[id(i, j, k)] < 0;
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]].forEach((d, ax) => {
      const v = g[id(i + d[0], j + d[1], k + d[2])] < 0; if (u === v) return;
      const b = [(ax + 1) % 3, (ax + 2) % 3], o = [[1, 1], [0, 1], [0, 0], [1, 0]].map((e) => { const q = [i, j, k]; q[b[0]] -= e[0]; q[b[1]] -= e[1]; return vid[id(...q)]; });
      const f = u ? o : [...o].reverse(); I.push(f[0], f[1], f[2], f[0], f[2], f[3]);
    });
  }
  const e = 0.0012;
  const N = P.map(([x, y, z]) => { const v = [sdf(x + e, y, z) - sdf(x - e, y, z), sdf(x, y + e, z) - sdf(x, y - e, z), sdf(x, y, z + e) - sdf(x, y, z - e)]; const l = Math.hypot(...v) || 1; return v.map((c) => c / l); });
  // 把點推回表面，線條比較順
  P.forEach((p, i) => { for (let r = 0; r < 2; r++) { const d = sdf(...p); if (Math.abs(d) < h) for (let m = 0; m < 3; m++) p[m] -= N[i][m] * d * 0.8; } });
  return { P, N, I };
}
const bi = Object.fromEntries(BONES.map((b, i) => [b, i]));
const mix = (o, n, w) => { if (w > 1e-3) o[n] = (o[n] || 0) + w; };
// 從 a 轉到 b，中間經過半角骨 h
const ramp = (o, w, t, a, h, b) => { const u = S(0, 1, t); if (!h) { mix(o, a, w * (1 - u)); mix(o, b, w * u); return; }
  const mid = 1 - Math.abs(2 * u - 1); mix(o, h, w * mid); mix(o, u < 0.5 ? a : b, w * (1 - mid)); };
const R01 = (a, b, x) => Math.min(1, Math.max(0, (x - a) / (b - a)));

function wBody([x, y, z]) {
  const o = {}, s = x >= 0 ? 'L' : 'R', X = Math.abs(x);
  let sh = S(0.105, 0.215, X) * Math.max(S(1.25, 1.33, y), S(0.17, 0.2, X)); if (y < 1.1) sh = 0;
  if (X > 0.36) { ramp(o, 1, R01(0.385, 0.475, X), 'arm' + s, 'hElb' + s, 'fore' + s); if (X > 0.62) { const q = {}; ramp(q, 1, R01(0.645, 0.69, X), 'fore' + s, 'hWri' + s, 'hand' + s); return q; } return o; }
  if (sh > 0) { const mid = 1 - Math.abs(2 * sh - 1); mix(o, 'hSho' + s, mid * 0.85); mix(o, 'clav' + s, mid * 0.15); if (sh > 0.5) mix(o, 'arm' + s, 1 - mid); }
  let tw = sh > 0.5 ? 0 : 1 - (1 - Math.abs(2 * sh - 1)); if (sh === 0) tw = 1;
  if (tw > 0) {
    if (y > 1.45) ramp(o, tw, R01(1.455, 1.515, y), 'neck', null, 'head');
    else if (y > 1.33) ramp(o, tw, R01(1.355, 1.445, y) * S(0.13, 0.06, X), 'chest', null, 'neck');
    else if (y > 1.06) ramp(o, tw, R01(1.06, 1.22, y), 'spine', null, 'chest');
    else if (y > 0.93) ramp(o, tw, R01(0.93, 1.06, y), 'hips', null, 'spine');
    else if (y > 0.6) {
      const t = R01(0.945, 0.775, y), l = S(-0.018, 0.018, x);
      ramp(o, tw * l, t, 'hips', 'hHipL', 'thighL'); ramp(o, tw * (1 - l), t, 'hips', 'hHipR', 'thighR');
    } else if (y > 0.3) ramp(o, tw, R01(0.535, 0.42, y), 'thigh' + s, 'hKne' + s, 'shin' + s);
    else ramp(o, tw, R01(0.12, 0.075, y), 'shin' + s, 'hAnk' + s, 'foot' + s);
  }
  return o;
}
const wHand = (s) => { const k = sgn(s);
  const segs = [{ n: 'hand' + s, a: [0.67 * k, 1.36, 0], b: [0.745 * k, 1.36, 0], r: 0.034 }];
  for (const f of FINGERS) { const d = A(fingerDir(f, k)); for (let i = 0; i < 3; i++) { const a = A(REST[f.n + i + s]); segs.push({ n: f.n + i + s, f: f.n, a, b: a.map((v, m) => v + d[m] * f.len[i]), r: f.r[i] }); } }
  const fs_ = segs.map((g) => cone(g.a, g.b, 0, 0));
  return (p) => { const o = {}, X = Math.abs(p[0]);
    if (X < 0.69) { ramp(o, 1, R01(0.645, 0.69, X), 'fore' + s, 'hWri' + s, 'hand' + s); return o; }
    const d = segs.map((g, i) => Math.max(0.0004, fs_[i](...p) - g.r * 0.55)); let b = 0; d.forEach((v, i) => { if (v < d[b]) b = i; });
    segs.forEach((g, i) => { if (i && b && g.f !== segs[b].f) return; if (i > 1 && !b && !/0[LR]$/.test(g.n)) return; mix(o, g.n, (d[b] / d[i]) ** 2.2); }); return o; }; };

const parts = [];
const body = [];
const both = (f) => SIDES.forEach((s) => f(sgn(s)));
body.push([ell([0, 1.215, 0.0], [0.142, 0.175, 0.1]), 0.05], [ell([0, 1.06, 0.002], [0.112, 0.15, 0.084]), 0.07], [ell([0, 0.925, 0], [0.15, 0.105, 0.1]), 0.07]);
both((k) => body.push([ell([0.068 * k, 0.895, -0.04], [0.082, 0.085, 0.078]), 0.05], [ell([0.062 * k, 1.255, 0.052], [0.066, 0.055, 0.05]), 0.05]));
both((k) => body.push([cone([0.088 * k, 0.86, 0], [0.088 * k, 0.49, 0.004], 0.079, 0.047), 0.045], [cone([0.088 * k, 0.48, 0.004], [0.088 * k, 0.07, -0.004], 0.0455, 0.029), 0.006], [ell([0.09 * k, 0.36, -0.018], [0.041, 0.095, 0.043]), 0.04]));
body.push([cone([0, 1.36, -0.012], [0, 1.52, 0.006], 0.048, 0.043), 0.045]);
both((k) => body.push([cone([0.02 * k, 1.40, -0.012], [0.14 * k, 1.365, -0.004], 0.036, 0.042), 0.05], [ell([0.168 * k, 1.352, 0], [0.047, 0.045, 0.046]), 0.03], [cone([0.17 * k, 1.36, 0], [0.43 * k, 1.36, 0], 0.041, 0.0325), 0.04], [cone([0.43 * k, 1.36, 0], [0.69 * k, 1.36, 0], 0.0326, 0.0225), 0.005]));
body.push([ell([0, 1.592, 0.012], [0.073, 0.094, 0.09]), 0.035], [ell([0, 1.535, 0.043], [0.05, 0.05, 0.046]), 0.05], [cone([0, 1.585, 0.098], [0, 1.557, 0.107], 0.006, 0.0095), 0.016]);
both((k) => body.push([ell([0.074 * k, 1.578, 0.004], [0.008, 0.021, 0.013]), 0.008]));
const bodySdf = union(body);
parts.push({ name: 'body', ...nets(bodySdf, [-0.70, 0.03, -0.16], [0.70, 1.72, 0.16], 0.0115), w: wBody, clip: 1 });
// 頭髮：頭型往外推一層，切出髮線，加一顆丸子
const skull = ell([0, 1.592, 0.012], [0.073, 0.094, 0.09]);
const hair = (x, y, z) => { const shell = skull(x, y, z) - 0.0125;
  const line = Math.max(-(y - 1.632 + 0.25 * Math.max(0, z - 0.02) - 0.5 * Math.abs(x)), z - 0.03 + Math.max(0, 1.6 - y) * 0.9); // 額頭以上，或耳後
  const cap = -smin(-shell, smin(0.5, -Math.min(1.638 - y + Math.abs(x) * 0.25, Math.max(z + 0.012 + (1.62 - y) * 0.35, 1.525 - y)), 0.01) * 1, 0.012);
  return smin(cap, ell([0, 1.665, -0.082], [0.043, 0.041, 0.041])(x, y, z), 0.016); };
parts.push({ name: 'hair', ...nets(hair, [-0.13, 1.48, -0.16], [0.13, 1.74, 0.14], 0.006), w: () => ({ head: 1 }) });
for (const s of SIDES) { const k = sgn(s), L = [];
  L.push([cone([0.66 * k, 1.36, 0], [0.70 * k, 1.36, 0], 0.0245, 0.025), 0.03]);
  L.push([ell([0.722 * k, 1.3595, 0.0], [0.05, 0.0165, 0.041]), 0.026]);
  for (const f of FINGERS) { const d = A(fingerDir(f, k)); for (let i = 0; i < 3; i++) { const a = A(REST[f.n + i + s]); if (f.n !== 'th' && i === 0) a[0] -= 0.016 * k; const a0 = A(REST[f.n + i + s]); L.push([cone(a, a0.map((v, m) => v + d[m] * f.len[i]), f.r[i], f.r[Math.min(2, i + 1)]), i ? 0.0012 : 0.005]); } }
  const x0 = 0.652 * k, x1 = 0.875 * k;
  parts.push({ name: 'hand' + s, ...nets(union(L), [Math.min(x0, x1), 1.30, -0.085], [Math.max(x0, x1), 1.41, 0.125], 0.0031), w: wHand(s) });
}
for (const s of SIDES) { const k = sgn(s), x = 0.088 * k;
  const up = union([[cone([x, 0.105, -0.004], [x, 0.06, -0.012], 0.036, 0.038), 0.03], [cone([x, 0.036, -0.03], [x + 0.004 * k, 0.034, 0.1], 0.036, 0.0395), 0.03], [cone([x + 0.004 * k, 0.032, 0.1], [x + 0.002 * k, 0.026, 0.155], 0.0395, 0.031), 0.006]]);
  const shoe = (X, Y, Z) => Math.max(up(X, Y, Z), -Y + 0.0005, Y - 0.128);
  parts.push({ name: 'shoe' + s, ...nets(shoe, [x - 0.07, -0.02, -0.1], [x + 0.07, 0.15, 0.21], 0.0055), w: ([, y, z]) => { const o = {}; if (y > 0.09) { ramp(o, 1, R01(0.135, 0.09, y), 'shin' + s, 'hAnk' + s, 'foot' + s); return o; } ramp(o, 1, R01(0.105, 0.145, z), 'foot' + s, null, 'toe' + s); return o; } });
}
const head = [], bufs = []; let off = 0;
const push = (ta) => { const b = Buffer.from(ta.buffer, ta.byteOffset, ta.byteLength); const pad = (4 - (b.length % 4)) % 4; bufs.push(b, Buffer.alloc(pad)); const o = off; off += b.length + pad; return o; };
for (const m of parts) { const n = m.P.length, si = new Uint8Array(n * 4), sw = new Uint8Array(n * 4);
  m.P.forEach((p, i) => { const e = Object.entries(m.w(p)).sort((a, b) => b[1] - a[1]).slice(0, 4), t = e.reduce((a, v) => a + v[1], 0); let left = 255; e.forEach(([b, w], j) => { if (!(b in bi)) throw b; si[i * 4 + j] = bi[b]; const q = j === e.length - 1 ? left : Math.min(left, Math.round((w / t) * 255)); sw[i * 4 + j] = q; left -= q; }); if (!e.length) throw new Error('no weight ' + p); });
  if (n > 65535) throw n;
  head.push({ name: m.name, n, ni: m.I.length, p: push(Int16Array.from(m.P.flat().map((v) => Math.round(v * 16000)))), nn: push(Int8Array.from(m.N.flatMap((v) => [...v.map((c) => Math.round(c * 127)), 0]))), si: push(si), sw: push(sw), i: push(Uint16Array.from(m.I)) }); console.log(m.name, n, m.I.length / 3); }
let h = JSON.stringify(head); while ((h.length + 4) % 4) h += ' ';
const l = Buffer.alloc(4); l.writeUInt32LE(h.length);
fs.writeFileSync(new URL('../body.bin', import.meta.url), Buffer.concat([l, Buffer.from(h), ...bufs]));
console.log(((off + h.length) / 1024).toFixed(0) + ' KB');
