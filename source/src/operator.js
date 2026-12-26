import * as THREE from 'three';
import { frameAt } from './path.js';
import { pchip } from './timeline.js';

// Оператор-постановщик: вся камера рассчитывается до старта на весь дубль сразу.
const HZ = 120, rad = Math.PI / 180;
// Самая плавная кривая около цели: min Σ w(x−цель)² + μ Σ(скорость)² + λ Σ(рывок)². Ленточная система, LDLᵀ.
// μ заставляет камеру стоять, когда стрелку держать не нужно, λ убирает рывки.
const MU = 20;
function smoothest(goal, w, tau) {
  const n = goal.length, lam = Math.pow(tau * HZ, 6) * MU / (.1 * HZ) ** 2, c = [-1, 3, -3, 1], B = Array.from({ length: 4 }, () => new Float64Array(n)), x = new Float64Array(n);
  for (let i = 0; i < n; i++) { B[0][i] = w[i]; x[i] = w[i] * goal[i]; }
  for (let i = 0; i + 3 < n; i++) for (let a = 0; a < 4; a++) for (let b = a; b < 4; b++) B[b - a][i + a] += lam * c[a] * c[b];
  for (let i = 0; i + 1 < n; i++) { B[0][i] += MU; B[0][i + 1] += MU; B[1][i] -= MU; }
  const D = B[0], L = [null, B[1], B[2], B[3]];
  for (let i = 0; i < n; i++) for (let k = 1; k <= 3 && i + k < n; k++) { const f = L[k][i] / D[i]; for (let m = k; m <= 3 && i + m < n; m++) (m === k ? D : L[m - k])[i + k] -= f * L[m][i]; x[i + k] -= f * x[i]; if (k === 3 || i + k === n - 1) { for (let q = 1; q <= k; q++) L[q][i] /= D[i]; } }
  for (let i = n - 1; i >= 0; i--) { x[i] /= D[i]; for (let k = 1; k <= 3 && i + k < n; k++) x[i] -= L[k][i] * x[i + k]; }
  return x;
}
const gauss = (a, sig) => { const s = sig * HZ, r = Math.ceil(s * 3), n = a.length, o = new Float64Array(n); for (let i = 0; i < n; i++) { let v = 0, w = 0; for (let k = -r; k <= r; k++) { const g = Math.exp(-k * k / (2 * s * s)); v += a[Math.min(Math.max(i + k, 0), n - 1)] * g; w += g; } o[i] = v / w; } return o; };

// k — ручки: zoom, lift, dist, lean, soft; crane — подъём камеры по секундам
export const CAM = { zoom: 1, lift: 0, dist: 1, lean: 1, soft: 1, hand: 1, tilt: 0 };
export function planCamera(shot, path, k = CAM, crane = null, rig = shot.rig) {
  const R = rig, P0 = .5, n = Math.ceil((shot.dur + 2 * P0) * HZ) + 1, T = i => i / HZ - P0, arr = f => Float64Array.from({ length: n }, (_, i) => f(T(i)));
  const arc = R.at ? null : new THREE.CatmullRomCurve3(R.arc.map(p => k.dist === 1 ? new THREE.Vector3(...p) : new THREE.Vector3(3.4 + (p[0] - 3.4) * k.dist, p[1] * k.dist, 1 + (p[2] - 1) * k.dist)), false, 'centripetal'), u = arc && gauss(arr(pchip(R.dolly)), .22);
  const pos = R.at ? Array.from({ length: n }, (_, i) => R.at(T(i), shot, path, k)) : Array.from(u, k => arc.getPointAt(Math.min(Math.max(k, 0), 1)));      // at — «место в секунду t»: точка мира, y — высота над землёй или водой
  const g = gauss(Float64Array.from(pos, p => path.ground ? path.ground(p.x, p.z) : 0), .30);
  const GL = R.glide ?? .10, tau = R.tau ?? 1;      // glide — тяжесть камеры: сколько секунд она разгоняется и тормозит, tau — во сколько раз мягче поворот
  const X = gauss(Float64Array.from(pos, p => p.x), GL), up = crane && pchip(crane), Y = gauss(Float64Array.from(pos, (p, i) => Math.max(p.y + k.lift + (up ? up(T(i)) : 0), Math.min(p.y, .7)) + g[i]), GL), Z = gauss(Float64Array.from(pos, p => p.z), GL);
  const lens = pchip(R.fov), fov = gauss(arr(k.zoom === 1 ? lens : t => 2 * Math.atan(Math.tan(lens(t) * rad / 2) / k.zoom) / rad), .11), key = c => pchip(R.frame.map(f => [f[0], f[c]])), cx = key(1), cy = key(2), cw = key(3), delay = pchip(R.delay);
  const yawT = new Float64Array(n), pitT = new Float64Array(n), w = new Float64Array(n); let prev = 0;
  for (let i = 0; i < n; i++) {
    const t = T(i), f = frameAt(path, shot.s(t - delay(t)) - 1.1).P, dx = f.x - X[i], dy = f.y - Y[i], dz = f.z - Z[i];
    const tv = Math.tan(fov[i] * rad / 2), pitA = Math.atan2(dy, Math.hypot(dx, dz)), pc = pitA - Math.atan(cy(t) * tv);
    let y = Math.atan2(dx, -dz) - Math.atan(cx(t) * tv * 16 / 9 * Math.cos(pitA - pc) / Math.cos(pc)); while (y - prev > Math.PI) y -= 2 * Math.PI; while (y - prev < -Math.PI) y += 2 * Math.PI; prev = y;
    yawT[i] = y; pitT[i] = pc; w[i] = cw(t);
  }
  // вязкость в секундах -> вес: чем она больше, тем свободнее камера от стрелки
  const wt = q => w.map(x => MU / (x * q * k.soft * HZ) ** 2), yaw = smoothest(yawT, wt(1), .085 * tau), pit = smoothest(pitT, wt(1.4), .12 * tau);
  // наклон рождается из панорамы: камера ложится в поворот, как мотоцикл
  const [lim, at, sig] = R.lean, roll = gauss(Float64Array.from({ length: n }, (_, i) => { const a = Math.max(i - 1, 0), b = Math.min(i + 1, n - 1); return lim * k.lean * Math.tanh((yaw[b] - yaw[a]) / ((b - a) / HZ) / rad / at); }), sig);
  const at_ = (a, t) => { const f = Math.min(Math.max((t + P0) * HZ, 0), n - 1.001), i = Math.floor(f); return a[i] + (a[i + 1] - a[i]) * (f - i); };
  return t => ({ eye: new THREE.Vector3(at_(X, t), at_(Y, t), at_(Z, t)), yaw: at_(yaw, t) / rad, pitch: at_(pit, t) / rad, roll: at_(roll, t), fov: at_(fov, t), cx: cx(Math.min(Math.max(t, 0), shot.dur)), foc: R.focus ? pchip(R.focus)(t) : 0 });
}
