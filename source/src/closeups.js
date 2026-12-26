import * as THREE from 'three';
import { frameAt } from './path.js';
// КРУПНЫЕ ПЛАНЫ: свободная камера у стрелки. Метры от наконечника: eye — [вперёд, высота над песком, влево], look — [вперёд, вдоль крыла, влево].
// t — секунда дубля; fov — угол; lens — радиус диафрагмы в метрах; open — выдержка; ride — едет ли камера со стрелкой (1 — вместе, 0 — стоит на земле); track — следит ли взгляд
// mood — погода; влево — к суше, вправо (минус) — со стороны моря
export const LIST = [
  { name: '01-sunset-splash', t: 13.3, eye: [-5.8, .42, 3.5], look: [-1, .02, 0], fov: 40, roll: -6, mood: 'Sunset', open: 1 / 240, lens: .007, focus: [-2.3, -.4, .2] },
  { name: '02-through-the-spray', t: 13, eye: [-4.2, .24, -1.2], look: [-.7, .25, 0], fov: 58, roll: 12, open: 1 / 240, lens: .004, focus: [-2.6, -.3, -.2] },
  { name: '03-shore-from-the-sea', t: 14.8, eye: [-2.2, .35, -5], look: [-1.2, 0, 0], fov: 42, roll: 7 },
  { name: '04-sunset-run', t: 9, eye: [-7, 1, 3.6], look: [-.6, .05, 0], fov: 40, roll: -8, open: 1 / 40, mood: 'Sunset' },
  { name: '05-waterline', t: 13.6, eye: [3.2, .28, 2.4], look: [-1.2, -.1, 0], fov: 40, roll: 6, open: 1 / 240, lens: .008, focus: [-1.2, -.2, 0] },
  { name: '06-wide-sunset', t: 13.55, eye: [-6.6, .38, 3.6], look: [-1.7, .04, 0], fov: 26, a: 7 / 3, h: 1646, mood: 'Sunset', open: 1 / 240, lens: .010, focus: [-2.2, -.4, .2] },
  { name: '07-bend-by-the-sea', t: 3.45, eye: [4.6, .5, -2.2], look: [-1, 0, 0], fov: 40, roll: -10, open: 1 / 45 },
  { name: '08-dust-pillar', t: 5, eye: [1.6, .42, -5.2], look: [-1.5, .05, 0], fov: 38, roll: -6, mood: 'Sunset' },
  { name: '09-launch', t: 6.75, eye: [-7, 1.3, -2.6], look: [-.3, .05, 0], fov: 38, roll: -9, open: 1 / 40 },
  { name: '10-storm-chase', t: 15.9, eye: [-6.6, .5, 4.2], look: [-.5, .05, 0], fov: 42, roll: 8, open: 1 / 40, mood: 'Storm' },
  { name: '11-from-above', t: 12.9, eye: [-4.6, 4.2, 4.6], look: [-1.9, -.5, 0], fov: 42, open: 1 / 240, lens: .008, focus: [-2.0, -.5, .1] },
  { name: '12-blue-hour', t: 13, eye: [-6.5, 1.1, 3], look: [.2, 0, 0], fov: 36, mood: 'Blue Hour', open: 1 / 240, lens: .007, focus: [-2.0, -.4, .2] },
  { name: '13-clear-day', t: 12.4, eye: [-3.2, .4, -4.2], look: [-1.6, -.2, 0], fov: 40, mood: 'Clear', open: 1 / 240, lens: .007, focus: [-2.4, -.4, -.2] },
  { name: '14-drops', t: 13.5, eye: [-5.2, .42, 2], look: [-2, -.06, .15], fov: 40, open: 1 / 300, lens: .008, focus: [-2.9, -.4, .3] },
  { name: '15-sunset-chase', t: 15.6, eye: [-7.5, .6, 4.2], look: [-.6, 0, 0], fov: 42, roll: -9, open: 1 / 40, mood: 'Sunset' },
  { name: '16-away', t: 17.6, eye: [-13, 2.2, 5], look: [2, .3, 0], fov: 30, open: 1 / 40, mood: 'Sunset' },
];
export function makeRig(c, shot) {
  const path = shot.path, s0 = shot.s(c.t), base = frameAt(path, s0), put = (f, v, up) => f.P.clone().addScaledVector(f.T, v[0]).addScaledVector(up, v[1]).addScaledVector(f.S, v[2]), Y = new THREE.Vector3(0, 1, 0);
  const e0 = put(base, [c.eye[0], 0, c.eye[2]], Y), y = path.ground(e0.x, e0.z) + c.eye[1], ride = c.ride ?? 1, track = c.track ?? ride;
  const at = t => { const d = shot.s(t) - s0, a = frameAt(path, s0 + d * ride), b = frameAt(path, s0 + d * track), eye = put(a, [c.eye[0], 0, c.eye[2]], Y); eye.y = y + (a.ground - base.ground); return { eye, look: put(b, c.look, b.U), roll: (c.roll || 0) * Math.PI / 180, fov: c.fov, lens: rig.lens }; };
  const rig = t => at(t); rig.lens = [0, 0]; rig.radius = c.lens ?? .02; rig.fov = c.fov; const q = at(c.t), dir = q.look.clone().sub(q.eye).normalize(); rig.focus = Math.max((c.focus ? put(base, c.focus, base.U) : q.look).clone().sub(q.eye).dot(dir), .3); return rig;
}
export async function closeups(off, list = LIST, { h = 2160, n = 96, dir = 'closeups-coast', aspect, mood } = {}) {
  const t0 = performance.now(); for (let i = 0; i < list.length; i++) {
    const c = list[i]; mood?.(c); const a = c.a ?? aspect ?? 16 / 9, H = c.h ?? h, W = Math.round(H * a / 2) * 2, rig = makeRig(c, off.shot), fill = 1.3 / Math.sqrt(n);     // промежутки между сдвигами линзы добирает обычный расфокус
    const k = rig.radius / Math.tan(c.fov * Math.PI / 360) * .5 * fill * 1.2; await off.photo({ w: W, h: H, t: c.t, n, open: c.open ?? 1 / 60, k, max: .03, exp: c.exp, name: `${c.name || String(i + 1).padStart(2, '0')}.png`, dir }, rig);
  } mood?.(null); return (performance.now() - t0) / 1000;
}
