import * as THREE from 'three';
import { fsMaterial, pass } from './bake.js';
import { MAP } from './glsl.js';
import { frameAt } from './path.js';
import { SIM } from './sim.js';
import { EMIT } from './events.js';
// Выгрузка сцены для офлайн-симуляции: рельеф, ход стрелки по часам пыли, порывы (шаги в README.md). end — до какой секунды проезда считать воздух
export async function exportSim(r, shot, events, url, end) {
  const { org, size } = SIM, nx = 500, nz = 480, rt = new THREE.WebGLRenderTarget(nx, nz, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
  pass(r, fsMaterial(MAP + `in vec2 vUv; out vec4 o; uniform sampler2D uH; void main(){ vec2 p=vec2(${org[0].toFixed(3)},${org[2].toFixed(3)})+vUv*vec2(${size[0].toFixed(3)},${size[2].toFixed(3)}); o=textureLod(uH,mapUv(p),0.); }`, { uH: { value: shot.baked.macro.texture }, uMapC: { value: shot.mapC }, uMapS: { value: shot.mapS } }), rt);
  const px = new Float32Array(nx * nz * 4); r.readRenderTargetPixels(rt, 0, 0, nx, nz, px); r.setRenderTarget(null); const h = new Float32Array(nx * nz); for (let i = 0; i < h.length; i++) h[i] = px[i * 4];
  await fetch(url + 'ground.bin', { method: 'POST', body: h.buffer });
  const tl = []; for (let t = 0; t <= end + .001; t += 1 / 240) { const s = shot.s(t), f = frameAt(shot.path, s - 1.0), k = frameAt(shot.path, s - EMIT); tl.push([shot.wd(t), s, f.P.x, f.P.y, f.P.z, f.T.x, f.T.z, f.U.x, f.U.y, f.U.z, k.P.x - Math.sin(k.bank) * k.S.x * 1.2, k.ground + .06, k.P.z - Math.sin(k.bank) * k.S.z * 1.2].map(v => +v.toFixed(4))); }
  const bs = s => { const f = Math.min(Math.max((s + EMIT) / shot.path.step, 0), 1022.99), i = Math.floor(f); return shot.birthD[i] + (shot.birthD[i + 1] - shot.birthD[i]) * (f - i); };
  const ev = events.filter(e => e.kind < 2).map(e => { const f = frameAt(shot.path, e.s); return [bs(e.s), f.P.x + f.S.x * e.side * 1.2, f.ground + .08, f.P.z + f.S.z * e.side * 1.2, ...e.n, e.V0, e.R0, e.Q, e.mass, e.kind].map(v => +v.toFixed(4)); }).filter(e => e[1] > org[0] - 2 && e[1] < org[0] + size[0] + 2 && e[3] > org[2] - 2 && e[3] < org[2] + size[2] + 2 && e[0] < 900);
  await fetch(url + 'scene.json', { method: 'POST', body: JSON.stringify({ org, size, nx, nz, wind: SIM.wind, timeline: tl, events: ev }) });
  let lo = 1e9, hi = -1e9; for (const v of h) { lo = Math.min(lo, v); hi = Math.max(hi, v); } return { lo, hi, events: ev.length, t0: Math.min(...ev.map(e => e[0])), t1: Math.max(...ev.map(e => e[0])), wdEnd: shot.wd(end) };
}
