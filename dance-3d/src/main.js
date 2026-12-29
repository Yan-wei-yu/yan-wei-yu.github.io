import * as T from 'three';
import { BONES, restOf, Rig } from './rig.js';
import { parseBody, SCALE } from './mesh.js';
import { DANCES } from './dances.js';
import { player, ytId } from './yt.js';
import { capture, captureTab, Captured, store, toFile, fromFile, turnFrame, K } from './capture.js';

const $ = (i) => document.getElementById(i);
const COL = { R: 0xff7a45, L: 0x38d9a9, skin: 0xf3e7da, hair: 0x231d3d, suit: 0x171c4f, stage: 0x2b3bb8 };

// ── 舞台 ──
const cv = $('cv'); let gl;
try { gl = new T.WebGLRenderer({ canvas: cv, antialias: true }); }
catch (e) { $('load').textContent = '這個瀏覽器沒有開 3D 繪圖（WebGL），換 Chrome 或 Safari 再開一次。'; throw e; }
gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFShadowMap; gl.setPixelRatio(Math.min(2, devicePixelRatio));
const scene = new T.Scene(); scene.background = new T.Color(COL.stage); 
scene.add(new T.HemisphereLight(0xffffff, 0x6a76e0, 1.9));
const sun = new T.DirectionalLight(0xfff1e2, 2.5); sun.position.set(1.6, 4.2, 3.2); sun.castShadow = true;
sun.shadow.mapSize.set(1536, 1536); Object.assign(sun.shadow.camera, { left: -1.8, right: 1.8, top: 2.2, bottom: -1.2, near: 1, far: 9 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.02; sun.shadow.radius = 5; scene.add(sun, sun.target);
const rim = new T.DirectionalLight(0x9fb0ff, 1.5); rim.position.set(-2.5, 2.5, -3); scene.add(rim);
const pool = document.createElement('canvas'); pool.width = pool.height = 256; { const x = pool.getContext('2d'), g = x.createRadialGradient(128, 128, 30, 128, 128, 127); g.addColorStop(0, '#fff'); g.addColorStop(0.45, '#999'); g.addColorStop(1, '#000'); x.fillStyle = g; x.fillRect(0, 0, 256, 256); }
const floor = new T.Mesh(new T.CircleGeometry(4.6, 64), new T.MeshStandardMaterial({ color: 0x3f50d6, roughness: 0.95, transparent: true, alphaMap: new T.CanvasTexture(pool) })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
{ // 地上的定位膠帶
  const m = new T.MeshBasicMaterial({ color: 0x8794ff }), tape = (w, h, x, z, r = 0) => { const t = new T.Mesh(new T.PlaneGeometry(w, h), m); t.rotation.set(-Math.PI / 2, 0, r); t.position.set(x, 0.002, z); scene.add(t); };
  tape(0.22, 0.022, 0, 0, Math.PI / 4); tape(0.22, 0.022, 0, 0, -Math.PI / 4);
  tape(2.4, 0.018, 0, 0.62); for (const x of [-1.2, -0.6, 0.6, 1.2]) tape(0.018, 0.12, x, 0.62);
}
const dancer = new T.Group(); scene.add(dancer);
const rig = new Rig(); rig.finish();
const bones = BONES.map((n) => { const b = new T.Bone(); b.name = n; b.position.copy(restOf(n)); dancer.add(b); return b; });
function suitMat() {
  const m = new T.MeshStandardMaterial({ color: COL.skin, roughness: 0.62 });
  m.onBeforeCompile = (s) => {
    s.uniforms.suit = { value: new T.Color(COL.suit) };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vB;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvB = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vB; uniform vec3 suit;').replace('#include <color_fragment>', `#include <color_fragment>
      float ax = abs(vB.x);
      float neck = ax < .085 ? (vB.z > 0. ? 1.315 : 1.36) + pow(ax / .085, 4.) * .11 : 1.5;
      float arm = mix(.2, .158, smoothstep(1.2, 1.28, vB.y)) - max(0., vB.y - 1.28) * .38;
      float a = min(vB.y - 1.118, min(neck - vB.y, arm - ax));
      float b = min(vB.y - .735, 1.004 - vB.y);
      float d = max(a, b), w = fwidth(d) + 1e-5;
      diffuseColor.rgb = mix(diffuseColor.rgb, suit, smoothstep(-w, w, d));`);
  };
  return m;
}
const ready = fetch('body.bin').then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).then((ab) => {
  const mats = { body: suitMat(), hair: new T.MeshStandardMaterial({ color: COL.hair, roughness: 0.5 }) };
  for (const s of 'LR') mats['hand' + s] = mats['shoe' + s] = new T.MeshStandardMaterial({ color: COL[s], roughness: 0.55 });
  dancer.updateMatrixWorld(true);
  const sk = new T.Skeleton(bones, BONES.map((n) => new T.Matrix4().makeTranslation(...restOf(n).clone().negate())));
  for (const p of parseBody(ab)) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(Float32Array.from(p.pos, (v) => v * SCALE), 3));
    const nor = new Float32Array(p.n * 3); for (let i = 0; i < p.n; i++) for (let j = 0; j < 3; j++) nor[i * 3 + j] = p.nor[i * 4 + j] / 127;
    g.setAttribute('normal', new T.BufferAttribute(nor, 3));
    g.setAttribute('skinIndex', new T.BufferAttribute(p.si, 4)); g.setAttribute('skinWeight', new T.BufferAttribute(p.sw, 4, true));
    g.setIndex(new T.BufferAttribute(p.idx, 1));
    const m = new T.SkinnedMesh(g, mats[p.name]); m.castShadow = m.receiveShadow = true; m.frustumCulled = false;
    dancer.add(m); m.bind(sk, new T.Matrix4());
  }
  $('load').hidden = true;
}).catch((e) => { console.error(e); $('load').textContent = '人物載入失敗，請重新整理。'; });

// ── 狀態 ──
let busy = false;
const st = { t: 0, on: false, speed: 1, view: 'full', yaw: 0, pitch: 0.06, zoom: 1, mirror: true, beat: true, loop: -1, cur: null };
let list = [];
const wrap = (d) => { const m = d.motion, k = 60 / m.bpm; return { id: d.id, name: d.name, beatLen: k, dur: m.total * k, pose: (t) => m.pose(t / k, rig),
  sections: m.sections.map((s, i) => ({ ...s, tag: i ? String(i) : '', a: i ? (s.b0 - 0.5) * k : 0, b: (s.b1 - 0.5) * k, t0: s.b0 * k })) }; };
const wrapCap = (o) => { const c = new Captured(o), S = 5, n = Math.max(1, Math.round(c.dur / S)), w = c.dur / n;
  return { id: o.id, name: o.name, raw: o, dur: c.dur, pose: (t) => c.pose(t, rig), step: 0.25, sections: Array.from({ length: n }, (_, i) => ({ name: `第 ${i + 1} 段`, tip: '先用 0.5× 看清楚，再放大手或腳。', tag: String(i + 1), a: i * w, b: (i + 1) * w, t0: i * w, cues: [] })) }; };
const secAt = (t) => { const S = st.cur.sections; let i = S.length - 1; while (i > 0 && t < S[i].a - 1e-4) i--; return i; };

// ── 鏡頭 ──
const main = new T.PerspectiveCamera(30, 1, 0.05, 40), side = new T.PerspectiveCamera(30, 0.75, 0.05, 40);
const foc = { p: new T.Vector3(0, 0.9, 0), r: 1.1, on: false }, fbody = { p: new T.Vector3(0, 0.9, 0), r: 1.1 };
const mx = (v) => { if (st.mirror) v.x *= -1; return v; };
function want(view) {
  const p = rig.p, m = (a, b) => p[a].clone().add(p[b]).multiplyScalar(0.5);
  if (view === 'R' || view === 'L') return { p: mx(m('md0' + view, 'hand' + view)), r: 0.215 };
  if (view === 'hands') { const c = m('md0R', 'md0L'); return { p: mx(c), r: Math.max(0.24, p.md0R.distanceTo(p.md0L) / 2 + 0.17) }; }
  if (view === 'feet') { const c = m('toeR', 'toeL'); c.y = Math.min(0.32, c.y * 0.6 + 0.14); return { p: mx(c), r: Math.max(0.33, p.toeR.distanceTo(p.toeL) / 2 + 0.24) }; }
  return { p: mx(new T.Vector3(p.hips.x * 0.75, 1.0, p.hips.z * 0.5)), r: 1.12 };
}
function ease(f, w, dt, k) { if (!f.on) { f.p.copy(w.p); f.r = w.r; f.on = true; return; } const a = 1 - Math.exp(-dt / k); f.p.lerp(w.p, a); f.r += (w.r - f.r) * a; }
function aim(cam, f, aspect, zoom, pitch) {
  cam.aspect = aspect; const v = Math.tan((cam.fov * Math.PI) / 360), d = (f.r / zoom) / (v * Math.min(1, aspect * (f.r > 0.9 ? 1.32 : 1))) ;
  const P = f.r < 0.9 ? pitch + 0.1 : pitch;
  cam.position.set(f.p.x + Math.sin(st.yaw) * Math.cos(P) * d, Math.max(0.05, f.p.y + Math.sin(P) * d), f.p.z + Math.cos(st.yaw) * Math.cos(P) * d); cam.lookAt(f.p); cam.updateProjectionMatrix();
}

// ── 節拍聲 ──
let ac = null, nextTick = 0;
function hit(when, i) {
  const g = ac.createGain(); g.connect(ac.destination); const n = ((i % 8) + 8) % 8;
  if (i % 1 === 0 && n % 2 === 0) { const o = ac.createOscillator(); o.frequency.setValueAtTime(n === 0 ? 170 : 130, when); o.frequency.exponentialRampToValueAtTime(48, when + 0.12); g.gain.setValueAtTime(n === 0 ? 0.75 : 0.55, when); g.gain.exponentialRampToValueAtTime(0.001, when + 0.2); o.connect(g); o.start(when); o.stop(when + 0.22); return; }
  const len = i % 1 ? 0.03 : 0.12, b = ac.createBuffer(1, ac.sampleRate * len, ac.sampleRate), d = b.getChannelData(0); for (let j = 0; j < d.length; j++) d[j] = (Math.random() * 2 - 1) * (1 - j / d.length) ** 2;
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(); f.type = i % 1 ? 'highpass' : 'bandpass'; f.frequency.value = i % 1 ? 7000 : 1700; s.buffer = b; g.gain.value = i % 1 ? 0.12 : 0.6; s.connect(f).connect(g); s.start(when);
}
function ticks() {
  const c = st.cur; if (!c.beatLen || !st.beat || !ac || !st.on) return;
  const pos = (st.t / c.beatLen) * 2, rate = (st.speed / c.beatLen) * 2; if (nextTick < pos - 0.2 || nextTick > pos + 6) nextTick = Math.ceil(pos);
  const end = (st.loop >= 0 ? c.sections[st.loop].b : c.dur) / c.beatLen * 2;
  while ((nextTick - pos) / rate < 0.12) { if (nextTick < end) hit(ac.currentTime + Math.max(0, (nextTick - pos) / rate), nextTick / 2 + 4); nextTick++; }
}

// ── 播放 ──
const vid = $('vid'); let wake = null;
// 有 YouTube 原曲的舞：聲音開著時，時間跟著 YouTube 走
let tube = null, tubeFor = null;
const useTube = () => tube && tubeFor === st.cur && st.beat;
async function openTube(c) {
  try { tube?.destroy(); } catch {} tube = tubeFor = null; $('otube').textContent = ''; $('orig').hidden = !c.raw?.yt; if (!c.raw?.yt) return;
  $('ocap').textContent = '原曲從 YouTube 播，有廣告會先等它播完。關掉聲音就不跟 YouTube，重複練比較順。';
  try { const p = await player($('otube'), c.raw.yt, c.raw.start); if (st.cur !== c) { p.destroy(); return; } tube = p; tubeFor = c; p.setPlaybackRate(st.speed); p.oops = (e) => { $('ocap').textContent = e.message; tubeFor = null; }; }
  catch (e) { if (st.cur === c) $('ocap').textContent = e.message; }
}
let hold = 0;
function setOn(on) {
  if (on && st.t >= st.cur.dur - 0.05) jump(0);
  st.on = on; $('pi').setAttribute('d', on ? 'M6.5 4.5h4v15h-4zM13.5 4.5h4v15h-4z' : 'M7 4.5v15l12.5-7.5z'); $('play').setAttribute('aria-label', on ? '暫停' : '播放');
  if (on) { ac ||= new (window.AudioContext || window.webkitAudioContext)(); ac.resume(); nextTick = Math.ceil((st.t / (st.cur.beatLen || 1)) * 2 - 0.05); navigator.wakeLock?.request('screen').then((w) => { if (st.on) wake = w; else w.release(); }).catch(() => {}); }
  else { wake?.release().catch(() => {}); wake = null; }
  if (st.cur.url) { vid.playbackRate = st.speed; if (on) vid.play().catch(() => {}); else vid.pause(); }
  if (tube && tubeFor === st.cur) { if (on && st.beat) { tube.setPlaybackRate(st.speed); tube.seekTo(st.t + st.cur.raw.start, true); tube.playVideo(); } else tube.pauseVideo(); }
}
function jump(t) { st.t = Math.max(0, Math.min(st.cur.dur, t)); nextTick = Math.ceil((st.t / (st.cur.beatLen || 1)) * 2 - 0.05); if (st.cur.url) vid.currentTime = st.t + (st.cur.raw.start || 0); if (useTube() && st.on) { tube.seekTo(st.t + st.cur.raw.start, true); hold = performance.now() + 900; } }
function step(d) { setOn(false); const c = st.cur, k = c.beatLen || c.step; jump((d > 0 ? Math.floor(st.t / k + 0.02) + 1 : Math.ceil(st.t / k - 0.02) - 1) * k); }
function setLoop(i) { st.loop = i; if (i >= 0) { const s = st.cur.sections[i]; if (st.t < s.a || st.t > s.b) jump(s.a); } ui(); }

// ── 介面 ──
const press = (box, k, v) => box.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset[k] === String(v))));
let shown = -1, shownC = -2;
function ui() {
  press($('views'), 'v', st.view); press($('speeds'), 's', st.speed); press($('dances'), 'id', st.cur?.id);
  const y = Math.round((((st.yaw * 180) / Math.PI) % 360 + 360) % 360); press($('angles'), 'a', y);
  $('mirror').setAttribute('aria-pressed', st.mirror); $('beat').setAttribute('aria-pressed', st.beat); $('beat').textContent = st.cur?.beatLen ? '節拍聲' : st.cur?.raw?.yt ? '原曲' : '聲音';
  $('mhint').textContent = st.mirror ? '鏡像開著：像照鏡子，螢幕上橘色那邊動，你就動右手右腳。' : '鏡像關著：人物用自己的左右跳，適合從背面跟。';
  $('pip').hidden = st.view === 'full'; $('loop').setAttribute('aria-pressed', st.loop >= 0); $('loop').textContent = st.loop >= 0 ? '停止重複' : '重複這一段';
  $('blocks').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.i === st.loop)));
}
function pick(c) {
  if (st.on) setOn(false);
  st.cur = c; st.loop = -1; shown = -1; shownC = -2; foc.on = fbody.on = false;
  vid.hidden = !c.url; if (c.url) { vid.src = c.url; vid.muted = !st.beat; vid.style.transform = c.raw.mirrored === st.mirror ? '' : 'scaleX(-1)'; } else vid.removeAttribute('src');
  openTube(c);
  const bx = $('blocks'); bx.textContent = '';
  c.sections.forEach((s, i) => { if (!s.tag) return; const b = document.createElement('button'), f = document.createElement('i'), n = document.createElement('span'); b.type = 'button'; b.dataset.i = i; n.textContent = s.tag; b.setAttribute('aria-label', `第 ${s.tag} 段 ${s.name}`); b.append(f, n); b.onclick = () => setLoop(st.loop === i ? -1 : i); bx.append(b); });
  jump(0); ui();
}
function tabs() {
  const n = $('dances'); n.textContent = '';
  const mk = (label, id, fn, cls) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; if (id) b.dataset.id = id; if (cls) b.className = cls; b.onclick = fn; n.append(b); };
  list.forEach((c) => mk(c.name, c.id, () => pick(c)));
  mk('＋ 影片轉 3D', '', openDlg, 'new');
}
function hud(t) {
  const c = st.cur, i = secAt(t), s = c.sections[i];
  if (i !== shown) {
    shown = i; shownC = -2; $('sname').textContent = s.tag && c.beatLen ? `${s.tag}. ${s.name}` : s.name; $('stip').textContent = s.tip;
    const ol = $('cues'); ol.textContent = '';
    s.cues.forEach((q, j) => { const li = document.createElement('li'), b = document.createElement('button'), n = document.createElement('b'), x = document.createElement('span'); b.type = 'button'; n.textContent = s.cues.length === 4 ? j + 5 : j + 1; x.textContent = q; b.append(n, x); b.onclick = () => { setOn(false); jump(s.t0 + j * c.beatLen); }; li.append(b); ol.append(li); });
    if (c.raw) { const li = document.createElement('li'), li2 = document.createElement('li'), a = document.createElement('button'), d = document.createElement('button'); a.type = d.type = 'button'; a.textContent = '下載動作檔'; d.textContent = '刪掉這支';
      a.onclick = () => { const u = URL.createObjectURL(new Blob([toFile(c.raw)], { type: 'application/json' })), l = document.createElement('a'); l.href = u; l.download = `${c.name}.json`; l.click(); setTimeout(() => URL.revokeObjectURL(u), 4000); };
      d.onclick = async () => { if (d.dataset.ok) { await store.del(c.id).catch(() => {}); list = list.filter((e) => e !== c); tabs(); pick(list[0]); } else { d.dataset.ok = 1; d.textContent = '再按一次就刪掉'; } };
      const li3 = document.createElement('li'), b = document.createElement('button'); b.type = 'button'; b.textContent = '前後翻面';
      b.onclick = () => { for (let i = 0; i < c.raw.n; i++) turnFrame(c.raw.data, i * K); store.put(c.raw).catch(() => {}); };
      li.append(a); li2.append(d); li3.append(b); ol.append(li3, li, li2); }
  }
  let k = -1; if (c.beatLen) { k = Math.min(s.cues.length - 1, Math.max(0, Math.floor((t - s.t0) / c.beatLen + 0.3))); }
  if (k !== shownC) { shownC = k; $('num').textContent = k < 0 ? '' : s.cues.length === 4 ? k + 5 : k + 1; $('cue').textContent = k < 0 ? '' : s.cues[k]; if (k >= 0) $('cues').querySelectorAll('button').forEach((b, j) => (j === k ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'))); }
  if (document.activeElement !== $('seek') || st.on) $('seek').value = (t / c.dur) * 1000;
  $('blocks').querySelectorAll('button').forEach((b) => { const q = c.sections[b.dataset.i]; b.firstChild.style.width = Math.max(0, Math.min(1, (t - q.a) / (q.b - q.a))) * 100 + '%'; });
}

// ── 每一格 ──
let last = performance.now(), W = 0, H = 0, slow = 0, ratio = Math.min(2, devicePixelRatio);
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000); last = now; const c = st.cur; if (!c || busy) return;
  // 裝置跑不動就降解析度，動作要順比較重要
  slow = dt > 0.026 ? slow + 1 : Math.max(0, slow - 2); if (slow > 45 && ratio > 1) { ratio = Math.max(1, ratio - 0.5); gl.setPixelRatio(ratio); W = 0; slow = 0; }
  if (st.on) {
    if (useTube()) { // 剛跳轉時 YouTube 回報的還是舊時間，先等一下
      const y = tube.getCurrentTime() - c.raw.start; if (tube.getPlayerState() === 1 && (now > hold || Math.abs(y - st.t) < 0.4)) st.t = Math.max(0, y); }
    else if (c.url && !vid.paused && vid.readyState > 2) st.t = vid.currentTime - (c.raw.start || 0); else if (!c.url || vid.readyState < 1) st.t += dt * st.speed;
    if (st.loop >= 0) { const s = c.sections[st.loop]; if (st.t >= s.b || st.t < s.a - 0.3) jump(s.a); }
    else if (st.t >= c.dur) { setOn(false); st.t = c.dur; }
    ticks();
  }
  c.pose(Math.max(0, Math.min(c.dur, st.t)));
  bones.forEach((b, i) => { b.position.copy(rig.p[BONES[i]]); b.quaternion.copy(rig.q[BONES[i]]); });
  dancer.scale.x = st.mirror ? -1 : 1;
  hud(st.t);
  const r = cv.parentElement.getBoundingClientRect();
  if (r.width !== W || r.height !== H) { W = r.width; H = r.height; gl.setSize(W, H, false); }
  const w = want(st.view); ease(foc, w, dt, st.view === 'full' ? 0.35 : 0.13); ease(fbody, want('full'), dt, 0.35);
  aim(main, foc, W / H, st.zoom, st.pitch);
  sun.target.position.set(fbody.p.x, 0.8, 0); sun.position.set(fbody.p.x + 1.6, 4.2, 3.2);
  gl.setScissorTest(false); gl.setViewport(0, 0, W, H); gl.render(scene, main);
  if (st.view !== 'full') { const q = $('pip').getBoundingClientRect(), x = q.left - r.left + 2, y = r.bottom - q.bottom + 2, pw = q.width - 4, ph = q.height - 4;
    aim(side, fbody, pw / ph, 1, 0.06); gl.shadowMap.autoUpdate = false; gl.setScissorTest(true); gl.setScissor(x, y, pw, ph); gl.setViewport(x, y, pw, ph); gl.render(scene, side); gl.shadowMap.autoUpdate = true; }
}

// ── 操作 ──
$('play').onclick = () => setOn(!st.on); $('prev').onclick = () => step(-1); $('next').onclick = () => step(1);
const setView = (v) => { st.view = v; st.zoom = 1; ui(); };
$('views').onclick = (e) => { const v = e.target.dataset.v; if (v) setView(v); };
$('pip').onclick = () => setView('full'); $('pip').setAttribute('aria-label', '回到全身');
$('speeds').onclick = (e) => { const s = +e.target.dataset.s; if (!s) return; st.speed = s; vid.playbackRate = s; if (tube) tube.setPlaybackRate(s); nextTick = Math.ceil((st.t / (st.cur.beatLen || 1)) * 2); ui(); };
$('angles').onclick = (e) => { const a = e.target.dataset.a; if (a == null) return; st.yaw = (+a * Math.PI) / 180; st.pitch = 0.06; setMirror(a !== '180'); };
const setMirror = (m) => { st.mirror = m; foc.on = fbody.on = false; if (st.cur.url) vid.style.transform = st.cur.raw.mirrored === m ? '' : 'scaleX(-1)'; ui(); };
$('mirror').onclick = () => setMirror(!st.mirror);
$('beat').onclick = () => { st.beat = !st.beat; vid.muted = !st.beat; if (tube && st.on) { if (st.beat) { tube.setPlaybackRate(st.speed); tube.seekTo(st.t + st.cur.raw.start, true); hold = performance.now() + 900; tube.playVideo(); } else tube.pauseVideo(); } ui(); };
$('loop').onclick = () => { const i = secAt(st.t); setLoop(st.loop >= 0 ? -1 : Math.max(i, st.cur.sections[0].tag ? 0 : 1)); };
$('all').onclick = () => { setLoop(-1); jump(0); setOn(true); };
$('seek').oninput = (e) => { if (st.loop >= 0) setLoop(-1); jump((e.target.value / 1000) * st.cur.dur); };
addEventListener('keydown', (e) => { if (/INPUT|BUTTON/.test(e.target.tagName) || $('dlg').open) return; if (e.key === ' ') { e.preventDefault(); setOn(!st.on); } if (e.key === 'ArrowLeft') step(-1); if (e.key === 'ArrowRight') step(1); });
document.addEventListener('visibilitychange', () => { if (document.hidden && st.on) setOn(false); });
{ const pts = new Map(); let base = 0, z0 = 1;
  const gap = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  cv.onpointerdown = (e) => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pts.size === 2) { base = gap(); z0 = st.zoom; } };
  cv.onpointermove = (e) => { const p = pts.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (pts.size === 2) { st.zoom = Math.max(0.6, Math.min(3, (z0 * gap()) / base)); return; }
    st.yaw -= dx * 0.009; if (e.pointerType === 'mouse') st.pitch = Math.max(-0.1, Math.min(1.2, st.pitch + dy * 0.006)); if (dx) ui(); };
  cv.onpointerup = cv.onpointercancel = (e) => pts.delete(e.pointerId);
  cv.addEventListener('wheel', (e) => { e.preventDefault(); st.zoom = Math.max(0.6, Math.min(3, st.zoom * Math.exp(-e.deltaY * 0.001))); }, { passive: false }); }

// ── 影片轉 3D ──
let src = null, stopIt = false; const pvv = document.createElement('video'); pvv.playsInline = pvv.muted = true; pvv.preload = 'auto'; $('pv').prepend(pvv);
const page = (n) => { for (const i of [1, 2, 3]) $('s' + i).hidden = i !== n; $('pv').hidden = n === 1; $('cut').hidden = n !== 2 || $('crop').value === '0'; $('dlg').classList.toggle('busy', n === 3); $('dlg').scrollTop = 0; };
// 兩支都是 DanceVerse 的單人鏡像版，上面兩成是原版畫面
const PICKS = [{ name: 'Love Options', who: 'BESTie', id: '88_ADZuYuAc', len: 50 }, { name: 'BAD', who: 'ATEEZ', id: 'SZpdIyO06nM', len: 34 }];
const canShare = !!navigator.mediaDevices?.getDisplayMedia && !/Android|iPhone|iPad/i.test(navigator.userAgent);
let yp = null, yid = null;
const closeTube = () => { try { yp?.destroy(); } catch {} yp = yid = null; $('tube').textContent = ''; $('tube').hidden = true; pvv.hidden = false; $('share').hidden = true; };
$('ytnote').textContent = canShare ? '影片留在 YouTube，這裡只記下動作。大約要影片長度的四倍時間。' : '手機的瀏覽器不能邊播邊抓。用電腦的 Chrome 開這個網頁，抓好再把動作檔傳到手機；或在手機上把影片錄下來，選下面那個。';
PICKS.forEach((k) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = `${k.name}（${k.who}）`; b.disabled = !canShare; b.onclick = () => useYt(k.id, k); $('picks').append(b); });
$('ytgo').disabled = !canShare; $('ytgo').onclick = () => { const i = ytId($('url').value); if (i) useYt(i, { tall: /shorts/.test($('url').value) }); else $('err').textContent = '這不是 YouTube 影片的網址。'; };
async function useYt(id, k) {
  closeTube(); $('err').textContent = ''; pvv.hidden = true; pvv.removeAttribute('src'); $('tube').hidden = false; $('tube').classList.toggle('wide', !k.id && !k.tall); page(2); yid = id; $('go').disabled = true;
  try {
    const p = await player($('tube'), id); if (yid !== id) { p.destroy(); return; } yp = p;
    const d = p.getDuration() || k.len || 60; $('st').max = Math.max(0, Math.floor(d - 3)); $('st').value = 0; $('ln').max = Math.min(60, Math.max(5, Math.floor(d))); $('ln').value = Math.min(k.len || 45, $('ln').max);
    $('nm').value = k.name || (p.getVideoData?.().title || 'YouTube').slice(0, 24); $('share').hidden = false; kind(k.id ? 'mimi' : 'plain'); if (k.id) $('crop').value = 22; labels(); $('go').disabled = false;
  } catch (x) { closeTube(); page(1); $('err').textContent = x.message; }
}
function openDlg() { if (st.on) setOn(false); $('err').textContent = ''; $('file').value = ''; closeTube(); page(1); $('dlg').showModal(); }
$('dlg').addEventListener('close', closeTube);
const kind = (k) => { press($('kind'), 'k', k); $('crop').value = k === 'mimi' ? 30 : 0; $('mir').checked = k === 'mimi'; labels(); };
function labels() { const d = yp ? yp.getDuration() || 1e4 : pvv.duration || 0; $('cropo').textContent = $('crop').value + '%'; $('cut').style.height = $('crop').value + '%'; $('cut').hidden = $('crop').value === '0';
  $('sto').textContent = (+$('st').value).toFixed(1) + ' 秒'; $('lno').textContent = Math.min(+$('ln').value, Math.max(0, d - $('st').value)).toFixed(0) + ' 秒'; }
$('kind').onclick = (e) => e.target.dataset.k && kind(e.target.dataset.k);
$('crop').oninput = $('ln').oninput = labels; $('st').oninput = () => { if (yp) yp.seekTo(+$('st').value, true); else pvv.currentTime = +$('st').value; labels(); };
const keep = async (o) => { let ok = true; try { await store.put(o); } catch { ok = false; } const c = wrapCap(o); if (o.blob) c.url = URL.createObjectURL(o.blob); list.push(c); tabs(); pick(c); $('dlg').close(); if (!ok) { $('stip').textContent = '這台裝置存不下，關掉頁面就會不見。'; } };
$('file').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return; $('err').textContent = '';
  if (/json/.test(f.type) || /\.json$/i.test(f.name)) { try { await keep({ ...fromFile(await f.text()), id: 'c' + Date.now() }); } catch (x) { $('err').textContent = x.message; } return; }
  closeTube(); src = f; if (pvv.src) URL.revokeObjectURL(pvv.src); pvv.src = URL.createObjectURL(f);
  pvv.onloadedmetadata = async () => {
    if (!isFinite(pvv.duration)) { await new Promise((k) => { pvv.ondurationchange = () => isFinite(pvv.duration) && k(); pvv.currentTime = 1e7; }); pvv.ondurationchange = null; }
    $('st').max = Math.max(0, Math.floor(pvv.duration - 3)); $('st').value = 0; $('ln').max = Math.max(5, Math.min(60, Math.ceil(pvv.duration))); $('ln').value = Math.min(45, Math.ceil(pvv.duration)); $('nm').value = f.name.replace(/\.[^.]+$/, '').slice(0, 24); kind('plain'); page(2); pvv.currentTime = 0.05; };
  pvv.onerror = () => { page(1); $('err').textContent = '這個影片格式打不開，換成 MP4 再試。'; };
};
$('go').onclick = async () => {
  if (busy) return; busy = true; stopIt = false; $('err').textContent = ''; page(3);
  const start = +$('st').value, len = Math.min(+$('ln').value, (yp ? yp.getDuration() || 1e4 : pvv.duration) - start), mirrored = $('mir').checked;
  try {
    const yt = yid, o = await (yp ? captureTab.bind(null, yp, $('tube')) : capture.bind(null, pvv))({ start, len, crop: $('crop').value / 100, mirrored }, (s, p) => { $('pn').textContent = s; if (p == null) $('pg').removeAttribute('value'); else $('pg').value = p; }, () => stopIt || !$('dlg').open);
    if (o) await keep({ ...o, id: 'c' + Date.now(), name: $('nm').value.trim() || '我的舞', start, mirrored, ...(yt ? { yt } : { blob: src }) }); else page(2);
  } catch (x) { console.error(x); page(2); $('err').textContent = /fetch|import|load|network/i.test(x.message) ? '辨識模型下載不下來，檢查網路再試。' : x.message; }
  busy = false;
};
$('cancel').onclick = () => { stopIt = true; };

list = DANCES.map(wrap); tabs(); pick(list.find((d) => '#' + d.id === location.hash) || list[0]);
store.all().then((a) => { a.forEach((o) => { const c = wrapCap(o); if (o.blob) c.url = URL.createObjectURL(o.blob); list.push(c); }); if (a.length) { tabs(); ui(); } }).catch(() => {});
ready.then(() => requestAnimationFrame(frame));
