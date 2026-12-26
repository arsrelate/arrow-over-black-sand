import * as THREE from 'three';
import { CoastSky, SUN0, CUTS } from './sky.js';
import { CoastLand } from './terrain.js';
import { HEAD, NOISE } from '../glsl.js';
import { CONST, ENV, PANO, SWASH, swashTable, REFL, SEAY, variant } from './glsl.js';
import { waves, mistNoise, seaGeometry, seaMaterial, domeMaterial } from './sea.js';
import { grassMesh } from './grass.js';
import { tex } from '../assets.js';
import { buildPath, N, frameAt } from '../path.js';
import { direct } from '../timeline.js';
import { spray, FOOT } from './spray.js';
import { Lens } from './lens.js';
import { MIRR, Silhouettes } from './mirror.js';
import { SHORE_RUN } from './shot.js';
export { TAKES } from './shot.js';
import clouds from '../assets/clouds.webp?inline';
// ПОБЕРЕЖЬЕ: собирает мир вокруг стрелки — небо, берег, холмы, воду, траву — и дополняет ими общие материалы песка, пыли и следа.
const V = v => ({ value: v }), rad = Math.PI / 180, dir = (az, el) => new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
export const loadClouds = () => tex(clouds, { wrapS: THREE.RepeatWrapping, generateMipmaps: false, minFilter: THREE.LinearFilter });
export class Coast {
  constructor(o) { this.o = o; }
  // собирается по шагам: между ними экран успевает показать, что происходит
  async build(say) {
    const { clouds, r, U, shared, post, sand, camera, mats, geos, meshes, small } = this.o; await say('Mapping the shoreline', 0);
    const shot = this.shot = SHORE_RUN; { shot.path = buildPath(shot.pts, shot.origin); shot.mapC = new THREE.Vector2(...shot.mapC); shot.heroC = new THREE.Vector2(...shot.hero); shot.floor = SEAY + .015; }
    Object.assign(this, { r, U, sand, camera, post, small }); this.need = this.gen = 0;
    // положение солнца — где светлая полоса у горизонта, градусы вправо от оси кадра
    this.sun = { ...SUN0, power: 1, disc: 0 }; this.shade = 1; this.drift = 1; this.fog = { haze: 1, low: 1, height: 9, patch: .75, warm: 0 };
    const S = this.sky = new CoastSky(r, shared.noise3, clouds, small);
    this.mine = { uIrr: S.irr.texture, uKey: new THREE.Vector3(.5215, .19, -.832), uKeyC: new THREE.Vector3(1.02, .96, .86) };
    Object.assign(U, { uKey: V(this.mine.uKey), uKeyC: V(this.mine.uKeyC), uEnv: S.u.uEnv, uAtm: S.u.uAtm, uCl: S.u.uCl, uSunD: S.u.uSunD, uDisc: V(new THREE.Vector3()), uDisc2: V(new THREE.Vector3()), uSunG: V(new THREE.Vector4()), uMistN: V(mistNoise(r)), uFog: V(new THREE.Vector4()), uFog2: V(new THREE.Vector2(0, 1)), uFogT: V(new THREE.Vector3(1, 1, 1)), uHalo: V(Array.from({ length: 4 }, () => new THREE.Vector4())), uHaloC: V(new THREE.Vector3()), uW2: V(0), uShade: V(new THREE.Vector2()), uDrift: V(0), uSea: V(new THREE.Vector4(1, 1, 0, 0)), uWav: V(waves(r).texture) });
    this.halo = 1; this.glow = { base: U.uFogT.value };
    await say('Painting the sky', .12); this.bakeSky(false); this.tone(S.read()); await say('Raising the cliffs', .28); this.land = new CoastLand(r, U, shot, shared, S.irr.texture, small); this.land.light(false); this.sil = new Silhouettes(U, [this.land.tops(0), this.land.tops(1)], V);
    direct(shot, shot.path); { const b = shot.birthTex = new THREE.DataTexture(shot.birth, N, 1, THREE.RedFormat, THREE.FloatType); b.minFilter = b.magFilter = THREE.LinearFilter; b.needsUpdate = true; }
    // где под стрелкой мокро: там не пыль и камни, а брызги
    { const w = new Float32Array(N), P = shot.path, ss = (a, b, v) => { v = Math.min(Math.max((v - a) / (b - a), 0), 1); return v * v * (3 - 2 * v); }; for (let i = 0; i < N; i++) { const f = frameAt(P, i * P.step).P; w[i] = 1 - ss(10, 19, this.land.inland(f.x, f.z)); } shot.dry = q => Math.max(0, 1 - w[Math.min(Math.max(Math.round(q / P.step), 0), N - 1)] * 1.04); const w2 = this.wet = new Float32Array(N * 2); { let q = 0; const sp = t => (shot.s(t + .02) - shot.s(t - .02)) / .04; for (let i = 0; i < N; i++) { while (q < shot.dur && shot.s(q) < i * P.step + FOOT) q += 1 / 240; w2[i * 2] = w[i]; w2[i * 2 + 1] = ss(7, 30, sp(Math.min(q, shot.dur - .05))); } }
      const t = new THREE.DataTexture(w2, N, 1, THREE.RGFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; U.uWetT = V(t); U.uSplash = V(1); this.swash = swashTable(); U.uSw = V(this.swash(40)); }
    // --- материалы: общие заготовки плюс туман и берег ---
    const fogged = s => s.replace('o=enc(c); }', '{ vec3 r_=vP-cameraPosition; float d_=length(r_); o=enc(air(c,cameraPosition,vP,d_,r_/d_)); } }');
    const gm = variant(mats.ground, THREE, s => s.replace('in vec3 position; out vec3 vP;', CONST + 'uniform sampler2D uFar; in vec3 position; out vec3 vP;').replace('in vec3 vP; out vec4 o;', PANO + MIRR + SWASH + REFL + 'uniform float uW2; uniform sampler2D uFar,uCov2; in vec3 vP; out vec4 o;'));
    const hm = variant(mats.head, THREE, s => s.replace('in vec3 vN,vP,vL;', ENV + 'in vec3 vN,vP,vL;').replace('o=vec4(enc(c*uGlow).rgb,0.);', 'vec3 r_=vP-cameraPosition; float d_=length(r_); o=vec4(enc(air(c*uGlow,cameraPosition,vP,d_,r_/d_)).rgb,0.);'));
    const tm = variant(mats.trail, THREE, s => s.replace('in vec4 aT;', ENV + 'out float vF; in vec4 aT;').replace('vT=aT;', 'vT=aT; vF=exp(-airTau(cameraPosition,w,length(w-cameraPosition)));').replace('in vec4 vT; in float vX', 'in float vF; in vec4 vT; in float vX').replace('o=vec4(c*al*uGlow,al*min(uGlow,1.));', 'o=vec4(c*al*uGlow,al*min(uGlow,1.))*vF;'));
    const lm = variant(mats.threads, THREE, s => s.replace('in vec3 position,aA,aB;', ENV + 'in vec3 position,aA,aB;').replace('vC=vec4(tint', 'a*=exp(-airTau(cameraPosition,c,length(c-cameraPosition))); vC=vec4(tint'));
    const add = (scene, geo, mat, order = 0) => { const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.renderOrder = order; scene.add(m); return m; };
    const w = this.world = new THREE.Scene(), t = this.trail = new THREE.Scene(); add(w, geos.ground, gm);
    const rk = variant(meshes.rocks.children[0].material, THREE, fogged); for (const c of meshes.rocks.children) add(w, c.geometry, rk); add(w, meshes.stones.geometry, variant(meshes.stones.material, THREE, s => fogged(s).replace('float on=hit*', 'float on=step(textureLod(uWetT,vec2((s/uPathStep+.5)/1024.,.5),0.).x,.35)*hit*').replace('uniform sampler2D uBirth;', 'uniform sampler2D uBirth,uWetT;')));
    await say('Planting dune grass', .55); const gr = grassMesh(r, U, this.land, shot, small ? 3500 : 15000), gv = variant(gr.material, THREE); gr.children.forEach(m => { m.material = gv; }); w.add(gr); this.grass = gr; await say('Filling the ocean', .64);
    w.add(this.land.stacks(U, [HEAD, NOISE], 0), this.land.stacks(U, [HEAD, NOISE], 1)); add(w, geos.head, hm, 1); add(w, seaGeometry(small ? 240 : 420, small ? 180 : 260), seaMaterial(U), 1); add(w, new THREE.IcosahedronGeometry(1, 3), domeMaterial(U), 2);
    add(t, geos.threads, lm, 0); add(t, geos.trail, tm, 1);
    const pm = variant(mats.grains, THREE, s => s.replace('uniform vec2 uRes;\n      const float W=60.;', 'uniform vec2 uRes; uniform vec3 uCam;\n      const float W=60.;').replace('cov*life/(1.+len/r*.35)); }', 'cov*life/(1.+len/r*.35)); vec3 r_=p-uCam; float d_=length(r_); vC.rgb=air(vC.rgb,uCam,p,d_,r_/d_); }').replace('float life=step(.02,x)', 'float life=(1.-textureLod(uWetT,vec2((s/uPathStep+.5)/1024.,.5),0.).x)*step(.02,x)').replace('uniform sampler2D uBirth;', 'uniform sampler2D uBirth,uWetT;'));
    await say('Simulating the water', .74); this.grain = new THREE.Scene(); add(this.grain, geos.grains, pm); const sp = spray(U, small); this.water = [sp.sheet, sp.drops]; for (const q of [sp.sheet, sp.drops, sp.dew]) q.material = variant(q.material, THREE); this.grain.add(sp.sheet, sp.drops, sp.veil);
    this.dewScene = new THREE.Scene(); this.dewScene.add(sp.dew); this.dewRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }); U.uDew.value = this.dewRT.texture;
    this.lens = new Lens(shot, FOOT, this.wet);
    // карты этого проезда — в общие параметры шейдеров
    const b = shot.baked, set = (k, v) => { U[k].value = v; }; set('uPathTex', b.pathTex); set('uPathStep', shot.path.step); set('uMacro', b.macro.texture); set('uMacroL', this.land.macroL.texture); set('uPm', b.pathMap.texture); set('uHH', b.HH.texture); set('uHero', this.land.hero.texture); set('uIrr', this.mine.uIrr);
    set('uBirth', shot.birthTex); set('uMapC', shot.mapC); set('uMapS', shot.mapS); set('uHeroC', shot.heroC); set('uLaunch', shot.launchS); set('uTail', shot.tail); return this;
  }
  // небо и цвет солнца
  bakeSky(quick) { const s = this.sun; this.sky.u.uSunD.value.copy(dir(s.az * rad, s.el * rad)); this.sky.bake(quick); this.spots(); }
  spots() { const u = this.sky.u; this.U.uShade.value.x = u.uDay.value * Math.min(u.uPh.value.x, 1) * this.shade; }
  tone(px) {
    const s = this.sun, at = (i, j) => [0, 1, 2].map(k => px[(j * 64 + i) * 4 + k]);
    // ключевой свет — не точка, а вся светлая полоса вокруг солнца: выше его и мягче
    const el = (s.el * .92 + 8) * rad; this.mine.uKey.copy(dir(s.az * rad, el)); const c = at(Math.round((s.az / 360 + .5) * 64) & 63, 17), k = 1 / Math.max(c[0], c[1], c[2], 1e-3), low = Math.min(Math.max((s.el + 3) / 6, .05), 1), hi = Math.min(Math.max((s.el - 3) / 25, 0), 1);
    this.mine.uKeyC.set(c[0] * k, c[1] * k, c[2] * k).lerp(new THREE.Vector3(1.04, .97, .86), .45).multiplyScalar((.95 * low + 2.7 * hi) * s.power); this.up = at(0, 31);
const tint = new THREE.Vector3(1.0, .66 + .28 * hi, .40 + .50 * hi); this.U.uDisc.value.copy(tint).multiplyScalar(1.4 * s.disc * low * (1 + 14 * hi)); this.U.uDisc2.value.copy(tint).multiplyScalar(low * s.power * (1 + 1.5 * hi) * (.30 + .70 * Math.min(Math.max((this.sky.u.uAir.value.z - 1) / .5, 0), 1)));
    // солнце, которое блестит на воде: только если открыт его диск. В сумерках оно за дымкой, и блика нет
    const see = Math.min(s.disc / .4, 1.5) * Math.min(Math.max((s.el + .6) / 1.2, 0), 1), g = this.mine.uKeyC, h = Math.min(hi * 2, 1), q = [1, .66, .40].map(v => v + (1 - v) * h); this.U.uSunG.value.set(g.x * q[0] * see, g.y * q[1] * see, g.z * q[2] * see, see);
  }
  // Лист воды рисуется поверх готового кадра и преломляет его. Вживую выдержка для воды короче общей, как у вспышки: капли остаются каплями. На скорости лист снимается несколькими моментами
  beforeWater(bg, v, live) {
    const U = this.U, tip = U.uTip.value, pr = m => { v.copy(tip).applyMatrix4(m); return [v.x, v.y]; }, a = pr(U.uVP.value), b = pr(U.uPrevVP.value), px = Math.hypot((a[0] - b[0]) * U.uRes.value.x, (a[1] - b[1]) * U.uRes.value.y) / 2, ws = U.uWs.value = live ? .3 : 1, k = Math.min(Math.max(Math.round(px * ws / 3), 1), this.small ? 2 : live ? 3 : 6);
U.uBg.value = bg; U.uCopies.value = k; const g = this.water[0]; g.geometry.instanceCount = k + 1;
    // цельный лист бывает только там, где стрелка шла медленно: на полном ходу его незачем и считать
    const st = this.shot.path.step, s0 = U.uS.value - FOOT; let slow = 0; for (let q = 0; q < 13; q += st * .5) { const i = Math.round((s0 - q) / st); if (i >= 0 && i < this.wet.length / 2 && this.wet[i * 2] > .02) slow = Math.max(slow, 1 - this.wet[i * 2 + 1]); } g.visible = slow > .12;
    // облако росы мягкое — ему хватает уменьшенного размера
    const r = this.r, d = this.dewRT, div = live ? 3 : 2, W = Math.ceil(U.uRes.value.x / div), H = Math.ceil(U.uRes.value.y / div); if (d.width !== W || d.height !== H) d.setSize(W, H); U.uDewK.value = U.uRes.value.y / H; r.setRenderTarget(d); r.setClearColor(0, 0); r.clear(); if (U.uSplash.value > 0 && s0 > 0) r.render(this.dewScene, this.camera);
  }
  // что пересчитать перед кадром: 1 — черновик, пока ручку тянут; 2 — начисто, когда отпустили
  dirty() { this.need = 2; this.fresh = true; this.gen++; this.cut = 0; this.asked = this.ready = false; this.quickT = performance.now(); }
  ask(last) { const g = this.gen; this.asking = true; this.sky.readAsync().then(px => { this.asking = false; if (last && g !== this.gen) return; this.tone(px); if (last) this.ready = true; else this.got = true; }); }
  settle(final) {
    if (this.need < 2) return; const L = this.land;
    if (final) { this.gen++; this.need = 0; this.bakeSky(false); this.tone(this.sky.read()); L.light(false); }
    else if (this.got) { this.got = false; const k = this.sun.az + '/' + this.sun.el; L.light(true, k !== this.lit); this.lit = k; }
    else if (this.fresh) { if (this.asking) return; this.fresh = false; this.bakeSky(true); this.ask(false); }      // следующий черновик — только когда видеокарта управилась с прошлым
    else if (performance.now() - this.quickT < 220) return;
    else if (this.cut < CUTS) this.sky.strip(this.cut++);
    else if (!this.asked) { this.asked = true; this.sky.join(this.sky.hi); this.ask(true); }
    else if (this.ready) { this.need = 0; L.light(false); }
  }
  // перед каждым кадром: w — мировое время, оно же ход волн, тумана и травы
  frame(w, LA, LB, tip, body, glow, height) {
    const U = this.U, f = this.fog; U.uW2.value = w * .9 + 40; U.uSw.value = this.swash(U.uW2.value); U.uShade.value.y = w * this.drift; U.uFog2.value.set(w + 40, .85); U.uDrift.value = w * .00055 * this.drift;
    U.uFog.value.set(1.15e-4 * f.haze, 1.7e-3 * f.low, f.height, f.patch); const k = f.warm; U.uFogT.value.set(.86 + .16 * k, .90 + .02 * k, .95 - .16 * k);
    this.sil.update(U.uCam.value); const H = U.uHalo.value; H[0].set(tip.x, tip.y + .4, tip.z, .55); H[1].set(body.x, body.y, body.z, .9); H[2].set((LA[4].x + LB[4].x) / 2, (LA[4].y + LB[4].y) / 2, (LA[4].z + LB[4].z) / 2, .8); H[3].set((LA[5].x + LB[5].x) / 2, (LA[5].y + LB[5].y) / 2, (LA[5].z + LB[5].z) / 2, .6); U.uHaloC.value.copy(U.uLamp.value).multiplyScalar(glow * 1.7 * this.halo);
    U.uPnL.value = Math.max(0, Math.log2((this.land.pw / 4.3983) / (height * .5 / U.uTanH.value)));
  }
}
