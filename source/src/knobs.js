import { CAM } from './operator.js';
// Ручки для панели настроек. 100 % (или 0) — вид из кода.
export function makeKnobs({ U, post, gain, cam, lens, replan, coast }) {
  const kl = U.uKl.value.clone(), dof = post.dof.uniforms, mb = post.mb.uniforms, up = post.up2.uniforms, f = post.final.uniforms;
  const d = { dust: U.uDust.value, mist: U.uMist.value, tear: U.uTear.value, warm: U.uWarm.value, k: dof.uK.value, max: dof.uMax.value, sh: mb.uSh.value, sharp: f.uSharp.value }, mix = (a, b, k) => a + (b - a) * k;
  const pc = (id, label, min, max, apply, hint, def = 100) => ({ id, label, min, max, def, unit: '%', hint, apply: v => apply(v / 100) }), nu = (id, label, min, max, def, unit, apply, hint) => ({ id, label, min, max, def, unit, hint, apply });
  const plan = (id, label, min, max, key, hint, to = v => v / 100, def = 100, unit = '%') => ({ id, label, min, max, def, unit, hint, apply: v => { cam[key] = to(v); replan(); } });
  const sky = (id, label, min, max, def, unit, apply, hint) => { let was = def; return { id, label, min, max, def, unit, hint, apply: v => { if (v === was) return; was = v; apply(coast, v); coast.dirty(); } }; };     // небо пересчитывается, только когда значение и правда другое
  const dust = { name: 'Dust', items: [
    pc('dust', 'Density', 0, 250, k => { U.uDust.value = d.dust * k + 1e-6; }),
    pc('mist', 'Haze', 0, 300, k => { U.uMist.value = d.mist * k; }, 'Fine residue around the cloud edges'),
    pc('tear', 'Turbulence', 0, 125, k => { U.uTear.value = d.tear * k; }, 'How much the wind tears the cloud apart'),
    pc('warm', 'Brown layer', 0, 200, k => { U.uWarm.value = d.warm * k; }, 'Warmth of freshly dug sand near the arrow')] };
  const light = { name: 'Arrow light', items: [
    pc('arrow', 'Arrow brightness', 30, 200, k => { gain.arrow = k; }),
    nu('lamp', 'Light tint', -100, 100, 0, '', v => { const k = Math.abs(v) / 100, to = v > 0 ? [1, .89, .70] : [.86, .96, 1.10]; U.uLamp.value.set(mix(1, to[0], k), mix(.985, to[1], k), mix(.955, to[2], k)); }, 'Left is cooler, right is warmer'),
    pc('dlight', 'Arrow light on dust', 0, 250, k => { U.uKl.value.z = kl.z * k; U.uKl.value.w = kl.w * k; }, 'How strongly the arrow lights the dust'),
    pc('sky', 'Sky light on dust', 0, 250, k => { U.uKl.value.x = kl.x * k; }),
    pc('sun', 'Sunset on dust', 0, 300, k => { U.uKl.value.y = kl.y * k; }, 'The bright band of sky at the horizon')] };
  const camera = { name: 'Camera', items: [
    plan('zoom', 'Focal length', 55, 220, 'zoom', 'Lower is wider with stronger perspective, higher is telephoto'),
    plan('lift', 'Camera height', -2, 12, 'lift', 'Added to the height across the whole take', v => v, 0, 'm'),
    plan('dist', 'Distance to arrow', 65, 220, 'dist'),
    plan('soft', 'Inertia', 25, 300, 'soft', 'Higher makes the camera heavier and slower to catch up'),
    plan('lean', 'Banking', -100, 300, 'lean', 'How far the camera leans into turns'),
    plan('hand', 'Handheld', 0, 500, 'hand', 'Camera shake and breathing'),
    nu('tilt', 'Dutch angle', -20, 20, 0, '°', v => { cam.tilt = v; })] };
  const optics = { name: 'Lens', items: [
    pc('dof', 'Depth of field', 0, 250, k => { dof.uK.value = d.k * k; dof.uMax.value = d.max * Math.max(k, .01); }, 'Wider aperture: higher blurs the background more'),
    nu('focus', 'Focus point', -80, 300, 0, '%', v => { lens.focus = 1 + v / 100; }, '0 is on the arrow, left is closer, right is farther'),
    nu('ana', 'Anamorphic bokeh', 0, 100, 0, '%', v => { dof.uAna.value = 1 - v * .0055; }, 'Blur stretches into ovals, like widescreen cinema lenses'),
    pc('streak', 'Streak flares', 0, 300, k => { f.uStreak.value = k * .9; }, 'Horizontal blue flares from the arrow', 0),
    pc('hal', 'Film halation', 0, 300, k => { f.uHal.value = k * .5; }, 'A warm fringe around highlights, as on film', 0),
    pc('bloom', 'Bloom', 0, 300, k => { f.uBloom.value = k; }),
    nu('dist2', 'Lens distortion', -100, 100, 0, '', v => { f.uDist.value = v * .0022; }, 'Right is wide-angle barrel, left is telephoto pincushion'),
    pc('ca', 'Chromatic aberration', 0, 600, k => { f.uCa.value = k; }, 'Colour fringing towards the frame edges'),
    pc('vig', 'Vignette', 0, 160, k => { f.uVig.value = .62 * k; }),
    pc('sharp', 'Sharpness', 0, 220, k => { f.uSharp.value = d.sharp * k; }),
    pc('grain', 'Grain', 0, 300, k => { up.uGrain.value = .022 * k; })] };
  const motion = { name: 'Motion', items: [pc('blur', 'Motion blur', 0, 250, k => { mb.uSh.value = d.sh * k; }, 'Shutter: 100% matches a 180° cinema shutter')] };
  const color = { name: 'Colour', items: [
    pc('exp', 'Exposure', 50, 200, k => { f.uExp.value = 1.10 * k; }),
    pc('con', 'Contrast', 60, 160, k => { f.uCon.value = k; }),
    pc('sat', 'Saturation', 0, 200, k => { f.uSat.value = k; }),
    nu('temp', 'Temperature', -100, 100, 0, '', v => { const k = v / 100; f.uTint.value.set(1 + .16 * k, 1 + .01 * k, 1 - .20 * k); }, 'Left is cooler, right is warmer')] };
  const now = (id, label, min, max, def, unit, apply, hint) => nu(id, label, min, max, def, unit, v => apply(coast, v), hint);
  return [
    { name: 'Fog', look: true, items: [
      now('haze', 'Distant haze', 0, 1500, 100, '%', (c, v) => { c.fog.haze = v / 100; }, 'Air between the camera and the cliffs'),
      now('low', 'Ground fog', 0, 1500, 60, '%', (c, v) => { c.fog.low = v / 100; }, 'A low layer over the beach and the foot of the cliffs'),
      now('fogh', 'Layer height', 2, 80, 9, 'm', (c, v) => { c.fog.height = v; }),
      now('patch', 'Patchiness', 0, 100, 75, '%', (c, v) => { c.fog.patch = v / 100; }, '0 is an even veil, 100 is torn banks'),
      now('fogw', 'Fog tint', -100, 100, 0, '', (c, v) => { c.fog.warm = v / 100; }, 'Left is cooler, right is warmer'),
      now('halo', 'Arrow glow in fog', 0, 600, 100, '%', (c, v) => { c.halo = v / 100; }, 'The halo around the arrow. Thicker fog shows it more')] },
    { name: 'Sun', look: true, items: [
      sky('sunh', 'Sun height', -6, 40, 3, '°', (c, v) => { c.sun.el = v + .2; }, 'Below zero is blue hour, 0–6 is sunset, above 15 is day'),
      sky('suna', 'Direction', -180, 180, 33, '°', (c, v) => { c.sun.az = v; }, '0 is straight ahead, right is over the sea, left is behind the cliffs'),
      sky('sunp', 'Sun strength', 0, 300, 100, '%', (c, v) => { c.sun.power = v / 100; }, 'Direct light on sand, rock and grass'),
      sky('disc', 'Sun disc', 0, 300, 0, '%', (c, v) => { c.sun.disc = v / 100; }, '0 hides the sun behind haze: only its glow is left, and no glitter on the water'),
      sky('dusk', 'Sunset colour', 0, 220, 100, '%', (c, v) => { c.sky.u.uAir.value.z = v / 100; }, 'Sky saturation near the horizon'),
      sky('skyb', 'Sky brightness', 20, 250, 100, '%', (c, v) => { c.sky.u.uAir.value.w = v / 100; })] },
    { name: 'Clouds', look: true, items: [
      sky('cov', 'Clouds', 0, 200, 100, '%', (c, v) => { c.sky.u.uPh.value.x = v / 100; }, 'Separate clouds and banks'),
      sky('lit', 'Cloud lighting', 0, 600, 100, '%', (c, v) => { c.sky.u.uPh.value.y = v / 400; }, 'How brightly the sun lights the cloud edges'),
      sky('covl', 'Low overcast', 0, 100, 0, '%', (c, v) => { c.sky.u.uCov.value.y = v / 100; }, 'For grey weather'),
      sky('covh', 'High veil', 0, 100, 12, '%', (c, v) => { c.sky.u.uCov.value.x = v / 100; }, 'Thin fibres across the whole sky'),
      sky('covd', 'Thickness', 20, 300, 100, '%', (c, v) => { c.sky.u.uCov.value.z = v / 100; }),
      sky('covs', 'Cloud pattern', 0, 40, 5, '', (c, v) => { c.sky.u.uCov.value.w = v * .37; c.sky.u.uPh.value.z = (v - 5) * .137; }, 'Every value is a different sky'),
      now('shade', 'Cloud shadows', 0, 100, 100, '%', (c, v) => { c.shade = v / 100; c.spots(); if (c.need < 2) c.land.light(false); }, 'Patches of light and shade on the ground in daylight'),
      now('drift', 'Cloud speed', 0, 3000, 100, '%', (c, v) => { c.drift = v / 100; }, 'High values look like a time-lapse')] },
    { name: 'Spray', items: [
      now('jet', 'Splash strength', 0, 200, 100, '%', (c, v) => { U.uJet.value = v / 100; U.uSplash.value = v > 0 ? 1 : 0; }, 'How much water the arrow throws and how high'),
      now('split', 'Breakup', 20, 300, 100, '%', (c, v) => { U.uTear2.value = 100 / v; }, 'Lower keeps the water in sheets, higher shatters it into drops at once'),
      now('drops', 'Drops', 0, 200, 100, '%', (c, v) => { U.uDrop.value = v / 100; }, 'Drop size and visibility'),
      now('spume', 'Mist', 0, 300, 100, '%', (c, v) => { U.uSpume.value = v / 100; }),
      now('lens', 'Drops on the lens', 0, 250, 100, '%', (c, v) => { c.lens.amount = v / 100; }, 'Left on the glass when the camera flies through the spray')] },
    { name: 'Sea', look: true, items: [
      now('wave', 'Waves', 0, 300, 100, '%', c_v('x'), 'Wave height and ripples'),
      now('foam', 'Foam', 0, 250, 100, '%', c_v('y'))] },
    light, dust, camera, optics, motion, { ...color, look: true }];
  function c_v(k) { return (c, v) => { U.uSea.value[k] = v / 100; }; }
}
// Готовые погоды: меняют только небо, туман, море и цвет, камеру и линзу не трогают
export const LOOKS = [
  ['Dusk', {}],
  ['Sunset', { sunh: 1, dusk: 150, lit: 330, covh: 30, disc: 40, haze: 140, fogw: 35, skyb: 108, temp: 8 }],
  ['Fog', { cov: 0, haze: 420, low: 700, fogh: 24, patch: 55, halo: 330, dusk: 55, covl: 72, covh: 70, wave: 60, sunp: 60 }],
  ['Blue Hour', { sunh: -4, haze: 120, low: 150, halo: 180, sunp: 45, exp: 116, sat: 88 }],
  ['Storm', { cov: 0, covl: 92, covh: 78, covd: 190, covs: 12, dusk: 40, sunp: 35, skyb: 88, haze: 270, low: 170, fogh: 30, halo: 200, wave: 230, foam: 190, drift: 1200, con: 108 }],
  ['Clear', { sunh: 15, suna: 118, disc: 40, lit: 260, covh: 0, haze: 130, low: 45, exp: 88, sat: 90 }],
];
