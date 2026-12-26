import { frameAt } from './path.js';
import { CAM } from './operator.js';

// Монотонный кубический эрмит (Fritsch–Carlson): без перелётов между ключами, скорость непрерывна.
export function pchip(k) {
  const n = k.length, x = k.map(a => a[0]), y = k.map(a => a[1]), d = [], m = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d[i] = (y[i + 1] - y[i]) / (x[i + 1] - x[i]);
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) { if (d[i - 1] * d[i] <= 0) continue; const h0 = x[i] - x[i - 1], h1 = x[i + 1] - x[i], w1 = 2 * h1 + h0, w2 = h1 + 2 * h0; m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]); }
  return t => { t = Math.min(Math.max(t, x[0]), x[n - 1]); let i = 0; while (i < n - 2 && t > x[i + 1]) i++; const h = x[i + 1] - x[i], u = (t - x[i]) / h, u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * y[i] + (u3 - 2 * u2 + u) * h * m[i] + (-2 * u3 + 3 * u2) * y[i + 1] + (u3 - u2) * h * m[i + 1]; };
}
const rad = Math.PI / 180;
const wob = (t, f, p) => Math.sin(t * f + p) * .6 + Math.sin(t * f * 2.17 + p * 1.7) * .4;

// Готовая камера + живая рука и вибрация близкого пролёта поверх расчётной кривой
export function pose(shot, path, t, k = CAM) {
  const c = shot.cam(t), d = c.eye.distanceTo(frameAt(path, shot.s(t)).P), v = Math.abs(shot.s(t + .02) - shot.s(t - .02)) / .04;
  const sh = (shot.shake ?? shot.rig.shake) * Math.max(0, 1 - d / 24) ** 2 * Math.min(v / 40, 1) * k.hand, h = k.hand;
  const yaw = c.yaw + wob(t, 41, 1) * sh * .30 + wob(t, .8, 0) * .10 * h, pitch = c.pitch + wob(t, 47, 3) * sh * .36 + wob(t, .7, 2) * .08 * h, roll = c.roll + wob(t, 37, 5) * sh * .5 + wob(t, .5, 4) * .12 * h + k.tilt;
  return { eye: c.eye, yaw: yaw * rad, pitch: pitch * rad, roll: roll * rad, fov: c.fov, cx: c.cx };
}
export function applyPose(cam, p) {
  cam.position.copy(p.eye); cam.rotation.set(0, 0, 0, 'YXZ'); cam.rotation.set(p.pitch, -p.yaw, -p.roll, 'YXZ'); cam.fov = p.fov; cam.updateProjectionMatrix(); cam.updateMatrixWorld();
}
const DT = 1 / 240, VREF = 26;       // при VREF м/с мир идёт в реальном времени, медленнее — замедление

// Превращает ключи в кривые: s(t), камеру, мировое время и момент рождения пыли в каждой точке
export function direct(shot, path) {
  const keys = shot.run.map(([t, m]) => [t, path.s0 + m]), [t0, a0] = keys[0], [t1, a1] = keys[keys.length - 1], v0 = (keys[1][1] - a0) / (keys[1][0] - t0);
  keys.unshift([t0 - 1.2, a0 - 1.2 * v0]); keys.push([t1 + 2, a1 + 2 * shot.vout]);
  const sOf = shot.s = pchip(keys);
  // мировое время
  const n = Math.ceil((shot.dur + .1) / DT), W = new Float32Array(n + 1), v = t => (sOf(t + .02) - sOf(t - .02)) / .04;
  const rate = t => { let r = 0; for (let i = -2; i <= 2; i++) r += v(t + i * .02) / 5; return Math.min(1, Math.max(.085, r / VREF)); };
  for (let i = 0; i < n; i++) W[i + 1] = W[i] + rate((i + .5) * DT) * DT;
  shot.w = t => { const f = Math.min(Math.max(t / DT, 0), n - 1e-3), i = Math.floor(f); return W[i] + (W[i + 1] - W[i]) * (f - i); };
  // Часы пыли идут быстрее мира: к виражу облако уже успевает раскрыться, а в замедлении остаётся живым
  const hurry = pchip(shot.dustClock || [[0, 1], [1, 1]]), WD = new Float32Array(n + 1); for (let i = 0; i < n; i++) { const q = (i + .5) * DT; WD[i + 1] = WD[i] + rate(q) * hurry(q) * DT; }
  const at = T => t => { const f = Math.min(Math.max(t / DT, 0), n - 1e-3), i = Math.floor(f); return T[i] + (T[i + 1] - T[i]) * (f - i); }; shot.wd = at(WD);
  const N = path.data.length / 8, z = sOf(0), born = (T, pre) => { const out = new Float32Array(N); let k = 0;
    for (let i = 0; i < N; i++) { const p = i * path.step; if (p <= z) { out[i] = (p - z) / shot.vin * pre; continue; } while (k < n && sOf(k * DT) < p) k++; if (k >= n) { out[i] = 1e3; continue; }
      const a = sOf((k - 1) * DT), b = sOf(k * DT); out[i] = T[k - 1] + (T[k] - T[k - 1]) * Math.min(Math.max((p - a) / Math.max(b - a, 1e-6), 0), 1); } return out; };
  const birth = born(W, 1); shot.birthD = born(WD, hurry(0));
  shot.birth = birth; shot.launchS = shot.launch > 0 ? sOf(shot.launch) : -1e4;
  shot.flare = t => shot.launch < 0 ? 0 : t < shot.launch ? .4 * Math.exp((t - shot.launch) * 11) : .4 * Math.exp(-(t - shot.launch) * 5);
}
