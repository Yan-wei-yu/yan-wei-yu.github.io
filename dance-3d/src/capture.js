// 影片轉 3D：在使用者自己的瀏覽器裡用 MediaPipe 抓骨架，影片不會上傳到任何地方。
import { Vector3, Quaternion } from 'three';
import { align, ik2, Rig, ANKLE, LEN, SIDES, sgn, drop } from './rig.js';

const VER = '1.5.0';
const LIB = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
const MODEL = 'https://storage.googleapis.com/mediapipe-models/holistic_landmarker/holistic_landmarker/float16/latest/holistic_landmarker.task';
export const FPS = 20;
// 每格：身體 33 點、左手 21 點、右手 21 點（xyz），再加左右位移、左手有無、右手有無
export const K = (33 + 42) * 3 + 3;
const LH = 99, RH = 162, RX = 225, HL = 226, HR = 227;

let lm = null;
async function landmarker(note) {
  if (lm) return lm;
  note('下載辨識模型（約 25 MB，第一次才需要）');
  const { FilesetResolver, HolisticLandmarker } = await import(/* @vite-ignore */ `${LIB}/vision_bundle.mjs`);
  const fs = await FilesetResolver.forVisionTasks(`${LIB}/wasm`);
  const opt = (delegate) => ({ baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', minPoseDetectionConfidence: 0.5, minHandLandmarksConfidence: 0.4 });
  try { lm = await HolisticLandmarker.createFromOptions(fs, opt('GPU')); }
  catch { lm = await HolisticLandmarker.createFromOptions(fs, opt('CPU')); }
  return lm;
}
const seek = (v, t) => new Promise((ok, no) => {
  const to = setTimeout(() => { v.removeEventListener('seeked', on); no(new Error('影片讀不到這個時間點')); }, 8000);
  const on = () => { clearTimeout(to); ok(); };
  v.addEventListener('seeked', on, { once: true }); v.currentTime = t;
});
const SW = [0, 4, 5, 6, 1, 2, 3, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15, 18, 17, 20, 19, 22, 21, 24, 23, 26, 25, 28, 27, 30, 29, 32, 31];
let clock = 1;

// crop：上緣切掉的比例；mirrored：影片是鏡像的
// box：只看畫面上的一塊
export const capture = (video, box, o, note, stop) => run({ W: box?.w || video.videoWidth, H: box?.h || video.videoHeight, dur: video.duration, draw: (cx, x, y, ...a) => cx.drawImage(video, x + (box?.x || 0), y + (box?.y || 0), ...a), drive: (...a) => playFile(video, ...a) }, o, note, stop);

// 一邊播 YouTube 一邊抓：畫面來自使用者自己按「分享這個分頁」，只留下動作，不留影片
export async function captureTab(p, box, o, note, stop) {
  let stream;
  try { stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30, displaySurface: 'browser' }, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include', surfaceSwitching: 'exclude' }); }
  catch (e) { if (e.name === 'NotAllowedError') throw new Error('要按「分享」才抓得到畫面。影片只在你的電腦上看，不會傳出去'); throw e; }
  const v = document.createElement('video'); v.muted = true; v.srcObject = stream; let gone = false; stream.getVideoTracks()[0].onended = () => { gone = true; };
  try {
    await v.play(); await new Promise((r) => setTimeout(r, 400));
    const k = v.videoWidth / innerWidth;
    if (Math.abs(v.videoHeight / innerHeight / k - 1) > 0.04) throw new Error('分享的時候要選「這個分頁」，不是整個螢幕或別的視窗');
    const b = box.getBoundingClientRect(), H = 1000, W = (H * b.width) / b.height;
    return await run({ W, H, dur: p.getDuration() || 1e4,
      draw: (cx, x, y, w, h, ...to) => { const q = box.getBoundingClientRect(), s = v.videoWidth / innerWidth, u = (q.height / H) * s; cx.drawImage(v, q.left * s + x * u, q.top * s + y * u, w * u, h * u, ...to); },
      drive: (...a) => playTube(p, v, () => gone, ...a) }, o, note, stop);
  } finally { stream.getTracks().forEach((t) => t.stop()); try { p.pauseVideo(); } catch {} }
}
// 錄使用者分享的另一個分頁（IG），錄到 stop() 或分享結束
export async function recordTab(max) {
  let stream;
  try { stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30, displaySurface: 'browser' }, audio: false, selfBrowserSurface: 'exclude', monitorTypeSurfaces: 'exclude', surfaceSwitching: 'exclude' }); }
  catch (e) { if (e.name === 'NotAllowedError') throw new Error('要選 IG 的分頁，再按「分享」。影片只在你的電腦上看，不會傳出去'); throw e; }
  const tr = stream.getVideoTracks()[0], mime = ['video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find((t) => MediaRecorder.isTypeSupported(t)), r = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 9e6 }), parts = [], t0 = performance.now();
  const stop = () => { if (r.state !== 'inactive') r.stop(); }, to = setTimeout(stop, max * 1000);
  const done = new Promise((ok) => { r.ondataavailable = (e) => e.data.size && parts.push(e.data); r.onstop = () => { clearTimeout(to); stream.getTracks().forEach((t) => t.stop()); ok(performance.now() - t0 > 4000 && parts.length ? new Blob(parts, { type: mime }) : null); }; });
  tr.onended = stop; r.start(1000); return { stop, done, t0 };
}
// 分頁裡只有影片那塊一直在動，用這個找出人在哪
export async function liveBox(v) {
  const W = v.videoWidth, H = v.videoHeight, w = 160, h = Math.max(1, Math.round((w * H) / W)), cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true }), hit = new Uint8Array(w * h), N = 16; cv.width = w; cv.height = h; let prev = null;
  for (let i = 0; i < N; i++) {
    await seek(v, Math.max(0.05, Math.min(v.duration - 0.1, 1 + ((v.duration - 2) * i) / (N - 1)))); cx.drawImage(v, 0, 0, w, h); const d = cx.getImageData(0, 0, w, h).data;
    if (prev) for (let k = 0; k < w * h; k++) if (Math.abs(d[k * 4] - prev[k * 4]) + Math.abs(d[k * 4 + 1] - prev[k * 4 + 1]) + Math.abs(d[k * 4 + 2] - prev[k * 4 + 2]) > 54) hit[k]++;
    prev = d;
  }
  // 最大的一塊連在一起的區域（隔兩格內算連著）
  const on = (k) => hit[k] >= 2, seen = new Uint8Array(w * h); let best = null;
  for (let k = 0; k < w * h; k++) if (on(k) && !seen[k]) {
    const q = [k]; seen[k] = 1; let n = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
    while (q.length) { const c = q.pop(), x = c % w, y = (c / w) | 0; n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const X = x + dx, Y = y + dy, e = Y * w + X; if (X >= 0 && Y >= 0 && X < w && Y < h && !seen[e] && on(e)) { seen[e] = 1; q.push(e); } } }
    if (!best || n > best.n) best = { n, x0, x1, y0, y1 };
  }
  if (!best || best.y1 - best.y0 < h * 0.2) return null;
  const s = W / w, bw = best.x1 - best.x0 + 1, bh = best.y1 - best.y0 + 1, mx = Math.max(2, bw * 0.08), my = Math.max(2, bh * 0.05);
  const x = Math.max(0, (best.x0 - mx) * s), y = Math.max(0, (best.y0 - my) * s), x2 = Math.min(W, (best.x1 + 1 + mx) * s), y2 = Math.min(H, (best.y1 + 1 + my) * s);
  return { x: Math.round(x), y: Math.round(y), w: Math.round(x2 - x), h: Math.round(y2 - y) };
}
// YouTube 會先播廣告，所以只在影片時間真的往前走的時候抓
async function playTube(p, v, gone, start, end, grab, tell, stop, note) {
  note('等 YouTube 開始播，有廣告就按略過'); p.mute(); p.seekTo(start, true); p.setPlaybackRate(0.25); p.playVideo();
  let last = -1, cost = 0.12, rate = 0.25, idle = performance.now(), began = false;
  while (true) {
    if (stop()) return false; if (gone()) throw new Error('分頁分享中斷了，再按一次開始');
    await new Promise((r) => { const t = setTimeout(r, 120); if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(() => { clearTimeout(t); r(); }); });
    const t = p.getCurrentTime(), s = p.getPlayerState();
    if (s === 0 || t >= end - 0.02) { if (began) return true; }
    if (s !== 1 || t < start - 0.3 || t <= last + 0.004) { if (performance.now() - idle > (began ? 20000 : 150000)) throw new Error('YouTube 停住了，按一下影片播放再試一次'); continue; }
    if (last < 0) { last = t; continue; }
    idle = performance.now(); began = true; last = t; const a = performance.now(); grab(t); cost += ((performance.now() - a) / 1000 - cost) * 0.1; tell(t);
    const want = cost < 0.07 ? 0.5 : 0.25; if (want !== rate) { rate = want; p.setPlaybackRate(rate); }
  }
}
async function playFile(video, start, end, grab, tell, stop) {
  await seek(video, start);
  if (video.requestVideoFrameCallback) { // 邊慢慢播邊抓，比一格一格跳快很多
    let cost = 0.09;
    const ok = await new Promise((done, no) => {
      const idle = setInterval(() => { if (stop()) fin(false); }, 300);
      const fin = (v) => { clearInterval(idle); video.onended = null; video.pause(); done(v); };
      const on = (_, meta) => {
        try {
          if (stop()) return fin(false);
          if (meta.mediaTime >= end - 0.01) return fin(true);
          const a = performance.now(); grab(meta.mediaTime); cost += ((performance.now() - a) / 1000 - cost) * 0.15;
          video.playbackRate = Math.max(0.1, Math.min(1, 0.045 / (cost + 0.012)));
          tell(meta.mediaTime); video.requestVideoFrameCallback(on);
        } catch (e) { clearInterval(idle); video.pause(); no(e); }
      };
      video.onended = () => fin(true); video.requestVideoFrameCallback(on); video.playbackRate = 0.4; video.play().catch(no);
    });
    video.playbackRate = 1; return ok;
  }
  for (let t = start; t < end - 0.03; t += 1 / FPS) { if (stop()) return false; await seek(video, t); grab(t); tell(t); await new Promise((r) => setTimeout(r)); }
  return true;
}

async function run(src, { start, len, crop, mirrored }, note, stop) {
  const L = await landmarker(note); len = Math.min(len, src.dur - start);
  const n = Math.max(2, Math.floor(len * FPS)), F = new Float32Array(n * K).fill(NaN);
  const { W, H } = src, top = Math.round(H * crop), h = H - top;
  const s = Math.min(1, 720 / Math.max(W, h)), cv = document.createElement('canvas');
  cv.width = Math.round(W * s); cv.height = Math.round(h * s);
  const cx = cv.getContext('2d');
  const scale = [], got = []; // got：每次抓到的 {t, 一格資料}
  const grab = (t) => {
    src.draw(cx, 0, top, W, h, 0, 0, cv.width, cv.height);
    clock += 34;
    const r = L.detectForVideo(cv, clock), w = r.poseWorldLandmarks?.[0], im = r.poseLandmarks?.[0];
    if (!w || !im) return;
    const f = new Float32Array(K).fill(NaN), m = mirrored ? -1 : 1;
    for (let q = 0; q < 33; q++) { const p = w[mirrored ? SW[q] : q]; f[q * 3] = p.x * m; f[q * 3 + 1] = -p.y; f[q * 3 + 2] = -p.z; }
    const hands = [r.leftHandWorldLandmarks?.[0], r.rightHandWorldLandmarks?.[0]]; if (mirrored) hands.reverse();
    hands.forEach((hd, a) => { const b = a ? RH : LH; f[a ? HR : HL] = hd?.length ? 1 : 0; if (hd?.length) for (let q = 0; q < 21; q++) { f[b + q * 3] = hd[q].x * m; f[b + q * 3 + 1] = -hd[q].y; f[b + q * 3 + 2] = -hd[q].z; } });
    const px = Math.hypot((im[11].x + im[12].x - im[23].x - im[24].x) * cv.width, (im[11].y + im[12].y - im[23].y - im[24].y) * cv.height) / 2;
    const me = Math.hypot(w[11].x + w[12].x - w[23].x - w[24].x, w[11].y + w[12].y - w[23].y - w[24].y) / 2;
    if (px > 4) scale.push(me / px);
    f[RX] = ((im[23].x + im[24].x) / 2 - 0.5) * cv.width * m;
    got.push({ t, f, iw: (Math.abs(im[11].x - im[12].x) * cv.width) / Math.max(4, px) });
  };
  const end = start + len, tell = (t) => { const p = Math.max(0, Math.min(1, (t - start) / len)); note(`抓動作 ${Math.round(p * 100)}%`, p); };
  if (!(await src.drive(start, end, grab, tell, stop, note))) return null;
  // 對齊成固定每秒 20 格
  let seen = 0, g = 0; const iw = new Float32Array(n).fill(NaN); got.sort((a, b) => a.t - b.t);
  for (let i = 0; i < n && got.length; i++) {
    const t = start + i / FPS; while (g + 1 < got.length && got[g + 1].t <= t) g++;
    const a = got[g], b = got[Math.min(g + 1, got.length - 1)], u = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 0;
    if (Math.min(Math.abs(a.t - t), Math.abs(b.t - t)) > 0.25) continue;
    seen++; iw[i] = a.iw + (b.iw - a.iw) * u; for (let q = 0; q < K; q++) { const x = a.f[q], y = b.f[q]; F[i * K + q] = x !== x ? y : y !== y ? x : Math.abs(x - y) > 0.5 && q < 99 ? (u < 0.5 ? x : y) : x + (y - x) * u; }
  }
  if (seen < n * 0.3) throw new Error('大部分畫面抓不到人。換一段全身入鏡的，或調整上面切掉多少');
  scale.sort((a, b) => a - b); const mp = scale[scale.length >> 1] || 0;
  const xs = []; for (let i = 0; i < n; i++) if (F[i * K + RX] === F[i * K + RX]) xs.push(F[i * K + RX]);
  xs.sort((a, b) => a - b); const mid = xs[xs.length >> 1];
  for (let i = 0; i < n; i++) F[i * K + RX] = (F[i * K + RX] - mid) * mp;
  unflip(F, n, iw);
  return { fps: FPS, n, data: pack(clean(F, n)) };
}

// 辨識模型偶爾會把正面看成背面（左右標反、前後深度相反）。真的轉身時肩膀會先變窄，沒變窄就翻面的是看錯。
export function turnFrame(F, o) {
  for (let j = 0; j < 33; j++) if (SW[j] >= j) for (let c = 0; c < 3; c++) { const a = o + j * 3 + c, b = o + SW[j] * 3 + c, t = F[a]; F[a] = F[b]; F[b] = t; }
  for (let j = 0; j < 33; j++) F[o + j * 3 + 2] *= -1;
  for (let c = 0; c < 63; c++) { const t = F[o + LH + c]; F[o + LH + c] = F[o + RH + c]; F[o + RH + c] = t; }
  const t = F[o + HL]; F[o + HL] = F[o + HR]; F[o + HR] = t;
}
// iw：畫面上看到的肩寬，比模型猜的 3D 肩寬可靠
export function unflip(F, n, iw) {
  const w = []; for (let i = 0; i < n; i++) { const o = i * K; w.push((F[o + 33] - F[o + 36] + (F[o + 69] - F[o + 72]) * 1.4) / 2); }
  const wide = w.filter((v) => v === v).map(Math.abs).sort((a, b) => a - b), med = wide[Math.floor(wide.length * 0.6)] || 0;
  const vis = iw ? Array.from(iw) : w.map(Math.abs), vs = vis.filter((v) => v === v).sort((a, b) => a - b), vm = vs[Math.floor(vs.length * 0.6)] || 0;
  let face = 1, prev = 0, flips = 0; const R = Math.round(FPS * 0.3);
  for (let i = 0; i < n; i++) {
    if (w[i] !== w[i]) continue;
    if (Math.abs(w[i]) < med * 0.4) { if (iw && vis[i] > vm * 0.6) F.fill(NaN, i * K, i * K + 99); continue; } // 正在翻錯的過渡格，丟掉
    const s = Math.sign(w[i]);
    if (prev && s !== prev) { let thin = 0; for (let j = Math.max(0, i - R); j <= Math.min(n - 1, i + R); j++) if (vis[j] < vm * 0.42) thin++; if (thin >= 2) face = -face; }
    prev = s; if (s !== face) { turnFrame(F, i * K); flips++; }
  }
  return flips;
}

// 補洞、平滑
export function clean(F, n) {
  for (let c = 0; c < K; c++) {
    if (c >= HL) { for (let i = 0; i < n; i++) if (!(F[i * K + c] >= 0)) F[i * K + c] = 0; continue; }
    let last = -1;
    for (let i = 0; i < n; i++) if (F[i * K + c] === F[i * K + c]) {
      const v = F[i * K + c], u = last < 0 ? v : F[last * K + c];
      for (let j = last + 1; j < i; j++) F[j * K + c] = last < 0 ? v : u + ((v - u) * (j - last)) / (i - last);
      last = i;
    }
    for (let j = last + 1; j < n; j++) F[j * K + c] = last < 0 ? 0 : F[last * K + c];
  }
  const G = new Float32Array(F.length), w = [0.38, 0.24, 0.07];
  for (let i = 0; i < n; i++) for (let c = 0; c < K; c++) { let s = 0, t = 0; const r = c >= HL ? 4 : 2; for (let d = -r; d <= r; d++) { const j = Math.min(n - 1, Math.max(0, i + d)), q = c >= HL ? 1 : w[Math.abs(d)]; s += F[j * K + c] * q; t += q; } G[i * K + c] = s / t; }
  return G;
}
export const pack = (F) => Int16Array.from(F, (v) => Math.max(-32000, Math.min(32000, Math.round(v * 8000))));

const XX = new Vector3(1, 0, 0), YY = new Vector3(0, 1, 0), FZ = new Vector3(0, 0, 1);
const SWAY = 0.45;
const PITCH = new Quaternion().setFromAxisAngle(XX, -0.1);
const ang = (a, b) => (a.angleTo(b) * 180) / Math.PI;
const SOLE = [[-ANKLE, -0.05], [-ANKLE, 0.17]];
// 把一格骨架點套到人物上；fix：整支舞算好的身體位置和腳掌落點，讓腳踩穩不滑
export function solve(rig, g, fix) {
  const P = (i) => new Vector3(g[i * 3], g[i * 3 + 1], g[i * 3 + 2]), mid = (a, b) => P(a).add(P(b)).multiplyScalar(0.5);
  const up = mid(11, 12).sub(mid(23, 24)), q = () => new Quaternion();
  const hipQ = align(YY, XX, up, P(23).sub(P(24)), q()), chQ = align(YY, XX, up, P(11).sub(P(12)), q());
  // 骨盆和胸口不是一整塊：身體往旁邊倒、肩膀還是平的時候，腰會折，骨盆斜得更多，胸口斜得少
  const sl = P(11).sub(P(12)).applyQuaternion(chQ.clone().invert()), sway = Math.max(-0.5, Math.min(0.5, Math.atan2(sl.y, sl.x))) * SWAY;
  chQ.multiply(q().setFromAxisAngle(FZ, sway)); hipQ.multiply(q().setFromAxisAngle(FZ, -sway));
  const face = P(0).sub(mid(7, 8)), hdQ = align(XX, FZ, P(7).sub(P(8)), face, q()).multiply(PITCH);
  rig.body(fix ? fix.root : new Vector3(g[RX], 0.92, 0), hipQ, chQ, hdQ);
  const fwd = FZ.clone().applyQuaternion(chQ), hf = FZ.clone().applyQuaternion(hipQ);
  for (const s of SIDES) {
    const a = s === 'L' ? 0 : 1, k = sgn(s);
    const u = P(13 + a).sub(P(11 + a)).normalize(), f = P(15 + a).sub(P(13 + a)).normalize();
    const uy = u.clone().applyQuaternion(chQ.clone().invert()).y; rig.clav(s, Math.max(-0.05, uy) * 0.4 + drop(uy), 0.05);
    const bend = f.clone().addScaledVector(u, -f.dot(u)).addScaledVector(fwd, 0.12).add(new Vector3(0, 0.05, 0));
    const have = g[HL + a]; let fd, pn, curl = [0.2, 0.16, 0.2, 0.26, 0.3, 0.2];
    const side = (x, y) => (k > 0 ? x.clone().cross(y) : y.clone().cross(x)).normalize();
    const pf = P(17 + a).add(P(19 + a)).multiplyScalar(0.5).sub(P(15 + a)).normalize();
    fd = pf; pn = side(pf, P(19 + a).sub(P(17 + a)));
    if (have > 0.2) {
      const b = (a ? RH : LH) / 3, h = (i) => P(b + i), d = (i, j) => h(j).sub(h(i));
      const hf2 = d(0, 9).normalize(), w = Math.min(1, (have - 0.2) * 2);
      const pn2 = side(hf2, d(17, 5)); fd = pf.clone().lerp(hf2, w).normalize(); pn = pn.lerp(pn2, w).normalize();
      const c = [Math.min(1, Math.max(0, (ang(d(1, 2), d(2, 3)) + ang(d(2, 3), d(3, 4)) - 15) / 85))];
      for (const m of [5, 9, 13, 17]) { const v0 = d(0, m), v1 = d(m, m + 1), v2 = d(m + 1, m + 2), v3 = d(m + 2, m + 3); c.push(Math.min(1, Math.max(0, (ang(v0, v1) + ang(v1, v2) + ang(v2, v3) - 14) / 225))); }
      c.push(0.45 + (Math.min(45, ang(d(5, 6), d(17, 18))) - 20) / 28);
      curl = curl.map((v, i) => v + (c[i] - v) * w);
    }
    // 手腕最多彎 80 度
    const over = fd.angleTo(f); if (over > 1.4) fd = fd.lerp(f, 1 - 1.4 / over).normalize();
    rig.arm(s, u, f, bend.normalize(), fd, pn); rig.fingers(s, curl);
    const tu = P(25 + a).sub(P(23 + a)).normalize(), tl = P(27 + a).sub(P(25 + a)).normalize();
    const kb = tl.clone().addScaledVector(tu, -tl.dot(tu)).addScaledVector(hf, -0.15).normalize();
    const ft = align(FZ, YY, P(31 + a).sub(P(29 + a)), tl.clone().negate().addScaledVector(YY, 0.6), q());
    if (fix) { // 腳踩在算好的位置上，膝蓋方向照原本的
      const c = fix.c[a], y = align(YY, FZ, YY, new Vector3(0, 0, 1).applyQuaternion(ft).setY(0), q()); ft.slerp(y, c * Math.max(0, 1 - ft.angleTo(y) / 0.6));
      const S = rig.p['thigh' + s], T = fix.foot[a].clone(), E = new Vector3(), pl = ik2(S, T, LEN.thigh, LEN.shin, kb.clone().negate(), E);
      rig.leg(s, E.clone().sub(S).normalize(), T.sub(E).normalize(), pl.negate(), ft, ft);
    } else rig.leg(s, tu, tl, kb, ft, ft);
  }
  if (!fix) { const lo = Math.min(sole(rig, 'L'), sole(rig, 'R')); for (const n in rig.p) rig.p[n].y -= lo; }
  rig.finish();
}
const tv = new Vector3();
const sole = (rig, s) => Math.min(...SOLE.map(([y, z]) => tv.set(0, y, z).applyQuaternion(rig.q['foot' + s]).y + rig.p['foot' + s].y));
const gauss = (a, r) => { const n = a.length, o = new Float64Array(n), k = Math.ceil(r * 2.5); for (let i = 0; i < n; i++) { let s = 0, t = 0; for (let d = -k; d <= k; d++) { const w = Math.exp(-0.5 * (d / r) ** 2); s += a[Math.min(n - 1, Math.max(0, i + d))] * w; t += w; } o[i] = s / t; } return o; };
export class Captured {
  constructor(o) { this.o = o; this.dur = (o.n - 1) / o.fps; this.g = new Float32Array(K); this.fix = { root: new Vector3(), foot: [new Vector3(), new Vector3()], c: [0, 0] }; this.plan(); }
  // 先把整支看過一遍：哪隻腳踩著地，身體就相對那隻腳移動；踩著的時候腳掌釘住
  plan() {
    const { n, fps, data } = this.o, r = new Rig(), g = this.g, A = () => new Float64Array(n), rel = [[A(), A(), A()], [A(), A(), A()]], h = [A(), A()], rx = A();
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < K; c++) g[c] = data[i * K + c] / 8000; rx[i] = g[RX]; g[RX] = 0; solve(r, g);
      SIDES.forEach((s, a) => { const f = r.p['foot' + s]; rel[a][0][i] = f.x; rel[a][1][i] = f.y - r.p.hips.y; rel[a][2][i] = f.z; h[a][i] = sole(r, s) - r.p.hips.y; });
    }
    const low = Float64Array.from(h[0], (v, i) => Math.min(v, h[1][i])), hy = gauss(low, fps * 0.05);
    const wt = (a, i) => Math.exp(-Math.max(0, h[a][i] - low[i]) / 0.018) + 1e-3, go = (ax, tgt, dir) => { // 正著、倒著各算一次再平均，不會慢半拍
      const p = A(); let q = dir > 0 ? 0 : n - 1; p[q] = tgt[q];
      for (let m = 1; m < n; m++) { const i = q + dir, w0 = Math.min(wt(0, i), wt(0, q)), w1 = Math.min(wt(1, i), wt(1, q)), v = -(w0 * (rel[0][ax][i] - rel[0][ax][q]) + w1 * (rel[1][ax][i] - rel[1][ax][q])) / (w0 + w1); p[i] = p[q] + v; p[i] += (tgt[i] - p[i]) / (fps * 1.6); q = i; } return p; };
    const zero = A(), bx = go(0, rx, 1), fx = go(0, rx, -1), bz = go(2, zero, 1), fz = go(2, zero, -1);
    const R = this.R = [gauss(bx.map((v, i) => (v + fx[i]) / 2), fps * 0.04), Float64Array.from(hy, (v) => -v), gauss(bz.map((v, i) => (v + fz[i]) / 2), fps * 0.04)];
    this.F = [0, 1].map((a) => {
      const w = [0, 1, 2].map((x) => Float64Array.from(rel[a][x], (v, i) => v + R[x][i])), up = Float64Array.from(h[a], (v, i) => v + R[1][i]), on = new Uint8Array(n);
      for (let i = 0; i < n; i++) { const p = Math.max(0, i - 1), q = Math.min(n - 1, i + 1), v = (Math.hypot(w[0][q] - w[0][p], w[2][q] - w[2][p]) * fps) / Math.max(1, q - p); on[i] = up[i] < 0.03 && v < 0.42 ? 1 : 0; }
      const minOn = Math.round(fps * 0.12); let spans = [];
      for (let i = 0; i < n; i++) if (on[i]) { let j = i; while (j + 1 < n && on[j + 1]) j++; if (j - i + 1 >= minOn) spans.push([i, j]); i = j; }
      const off = [A(), A()], c = A(); let last = null;
      const mid = (x, i, j) => { const s = Array.from(w[x].subarray(i, j + 1)).sort((p, q) => p - q); return s[s.length >> 1]; };
      for (const [i, j] of spans) { // 一段踩地太久、位置慢慢漂，就分成幾段落點
        const ax = mid(0, i, j), az = mid(2, i, j);
        for (let k = i; k <= j; k++) { let dx = ax - w[0][k], dz = az - w[2][k]; const m = Math.hypot(dx, dz), s = m > 0.07 ? 0.07 / m : 1; off[0][k] = dx * s; off[1][k] = dz * s; c[k] = 1; }
        const s0 = last === null ? 0 : last; for (let k = s0 + (last === null ? 0 : 1); k < i; k++) { const u = last === null ? 1 : (k - last) / (i - last), e = u * u * (3 - 2 * u); for (const x of [0, 1]) off[x][k] = (last === null ? 0 : off[x][last]) * (1 - e) + off[x][i] * e; }
        last = j;
      }
      if (last !== null) for (let k = last + 1; k < n; k++) for (const x of [0, 1]) off[x][k] = off[x][last];
      const sm = off.map((v) => gauss(v, fps * 0.03)), cs = gauss(c, fps * 0.05), y = A();
      for (let i = 0; i < n; i++) y[i] = w[1][i] + Math.max(0, -up[i]) * 1 - cs[i] * Math.max(0, up[i]) * 0.9;
      return { x: w[0].map((v, i) => v + sm[0][i]), y: gauss(y, fps * 0.03), z: w[2].map((v, i) => v + sm[1][i]), c: cs };
    });
  }
  pose(t, rig) {
    const { n, fps, data } = this.o, x = Math.max(0, Math.min(n - 1.001, t * fps)), i = Math.floor(x), u = x - i, i0 = Math.max(0, i - 1), i2 = i + 1, i3 = Math.min(n - 1, i + 2);
    // 四點 B 樣條：速度也連續，慢速播放不會一格一格
    const a = (1 - u) ** 3 / 6, b = (3 * u ** 3 - 6 * u * u + 4) / 6, d = (-3 * u ** 3 + 3 * u * u + 3 * u + 1) / 6, e = u ** 3 / 6, at = (v) => v[i0] * a + v[i] * b + v[i2] * d + v[i3] * e;
    for (let c = 0; c < K; c++) this.g[c] = (data[i0 * K + c] * a + data[i * K + c] * b + data[i2 * K + c] * d + data[i3 * K + c] * e) / 8000;
    const f = this.fix; f.root.set(at(this.R[0]), at(this.R[1]), at(this.R[2])); this.F.forEach((v, k) => { f.foot[k].set(at(v.x), at(v.y), at(v.z)); f.c[k] = at(v.c); });
    solve(rig, this.g, f);
  }
}

// 存在這台裝置的瀏覽器裡
const db = () => new Promise((ok, no) => { const r = indexedDB.open('slow-dance', 1); r.onupgradeneeded = () => r.result.createObjectStore('d', { keyPath: 'id' }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const tx = async (mode, f) => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction('d', mode), r = f(t.objectStore('d')); t.oncomplete = () => { d.close(); ok(r.result); }; t.onerror = t.onabort = () => { d.close(); no(t.error); }; }); };
export const store = { all: () => tx('readonly', (s) => s.getAll()), put: (o) => tx('readwrite', (s) => s.put(o)), del: (id) => tx('readwrite', (s) => s.delete(id)) };
export function toFile(o) { let b = ''; const u = new Uint8Array(o.data.buffer, o.data.byteOffset, o.data.byteLength); for (let i = 0; i < u.length; i += 8192) b += String.fromCharCode(...u.subarray(i, i + 8192)); return JSON.stringify({ kind: 'slow-dance', v: 1, name: o.name, fps: o.fps, n: o.n, yt: o.yt, start: o.start, mirrored: o.mirrored, data: btoa(b) }); }
export function fromFile(txt) { const j = JSON.parse(txt); const n = j.n | 0; if (j.kind !== 'slow-dance' || !(n > 1) || !(j.fps > 0)) throw new Error('這不是慢慢跳的動作檔'); const u = Uint8Array.from(atob(j.data), (c) => c.charCodeAt(0)); if (u.length !== n * K * 2) throw new Error('動作檔不完整'); return { name: String(j.name || '匯入的舞').slice(0, 40), fps: +j.fps, n, yt: /^[\w-]{11}$/.test(j.yt) ? j.yt : undefined, start: +j.start || 0, mirrored: !!j.mirrored, data: new Int16Array(u.buffer) }; }
