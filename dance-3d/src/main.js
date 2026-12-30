import * as T from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { BIND, BONES, LEN, Rig, stand } from './rig.js';
import { parseBody, SCALE } from './mesh.js';
import { player, ytId, igId } from './yt.js';
import { capture, captureTab, recordTab, liveBox, Captured, store, toFile, fromFile, turnFrame, K } from './capture.js';

const $ = (i) => document.getElementById(i);
const COL = { R: 0xff7a45, L: 0x38d9a9, stage: 0x2b3bb8 };

// ── 舞台 ──
const cv = $('cv'); let gl;
// 沒用到顯示卡的瀏覽器改用軟體畫，陰影和解析度要省一點，動作才順
const SOFT = (() => { try { const g = document.createElement('canvas').getContext('webgl2'), e = g.getExtension('WEBGL_debug_renderer_info'); const n = String(g.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER)); g.getExtension('WEBGL_lose_context')?.loseContext(); return /basic render|swiftshader|llvmpipe|softpipe|software/i.test(n); } catch { return false; } })();
try { gl = new T.WebGLRenderer({ canvas: cv, antialias: true }); }
catch (e) { $('load').textContent = '這個瀏覽器沒有開 3D 繪圖（WebGL），換 Chrome 或 Safari 再開一次。'; throw e; }
gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFShadowMap; gl.setPixelRatio(Math.min(2, devicePixelRatio)); gl.toneMapping = T.NeutralToneMapping;
const scene = new T.Scene(); scene.background = new T.Color(COL.stage); 
{ const pm = new T.PMREMGenerator(gl); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.55; pm.dispose(); }
scene.add(new T.HemisphereLight(0xffffff, 0x6a76e0, 0.75));
const sun = new T.DirectionalLight(0xfff1e2, 2.2); sun.position.set(1.6, 4.2, 3.2); sun.castShadow = true;
sun.shadow.mapSize.setScalar(SOFT ? 512 : 1536); Object.assign(sun.shadow.camera, { left: -1.8, right: 1.8, top: 2.2, bottom: -1.2, near: 1, far: 9 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.02; sun.shadow.radius = 5; scene.add(sun, sun.target);
const rim = new T.DirectionalLight(0x9fb0ff, 1.5); rim.position.set(-2.5, 2.5, -3); scene.add(rim);
const pool = document.createElement('canvas'); pool.width = pool.height = 256; { const x = pool.getContext('2d'), g = x.createRadialGradient(128, 128, 30, 128, 128, 127); g.addColorStop(0, '#fff'); g.addColorStop(0.45, '#999'); g.addColorStop(1, '#000'); x.fillStyle = g; x.fillRect(0, 0, 256, 256); }
const floor = new T.Mesh(new T.CircleGeometry(4.6, 64), new T.MeshStandardMaterial({ color: 0x3f50d6, roughness: 0.95, envMapIntensity: 0.4, toneMapped: false, transparent: true, alphaMap: new T.CanvasTexture(pool) })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
{ // 地上的定位膠帶
  const m = new T.MeshBasicMaterial({ color: 0x8794ff }), tape = (w, h, x, z, r = 0) => { const t = new T.Mesh(new T.PlaneGeometry(w, h), m); t.rotation.set(-Math.PI / 2, 0, r); t.position.set(x, 0.002, z); scene.add(t); };
  tape(0.22, 0.022, 0, 0, Math.PI / 4); tape(0.22, 0.022, 0, 0, -Math.PI / 4);
  tape(2.4, 0.018, 0, 0.62); for (const x of [-1.2, -0.6, 0.6, 1.2]) tape(0.018, 0.12, x, 0.62);
}
const dancer = new T.Group(); scene.add(dancer);
const rig = new Rig(); rig.finish();
const bones = BONES.map((n) => { const b = new T.Bone(); b.name = n; b.position.copy(BIND.p[n]); b.quaternion.copy(BIND.q[n]); dancer.add(b); return b; });
const one = new T.Vector3(1, 1, 1), texs = new T.TextureLoader();
const tex = (n, srgb = true) => { const t = texs.load(n + '.webp'); if (srgb) t.colorSpace = T.SRGBColorSpace; t.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy()); return t; };
const BAND = { r0: 1, r1: 1, y: 0.0365, z: 0.0405, oy: 0.0005, oz: -0.0015, at: 0.052 };
function looks() {
  const S = (o) => new T.MeshStandardMaterial(o), suit = tex('suit'), nm = tex('suitn', false), hair = { map: tex('hair'), roughness: 0.5, alphaTest: 0.35, alphaToCoverage: true, side: T.DoubleSide };
  return {
    skin: new T.MeshPhysicalMaterial({ map: tex('skin'), roughness: 0.58, sheen: 0.35, sheenRoughness: 0.5, sheenColor: new T.Color(0xff9a80) }),
    shirt: S({ map: suit, normalMap: nm, roughness: 0.78, side: T.DoubleSide }), pants: S({ map: suit, normalMap: nm, roughness: 0.7 }),
    hair: S(hair), brow: S({ map: tex('brow'), roughness: 0.8, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    eye: S({ map: tex('eye'), roughness: 0.12 }), lash: S({ color: 0x120d0c, roughness: 0.9, side: T.DoubleSide }),
    shoeL: S({ vertexColors: true, roughness: 0.6 }), shoeR: S({ vertexColors: true, roughness: 0.6 }),
  };
}
const ready = fetch('body.bin').then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).then((ab) => {
  const mats = looks(); dancer.updateMatrixWorld(true);
  const sk = new T.Skeleton(bones, BONES.map((n) => new T.Matrix4().compose(BIND.p[n], BIND.q[n], one).invert()));
  for (const p of parseBody(ab)) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(Float32Array.from(p.pos, (v) => v * SCALE), 3));
    const nor = new Float32Array(p.n * 3); for (let i = 0; i < p.n; i++) for (let j = 0; j < 3; j++) nor[i * 3 + j] = p.nor[i * 4 + j] / 127;
    g.setAttribute('normal', new T.BufferAttribute(nor, 3)); g.setAttribute('uv', new T.BufferAttribute(p.uv, 2, true));
    g.setAttribute('skinIndex', new T.BufferAttribute(p.si, 4)); g.setAttribute('skinWeight', new T.BufferAttribute(p.sw, 4, true));
    g.setIndex(new T.BufferAttribute(p.idx, 1));
    if (p.name.startsWith('shoe')) { // 鞋面分左右顏色，鞋底白色
      const a = new T.Color(COL[p.name[4]]), w = new T.Color(0xf4f4f4), c = new Float32Array(p.n * 3), q = new T.Color(), y = (i) => p.pos[i * 3 + 1] * SCALE;
      for (let i = 0; i < p.n; i++) q.lerpColors(w, a, T.MathUtils.smoothstep(y(i), 0.019, 0.026)).toArray(c, i * 3); g.setAttribute('color', new T.BufferAttribute(c, 3)); }
    const m = new T.SkinnedMesh(g, mats[p.name]); m.castShadow = !/brow|eye|lash/.test(p.name); m.receiveShadow = true; m.frustumCulled = false;
    dancer.add(m); m.bind(sk, new T.Matrix4());
  }
  for (const s of 'LR') { // 手腕的左右色帶
    const b = new T.Mesh(new T.CylinderGeometry(BAND.r0, BAND.r1, 0.034, 28, 1, true), new T.MeshStandardMaterial({ color: COL[s], roughness: 0.65, side: T.DoubleSide })), k = s === 'L' ? 1 : -1;
    b.rotation.z = (k * Math.PI) / 2; b.scale.set(BAND.y, 1, BAND.z); b.position.set(k * (LEN.fore - BAND.at), BAND.oy, BAND.oz); b.castShadow = true; bones[BONES.indexOf('twF' + s)].add(b);
  }
  $('load').hidden = true;
}).catch((e) => { console.error(e); $('load').textContent = '人物載入失敗，請重新整理。'; });

// ── 狀態 ──
let busy = false;
const st = { t: 0, on: false, speed: 1, view: 'full', yaw: 0, pitch: 0.06, zoom: 1, mirror: true, beat: true, loop: -1, cur: null };
let list = [];
// 還沒有舞的時候，人物站著等
const NONE = { id: '', name: '', dur: 1, step: 0.25, pose: () => stand(rig), sections: [{ name: '', tip: '', tag: '', a: 0, b: 1, t0: 0 }] };
const wrapCap = (o) => { const c = new Captured(o), S = 5, n = Math.max(1, Math.round(c.dur / S)), w = c.dur / n;
  return { id: o.id, name: o.name, raw: o, dur: c.dur, pose: (t) => c.pose(t, rig), replan: () => c.plan(), step: 0.25, sections: Array.from({ length: n }, (_, i) => ({ name: `第 ${i + 1} 段`, tip: '先用 0.5× 看清楚，再放大手或腳。', tag: String(i + 1), a: i * w, b: (i + 1) * w, t0: i * w })) }; };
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
  if (on) { navigator.wakeLock?.request('screen').then((w) => { if (st.on) wake = w; else w.release(); }).catch(() => {}); }
  else { wake?.release().catch(() => {}); wake = null; }
  if (st.cur.url) { vid.playbackRate = st.speed; if (on) vid.play().catch(() => {}); else vid.pause(); }
  if (tube && tubeFor === st.cur) { if (on && st.beat) { tube.setPlaybackRate(st.speed); tube.seekTo(st.t + st.cur.raw.start, true); tube.playVideo(); } else tube.pauseVideo(); }
}
function jump(t) { st.t = Math.max(0, Math.min(st.cur.dur, t)); if (st.cur.url) vid.currentTime = st.t + (st.cur.raw.start || 0); if (useTube() && st.on) { tube.seekTo(st.t + st.cur.raw.start, true); hold = performance.now() + 900; } }
function step(d) { setOn(false); const k = st.cur.step; jump((d > 0 ? Math.floor(st.t / k + 0.02) + 1 : Math.ceil(st.t / k - 0.02) - 1) * k); }
function setLoop(i) { st.loop = i; if (i >= 0) { const s = st.cur.sections[i]; if (st.t < s.a || st.t > s.b) jump(s.a); } ui(); }

// ── 介面 ──
const press = (box, k, v) => box.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset[k] === String(v))));
let shown = -1;
function ui() {
  press($('views'), 'v', st.view); press($('speeds'), 's', st.speed); press($('dances'), 'id', st.cur?.id);
  const y = Math.round((((st.yaw * 180) / Math.PI) % 360 + 360) % 360); press($('angles'), 'a', y);
  $('mirror').setAttribute('aria-pressed', st.mirror); $('beat').setAttribute('aria-pressed', st.beat); $('beat').textContent = st.cur?.raw?.yt ? '原曲' : '聲音';
  $('mhint').textContent = st.mirror ? '鏡像開著：像照鏡子，螢幕上橘色那邊動，你就動右手右腳。' : '鏡像關著：人物用自己的左右跳，適合從背面跟。';
  $('pip').hidden = st.view === 'full'; $('loop').setAttribute('aria-pressed', st.loop >= 0); $('loop').textContent = st.loop >= 0 ? '停止重複' : '重複這一段';
  $('blocks').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.i === st.loop)));
}
function pick(c = NONE) {
  document.querySelector('.app').classList.toggle('empty', c === NONE);
  if (st.on) setOn(false);
  st.cur = c; st.loop = -1; shown = -1; foc.on = fbody.on = false;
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
    shown = i; $('sname').textContent = s.name; $('stip').textContent = s.tip;
    const ol = $('cues'); ol.textContent = '';
    if (c.raw) { const li = document.createElement('li'), li2 = document.createElement('li'), a = document.createElement('button'), d = document.createElement('button'); a.type = d.type = 'button'; a.textContent = '下載動作檔'; d.textContent = '刪掉這支';
      a.onclick = () => { const u = URL.createObjectURL(new Blob([toFile(c.raw)], { type: 'application/json' })), l = document.createElement('a'); l.href = u; l.download = `${c.name}.json`; l.click(); setTimeout(() => URL.revokeObjectURL(u), 4000); };
      d.onclick = async () => { if (d.dataset.ok) { await store.del(c.id).catch(() => {}); list = list.filter((e) => e !== c); tabs(); pick(list[0]); } else { d.dataset.ok = 1; d.textContent = '再按一次就刪掉'; } };
      const li3 = document.createElement('li'), b = document.createElement('button'); b.type = 'button'; b.textContent = '前後翻面';
      b.onclick = () => { for (let i = 0; i < c.raw.n; i++) turnFrame(c.raw.data, i * K); c.replan(); store.put(c.raw).catch(() => {}); };
      li.append(a); li2.append(d); li3.append(b); ol.append(li3, li, li2); }
  }
  if (document.activeElement !== $('seek') || st.on) $('seek').value = (t / c.dur) * 1000;
  $('blocks').querySelectorAll('button').forEach((b) => { const q = c.sections[b.dataset.i]; b.firstChild.style.width = Math.max(0, Math.min(1, (t - q.a) / (q.b - q.a))) * 100 + '%'; });
}

// ── 每一格 ──
// 影片回報的時間是一跳一跳的，自己按速度往前走，再慢慢對齊，畫面才會順
const seen = { y: -1, at: 0 };
function follow(y, now, dt) {
  if (y !== seen.y) { seen.y = y; seen.at = now; }
  const err = y + Math.min(0.6, (now - seen.at) / 1000) * st.speed - st.t;
  st.t = Math.max(0, Math.abs(err) > 0.35 ? y : st.t + dt * st.speed + err * Math.min(1, dt * 1.5));
}
let last = performance.now(), W = 0, H = 0, slow = 0, ratio = Math.min(2, devicePixelRatio), beat = 0.05; const LOW = 0.6;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000); last = now; const c = st.cur; if (!c || busy) return;
  // 裝置跑不動就降解析度，動作要順比較重要
  if (dt > 0.004) beat = Math.min(beat * 1.002, dt); slow = dt > Math.max(0.026, beat * 1.4) ? slow + 1 : Math.max(0, slow - 0.5); if (slow > 24 && ratio > LOW) { ratio = Math.max(LOW, ratio - (ratio > 1 ? 0.5 : 0.2)); gl.setPixelRatio(ratio); W = 0; slow = 0; }
  if (st.on) {
    if (useTube()) { // 剛跳轉時 YouTube 回報的還是舊時間，先等一下
      const y = tube.getCurrentTime() - c.raw.start; if (tube.getPlayerState() === 1 && (now > hold || Math.abs(y - st.t) < 0.4)) follow(y, now, dt); }
    else if (c.url && !vid.paused && vid.readyState > 2) follow(vid.currentTime - (c.raw.start || 0), now, dt); else if (!c.url || vid.readyState < 1) st.t += dt * st.speed;
    if (st.loop >= 0) { const s = c.sections[st.loop]; if (st.t >= s.b || st.t < s.a - 0.3) jump(s.a); }
    else if (st.t >= c.dur) { setOn(false); st.t = c.dur; }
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
$('speeds').onclick = (e) => { const s = +e.target.dataset.s; if (!s) return; st.speed = s; vid.playbackRate = s; if (tube) tube.setPlaybackRate(s); ui(); };
$('angles').onclick = (e) => { const a = e.target.dataset.a; if (a == null) return; st.yaw = (+a * Math.PI) / 180; st.pitch = 0.06; setMirror(a !== '180'); };
const setMirror = (m) => { st.mirror = m; foc.on = fbody.on = false; if (st.cur.url) vid.style.transform = st.cur.raw.mirrored === m ? '' : 'scaleX(-1)'; ui(); };
$('mirror').onclick = () => setMirror(!st.mirror);
$('beat').onclick = () => { st.beat = !st.beat; vid.muted = !st.beat; if (tube && st.on) { if (st.beat) { tube.setPlaybackRate(st.speed); tube.seekTo(st.t + st.cur.raw.start, true); hold = performance.now() + 900; tube.playVideo(); } else tube.pauseVideo(); } ui(); };
$('loop').onclick = () => { const i = secAt(st.t); setLoop(st.loop >= 0 ? -1 : i); };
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
const page = (n) => { for (const i of [1, 2, 3, 4]) $('s' + i).hidden = i !== n; $('pv').hidden = n === 1 || n === 4; $('cut').hidden = n !== 2 || $('crop').value === '0'; $('dlg').classList.toggle('busy', n === 3); $('dlg').scrollTop = 0; };
// 兩支都是 DanceVerse 的單人鏡像版，上面兩成是原版畫面
const PICKS = [{ name: 'Love Options', who: 'BESTie', id: '88_ADZuYuAc', len: 50 }, { name: 'BAD', who: 'ATEEZ', id: 'SZpdIyO06nM', len: 34 }];
const canShare = !!navigator.mediaDevices?.getDisplayMedia && !/Android|iPhone|iPad/i.test(navigator.userAgent);
let yp = null, yid = null;
const closeTube = () => { try { yp?.destroy(); } catch {} yp = yid = null; $('tube').textContent = ''; $('tube').hidden = true; pvv.hidden = false; $('share').hidden = true; };
$('ytnote').textContent = canShare ? '影片留在 YouTube 或 IG，這裡只記下動作。大約要影片長度的四到六倍時間。' : '手機的瀏覽器不能邊播邊抓。用電腦的 Chrome 開這個網頁，抓好再把動作檔傳到手機；或在手機上把影片錄下來，選下面那個。';
PICKS.forEach((k) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = `${k.name}（${k.who}）`; b.disabled = !canShare; b.onclick = () => useYt(k.id, k); $('picks').append(b); });
$('ytgo').disabled = !canShare; $('ytgo').onclick = () => { const i = ytId($('url').value); if (i) return useYt(i, { tall: /shorts/.test($('url').value) }); const g = igId($('url').value); if (g) useIg(g); else $('err').textContent = '這不是 YouTube 或 IG 影片的網址。'; };
async function useYt(id, k) {
  closeTube(); $('err').textContent = ''; pvv.hidden = true; pvv.removeAttribute('src'); $('tube').hidden = false; $('tube').classList.toggle('wide', !k.id && !k.tall); page(2); yid = id; $('go').disabled = true;
  try {
    const p = await player($('tube'), id); if (yid !== id) { p.destroy(); return; } yp = p;
    const d = p.getDuration() || k.len || 60; $('st').max = Math.max(0, Math.floor(d - 3)); $('st').value = 0; $('ln').max = Math.min(60, Math.max(5, Math.floor(d))); $('ln').value = Math.min(k.len || 45, $('ln').max);
    $('nm').value = k.name || (p.getVideoData?.().title || 'YouTube').slice(0, 24); $('share').hidden = false; kind(k.id ? 'mimi' : 'plain'); if (k.id) $('crop').value = 22; labels(); $('go').disabled = false;
  } catch (x) { closeTube(); page(1); $('err').textContent = x.message; }
}
// IG 不能像 YouTube 那樣嵌進來控制，所以請使用者分享那個 IG 分頁，錄一輪再抓。錄的影片只放在記憶體裡
let rec = null, box = null; const recEnd = () => { rec?.stop(); };
function useIg(id) { closeTube(); $('err').textContent = ''; $('igopen').href = `https://www.instagram.com/reel/${id}/`; $('rec').disabled = false; $('rec').textContent = '開始錄'; page(4); }
$('rec').onclick = async () => {
  if (rec) return recEnd(); $('err').textContent = ''; $('rec').disabled = true;
  try {
    rec = await recordTab(90); $('rec').disabled = false; $('rec').textContent = '錄好了'; const b = await rec.done; rec = null; if (!$('dlg').open || $('s4').hidden) return;
    if (!b) throw new Error('錄得太短。讓 IG 影片播完一次，再切回來'); $('rec').disabled = true; $('recn').textContent = '找影片在畫面上的位置…';
    await loadVid(b, 'IG 的舞', true);
  } catch (x) { rec = null; $('err').textContent = x.message; }
  $('rec').disabled = false; $('rec').textContent = '開始錄'; $('recn').textContent = '只在你的電腦上看，不會上傳。聲音不錄，抓完動作影片就丟掉。';
};
$('recx').onclick = () => { page(1); recEnd(); };
document.addEventListener('visibilitychange', () => { if (!document.hidden && rec && performance.now() - rec.t0 > 4000) recEnd(); });
// box：影片只佔分頁的一塊，預覽和抓動作都只看那塊
const view = (b, W, H) => { box = b; const s = pvv.style; if (!b) { s.objectViewBox = s.aspectRatio = s.height = ''; return; } const p = (v) => (v * 100).toFixed(2) + '%'; s.objectViewBox = `inset(${p(b.y / H)} ${p(1 - (b.x + b.w) / W)} ${p(1 - (b.y + b.h) / H)} ${p(b.x / W)})`; s.aspectRatio = `${b.w}/${b.h}`; s.height = 'min(52dvh,460px)'; };
async function loadVid(f, name, find) {
  closeTube(); view(null); if (pvv.src) URL.revokeObjectURL(pvv.src);
  await new Promise((ok, no) => { pvv.onloadedmetadata = ok; pvv.onerror = () => no(new Error('這個影片格式打不開，換成 MP4 再試。')); pvv.src = URL.createObjectURL(f); });
  if (!isFinite(pvv.duration)) { await new Promise((k) => { pvv.ondurationchange = () => isFinite(pvv.duration) && k(); pvv.currentTime = 1e7; }); pvv.ondurationchange = null; }
  if (find) view(await liveBox(pvv), pvv.videoWidth, pvv.videoHeight); src = find ? null : f;
  $('st').max = Math.max(0, Math.floor(pvv.duration - 3)); $('st').value = 0; $('ln').max = Math.max(5, Math.min(60, Math.ceil(pvv.duration))); $('ln').value = Math.min(45, Math.ceil(pvv.duration)); $('nm').value = name; kind('plain'); page(2); pvv.currentTime = 0.05;
}
function openDlg() { if (st.on) setOn(false); $('err').textContent = ''; $('file').value = ''; closeTube(); page(1); $('dlg').showModal(); }
$('dlg').addEventListener('close', () => { closeTube(); recEnd(); if (!src && pvv.src) { URL.revokeObjectURL(pvv.src); pvv.removeAttribute('src'); pvv.load(); view(null); } });
const kind = (k) => { press($('kind'), 'k', k); $('crop').value = k === 'mimi' ? 30 : 0; $('mir').checked = k === 'mimi'; labels(); };
function labels() { const d = yp ? yp.getDuration() || 1e4 : pvv.duration || 0; $('cropo').textContent = $('crop').value + '%'; $('cut').style.height = $('crop').value + '%'; $('cut').hidden = $('crop').value === '0';
  $('sto').textContent = (+$('st').value).toFixed(1) + ' 秒'; $('lno').textContent = Math.min(+$('ln').value, Math.max(0, d - $('st').value)).toFixed(0) + ' 秒'; }
$('kind').onclick = (e) => e.target.dataset.k && kind(e.target.dataset.k);
$('crop').oninput = $('ln').oninput = labels; $('st').oninput = () => { if (yp) yp.seekTo(+$('st').value, true); else pvv.currentTime = +$('st').value; labels(); };
const keep = async (o) => { let ok = true; try { await store.put(o); } catch { ok = false; } const c = wrapCap(o); if (o.blob) c.url = URL.createObjectURL(o.blob); list.push(c); tabs(); pick(c); $('dlg').close(); if (!ok) { $('stip').textContent = '這台裝置存不下，關掉頁面就會不見。'; } };
$('file').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return; $('err').textContent = '';
  if (/json/.test(f.type) || /\.json$/i.test(f.name)) { try { await keep({ ...fromFile(await f.text()), id: 'c' + Date.now() }); } catch (x) { $('err').textContent = x.message; } return; }
  try { await loadVid(f, f.name.replace(/\.[^.]+$/, '').slice(0, 24)); } catch (x) { page(1); $('err').textContent = x.message; }
};
$('go').onclick = async () => {
  if (busy) return; busy = true; stopIt = false; $('err').textContent = ''; page(3);
  const start = +$('st').value, len = Math.min(+$('ln').value, (yp ? yp.getDuration() || 1e4 : pvv.duration) - start), mirrored = $('mir').checked;
  try {
    const yt = yid, o = await (yp ? captureTab.bind(null, yp, $('tube')) : capture.bind(null, pvv, box))({ start, len, crop: $('crop').value / 100, mirrored }, (s, p) => { $('pn').textContent = s; if (p == null) $('pg').removeAttribute('value'); else $('pg').value = p; }, () => stopIt || !$('dlg').open);
    if (o) await keep({ ...o, id: 'c' + Date.now(), name: $('nm').value.trim() || '我的舞', start, mirrored, ...(yt ? { yt } : src ? { blob: src } : {}) }); else page(2);
  } catch (x) { console.error(x); page(2); $('err').textContent = /fetch|import|load|network/i.test(x.message) ? '辨識模型下載不下來，檢查網路再試。' : x.message; }
  busy = false;
};
$('cancel').onclick = () => { stopIt = true; };

tabs(); pick(); $('add').onclick = openDlg;
store.all().then((a) => { a.forEach((o) => { const c = wrapCap(o); if (o.blob) c.url = URL.createObjectURL(o.blob); list.push(c); }); if (a.length) { tabs(); if (st.cur === NONE) pick(list[0]); } }).catch(() => {});
ready.then(() => requestAnimationFrame(frame));
