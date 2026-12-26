import * as THREE from 'three';
import { HALF, frameAt } from './path.js';
import { stonesMesh } from './stones.js';
import { bakeShared, pass } from './bake.js';
import { groundGeometry, groundMaterial } from './ground.js';
import { headGeometry, headMaterial, trailGeometry, trailMaterial, threadsGeometry, threadsMaterial, grainsGeometry, grainsMaterial } from './arrow.js';
import { Sand } from './sand.js';
import { loadWind } from './wind.js';
import { rocks } from './rocks.js';
import { loadAssets } from './assets.js';
import { Post, V } from './post.js';
import { START } from './shots.js';
import { Coast, loadClouds, TAKES } from './coast/index.js';
import { pose, applyPose } from './timeline.js';
import { initUI } from './ui.js';
import { makeKnobs, LOOKS } from './knobs.js';
import { planCamera, CAM } from './operator.js';
import { Offline } from './render.js';
import { makeEvents } from './events.js';
import { exportSim } from './simexport.js';
import { FreeCam } from './freecam.js';
import { boot } from './boot.js';
import { SIM } from './sim.js';

const canvas = document.getElementById('c');
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); }
catch { document.body.classList.add('nogl'); throw new Error('WebGL2 is not available'); }
renderer.autoClear = false; renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.info.autoReset = false;

const mark = {}, m0 = performance.now(), small = Math.min(innerWidth, innerHeight) < 600;
const [assets, clouds, wind] = await Promise.all([loadAssets(), loadClouds(), loadWind(k => boot.show('Loading air currents', .02 + k * .30))]);
mark.load = performance.now() - m0; await boot.step('Mixing sand and basalt', .34);
const shared = bakeShared(renderer, assets);
mark.bake = performance.now() - m0; await boot.step('Setting up two million grains', .38);
const LA = Array.from({ length: 6 }, () => new THREE.Vector4()), LB = Array.from({ length: 6 }, () => new THREE.Vector4());
const U = {
  uPathTex: V(null), uPathStep: V(1), uMacro: V(null), uMacroL: V(null), uPm: V(null), uHH: V(null), uHero: V(null), uBirth: V(null), uMapC: V(null), uMapS: V(256), uHeroC: V(null),
  uGrain: V(shared.grain.texture), uN3: V(shared.noise3), uCurl: V(shared.curl), uIrr: V(null),
  uLA: V(LA), uLB: V(LB), uLamp: V(new THREE.Vector3(1, .985, .955)), uTip: V(new THREE.Vector3()), uBody: V(new THREE.Vector3()),
  uS: V(0), uV0: V(17), uGlow: V(1), uTime: V(0), uFrame: V(0), uW: V(0), uYaw: V(0), uLaunch: V(-1e4), uWake: V(0), uTail: V(1), uNear: V(0), uSpan: V(.85),
  uDW: V(0), uDepth: V(null), uTrailDepth: V(null), uRes: V(new THREE.Vector2()), uTr: V(null), uInvVP: V(new THREE.Matrix4()), uCam: V(new THREE.Vector3()),
};
const sand = new Sand(U, wind, SIM.seed, small ? 400000 : 2097152);
const camera = new THREE.PerspectiveCamera(36, 16 / 9, .1, 900);
// Заготовки: побережье берёт их геометрию, а материалы дополняет туманом и берегом (variant в coast/glsl.js)
const geos = { ground: groundGeometry(), head: headGeometry(), threads: threadsGeometry(), trail: trailGeometry(), grains: grainsGeometry(46000) }, mats = { ground: groundMaterial(U), head: headMaterial(U), threads: threadsMaterial(U), trail: trailMaterial(U), grains: grainsMaterial(U) }, meshes = { rocks: rocks(U), stones: stonesMesh(U) };
const post = new Post();

let sceneRT, trailRT, still = 0, hq = false, drawn = false;   // на паузе кадр дорисовывается в полном разрешении экрана
let TOP = small ? 860 : 1080; const quality = { px: TOP, stride: 1 };       // высота рендера; stride — рисовать каждую n-ю песчинку
let fixed = null, shutter = 1 / 50;                                       // fixed — кадр рендера вместо окна
function resize() {
  drawn = false; const cw = fixed ? fixed.w : innerWidth, ch = fixed ? fixed.h : innerHeight, k = fixed ? 1 : Math.min(devicePixelRatio || 1, (hq ? 2160 : quality.px) / Math.min(ch, cw));
  const w = Math.max(2, Math.round(cw * k)), h = Math.max(2, Math.round(ch * k));
  // сцена считается в w×h, на экран выводится в родном разрешении
  const kn = fixed ? 1 : Math.max(k, Math.min(devicePixelRatio || 1, (small ? 1100 : 1700) / Math.min(ch, cw))); renderer.setPixelRatio(1); renderer.setSize(Math.round(cw * kn), Math.round(ch * kn), false); post.up2.uniforms.uOut.value.set(canvas.width, canvas.height);
  [sceneRT, trailRT].forEach(t => { t?.depthTexture?.dispose(); t?.dispose(); });
  const o = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
  const dt = () => { const d = new THREE.DepthTexture(w, h, THREE.FloatType); d.minFilter = d.magFilter = THREE.NearestFilter; return d; };
  sceneRT = new THREE.WebGLRenderTarget(w, h, { ...o, samples: 4, depthTexture: dt() });
  trailRT = new THREE.WebGLRenderTarget(w, h, { ...o, samples: 4, depthTexture: dt() });
  post.resize(w, h); const [near, far] = sand.resize(w, h, sceneRT.depthTexture);
  U.uRes.value.set(w, h); U.uDepth.value = sceneRT.depthTexture; U.uTrailDepth.value = trailRT.depthTexture; U.uTr.value = near[1];
  Object.assign(post.comp.uniforms, { uScene: V(sceneRT.texture), uTrail: V(trailRT.texture) }); const layer = ([a, b, c, d]) => ({ uTrail: V(trailRT.texture), uD0: V(a), uD1: V(b), uM0: V(c), uM1: V(d), uZ: U.uZ, uFoc: U.uFoc });
  Object.assign(post.dust.uniforms, layer(near), { uCoc: U.uCoc, uPan: U.uPan }); Object.assign(post.far.uniforms, layer(far), { uCoc: V(new THREE.Vector2()), uPan: V(0) });
  camera.aspect = w / h; post.final.uniforms.uAsp.value = w / h;
}
resize(); addEventListener('resize', resize);

// Отрезки света: [назад, вверх] -> [назад, вверх] в полувысотах, сила на метр
const LAMPS = [[.05, .05, 1.1, .9, 1], [.05, -.05, 1.1, -.9, 1], [.1, 0, 2.2, 0, 1], [2.2, 0, 4.8, 0, .66], [4.8, 0, 9.0, 0, .40], [9.0, 0, 15.0, 0, .22]];
let shot = null, path = null, coast = null;
const onArrow = (s, b, y, out) => { const { P, U: Q } = frameAt(path, s - b * HALF); out.x = P.x + Q.x * y * HALF; out.y = P.y + Q.y * y * HALF; out.z = P.z + Q.z * y * HALF; };

const cam = { ...CAM }, lens = { focus: 1 }; let planned = false;
const CRANE = [[0, 2.2], [1.6, 1.5], [2.7, .5], [3.3, 0], [6.8, 0], [7.7, 1.4], [9.0, 4.4], [10.9, 7.0]];     // камера в начале и в конце выше: видно море
function replan() { planned = false; }
let take = TAKES[0];                                                     // дубль: своя камера на том же проезде
function plan() { if (planned) return; planned = true; shot.cam = planCamera(shot, path, cam, take.crane ? CRANE : null, take.rig); }
const gain = { arrow: 1 };
const view = { yaw: 0, pitch: 0, ty: 0, tp: 0, zoom: 1, tz: 1 };
const eye = new THREE.Vector3(), look = new THREE.Vector3(), off = new THREE.Vector3(), sph = new THREE.Spherical();
const prevVP = new THREE.Matrix4(), tmp = new THREE.Vector3();
const NARROW = .75;
const free = new FreeCam(camera, (x, z) => path?.ground ? path.ground(x, z) : 0);
let rig = null;                                                          // свободная камера крупных планов (closeups.js) вместо режиссёрской
function aim(t) {
  plan();
  if (rig) {
    const c = rig(t); camera.position.copy(c.eye); camera.up.set(0, 1, 0); camera.lookAt(c.look); camera.rotateZ(c.roll); camera.fov = c.fov; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    camera.position.addScaledVector(off.setFromMatrixColumn(camera.matrixWorld, 0), c.lens[0]).addScaledVector(tmp.setFromMatrixColumn(camera.matrixWorld, 1), c.lens[1]); camera.updateMatrixWorld(); eye.copy(camera.position); return;
  }
  if (free.on) { free.apply(cam.zoom, cam.tilt); eye.copy(camera.position); return; }
  const c = pose(shot, path, t, cam);
  if (camera.aspect < 16 / 9) {                                          // узкий кадр: шире угол, а стрелка держится ближе к середине
    const a = camera.aspect, tv = Math.tan(c.fov * Math.PI / 360), k = Math.min(Math.max(1.5 / a, 1), 2.1), m = 1 - NARROW * Math.min((16 / 9 - a) / 1.2, 1);
    c.fov = 2 * Math.atan(tv * k) * 180 / Math.PI; c.yaw += Math.atan(c.cx * tv * 16 / 9) - Math.atan(c.cx * m * tv * k * a);
  }
  if (path.ground) c.eye.y = Math.max(c.eye.y, path.ground(c.eye.x, c.eye.z) + (take.rig.low ?? .6));
  applyPose(camera, c); eye.copy(c.eye);
  if (view.yaw || view.pitch || view.zoom !== 1) {                       // ручной облёт вокруг стрелки
    onArrow(shot.s(t), .8, 0, look); if (eye.distanceTo(look) > 34) look.copy(eye).add(camera.getWorldDirection(off).multiplyScalar(14));
    off.subVectors(eye, look); sph.setFromVector3(off); sph.theta += view.yaw; sph.phi = Math.min(Math.max(sph.phi + view.pitch, .15), 1.5); sph.radius *= view.zoom;
    eye.copy(look).add(off.setFromSpherical(sph)); if (path.ground) eye.y = Math.max(eye.y, path.ground(eye.x, eye.z) + .6);
    camera.position.copy(eye); camera.lookAt(look); camera.updateMatrixWorld();
  }
}
// Фильм-демонстрация (film.js): у него своё время. tau — секунда дубля, point — куда смотрит камера в этот момент фильма
let movie = null; const tau = q => movie ? movie.time(q) : q, point = q => aim(movie && !rig ? movie.time(q) : q);
function render(T, clock) { draw(T, clock); finish(T); }
// сцена до цветокоррекции, в линейном свете — в post.hdr
function draw(T, clock, mid) {
  coast.settle(finish.raw);
  const t = tau(T), s = shot.s(t), glow = (1 + shot.flare(t)) * gain.arrow;
  U.uS.value = s; U.uGlow.value = glow; U.uTime.value = clock; U.uW.value = shot.w(t); U.uFrame.value = (U.uFrame.value + 1) % 4096;
  LAMPS.forEach(([b0, y0, b1, y1, w], i) => { onArrow(s, b0, y0, LA[i]); onArrow(s, b1, y1, LB[i]); LA[i].w = w; });
  onArrow(s, .85, shot.wake ? 0 : -.72, U.uTip.value); onArrow(s, .8, .05, U.uBody.value);

  // прошлый момент того же плана — для смазывания (выдержка 1/50 с), затем текущий
  const SH = shutter; point(T - SH); prevVP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  onArrow(shot.s(tau(T - SH)), .8, 0, tmp); const ax = tmp.applyMatrix4(prevVP).x, ay = tmp.y;
  point(T); onArrow(s, .8, 0, tmp); let focus = rig ? rig.focus : eye.distanceTo(tmp); tmp.project(camera); if (free.on) { const seen = tmp.z < 1 && Math.max(Math.abs(tmp.x), Math.abs(tmp.y)) < 1.05; free.focus += ((seen ? focus : 30) - free.focus) * .12; focus = free.focus; }      // свободная камера плавно наводится на стрелку, а без неё — на средний план
  const mb = post.mb.uniforms; mb.uArrowV.value.set((tmp.x - ax) / 2, (tmp.y - ay) / 2); mb.uPrevVP.value.copy(prevVP);
  camera.getWorldDirection(off); U.uYaw.value = Math.atan2(off.x, -off.z); U.uSpan.value = .85 + 2.3 * Math.min(Math.max((-off.y - .62) / .2, 0), 1); { const v = Math.tan(camera.fov * Math.PI / 360); U.uSpan.value = Math.min(Math.max(U.uSpan.value, Math.atan(Math.hypot(v, v * camera.aspect)) * 1.55 + Math.abs(off.y) * .7), Math.PI); }     // широкий угол видит больше земли
  U.uCam.value.copy(eye); U.uInvVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert();

  { onArrow(s, .55, 0, tmp); const far = eye.distanceTo(tmp); tmp.project(camera); const m = Math.max(Math.abs(tmp.x), Math.abs(tmp.y)); post.final.uniforms.uFl.value.set(tmp.x * .5 + .5, tmp.y * .5 + .5, tmp.z < 1 ? glow * Math.min(1, 14 / far) * Math.min(Math.max((1.25 - m) / .3, 0), 1) : 0); }
  const r = renderer; r.info.reset();
  const F = rig ? focus : Math.min(Math.max(focus, 2.2), 60) * lens.focus, df = post.dof.uniforms, th = Math.tan(camera.fov * Math.PI / 360);
  U.uVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); U.uPrevVP.value.copy(prevVP); U.uFoc.value = F; U.uTanH.value = th; U.uTanA.value = th * camera.aspect; U.uCoc.value.set(df.uK.value, df.uMax.value);
  // насколько дальний план смазан движением камеры, пикселей
  tmp.copy(eye).addScaledVector(off, 45).applyMatrix4(prevVP); U.uPan.value = Math.hypot(tmp.x * camera.aspect, tmp.y) * U.uRes.value.y * .25;
  { const p = coast.land.at.value, far = Math.hypot(eye.x - p.x, eye.z - p.z); if (finish.raw) { if (mid === undefined || mid !== draw.mid) { draw.mid = mid; coast.land.follow(eye, true, mid === undefined ? 7 : .2); } } else coast.land.follow(eye, far > 60); }      // панорама холмов едет за камерой; после склейки — сразу
  U.uDW.value = Math.max(shot.w(t) - shot.w(tau(T - SH)), 0);
  coast.frame(U.uW.value, LA, LB, U.uTip.value, U.uBody.value, glow, U.uRes.value.y);
  sand.goto(r, shot.wd(t)); sand.shade(r, quality.stride);
  r.setClearColor(0, 0);
  r.setRenderTarget(sceneRT); r.clear(); r.render(coast.world, camera);
  r.setRenderTarget(trailRT); r.clear(); r.render(coast.trail, camera);
  sand.draw(r, quality.stride);
  pass(r, post.comp, post.hdr);
  post.far.uniforms.uT.value = post.hdr.texture; pass(r, post.far, post.sharp);
  mb.uT.value = post.sharp.texture; mb.uDepth.value = sceneRT.depthTexture; mb.uInvVP.value.copy(U.uInvVP.value); mb.uFrame.value = U.uFrame.value; pass(r, post.mb, post.blur);
  df.uFocus.value = F; df.uT.value = post.blur.texture; df.uDepth.value = sceneRT.depthTexture; df.uAsp.value = camera.aspect; pass(r, post.dof, post.sharp);
  post.dust.uniforms.uT.value = post.sharp.texture; pass(r, post.dust, post.hdr);
  if (glow > 0) {
    // в рендере у воды та же короткая выдержка, что и вживую: моменты стягиваются к середине кадра
    if (mid !== undefined) { const q = mid + (T - mid) * .24, h = Math.max(SH * .24, 1e-6); point(q - h); U.uPrevVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); point(q); U.uVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); U.uCam.value.copy(eye); U.uW.value = shot.w(tau(q)); U.uDW.value = Math.max(shot.w(tau(q)) - shot.w(tau(q - h)), 0); U.uS.value = shot.s(tau(q)); }
    coast.beforeWater(post.sharp.texture, tmp, !finish.raw); r.setRenderTarget(post.hdr); r.render(coast.grain, camera); }
}
// свечение, цвет, сглаживание и вывод на экран
const range = { a: take.from, b: take.to };                                      // какой кусок проезда в текущем дубле
function finish(T) {
  const r = renderer; coast.lens.run(r, post, T, q => movie && rig ? rig(q).eye : rig || free.on ? eye : shot.cam(tau(q)).eye, tau); post.bloom(r);
  const f = post.final.uniforms; f.uT.value = post.hdr.texture; f.uBl.value = post.mips[0].texture; { const k = v => { v = Math.min(Math.max(v, 0), 1); return v * v * (3 - 2 * v); }; f.uFade.value = movie || (!state.playing && !finish.raw) ? 1 : k((T - range.a) / .35 + .15); }      // начало выходит из затемнения, конец не гаснет
  pass(r, post.final, post.ldr); if (!finish.raw) { post.aa.uniforms.uT.value = post.ldr.texture; pass(r, post.aa, post.ldr2); }
  post.up2.uniforms.uT.value = (finish.raw ? post.ldr : post.ldr2).texture; post.up2.uniforms.uFrame.value = U.uFrame.value; pass(r, post.up2, null);
}

const state = { t: 0, playing: true, speed: 1, loop: true, a: range.a, b: range.b, take: take.id };   // a…b — повторяемый участок
if (matchMedia('(prefers-reduced-motion: reduce)').matches) { state.playing = false; state.t = 4.6; }
let ver = 0, auto = true, fps = 60;
const api = {
  canvas, range, free, get marks() { return shot.marks; }, takes: TAKES, looks: LOOKS,
  speedAt: t => Math.abs(shot.s(Math.min(t + .03, shot.dur)) - shot.s(Math.max(t - .03, 0))) / .06,
  touch() { ver++; sand.lit = undefined; drawn = false; },                                  // что-то поменяли — кадр надо перерисовать
  stats: () => ({ fps, rows: sceneRT.height, out: canvas.height, hq }),
  res: v => { auto = v === 'auto'; quality.px = auto ? TOP : v; if (!hq) resize(); api.touch(); },
  snapshot() { const was = hq; if (!was) { hq = true; resize(); } sand.lit = undefined; render(state.t, clock); canvas.toBlob(b => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `strelka-${state.t.toFixed(2)}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }, 'image/png'); if (!was) { hq = false; resize(); } },
};
const setRange = (a, b) => { range.a = a; range.b = b; state.a = a; state.b = b; if (state.t < a || state.t >= b) state.t = a; };
api.setTake = id => { take = TAKES.find(q => q.id === id) || TAKES[0]; state.take = take.id; const was = state.t; setRange(take.from, take.to); state.t = Math.min(Math.max(was, take.from), take.to - 1e-3); replan(); api.touch(); };
// ---------- сборка сцены ----------
{ const say = boot.part(.40, .94), m = performance.now();
  coast = await new Coast({ clouds, r: renderer, U, shared, post, sand, camera, mats, geos, meshes, small }).build(say); shot = coast.shot; path = shot.path;
  await say('Compiling shaders', .82); for (const q of [coast.world, coast.trail, coast.grain, coast.dewScene]) await renderer.compileAsync(q, camera); mark.coast = performance.now() - m;
  sand.load(shot); const q = performance.now(); await sand.warm(renderer, k => say('Simulating the dust', .9 + k * .1)); mark.warm = performance.now() - q; }
api.knobs = makeKnobs({ U, post, gain, cam, lens, replan, coast });
const offline = new Offline({ renderer, post, sand, camera, U, wind, get shot() { return shot; }, canvas, state, view, draw, finish, aim, onArrow, range,
  setup(o) { fixed = o && { w: o.w, h: o.h }; shutter = o ? 0 : 1 / 50; finish.raw = !!o; sand.fineMist = !!o; if (!o) post.dof.uniforms.uTurn.value = 0; resize(); document.body.classList.toggle('rendering', !!o); }, gate(v) { shutter = v; }, setRig(f) { rig = f; U.uNear.value = f ? 1 : 0; }, live() { api.touch(); seen = 0; } });
const ui = initUI(state, view, api, offline); coast.settle(true);                       // ручки выставлены: сразу чистовое небо, без черновика
// Под медленные GPU качество снижается само
let last = performance.now(), clock = 0, slow = 0, seen = 0, fast = 0, raises = 0;
function tick(now) {
  if (offline.busy) { last = now; requestAnimationFrame(tick); return; }                  // пока идёт рендер, живой кадр стоит
  const raw = (now - last) / 1000, dt = Math.min(raw, .1); last = now; clock += dt; seen++;
  fps += ((raw > 0 ? 1 / raw : 60) - fps) * .06;
  // участок повторяется, когда дошли до его конца изнутри; если время перетащили за участок, дубль просто играет дальше
  if (state.playing) { const was = state.t; state.t += Math.min(dt, Math.max(2.2 / Math.max(fps, 20), .034)) * state.speed;      // если один кадр задержался, дубль чуть притормозит, а не прыгнет
    if ((was < state.b && state.t >= state.b) || state.t >= range.b) { if (state.loop) state.t = state.a; else { state.t = Math.min(state.b, range.b) - 1e-3; state.playing = false; } } }
  if (seen > 30 && raw < .2 && !document.hidden && state.playing && auto) {
    slow = slow * .96 + (dt > .030 ? 1 : 0) * .04;
    if (slow > .8 && quality.px > 720) { quality.px = Math.max(720, quality.px * .85); if (quality.px < 800 && quality.stride < 3) quality.stride++; slow = 0; seen = 0; fast = 0; resize(); }
    // если просадка была временной (вкладку прятали), качество возвращается
    fast = dt < .019 ? fast + dt : Math.max(0, fast - dt * 4); if (fast > 4 && quality.px < TOP && raises < 3) { raises++; quality.px = Math.min(TOP, quality.px / .85); quality.stride = Math.max(1, quality.stride - 1); fast = 0; slow = 0; seen = 0; resize(); }
  }
  view.yaw += (view.ty - view.yaw) * .1; view.pitch += (view.tp - view.pitch) * .1; view.zoom += (view.tz - view.zoom) * .1;
  if (Math.abs(view.yaw) < 1e-4) view.yaw = 0; if (Math.abs(view.pitch) < 1e-4) view.pitch = 0;
  free.step(dt);
  const key = [state.t, view.yaw, view.pitch, view.zoom, ver, ...(free.on ? free.pose : [])].map(v => v.toFixed(3)).join(); still = !state.playing && key === tick.key ? still + dt : 0; tick.key = key;
  if (coast.need > 1 || coast.land.cut >= 0) drawn = false;
  if (still > .22 && !hq && !small) { hq = true; sand.lit = undefined; resize(); } else if (!still && hq) { hq = false; seen = 0; resize(); }
  if (!hq || !drawn) { render(state.t, clock); drawn = true; } ui.sync(); requestAnimationFrame(tick);
}
await boot.step('Tuning to your graphics card', .96);
// 20 мс замера ≈ 16 мс вживую: там процессор и видеокарта работают параллельно
// Разрешение подбирается один раз, по самому тяжёлому куску дубля, чтобы не прыгало на ходу
if (!small) {
  const g = renderer.getContext(), px4 = new Uint8Array(4), cost = h => { quality.px = h; resize(); let best = 1e9; for (let k = 0; k < 3; k++) { let a = 0; for (let i = 0; i < 9; i++) { if (i === 3) { g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px4); a = performance.now(); } render(5.5 + k * .25 + i / 60, i / 60); } g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px4); best = k ? Math.max(best, (performance.now() - a) / 6) : (performance.now() - a) / 6; } return best; };
  cost(720); const c0 = cost(720), c1 = cost(1180), b = Math.max((c1 - c0) / (1180 ** 2 - 720 ** 2), 1e-7); TOP = quality.px = Math.round(Math.min(Math.max(Math.sqrt(Math.max(720 ** 2 + (20 - c0) / b, 1)), 900), 1260)); mark.fit = [c0, c1, TOP].map(v => +v.toFixed(1)); resize(); sand.goto(renderer, shot.wd(range.a));
}
requestAnimationFrame(t => { last = t; document.body.classList.add('ready'); boot.done(); requestAnimationFrame(tick); });

// Для отладки и съёмки кадров: __demo.shot(t) рисует точный момент
const loadScreen = document.getElementById('load').cloneNode(true);
window.__demo = {
  loadScreen, filmOn(f) { movie = f; }, filmAim: q => point(q), film: async o => (await import('./film.js')).film(window.__demo, o),      // фильм-демонстрация в папку renders
  coast, free, cam, lens, replan, mark, sand, wind, post, exportSim: url => exportSim(renderer, shot, makeEvents(path, SIM.seed, shot.launchS), url, START.dur),
  state, quality, view, ui, api, offline, renderer, render, resize, U, camera,
  // крупные планы в папку renders
  closeups: async (list, o) => { const m = await import('./closeups.js'); return m.closeups(offline, list || m.LIST, { mood: c => { coast.lens.amount = c ? c.drops ?? 0 : 1; const b = [...document.querySelectorAll('#looks button')].find(q => q.textContent === (c?.mood || 'Dusk')); if (b?.getAttribute('aria-pressed') !== 'true') { b.click(); coast.settle(true); } }, ...o }); },
  shot(t, w = 1600, type = 'image/jpeg') { state.playing = false; state.t = t; render(t, t); render(t, t); const c = document.createElement('canvas'); c.width = w; c.height = Math.round(w * canvas.height / canvas.width); c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height); return c.toDataURL(type, .93); },
};
