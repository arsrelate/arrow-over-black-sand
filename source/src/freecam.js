import * as THREE from 'three';
// СВОБОДНАЯ КАМЕРА: полёт с клавиатуры, взгляд мышью. Разгон и остановка плавные, в землю и воду не проваливается
const DIR = { KeyW: [0, 0, 1], KeyS: [0, 0, -1], KeyA: [-1, 0, 0], KeyD: [1, 0, 0], KeyE: [0, 1, 0], KeyQ: [0, -1, 0] }, FAST = ['ShiftLeft', 'ShiftRight'], SLOW = ['AltLeft', 'AltRight'];
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
export class FreeCam {
  constructor(camera, ground) { Object.assign(this, { camera, ground, on: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), yaw: 0, pitch: 0, ty: 0, tp: 0, fov: 40, push: 0, focus: 12, held: new Set(), want: new THREE.Vector3() }); }
  uses(code) { return code in DIR || FAST.includes(code) || SLOW.includes(code); }
  // включается ровно там, где камера сейчас: кадр не прыгает
  start() { const c = this.camera, d = c.getWorldDirection(this.want); this.pos.copy(c.position); this.yaw = this.ty = Math.atan2(d.x, -d.z); this.pitch = this.tp = Math.asin(clamp(d.y, -1, 1)); this.fov = c.fov; this.vel.set(0, 0, 0); this.push = 0; this.held.clear(); this.on = true; }
  stop() { this.on = false; this.held.clear(); }
  key(code, down) { down ? this.held.add(code) : this.held.delete(code); }
  look(dx, dy) { const k = this.fov / 40 * .0032; this.ty -= dx * k; this.tp = clamp(this.tp + dy * k, -1.5, 1.5); }
  // боковой сдвиг и ход вперёд — для колеса и пальцев
  slide(x, y, z) { const s = this.pace() * .02, c = Math.cos(this.yaw), n = Math.sin(this.yaw); this.vel.x += (c * x + n * z) * s; this.vel.z += (n * x - c * z) * s; this.vel.y += y * s; }
  wheel(d) { this.push = clamp(this.push - d * .012, -30, 30); }
  pace() { return 6 + Math.max(this.pos.y - this.ground(this.pos.x, this.pos.z), 0) * .8; }     // чем выше, тем быстрее
  step(dt) {
    if (!this.on) return false; const k = 1 - Math.exp(-dt * 16); this.yaw += (this.ty - this.yaw) * k; this.pitch += (this.tp - this.pitch) * k;
    let x = 0, y = 0, z = 0; for (const c of this.held) if (DIR[c]) { x += DIR[c][0]; y += DIR[c][1]; z += DIR[c][2]; } z += this.push * .12; this.push *= Math.exp(-dt * 5); if (Math.abs(this.push) < .02) this.push = 0;
    const sp = this.pace() * (FAST.some(c => this.held.has(c)) ? 4.5 : SLOW.some(c => this.held.has(c)) ? .18 : 1), cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cp = Math.cos(this.pitch), sn = Math.sin(this.pitch), l = Math.max(Math.hypot(x, y, Math.min(Math.abs(z), 1)), 1);
    this.want.set((cy * x + sy * cp * z) / l, (y + sn * z) / l, (sy * x - cy * cp * z) / l).multiplyScalar(sp); this.vel.lerp(this.want, 1 - Math.exp(-dt * 5.5)); if (this.vel.length() < .002) this.vel.set(0, 0, 0);
    const p = this.pos.addScaledVector(this.vel, dt); p.x = clamp(p.x, -240, 900); p.z = clamp(p.z, -1000, 240); const g = this.ground(p.x, p.z) + .22; if (p.y < g) { p.y += (g - p.y) * Math.min(dt * 12, 1); if (p.y < g - .15) p.y = g - .15; } p.y = Math.min(p.y, 170); return true;
  }
  apply(zoom, tilt) { const c = this.camera; c.position.copy(this.pos); c.rotation.set(this.pitch, -this.yaw, -tilt * Math.PI / 180, 'YXZ'); c.fov = zoom === 1 ? this.fov : 2 * Math.atan(Math.tan(this.fov * Math.PI / 360) / zoom) * 180 / Math.PI; c.updateProjectionMatrix(); c.updateMatrixWorld(); }
  get pose() { return [this.pos.x, this.pos.y, this.pos.z, this.yaw, this.pitch]; }
  set pose([x, y, z, a, b]) { this.pos.set(x, y, z); this.yaw = this.ty = a; this.pitch = this.tp = b; }
}
