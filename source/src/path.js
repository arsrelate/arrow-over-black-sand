import * as THREE from 'three';
export const N = 1024, HALF = 1.3;
export function buildPath(PTS, origin) {
  const curve = new THREE.CatmullRomCurve3(PTS.map(p => new THREE.Vector3(p[0], p[2], p[1])), false, 'centripetal');
  curve.arcLengthDivisions = 4000;
  // гоночная линия: убираем мелкие виляния, кривизна и крен меняются плавно
  const M = 4096, raw = curve.getSpacedPoints(M - 1), len = curve.getLength(), sig = 5 / (len / (M - 1)), rad = Math.ceil(sig * 3), soft = [];
  for (let i = 0; i < M; i++) { const v = new THREE.Vector3(); let w = 0; const r = Math.min(rad, i, M - 1 - i); for (let k = -r; k <= r; k++) { const g = Math.exp(-k * k / (2 * sig * sig)); v.addScaledVector(raw[i + k], g); w += g; } soft.push(v.multiplyScalar(1 / w)); }
  const acc = [0]; for (let i = 1; i < M; i++) acc.push(acc[i - 1] + Math.hypot(soft[i].x - soft[i - 1].x, soft[i].z - soft[i - 1].z));
  const L = acc[M - 1], step = L / (N - 1), P = []; let j = 0;
  for (let i = 0; i < N; i++) { const d = i * step; while (j < M - 2 && acc[j + 1] < d) j++; P.push(soft[j].clone().lerp(soft[j + 1], Math.min(Math.max((d - acc[j]) / (acc[j + 1] - acc[j]), 0), 1))); }
  const lift = i => { const u = i / (N - 1) * (PTS.length - 1), j = Math.min(Math.floor(u), PTS.length - 2); return PTS[j][3] + (PTS[j + 1][3] - PTS[j][3]) * (u - j); };
  const data = new Float32Array(N * 2 * 4);
  let s0 = 0, best = 1e9;
  for (let i = 0; i < N; i++) {
    const a = P[Math.max(i - 1, 0)], b = P[Math.min(i + 1, N - 1)];
    const tx = b.x - a.x, tz = b.z - a.z, l = Math.hypot(tx, tz);
    data.set([P[i].x, 0, P[i].z, P[i].y * Math.PI / 180], i * 4);          // xyz, крен
    data.set([tx / l, 0, tz / l, lift(i)], (N + i) * 4);                   // касательная, парение
    const q = Math.hypot(P[i].x - origin[0], P[i].z - origin[1]);
    if (q < best) { best = q; s0 = i * step; }
  }
  return { L, step, data, s0 };
}
// Рамка стрелки на CPU — та же, что frameAt в шейдере
const Y = new THREE.Vector3(0, 1, 0);
export function frameAt(path, s) {
  const d = path.data, f = Math.min(Math.max(s / path.step, 0), N - 1.01), i = Math.floor(f), k = f - i, g = (o, c) => d[(o + i) * 4 + c] * (1 - k) + d[(o + i + 1) * 4 + c] * k;
  const P = new THREE.Vector3(g(0, 0), g(0, 1), g(0, 2)), T = new THREE.Vector3(g(N, 0), 0, g(N, 2)).normalize(); const b = g(0, 3);
  const S = new THREE.Vector3().crossVectors(Y, T), U = new THREE.Vector3(0, Math.cos(b), 0).addScaledVector(S, Math.sin(b));
  const ground = P.y, lift = g(N, 3); P.y += HALF * Math.cos(b) - .05 + lift;
  return { P, T, U, S, bank: b, ground };
}
