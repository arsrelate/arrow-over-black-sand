import * as THREE from 'three';
import { frameAt } from './path.js';
// Порывы песка: одна таблица и для офлайн-симуляции воздуха, и для частиц в браузере.
// kind 0 — большие выбросы, 1 — гребни у самого уса, 2 — горсти тяжёлого песка
export const KINDS = [{ D: 1.55 }, { D: .50 }, { D: .24 }];
export const EMIT = 1.18;
const mix = (a, b, k) => a + (b - a) * k, ss = (a, b, v) => { v = Math.min(Math.max((v - a) / (b - a), 0), 1); return v * v * (3 - 2 * v); };
function rng(seed) { let x = (seed * 2654435761) >>> 0; return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; }
export function makeEvents(path, seed, launchS) {
  // «волна» силы: пыль бьёт то густо, то почти никак
  const g = []; { const R = rng(seed * 77 + 5); for (let i = 0; i < 400; i++) g.push(R()); }
  const wave = s => { const f = Math.max(s, 0) / 4.6, i = Math.floor(f) % 399, k = f - Math.floor(f), u = k * k * (3 - 2 * k), f2 = Math.max(s, 0) / 1.9, j = (Math.floor(f2) + 137) % 399, k2 = f2 - Math.floor(f2), u2 = k2 * k2 * (3 - 2 * k2); return .68 * mix(g[i], g[i + 1], u) + .32 * mix(g[j], g[j + 1], u2); };
  const out = [];
  KINDS.forEach(({ D }, kind) => {
    const R = rng(seed * 1013 + kind * 71 + 3), n = Math.floor(path.L / D);
    for (let e = 0; e < n; e++) {
      const h = [R(), R(), R(), R(), R(), R(), R()], sc = (e + .2 + .6 * h[0]) * D, f = frameAt(path, sc), side = -Math.sin(f.bank), w = wave(sc), shot = Math.exp(-(((sc + EMIT - launchS - .5) / 2) ** 2)), turn = .30 + .85 * Math.abs(side);
      let sg = side < 0 ? -1 : 1; if (kind === 0 && h[6] > .88 && sc < launchS - 60) sg *= -.55;
      const Q = Math.min(1.25, Math.pow(h[1], kind ? 1.4 : 2.0) * (.10 + 1.8 * ss(.36, .64, w)) + .55 * shot);
      const dir = new THREE.Vector3().addScaledVector(f.S, sg * mix(.32, 1, h[2])).addScaledVector(new THREE.Vector3(0, 1, 0), kind === 0 ? mix(.25, 1.7, h[3] * h[3]) : kind === 1 ? mix(.35, 1.4, h[3]) : mix(.2, .9, h[3])).addScaledVector(f.T, kind < 2 ? mix(-.40, .20, h[4]) : mix(-.1, .4, h[4])).normalize();
      const V0 = kind === 0 ? mix(4, 14, Math.sqrt(Math.min(Q, 1))) * (.8 + .4 * h[4]) : kind === 1 ? mix(3, 9.5, h[2]) * (.8 + .4 * h[4]) : mix(2.4, 7.6, h[1] * Math.sqrt(h[2]));
      const R0 = kind === 0 ? mix(.12, .52, Q) : kind === 1 ? mix(.045, .14, h[1] * h[1]) : .07;
      const mass = (kind === 0 ? .10 + 10.5 * Q * Q : kind === 1 ? 2.0 * (.08 + 1.8 * h[1] * h[1]) * (.07 + 1.25 * ss(.36, .66, w)) : 2.4 * (.10 + 1.7 * h[1] * h[1]) * (.35 + w)) * turn * (1 + .9 * shot) * D;
      // большой порыв — не одна струя, а четыре разных: иначе облако сворачивается в ровный гриб
      const parts = kind === 0 ? 4 : 1;
      for (let j = 0; j < parts; j++) {
        if (parts === 1) { out.push({ kind, s: sc, n: [dir.x, dir.y, dir.z], V0, R0, Q, tint: h[5], mass, side }); break; }
        const g = [R(), R(), R(), R(), R(), R()], s2 = sc + (g[0] - .5) * D * .95, f2 = frameAt(path, s2), d2 = dir.clone().addScaledVector(f2.S, sg * (g[1] - .4) * .9).addScaledVector(new THREE.Vector3(0, 1, 0), (g[2] - .5) * .9).addScaledVector(f2.T, (g[3] - .6) * .8); d2.y = Math.max(d2.y, .10); d2.normalize();
        const sh = [.42, .27, .19, .12][j]; out.push({ kind, s: s2, n: [d2.x, d2.y, d2.z], V0: V0 * (.55 + .75 * g[4]), R0: R0 * mix(.45, .8, g[5]), Q, tint: Math.min(Math.max(h[5] + (g[2] - .5) * .8, 0), 1), mass: mass * sh, side: -Math.sin(f2.bank) });
      }
    }
  });
  return out;
}
