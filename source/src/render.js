import * as THREE from 'three';
import { fsMaterial, pass } from './bake.js';
import { Mp4, videoSupport } from './mp4.js';
// Рендер не в реальном времени: каждый кадр складывается из многих моментов выдержки со сдвигом на долю пикселя.
// Отсюда настоящий смаз, чистые края и расфокус без узора. Файлы сохраняет локальный сервер (render/server.mjs), без него — загрузки браузера.
export const bridge = (act, args = {}, body, method = 'POST') => fetch(`./__render/${act}?${new URLSearchParams(args)}`, { method, headers: { 'x-arrow': '1' }, body });
const breathe = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
const SPEED = 'arrow-dust-render-speed-3', EDGE = [[0, 0], [1.3, 1], [1.3, -1], [6, 0]];
const STEP = [24, 9, 6];            // шаг между моментами, условных пикселей: черновик, обычный, максимум
// Во сколько раз момент тяжелее пустого кадра: по секундам дубля, замер на M1 Max. Нужно только для оценки времени
const LOAD = [[0, 1], [2.7, 1.05], [3.5, 1.65], [4.3, 2.1], [5.1, 2.35], [5.9, 2.9], [6.7, 2.6], [7.5, 1.6], [8.3, 1.75], [9.1, 2.05], [9.9, 2.6], [11, 2.4], [20, 2.2]];
const load = t => { let i = 0; while (i < LOAD.length - 2 && t > LOAD[i + 1][0]) i++; const [a, b] = LOAD[i], [c, d] = LOAD[i + 1]; return b + (d - b) * (t - a) / (c - a); };
export class Offline {
  constructor(env) {
    Object.defineProperties(this, Object.getOwnPropertyDescriptors(env)); this.busy = false; this.halt = false; try { this.rate = +localStorage.getItem(SPEED) || 1; } catch { this.rate = 1; }
    this.add = fsMaterial(`uniform sampler2D uT; uniform float uK; out vec4 o; void main(){ o=vec4(min(texelFetch(uT,ivec2(gl_FragCoord.xy),0).rgb,vec3(60.))*uK,1.); }`, { uT: { value: null }, uK: { value: 1 } }, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
    this.put = fsMaterial(`uniform sampler2D uT; out vec4 o; void main(){ o=vec4(max(texelFetch(uT,ivec2(gl_FragCoord.xy),0).rgb,vec3(0)),1.); }`, { uT: { value: null } });
  }
  async info() { try { const r = await bridge('info', {}, undefined, 'GET'); return r.ok ? await r.json() : null; } catch { return null; } }
  frames(o) { return o.still ? 1 : Math.max(1, Math.round((o.b - o.a) * o.fps)); }
  time(o, i) { return o.still ? o.a : o.a + i / o.fps; }
  open(o) { return o.still ? 1 / 100 : o.shutter / 360 / o.fps; }
  // Сколько моментов нужно кадру: чем дальше за выдержку уехала картинка, тем больше, чтобы смаз был сплошным, а не из копий
  moments(o, T) {
    const cam = this.camera, was = cam.aspect, h = this.open(o) * this.post.mb.uniforms.uSh.value / 2, at = t => { t = Math.min(Math.max(t, 0), this.shot.dur - 1e-3); this.aim(t); return t; }, P = []; let far = 0; cam.aspect = o.w / o.h;
    const t0 = at(T - h), s = this.shot.s(t0), v = new THREE.Vector3(), put = p => { p.project(cam); return p.z < 1 ? [p.x * o.w / 2, p.y * o.h / 2] : null; };
    for (const e of EDGE) { this.onArrow(s, ...e, v); const w = v.clone(); P.push([put(v), w, null], [put(v.copy(w)), null, e]); }
    const s1 = this.shot.s(at(T + h)); for (const [a, w, e] of P) { if (w) v.copy(w); else this.onArrow(s1, ...e, v); const b = put(v); if (a && b && Math.abs(b[0]) < o.w * .75 && Math.abs(b[1]) < o.h * .75) far = Math.max(far, Math.hypot(a[0] - b[0], a[1] - b[1])); }
    cam.aspect = was; return Math.min(Math.max(o.samples, Math.ceil(far / o.h * 3500 / STEP[o.samples > 24 ? 2 : o.samples > 3 ? 1 : 0])), o.samples * 4);
  }
  // всего работы в рендере: моменты с учётом их тяжести
  plan(o) { const key = [o.w, o.h, o.fps, o.a, o.b, o.samples, o.shutter, o.still].join(); if (this.last?.key !== key) { const n = this.frames(o); let sum = 0; for (let i = 0; i < n; i++) { const T = this.time(o, i); sum += this.moments(o, T) * load(T); } this.last = { key, sum }; this.aim(this.state.t); } return this.last.sum; }
  raw(o) { const mp = o.w * o.h / 1e6; return this.plan(o) * (.0042 + .00345 * mp) + this.frames(o) * (.015 + .003 * mp); }     // секунд на M1 Max
  guess(o) { return this.raw(o) * this.rate; }
  // lens — радиус диафрагмы в метрах: камера сдвигается по кругу линзы вокруг точки фокуса, и глубина резкости выходит настоящей
  expose(T, n, open, rig) {
    const r = this.renderer, { w, h } = this.size, cam = this.camera, mb = this.post.mb.uniforms.uSh.value, turn = this.post.dof.uniforms.uTurn; r.setRenderTarget(this.acc); r.setClearColor(0, 0); r.clear(); this.gate(open / n); if (this.U.uMom) this.U.uMom.value = n;     // промежутки между моментами заполняет обычный смаз
    for (let i = 0; i < n; i++) {
      const t = Math.min(Math.max(T + ((i + .5) / n - .5) * open * mb, 0), this.shot.dur - 1e-3), a = i * 2.399963, q = n > 1 ? Math.sqrt((i + .5) / n) * .62 : 0; let sx = Math.cos(a) * q, sy = Math.sin(a) * q;
      if (rig) { const k = (i * 61 + 17) % n, R = rig.radius * Math.sqrt((k + .5) / n), b = k * 2.399963, m = h / 2 / (rig.focus * Math.tan(rig.fov * Math.PI / 360)); rig.lens = [Math.cos(b) * R, Math.sin(b) * R]; sx -= rig.lens[0] * m; sy += rig.lens[1] * m; }
      cam.setViewOffset(w, h, sx, sy, w, h); turn.value = i * 1.7;
      this.sand.lit = undefined; this.draw(t, t, T); this.add.uniforms.uT.value = this.post.hdr.texture; this.add.uniforms.uK.value = 1 / n; pass(r, this.add, this.acc);
    }
    cam.clearViewOffset(); this.put.uniforms.uT.value = this.acc.texture; pass(r, this.put, this.post.hdr); this.finish(T);
  }
  // o: { w, h, fps, a, b, still, samples, shutter, codec: 'avc' | 'hevc', format: 'mp4' | 'png', name }; on(готово, всего, осталось секунд)
  async run(o, on) {
    if (this.busy) return; this.busy = true; this.halt = false; const back = this.state.playing, t0 = performance.now(); this.state.playing = false; let vid = null;
    try {
      const n = this.frames(o), open = this.open(o), raw = this.raw(o); this.size = { w: o.w, h: o.h };
      if (o.format === 'mp4' && !o.still) { if (!window.VideoEncoder) throw new Error('This browser cannot record video. Open the demo in Chrome or choose PNG frames'); const cfg = await videoSupport(o.w, o.h, o.fps, o.codec); if (!cfg) throw new Error('The graphics card cannot encode this size. Choose a smaller size, another codec or PNG frames'); vid = new Mp4(cfg, o.fps); }
      this.setup(o); this.acc = new THREE.WebGLRenderTarget(o.w, o.h, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); on(0, n, 0); await breathe();
      const f0 = performance.now(), sec = () => (performance.now() - t0) / 1000, all = this.plan(o); let file = null, dir = '', used = 0;
      for (let i = 0; i < n; i++) {
        if (this.halt) return { stopped: true, frames: i }; const T = this.time(o, i), m = this.moments(o, T); this.expose(T, m, open); used += m * load(T);
        if (vid) await vid.add(this.canvas);
        else { const b = await new Promise(q => this.canvas.toBlob(q, 'image/png')), name = o.still ? o.name + '.png' : `${String(i + 1).padStart(4, '0')}.png`; dir = o.still ? '' : o.name; const r = await bridge('save', { name, dir }, b).catch(() => null); if (r?.ok) file = (await r.json()).file; else if (o.still) this.download(b, name); else throw new Error('PNG frames can only be saved through the local demo server. Choose MP4'); }
        on(i + 1, n, (performance.now() - f0) / 1000 / used * (all - used)); await breathe();
      }
      if (n > 8) { this.rate = Math.min(Math.max((performance.now() - f0) / 1000 / raw, .2), 30); try { localStorage.setItem(SPEED, this.rate); } catch { /* не страшно */ } }
      if (!vid) return { file: file && !o.still ? file.replace(/\/[^/]*$/, '') : file, dir, name: o.still ? o.name + '.png' : '', sec: sec(), frames: n };
      const b = await vid.end(), name = o.name + '.mp4', r = await bridge('save', { name }, b).catch(() => null); if (r?.ok) file = (await r.json()).file; else this.download(b, name); return { file, dir: '', name, size: b.size, sec: sec(), frames: n };
    } finally { if (this.U.uMom) this.U.uMom.value = 1; vid?.close(); this.acc?.dispose(); this.camera.clearViewOffset(); this.setup(null); this.busy = false; this.state.playing = back && !o.still; this.live(); }
  }
  // один кадр со свободной камеры: p — { w, h, t, n, open, k, max, exp, name, dir }, rig — из closeups.js
  async photo(p, rig) {
    if (this.busy) return; this.busy = true; const d = this.post.dof.uniforms, f = this.post.final.uniforms, was = [d.uK.value, d.uMax.value, f.uExp.value], back = this.state.playing; this.state.playing = false;
    try {
      this.size = { w: p.w, h: p.h }; this.setup(p); this.setRig(rig); this.acc = new THREE.WebGLRenderTarget(p.w, p.h, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
      d.uK.value = p.k; d.uMax.value = p.max; f.uExp.value *= p.exp ?? 1; this.expose(p.t, p.n, p.open, rig); const b = await new Promise(q => this.canvas.toBlob(q, 'image/png')), r = await bridge('save', { name: p.name, dir: p.dir }, b); return r.ok;
    } finally { if (this.U.uMom) this.U.uMom.value = 1; [d.uK.value, d.uMax.value, f.uExp.value] = was; this.setRig(null); this.acc?.dispose(); this.camera.clearViewOffset(); this.setup(null); this.busy = false; this.state.playing = back; this.live(); }
  }
  download(b, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
}
