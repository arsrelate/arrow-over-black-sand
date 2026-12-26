import * as THREE from 'three';
// Воздух, посчитанный офлайн (sim/dustsim.swift): кадры поля скоростей. В память видеокарты подгружаются только нужные.
const SLOTS = 6;
// Страницу открыли двойным щелчком: читать соседние файлы браузер не даёт, а подключать соседние скрипты — даёт. Поэтому в архиве воздух лежит кусками в air/*.js (их делает tools/archive.mjs)
const script = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = () => { s.remove(); ok(); }; s.onerror = () => { s.remove(); no(new Error(src)); }; document.head.append(s); });
async function fromPieces(onProgress) {
  const got = {}; window.__air = (i, v) => { got[i] = v; };
  try {
    await script('./air/list.js'); const { n, size } = got.list, all = new Uint8Array(size); let at = 0;
    for (let i = 0; i < n; i++) { await script(`./air/${String(i).padStart(2, '0')}.js`); const s = atob(got[i]); delete got[i]; for (let k = 0; k < s.length; k++) all[at++] = s.charCodeAt(k); onProgress?.((i + 1) / n); }
    return new Blob([all]).stream();
  } finally { delete window.__air; }
}
async function fromFile(onProgress) {
  if (location.protocol === 'file:') return null; const r = await fetch('./wind.z'); if (!r.ok || /html/.test(r.headers.get('content-type') || '')) return null;
  const total = +r.headers.get('content-length') || 1; let got = 0; return r.body.pipeThrough(new TransformStream({ transform(c, k) { got += c.byteLength; onProgress?.(Math.min(got / total, 1)); k.enqueue(c); } }));
}
export async function loadWind(onProgress) {
  try {
    const [a, b] = (await fromFile(onProgress) || await fromPieces(onProgress)).tee(), rd = a.getReader(), first = (await rd.read()).value; rd.cancel();
    const zip = first[0] === 0x1f && first[1] === 0x8b, buf = await new Response(zip ? b.pipeThrough(new DecompressionStream('gzip')) : b).arrayBuffer();
    const n = new DataView(buf).getUint32(0, true), meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
    return new Wind(meta, new Uint8Array(buf, 4 + n));
  } catch (e) { console.warn('wind', e); return null; }
}
export class Wind {
  constructor(meta, data) {
    Object.assign(this, meta); this.data = data; const [w, h, d] = meta.n; this.bytes = w * h * d * 3;
    this.slots = Array.from({ length: SLOTS }, () => { const t = new THREE.Data3DTexture(new Uint8Array(this.bytes), w, h, d); t.format = THREE.RGBFormat; t.internalFormat = 'RGB8'; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.frame = -1; t.needsUpdate = true; return t; });
  }
  tex(k) { const t = this.slots[k % SLOTS]; if (t.frame !== k) { t.frame = k; t.image.data = this.data.subarray(k * this.bytes, (k + 1) * this.bytes); t.needsUpdate = true; } return t; }
  // два соседних кадра и доля между ними
  at(t) { const T = this.times, n = T.length; if (t <= T[0]) return [this.tex(0), this.tex(0), 0]; if (t >= T[n - 1]) return [this.tex(n - 1), this.tex(n - 1), 0]; let a = 0, b = n - 1; while (b - a > 1) { const m = (a + b) >> 1; if (T[m] <= t) a = m; else b = m; } return [this.tex(a), this.tex(b), (t - T[a]) / (T[b] - T[a])]; }
}
