import * as THREE from 'three';
import { HEAD, MAP, SKY, HERO, IRR, LAMPS } from './glsl.js';

let sd = 1234; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
// Сколотый камень: икосфера, обрезанная случайными плоскостями
export function stone(detail, cuts, near = .48) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, v = new THREE.Vector3(), n = new THREE.Vector3(), planes = [];
  for (let i = 0; i < cuts; i++) { n.set(R() * 2 - 1, R() * 2 - 1, R() * 2 - 1).normalize(); planes.push([n.clone(), near + R() * .38]); }
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); for (const [m, d] of planes) { const k = v.dot(m) - d; if (k > 0) v.addScaledVector(m, -k); } p.setXYZ(i, v.x, v.y, v.z); }
  g.deleteAttribute('normal'); g.deleteAttribute('uv'); return p;
}
// Россыпи: камни лежат гнёздами, мелочь тянется за крупными, крупных единицы
const CL = [[-15, 9, 5], [6, 5, 4], [-8, 15, 4], [3, 12, 3.5], [-17, 0, 5], [11, -6, 6], [-4, -12, 5], [-11, -17, 6], [16, 9, 6], [0, 18, 3], [17, 17, 5], [18, -18, 5], [-19, -19, 5]];
function scatter(n, smin, smax, pow, clustered) {
  const a = [], b = [];
  for (let i = 0; i < n; i++) {
    let x, z;
    if (R() < clustered) { const c = CL[Math.floor(R() * CL.length)], r = c[2] * Math.sqrt(-2 * Math.log(R() + 1e-6)) * .5, t = R() * 6.283; x = c[0] + Math.cos(t) * r * 1.6; z = c[1] + Math.sin(t) * r * .7; }
    else { x = (R() - .5) * 55; z = (R() - .5) * 55; }
    a.push(x, z, smin + (smax - smin) * Math.pow(R(), pow), R() * 6.283); b.push(R(), R(), R(), R());
  }
  return [a, b];
}
const VERT = `in vec3 position; in vec4 aA,aB; uniform sampler2D uPm;
  vec2 rc(){ return aA.xy+HC; }
  vec3 local(){ float s=aA.z; if(max(abs(aA.x),abs(aA.y))>27.5) return vec3(0); float d=abs(texture(uPm,mapUv(rc())).y); s*=d<1.7?(s>.03?0.:.55):1.; vec3 p=position*vec3(1.+.7*aB.x,.55+.5*aB.y,1.); float t=(aB.w-.5)*.9; p.xy=mat2(cos(t),sin(t),-sin(t),cos(t))*p.xy; float c=cos(aA.w),q=sin(aA.w); p.xz=mat2(c,q,-q,c)*p.xz; p.y+=.22; return p*s; }`;
const sets = [];
function build() {
  if (sets.length) return sets;
  const spec = [[2, 14, 360, .035, .27, 4.6, .8], [1, 11, 2100, .016, .062, 2.4, .7], [0, 3, 9000, .009, .031, 2.2, .5], [0, 4, 9000, .008, .023, 1.6, .45]];
  for (const [det, cuts, n, a0, a1, pw, cl] of spec) for (let k = 0; k < (n < 2000 ? 3 : 1); k++) {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', stone(det, cuts)); const m = Math.floor(n / (n < 2000 ? 3 : 1)), [a, b] = scatter(m, a0, a1, pw, cl);
    g.setAttribute('aA', new THREE.InstancedBufferAttribute(new Float32Array(a), 4)); g.setAttribute('aB', new THREE.InstancedBufferAttribute(new Float32Array(b), 4)); g.instanceCount = m; sets.push(g);
  }
  return sets;
}
const U0 = {};
// Вид сверху: высота камней над песком — чтобы они отбрасывали тени и давали затенение у основания
export function rockHeights(r, target) {
  const m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { uPm: U0.uPm, uMapC: U0.uMapC, uMapS: U0.uMapS, uHeroC: U0.uHeroC, uHH: { value: null }, uHero: { value: null } }, side: THREE.DoubleSide,
    vertexShader: HEAD + MAP + HERO + VERT + `out float vH; void main(){ vec3 p=local(); vH=p.y; vec2 u=heroUv(rc()+p.xz); gl_Position=vec4(u*2.-1.,.5-p.y,1.); }`,
    fragmentShader: HEAD + `in float vH; out vec4 o; void main(){ o=vec4(max(vH,0.),0,0,1); }` });
  const s = new THREE.Scene(); for (const g of build()) { const q = new THREE.Mesh(g, m); q.frustumCulled = false; s.add(q); }
  r.setRenderTarget(target); r.setClearColor(0, 0); r.clear(); r.render(s, new THREE.Camera());
}
export function rockUniforms(pm, mapC, heroC, mapS) { U0.uPm = pm; U0.uMapC = mapC; U0.uMapS = mapS; U0.uHeroC = heroC; }
export function rocks(u) {
  const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: u, side: THREE.DoubleSide,
    vertexShader: HEAD + MAP + HERO + VERT + `out vec3 vP; out vec4 vT; uniform mat4 viewMatrix,projectionMatrix; void main(){ vec3 p=local(); vec2 q=rc(); vT=vec4(aB.z,p.y/max(aA.z,1e-4),q); p+=vec3(q.x,textureLod(uHH,heroUv(q),0.).x,q.y); vP=p; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
    fragmentShader: HEAD + SKY + IRR + HERO + LAMPS + `in vec3 vP; in vec4 vT; out vec4 o; uniform vec3 cameraPosition;
      void main(){ vec3 N=normalize(cross(dFdx(vP),dFdy(vP))); vec3 V=cameraPosition-vP; float dist=length(V); V/=dist; if(dot(N,V)<0.) N=-N;
        float t=vT.x; vec3 alb=mix(vec3(.020,.022,.024),vec3(.060,.058,.055),t*t); alb=mix(alb,vec3(.087,.084,.079),step(.80,t)*.8); alb=mix(alb,vec3(.20,.20,.19),step(.90,t));
        vec4 g=textureLod(uHero,heroUv(vT.zw),3.); float ao=mix(.30,1.,smoothstep(-.05,.75,vT.y))*g.z, sh=mix(g.w,1.,.35);
        vec3 c=alb*(irr(N)*ao+KEYC*max(dot(N,KEY),0.)*sh*1.25);
        float L=0.; for(int i=0;i<6;i++) L+=uLA[i].w*segN(vP,N,uLA[i].xyz,uLB[i].xyz);
        c+=alb*uLamp*L*uGlow*1.15*mix(.45,1.,ao);
        vec3 H=normalize(KEY+V); c+=KEYC*pow(max(dot(N,H),0.),18.)*.012*sh; o=enc(c); }` });
  const grp = new THREE.Group(); for (const g of build()) { const m = new THREE.Mesh(g, mat); m.frustumCulled = false; grp.add(m); } return grp;
}
