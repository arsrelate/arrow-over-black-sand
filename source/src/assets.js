import * as THREE from 'three';
import grain from './assets/grain.webp?inline';
// Зерно песка вырезано из генераций проекта (Figma). Карта облаков — в coast/index.js
export async function tex(src, o = {}) {
  const img = new Image(); img.src = src; await img.decode();
  const t = new THREE.Texture(img); Object.assign(t, { colorSpace: THREE.NoColorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, premultiplyAlpha: false }, o); t.needsUpdate = true; return t;
}
export const loadAssets = async () => ({ grain0: await tex(grain, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping }) });
