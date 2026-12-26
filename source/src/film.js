import * as THREE from 'three';
import { frameAt, HALF } from './path.js';
import { pass } from './bake.js';
import { Mp4, videoSupport } from './mp4.js';
import { bridge } from './render.js';
// ФИЛЬМ-ДЕМОНСТРАЦИЯ: как будто кто-то крутит сцену в браузере. Интерфейс настоящий: скрипт нажимает те же кнопки, их вид снимается с самой страницы и ложится на чистовые кадры.
// Запуск в консоли страницы: await __demo.film(). V — секунды фильма, t — секунды дубля.
const $ = q => document.querySelector(q), clamp = (v, a, b) => Math.min(Math.max(v, a), b), ease = k => { k = clamp(k, 0, 1); return k * k * k * (k * (k * 6 - 15) + 10); }, Y = new THREE.Vector3(0, 1, 0), END = 44.8;
const LOAD = [[0, 'Loading air currents', .03], [.55, 'Loading air currents', .32], [.8, 'Mapping the shoreline', .43], [1.05, 'Painting the sky', .52], [1.3, 'Raising the cliffs', .60], [1.55, 'Filling the ocean', .76], [1.8, 'Simulating the water', .82], [2.05, 'Compiling shaders', .90], [2.35, 'Simulating the dust', .96], [2.65, 'Ready', 1]];
const cams = n => () => [...$('#cams').children].find(b => b.value === n), look = n => () => [...$('#looks').children].find(b => b.textContent === n), at = q => { const r = (typeof q === 'function' ? q() : $(q)).getBoundingClientRect(); return [r.left + r.width * .5, r.top + r.height * .56]; };

export async function film(d, o = {}) {
  const { w = 1920, h = 1080, fps = 30, samples = 8, from = 0, to = END, name = 'demo-online', still = null } = o, { offline: off, state, coast, ui } = d, shot = coast.shot, path = shot.path, r = d.renderer, post = d.post;
  // ---------- время дубля ----------
  const T = [[0, 3, () => 2.3], [3, 5.8, v => 2.3 + v - 3], [5.8, 14.2, () => 5.1], [14.2, 15.05, () => 8.2], [15.05, 16.9, v => 8.2 + 5.1 * ease((v - 15.05) / 1.85)], [16.9, 34.4, () => 13.3], [34.4, 35.2, () => 9.4], [35.2, 99, v => Math.min(9.4 + v - 35.2, 18.98)]];
  let lo = 0; const time = v => { v = Math.max(v, lo); const s = T.find(q => v < q[1]); return s[2](v); };
  // ---------- свободный полёт: точки относительно стрелки [вперёд, высота, влево] ----------
  const loc = (t, [f, y, l]) => { const F = frameAt(path, shot.s(t) - .9 * HALF), L = new THREE.Vector3().crossVectors(Y, F.T); const p = F.P.clone().addScaledVector(F.T, f).addScaledVector(L, l); p.y = path.ground(p.x, p.z) + y; return p; };
  const flight = (t, a, b, take, keys) => {
    let K = null; const v = new THREE.Vector3(); const make = () => { const c = shot.cam(t), e = c.eye.clone(), y = c.yaw * Math.PI / 180, p = c.pitch * Math.PI / 180, dist = e.distanceTo(loc(t, [0, 1, 0])), dir = new THREE.Vector3(Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p)); K = [[a, e, e.clone().addScaledVector(dir, dist), c.fov], ...keys.map(([s, q, m, f]) => [s, loc(t, q), loc(t, m), f])]; if (!take) K.shift(); };
    const spline = (i, V, get) => { const n = K.length, k = clamp(K.findIndex(q => q[0] > V) - 1, 0, n - 2), j = V >= K[n - 1][0] ? n - 2 : k, A = K[Math.max(j - 1, 0)], B = K[j], C = K[j + 1], D = K[Math.min(j + 2, n - 1)], H = C[0] - B[0], u = clamp((V - B[0]) / H, 0, 1), m = (p, q) => (p === q ? 0 : 1), sl = (P, Q) => (get(Q) - get(P)) / Math.max(Q[0] - P[0], 1e-3), mb = j === 0 ? 0 : sl(A, C), mc = j === n - 2 ? 0 : sl(B, D), u2 = u * u, u3 = u2 * u; return (2 * u3 - 3 * u2 + 1) * get(B) + (u3 - 2 * u2 + u) * H * mb + (-2 * u3 + 3 * u2) * get(C) + (u3 - u2) * H * mc; };
    const vec = (V, i) => new THREE.Vector3(spline(i, V, q => q[i].x), spline(i, V, q => q[i].y), spline(i, V, q => q[i].z));
    const f = V => { if (!K) make(); V = clamp(V, a, b); const eye = vec(V, 1), to_ = vec(V, 2); eye.y = Math.max(eye.y, path.ground(eye.x, eye.z) + .16); f.focus = v.copy(eye).distanceTo(to_); return { eye, look: to_, roll: 0, fov: spline(3, V, q => q[3]), lens: [0, 0] }; }; f.lens = [0, 0]; f.focus = 6; return f;
  };
  const sideAt = t => { const F = frameAt(path, shot.s(t)), L = new THREE.Vector3().crossVectors(Y, F.T); return Math.sign(shot.cam(t).eye.clone().sub(F.P).dot(L)) || 1; };
  let B = null, D = null, E = null;
  // ---------- что нажимает зритель ----------
  const click = q => () => (typeof q === 'function' ? q() : $(q)).click(), EV = [
    [0, () => { ui.setTake('main'); state.playing = true; }], [5.8, () => { state.playing = false; }],
    [7, click(cams('free'))], [7.15, () => { const s = sideAt(5.1); B = flight(5.1, 7.15, 14.15, true, [[9.2, [-2.6, .70, 4.7 * s], [-1.3, .70, .1 * s], 44], [10.9, [-5.7, 1.7, 2.3 * s], [-.3, .60, 0], 44], [12.4, [-4.5, 1.9, -3.0 * s], [-.2, .65, 0], 44], [14.15, [1.6, .60, -5.0 * s], [-.4, .90, 0], 44]]); off.setRig(B); }],
    [14.2, () => { off.setRig(null); click(cams('water'))(); }],
    [18, click(cams('free'))], [18.15, () => { D = flight(13.3, 18.15, 25.4, true, [[20.2, [-1.7, .40, 2.5], [-2.3, .42, .3], 42], [22.4, [-4.5, .30, .75], [-.6, .75, .1], 52], [25.4, [-5.4, .75, 3.5], [.9, 1.15, -.4], 48]]); off.setRig(D); }],
    [25.4, () => { E = flight(13.3, 25.4, 34, false, [[25.4, [-5.4, .75, 3.5], [.9, 1.15, -.4], 48], [34, [-4.4, 1.0, 4.9], [.9, 1.15, -.4], 45]]); off.setRig(E); }],
    [26.1, () => { document.querySelectorAll('.grp').forEach(g => { g.open = false; }); $('#gear').click(); }], [27, click(look('Sunset'))], [28.4, click(look('Storm'))], [29.8, click(look('Clear'))], [31.2, click(look('Blue Hour'))], [32.6, click(look('Dusk'))], [33.4, click('#gear')],
    [34.4, () => { off.setRig(null); click(cams('spray'))(); }], [35.2, () => { state.playing = true; }],
  ];
  const CLICKS = [5.8, 7, 14.2, 15.05, 18, 26.1, 27, 28.4, 29.8, 31.2, 32.6, 33.4, 34.4, 35.2];
  const head = () => { const b = $('#line').getBoundingClientRect(), { a, b: e } = d.api.range; return [b.left + (state.t - a) / (e - a) * b.width, b.top + b.height * .5]; };
  // курсор: [когда тронулся, когда приехал, куда]
  const CUR = [[0, 0, () => [1330, 560]], [4.3, 5.55, () => at('#play')], [6, 6.85, () => at(cams('free'))], [13, 14.05, () => at(cams('water'))], [14.3, 14.95, head], [17, 17.85, () => at(cams('free'))], [25, 25.95, () => at('#gear')], [26.3, 26.9, () => at(look('Sunset'))], [27.6, 28.25, () => at(look('Storm'))], [29, 29.65, () => at(look('Clear'))], [30.4, 31.05, () => at(look('Blue Hour'))], [31.8, 32.45, () => at(look('Dusk'))], [32.8, 33.3, () => at('#gear')], [33.55, 34.3, () => at(cams('spray'))], [34.5, 35.1, () => at('#play')]], got = [];
  const cursor = V => { if (V >= 15.05 && V < 16.95) return head(); let i = CUR.length - 1; while (i > 0 && V < CUR[i][0]) i--; for (let k = 0; k <= i; k++) got[k] ||= CUR[k][2](); const [a, b] = CUR[i], p = i === 5 ? (got.end ||= head()) : got[Math.max(i - 1, 0)], q = got[i], k = b > a ? ease((V - a) / (b - a)) : 1, bow = Math.sin(k * Math.PI) * 26; return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k - bow]; };
  const band = (V, list) => Math.max(0, ...list.map(([a, b, c, e]) => ease((V - a) / (b - a)) * (1 - ease((V - c) / (e - c))))), panels = V => band(V, [[3.3, 4, 7.7, 8.2], [12.8, 13.2, 18.7, 19.2], [24.7, 25.1, 36.9, 37.4]]), pointer = V => band(V, [[4.1, 4.5, 7.6, 8], [12.8, 13.2, 18.6, 19], [24.7, 25.1, 36.6, 37]]);
  // ---------- снимок интерфейса ----------
  const css = [...document.querySelectorAll('style')].map(s => s.textContent).join('\n') + '\n*{transition:none!important}.hot{background:#ffffff1f!important;color:#fff!important}#gear.hot{background:#ffffff33!important}[aria-pressed=true].hot{background:#ffffff33!important}#looks [aria-pressed=true].hot{background:#fff!important;color:#0d1013!important}#play.hot{background:#e6ebee!important;color:#0d1013!important}#worlds,#cams,#deck{visibility:visible!important}', xs = new XMLSerializer();
  const paint = async (nodes, cls) => { const box = document.createElement('div'); box.setAttribute('class', cls); box.setAttribute('style', 'position:relative;width:1600px;height:900px;color:#f2f5f7;font:500 15px/1.3 "Helvetica Neue",Inter,Arial,sans-serif'); for (const n of nodes) box.append(n); const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 1600 900"><style>${css.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</style><foreignObject width="1600" height="900">${xs.serializeToString(box)}</foreignObject></svg>`, im = new Image(); im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); await im.decode(); return im; };
  const copy = (id, hot) => { const n = $(id), c = n.cloneNode(true); n.querySelectorAll('input').forEach((q, i) => c.querySelectorAll('input')[i].setAttribute('value', q.value)); if (hot && n.contains(hot)) { const a = [...n.querySelectorAll('button')].indexOf(hot); if (a >= 0) c.querySelectorAll('button')[a].classList.add('hot'); } return c; };
  const snap = (hot) => paint(['#cams', '#fly', '#deck', '#panel'].filter(q => !$(q).hidden).map(q => copy(q, hot)), 'ready' + (d.free.on ? ' free' : ''));
  const loader = V => { let i = LOAD.length - 1; while (i > 0 && V < LOAD[i][0]) i--; const n = LOAD[Math.min(i + 1, LOAD.length - 1)], c = LOAD[i], p = c[2] + (n[2] - c[2]) * ease((V - c[0]) / Math.max(n[0] - c[0], .01)), e = d.loadScreen.cloneNode(true); e.setAttribute('style', `--p:${p * 100}%;--k:${p};position:absolute`); e.classList.remove('off'); e.querySelector('#lstep').textContent = c[1]; e.querySelector('#lpct').textContent = Math.round(p * 100) + '%'; return paint([e], ''); };
  // ---------- кадр ----------
  const open = .5 / fps, size = off.size = { w, h }, out = document.createElement('canvas'); out.width = w; out.height = h; const g = out.getContext('2d'), arrowPath = new Path2D('M0 0 L0 17.200 L4.100 13.500 L6.700 19.600 L9.500 18.400 L6.900 12.500 L12.200 12.100 Z'), v3 = new THREE.Vector3(), probes = [[0, 0], [1.3, 1], [1.3, -1], [5, 0]];
  const moments = V => { const cam = d.camera, P = []; let far = 0; for (const s of [-.5, .5]) { d.filmAim(V + s * open * .5); cam.aspect = w / h; cam.updateProjectionMatrix(); const S = shot.s(time(V + s * open * .5)), row = probes.map(e => { off.onArrow(S, ...e, v3); v3.project(cam); return v3.z < 1 ? [v3.x * w / 2, v3.y * h / 2] : null; }); d.camera.getWorldDirection(v3); row.push([Math.atan2(v3.x, -v3.z) * w * .8, v3.y * w * .8]); P.push(row); } P[0].forEach((a, i) => { const b = P[1][i]; if (a && b) far = Math.max(far, Math.hypot(a[0] - b[0], a[1] - b[1])); }); return clamp(Math.ceil(far / h * 3500 / 9), samples, samples * 4); };
  const expose = (V, n) => {
    const cam = d.camera, mb = post.mb.uniforms.uSh.value, turn = post.dof.uniforms.uTurn; r.setRenderTarget(off.acc); r.setClearColor(0, 0); r.clear(); off.gate(open / n); d.U.uMom.value = n;
    for (let i = 0; i < n; i++) { const q = V + ((i + .5) / n - .5) * open * mb, a = i * 2.399963, s = Math.sqrt((i + .5) / n) * .62; cam.setViewOffset(w, h, Math.cos(a) * s, Math.sin(a) * s, w, h); turn.value = i * 1.7; d.sand.lit = undefined; off.draw(q, q, V); off.add.uniforms.uT.value = post.hdr.texture; off.add.uniforms.uK.value = 1 / n; pass(r, off.add, off.acc); }
    cam.clearViewOffset(); off.put.uniforms.uT.value = off.acc.texture; pass(r, off.put, post.hdr); off.finish(V);
  };
  const mark = (V, i) => { for (const [e, fn] of EV) if (e <= V + 1e-6 && !done.has(fn)) { done.add(fn); lo = e; fn(); state.t = time(V); ui.sync(); } };
  const done = new Set(), list = still || Array.from({ length: Math.round((to - from) * fps) }, (_, i) => from + i / fps); let vid = null;
  off.busy = true; if (!still) vid = new Mp4(await videoSupport(w, h, fps, 'avc'), fps); off.setup({ w, h }); document.body.classList.remove('rendering', 'idle', 'clean'); off.acc = new THREE.WebGLRenderTarget(w, h, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); d.filmOn({ time }); const t0 = performance.now(), stills = [];
  try {
    for (let i = 0; i < list.length; i++) {
      const V = list[i]; mark(V); state.t = time(V); ui.sync(); const pa = panels(V), pp = pointer(V), seen = V > 2.95; if (seen) expose(V, moments(V));
      g.globalAlpha = 1; g.fillStyle = '#07090b'; g.fillRect(0, 0, w, h); if (seen) g.drawImage(r.domElement, 0, 0, w, h);
      const c = pp > .01 || pa > .01 ? cursor(V) : null, k = w / 1600; if (pa > .01) { const hot = pp > .5 ? document.elementFromPoint(c[0], c[1])?.closest('button') : null; g.globalAlpha = pa; g.drawImage(await snap(hot), 0, 0); }
      if (pp > .01) { for (const q of CLICKS) { const a = V - q; if (a >= 0 && a < .45) { g.globalAlpha = (1 - a / .45) * .55 * pp; g.strokeStyle = '#fff'; g.lineWidth = 2 * k; g.beginPath(); g.arc(c[0] * k, c[1] * k, (6 + 26 * ease(a / .45)) * k, 0, 7); g.stroke(); } } const press = CLICKS.some(q => V > q - .09 && V < q + .10) ? .88 : 1; g.save(); g.globalAlpha = pp; g.translate(c[0] * k, c[1] * k); g.scale(k * 1.25 * press, k * 1.25 * press); g.shadowColor = '#0009'; g.shadowBlur = 5; g.shadowOffsetY = 2; g.fillStyle = '#111'; g.fill(arrowPath); g.shadowColor = 'transparent'; g.strokeStyle = '#fff'; g.lineWidth = 1.3; g.stroke(arrowPath); g.restore(); }
      if (V < 3.9) { g.globalAlpha = 1 - ease((V - 3) / .9); g.drawImage(await loader(V), 0, 0); } if (V > END - .8) { g.globalAlpha = ease((V - END + .8) / .75); g.fillStyle = '#000'; g.fillRect(0, 0, w, h); }
      if (vid) await vid.add(out); else stills.push(out.toDataURL('image/jpeg', .92)); o.on?.(i + 1, list.length, (performance.now() - t0) / 1000);
    }
    if (still) return stills; const b = await vid.end(), f = await bridge('save', { name: name + '.mp4' }, b); return { ...(f.ok ? await f.json() : {}), size: b.size, sec: (performance.now() - t0) / 1000 };
  } finally { d.U.uMom.value = 1; d.filmOn(null); off.setRig(null); vid?.close(); off.acc.dispose(); d.camera.clearViewOffset(); off.setup(null); off.busy = false; off.live(); }
}
