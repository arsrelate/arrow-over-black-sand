import * as THREE from 'three';
import { HEAD, NOISE, FSQ, MAP, HERO } from './glsl.js';
import { rockHeights, rockUniforms } from './rocks.js';

export function fsMaterial(frag, uniforms = {}, extra = {}) {
  return new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FSQ, fragmentShader: HEAD + frag, uniforms, depthTest: false, depthWrite: false, ...extra });
}
const tri = new THREE.BufferGeometry();
tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
const quad = new THREE.Mesh(tri); quad.frustumCulled = false;
const qs = new THREE.Scene(); qs.add(quad);
const qc = new THREE.Camera();
// запекание повторяется для каждого плана — материалы переиспользуем, чтобы не компилировать заново
const cache = new Map();
export function bm(frag, uniforms = {}) { let m = cache.get(frag); if (!m) cache.set(frag, m = fsMaterial(frag, {})); for (const k in uniforms) (m.uniforms[k] ||= { value: null }).value = uniforms[k].value; return m; }
export function pass(r, mat, target, layer) {
  quad.material = mat; r.setRenderTarget(target, layer); r.render(qs, qc);
}

// волна с пологим наветренным и крутым подветренным склоном
const DUNE = `
float dune(vec2 p,vec2 dir,float wl,int seed){
  vec2 w=vec2(fbm(p/wl*.42,0,2,seed),fbm(p/wl*.42+9.3,0,2,seed+7))*wl*1.25;
  float u=dot(p+w,dir)/wl; float f=fract(u);
  float c=f<.74?pow(f/.74,1.7)*(1.4-.4*f/.74):1.-smoothstep(.74,1.,f)*1.; c=min(c,1.);
  float amp=smoothstep(-.12,.42,fbm(p/wl*.62+3.1,0,3,seed+3));
  return c*amp;
}`;
const F = THREE.FloatType, HF = THREE.HalfFloatType, L = THREE.LinearFilter;
export const rt = (w, h, type, o = {}) => new THREE.WebGLRenderTarget(w, h, { type, format: THREE.RGBAFormat, minFilter: L, magFilter: L, depthBuffer: false, ...o });

// Видимость неба + мягкая тень от светлого края горизонта
export const OCC = (cells, near, far) => `
    vec2 occ(vec2 uv){ float h=HT(uv); float s=0.; for(int k=0;k<12;k++){ float a=(float(k)+.5)*.5235988; vec2 d=vec2(cos(a),sin(a)); float m=0.; float t=${near}; for(int i=0;i<9;i++){ m=max(m,(HT(uv+d*t/SZ)-h)/t); t*=${Math.pow(far / near, 1 / 8).toFixed(4)}; } s+=1.-m/sqrt(1.+m*m); }
      vec2 kd=normalize(KEY.xz); float sl=-1e3,t=${near}; for(int i=0;i<44;i++){ sl=max(sl,(HT(uv+kd*t/SZ)-h)/t); t*=${Math.pow(far * 4 / near, 1 / 43).toFixed(4)}; }
      return vec2(pow(s/12.,1.25),1.-smoothstep(.02,.34,sl)); }`;

const PMAP = n => MAP + `
    in vec2 vUv; out vec4 o; uniform sampler2D uP; uniform float uStep; const int N=${n};
    void main(){
      vec2 p=(vUv-.5)*MAPS+MAPC; float best=1e9; int bi=0;
      for(int i=0;i<N;i+=4){ vec2 q=texelFetch(uP,ivec2(i,0),0).xz-p; float d=dot(q,q); if(d<best){best=d;bi=i;} }
      int lo=max(bi-4,0), hi=min(bi+4,N-2); best=1e9; vec4 res=vec4(0);
      for(int i=lo;i<=hi;i++){
        vec4 a=texelFetch(uP,ivec2(i,0),0), b=texelFetch(uP,ivec2(i+1,0),0); vec2 ab=b.xz-a.xz;
        float t=clamp(dot(p-a.xz,ab)/dot(ab,ab),0.,1.); vec2 q=p-(a.xz+ab*t); float d=dot(q,q);
        if(d<best){ best=d; vec2 T=normalize(ab); res=vec4((float(i)+t)*uStep, dot(q,vec2(T.y,-T.x)), mix(a.y,b.y,t), mix(a.w,b.w,t)); }
      }
      o=res;
    }`;

// Общее для всех планов: свет неба, зерно песка, шум пыли
export function bakeShared(r, assets) {
  const out = {};
  // 1. Зерно: яркость снимка -> наклон + альбедо
  out.grain = rt(512, 512, HF, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 4 });
  pass(r, bm(`in vec2 vUv; out vec4 o; uniform sampler2D uG; float g(vec2 d){ return texture(uG,vUv+d/512.).x-.5; } void main(){ float c=g(vec2(0)); o=vec4(g(vec2(1,0))-g(vec2(-1,0)),g(vec2(0,1))-g(vec2(0,-1)),c,max(0.,c-.24)*4.); }`, { uG: { value: assets.grain0 } }), out.grain);

  // 2. 3D-шум для пыли
  const S = 128;
  const vol = new THREE.WebGL3DRenderTarget(S, S, S, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, minFilter: L, magFilter: L, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, depthBuffer: false }); vol.texture.wrapR = THREE.RepeatWrapping;
  const vm = bm(NOISE + `
    in vec2 vUv; out vec4 o; uniform float uZ;
    vec3 g3(ivec3 c,int s){ return vec3(h1(c+s*131),h1(c+s*131+57),h1(c+s*131+113))*2.-1.; }
    float pn(vec3 p,int per,int s){ ivec3 i=ivec3(floor(p)); vec3 f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.); float v[8];
      for(int k=0;k<8;k++){ ivec3 o=ivec3(k&1,(k>>1)&1,k>>2); v[k]=dot(g3(((i+o)%per+per)%per,s),f-vec3(o)); }
      return mix(mix(mix(v[0],v[1],u.x),mix(v[2],v[3],u.x),u.y),mix(mix(v[4],v[5],u.x),mix(v[6],v[7],u.x),u.y),u.z); }
    float wo(vec3 p,int per,int s){ ivec3 i=ivec3(floor(p)); float d=1e9; for(int z=-1;z<=1;z++)for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ ivec3 c=i+ivec3(x,y,z); vec3 q=vec3(c)+g3(((c%per)+per)%per,s)*.5+.5-p; d=min(d,dot(q,q)); } return 1.-min(sqrt(d),1.); }
    void main(){ vec3 p=vec3(vUv,uZ);
      float a=.5+.8*(pn(p*4.,4,1)+.5*pn(p*8.,8,2)+.25*pn(p*16.,16,3));
      float w=wo(p*4.,4,4)*.6+wo(p*8.,8,5)*.28+wo(p*16.,16,6)*.12;
      vec3 q=p+vec3(pn(p*6.,6,21),pn(p*6.,6,22),pn(p*6.,6,23))*.055;
      float hi=wo(q*9.,9,7)*.52+wo(q*18.,18,8)*.30+(.5+.7*pn(q*36.,36,12))*.18;
      o=vec4(clamp(mix(a,w,.50),0.,1.),clamp(.5+pn(p*3.,3,9)+.4*pn(p*6.,6,10),0.,1.),clamp(.5+pn(p*3.,3,11)+.4*pn(p*6.,6,12),0.,1.),clamp(hi,0.,1.)); }`, { uZ: { value: 0 } });
  for (let i = 0; i < S; i++) { vm.uniforms.uZ.value = (i + .5) / S; pass(r, vm, vol, i); }
  out.noise3 = vol.texture;
  // Поле вихрей: скорость без источников и стоков (ротор шума), поэтому частицы закручиваются, а не слипаются
  const CS = 64, cv = new THREE.WebGL3DRenderTarget(CS, CS, CS, { type: HF, format: THREE.RGBAFormat, minFilter: L, magFilter: L, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, depthBuffer: false }); cv.texture.wrapR = THREE.RepeatWrapping;
  const cm = bm(NOISE + `
    in vec2 vUv; out vec4 o; uniform float uZ;
    vec3 g3(ivec3 c,int s){ return vec3(h1(c+s*131),h1(c+s*131+57),h1(c+s*131+113))*2.-1.; }
    float pn(vec3 p,int per,int s){ ivec3 i=ivec3(floor(p)); vec3 f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.); float v[8];
      for(int k=0;k<8;k++){ ivec3 o=ivec3(k&1,(k>>1)&1,k>>2); v[k]=dot(g3(((i+o)%per+per)%per,s),f-vec3(o)); }
      return mix(mix(mix(v[0],v[1],u.x),mix(v[2],v[3],u.x),u.y),mix(mix(v[4],v[5],u.x),mix(v[6],v[7],u.x),u.y),u.z); }
    vec3 psi(vec3 p){ return vec3(pn(p*4.,4,31),pn(p*4.,4,32),pn(p*4.,4,33))+.38*vec3(pn(p*9.,9,34),pn(p*9.,9,35),pn(p*9.,9,36)); }
    void main(){ vec3 p=vec3(vUv,uZ)+1.; float e=.006; vec3 dx=psi(p+vec3(e,0,0))-psi(p-vec3(e,0,0)),dy=psi(p+vec3(0,e,0))-psi(p-vec3(0,e,0)),dz=psi(p+vec3(0,0,e))-psi(p-vec3(0,0,e));
      o=vec4(vec3(dy.z-dz.y,dz.x-dx.z,dx.y-dy.x)/(2.*e)*.21,1.); }`, { uZ: { value: 0 } });
  for (let i = 0; i < CS; i++) { cm.uniforms.uZ.value = (i + .5) / CS; pass(r, cm, cv, i); }
  out.curl = cv.texture;

  r.setRenderTarget(null); return out;
}
// hook — берег и кочки (coast/terrain.js): relief(raw, pathMap) меняет рельеф до дороги стрелки, cover(flat, raw) — после
export function bakeShot(r, path, shot, small, hook) {
  const out = {}, MS = shot.mapS, C = { uMapC: { value: shot.mapC }, uMapS: { value: MS }, uHeroC: { value: shot.heroC } };
  const hq = !!r.getContext().getExtension('OES_texture_float_linear');
  const T = hq ? F : HF;
  r.getContext().getExtension('EXT_color_buffer_float');

  // 1. Крупный рельеф: пологие валы, серпы барханов на своих местах, волны с резким подветренным краем
  const MN = small ? 1024 : shot.mapN, bar = Array.from({ length: 10 }, (_, i) => shot.bars[i] || [0, 0, 0, 1, 0, 1]);
  const rawMat = bm(NOISE + DUNE + MAP + `
    in vec2 vUv; out vec4 o; uniform vec4 uBar[10]; uniform vec2 uBar2[10]; uniform vec2 uTerO; uniform vec3 uTerA;
    // серповидная дюна: гребень, направление ветра, ширина, высота, крутизна подветренного склона; крутизна 0 — пологий холм
    float barchan(vec2 p,vec2 c,float a,float w,float A,float lee){ vec2 q=p-c; if(lee<=0.){ q+=vec2(fbm(p*.05,0,3,311),fbm(p*.05+4.,0,3,312))*w*.9; float d=dot(q,q)/(w*w); return A*exp(-d*1.5)*(1.+.22*fbm(p*.16,0,4,313)); }
      q=mat2(cos(a),-sin(a),sin(a),cos(a))*q; q+=vec2(fbm(p*.09,0,2,301),fbm(p*.09+4.,0,2,302))*w*.38;
      float d=q.x+q.y*q.y/(w*1.6)*.55; float lat=exp(-pow(q.y/w,2.)*1.4); float hh=A*lat; float up=exp(-max(-d,0.)/(w*.62)); up=up*up*(3.-2.*up); float dn=clamp(1.-max(d,0.)/(hh*lee+.05),0.,1.);
      return hh*(d<0.?up:dn*dn*(1.6-.6*dn)); }
    void main(){
      vec2 p0=(vUv-.5)*MAPS+MAPC, p=p0+uTerO;
      float h=fbm(p/58.,0,3,1)*5.2*uTerA.z;
      h+=dune(p,normalize(vec2(.55,.83)),23.,11)*uTerA.x;
      for(int i=0;i<10;i++) if(uBar2[i].x>0.) h+=barchan(p0,uBar[i].xy,uBar[i].z,uBar[i].w,uBar2[i].x,uBar2[i].y);
      h+=dune(p+40.,normalize(vec2(.35,.93)),7.4,31)*uTerA.y;
      vec2 e=abs(vUv-.5)*2.; h*=1.-smoothstep(.82,.98,max(e.x,e.y));
      o=vec4(h,0,0,1);
    }`, { ...C, uBar: { value: bar.map(b => new THREE.Vector4(b[0], b[1], b[2], b[3])) }, uBar2: { value: bar.map(b => new THREE.Vector2(b[4], b[5])) }, uTerO: { value: new THREE.Vector2(shot.ter[0], shot.ter[1]) }, uTerA: { value: new THREE.Vector3(shot.ter[2], shot.ter[3], shot.ter[4]) } });
  let raw = rt(MN, MN, T); pass(r, rawMat, raw);

  // 2. Высоты вдоль траектории читаем на CPU и сглаживаем
  const n = path.data.length / 8;
  const pathTex = new THREE.DataTexture(path.data, n, 2, THREE.RGBAFormat, F); pathTex.needsUpdate = true;
  const mapPass = () => pass(r, bm(PMAP(n), { ...C, uP: { value: pathTex }, uStep: { value: path.step } }), out.pathMap); out.pathMap = rt(1024, 1024, T); mapPass(); { const q = hook.relief(raw, out.pathMap); raw.dispose(); raw = q; }
  const line = rt(n, 1, F, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  pass(r, bm(MAP + `uniform sampler2D uRaw,uP; out vec4 o; void main(){ vec4 p=texelFetch(uP,ivec2(int(gl_FragCoord.x),0),0); o=textureLod(uRaw,mapUv(p.xz),0.); }`,
    { ...C, uRaw: { value: raw.texture }, uP: { value: pathTex } }), line);
  const buf = new Float32Array(n * 4); r.readRenderTargetPixels(line, 0, 0, n, 1, buf);
  const R = Math.round(17 / path.step); // высота — как у дороги, а не как у песка
  for (let i = 0; i < n; i++) {
    let a = 0, w = 0;
    for (let k = -2 * R; k <= 2 * R; k++) { const j = Math.min(Math.max(i + k, 0), n - 1), g = Math.exp(-k * k / (R * R)); a += buf[j * 4] * g; w += g; }
    path.data[i * 4 + 1] = Math.max(a / w, shot.floor ?? -1e9);
  }
  pathTex.needsUpdate = true;
  out.pathTex = pathTex;

  // 3. Карта траектории: s, боковое смещение d, высота земли, крен
  mapPass();

  // 4. Итоговая высота (коридор выровнен под стрелку) + градиент + затенение впадин
  let flat = rt(MN, MN, T);
  pass(r, bm(MAP + `in vec2 vUv; out vec4 o; uniform sampler2D uRaw,uPm; void main(){ float h=texture(uRaw,vUv).x; vec4 m=texture(uPm,vUv); float k=exp(-pow(m.y/4.8,2.)); o=vec4(mix(h,m.z+(h-m.z)*.16,k),0,0,1); }`,
    { ...C, uRaw: { value: raw.texture }, uPm: { value: out.pathMap.texture } }), flat);
  { const q = hook.cover(flat, raw); flat.dispose(); flat = q; }
  out.macro = rt(MN, MN, T);
  pass(r, bm(MAP + `in vec2 vUv; out vec4 o; uniform sampler2D uH;
    float H(vec2 u){return texture(uH,u).x;}
    void main(){ vec2 e=vec2(1./${MN}.,0.); float w=2.*MAPS/${MN}.; float h=H(vUv);
      float a=0.; for(int i=0;i<16;i++){ float t=float(i)*2.4; float r=(1.+float(i)*1.1)/${MN}.; a+=max(0.,H(vUv+vec2(cos(t),sin(t))*r)-h)/(r*MAPS); }
      o=vec4(h,(H(vUv+e.xy)-H(vUv-e.xy))/w,(H(vUv+e.yx)-H(vUv-e.yx))/w,1./(1.+a*.22)); }`, { ...C, uH: { value: flat.texture } }), out.macro);

  // Высота земли вокруг камеры — оператор ходит по рельефу
  const GN = 96, GS = 48, GC = [4, 9], gr = rt(GN, GN, F, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  pass(r, bm(MAP + `in vec2 vUv; out vec4 o; uniform sampler2D uH; void main(){ vec2 p=(vUv-.5)*${GS}.+vec2(${GC[0].toFixed(1)},${GC[1].toFixed(1)}); o=textureLod(uH,mapUv(p),0.); }`, { ...C, uH: { value: out.macro.texture } }), gr);
  const gb = new Float32Array(GN * GN * 4); r.readRenderTargetPixels(gr, 0, 0, GN, GN, gb); gr.dispose();
  path.ground = (x, z) => { const u = Math.min(Math.max(((x - GC[0]) / GS + .5) * GN - .5, 0), GN - 1.01), v = Math.min(Math.max(((z - GC[1]) / GS + .5) * GN - .5, 0), GN - 1.01), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, g = (I, J) => gb[(J * GN + I) * 4]; return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b; };

  // 5. Герой-область: мелкие формы, зоны ряби, гравия и гладкого песка + камни в карте высот
  const HN = small ? 1536 : 2560, texel = 56 / HN;
  const h0 = rt(HN, HN, F, { format: THREE.RedFormat });
  pass(r, bm(NOISE + DUNE + MAP + HERO + `in vec2 vUv; out vec4 o; uniform sampler2D uM,uPm; uniform vec2 uTerO;
    float cub(vec2 uv){ vec2 t=uv*${MN}.-.5,f=fract(t); t-=f; vec2 f2=f*f,f3=f2*f; vec2 w0=(1.-f)*(1.-f)*(1.-f)/6.,w1=(4.-6.*f2+3.*f3)/6.,w3=f3/6.,w2=1.-w0-w1-w3; vec2 g0=w0+w1,g1=w2+w3; vec2 a=(t+w1/g0-.5)/${MN}.,b=(t+w3/g1+1.5)/${MN}.;
      return g0.y*(g0.x*texture(uM,a).x+g1.x*texture(uM,vec2(b.x,a.y)).x)+g1.y*(g0.x*texture(uM,vec2(a.x,b.y)).x+g1.x*texture(uM,b).x); }
    void main(){ vec2 pw=(vUv-.5)*HS+HC, p=pw+uTerO; float h=cub(mapUv(pw));
      float zr=smoothstep(-.12,.22,fbm(p*.15,0,3,201)), zc=smoothstep(-.16,.24,fbm(p*.13+7.,0,3,211)), zg=smoothstep(.02,.32,fbm(p*.19+3.,0,3,221));
      float d=0.;
      d+=dune(p,normalize(vec2(.42,.91)),2.7,51)*.105*zc;                       // волны 1–3 м
      d+=dune(p*mat2(.96,.28,-.28,.96)+9.,normalize(vec2(.35,.94)),1.15,57)*.045*mix(.35,1.,zc);
      // короткая рваная рябь
      { vec2 r0=normalize(vec2(.38,.92)),a0=vec2(r0.y,-r0.x); float U=dot(p,r0),W0=dot(p,a0); float ph=U/.40+3.1*fbm(p*.40+2.,0,2,161)+1.05*fbm(vec2(W0*1.5,U*1.7),0,3,163); float f=fract(ph);
        float c=f<.66?pow(f/.66,1.5):1.-smoothstep(.66,1.,f); float br=.12+.88*smoothstep(-.30,.24,gn(vec2(W0*.55,floor(ph)*.77+f*.15),0,165)+.4*gn(p*.8,0,166)); d+=c*br*.034*smoothstep(-.32,.10,fbm(p*.17+21.,0,3,167)); }
      vec2 rd=normalize(vec2(.30,.95)); vec2 al=vec2(rd.y,-rd.x); float u=dot(p,rd),v=dot(p,al);
      float ph=u/.255+2.3*fbm(p*.62,0,3,61)+.55*fbm(p*2.3,0,3,63); float f=fract(ph); float c=f<.68?pow(f/.68,1.5):1.-smoothstep(.68,1.,f);
      float br=smoothstep(-.30,.22,gn(vec2(v*1.05,floor(ph)*.73+f*.1),0,65)+.5*gn(p*1.7,0,66));
      d+=c*br*.0185*mix(.30,1.,zr);
      d+=fbm(p*2.6,0,4,71)*mix(.022,.040,zg)+fbm(p*15.,0,3,75)*mix(.0012,.009,zg);
      float pn=0.; vec2 q=p*7.; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ ivec2 c=ivec2(floor(q))+ivec2(x,y); vec2 r=h2(ivec3(c,91)); if(h1(ivec3(c,92))<.025+.40*zg){ float e=length(q-(vec2(c)+r))/(.10+.22*h1(ivec3(c,93))); pn=max(pn,(1.-smoothstep(.2,1.,e))*(.3+.7*h1(ivec3(c,94)))); } }
      d+=pn*.013;                                                              // комочки
      vec4 pm=texture(uPm,mapUv(pw)); d*=1.-.45*exp(-pow(pm.y/1.5,2.));
      vec2 e=abs(vUv-.5)*2.; d*=1.-smoothstep(.86,.985,max(e.x,e.y)); o=vec4(h+d,0,0,1); }`,
    { ...C, uTerO: { value: new THREE.Vector2(shot.ter[0], shot.ter[1]) }, uM: { value: out.macro.texture }, uPm: { value: out.pathMap.texture }, uHH: { value: null }, uHero: { value: null } }), h0);
  const rockRT = rt(HN, HN, HF, { format: THREE.RedFormat, depthBuffer: true });
  rockUniforms({ value: out.pathMap.texture }, C.uMapC, C.uHeroC, C.uMapS); rockHeights(r, rockRT);
  out.HH = rt(HN, HN, F, { format: THREE.RGFormat });
  pass(r, bm(`in vec2 vUv; out vec4 o; uniform sampler2D uA,uB; void main(){ float h=texture(uA,vUv).x; float k=0.; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++) k+=texture(uB,vUv+vec2(x,y)*2.5/${HN}.).x; o=vec4(h+min(k/9.,.05)*.22,h+texture(uB,vUv).x,0,1); }`, { uA: { value: h0.texture }, uB: { value: rockRT.texture } }), out.HH);
  out.hero = rt(HN, HN, HF, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 });
  pass(r, bm(`const vec3 KEY=vec3(.5215,.190,-.8320); in vec2 vUv; out vec4 o; uniform sampler2D uH; const float SZ=56.; float HT(vec2 u){return texture(uH,u).y;}` + OCC(HN, texel * 1.6, 4) + `
    void main(){ vec2 e=vec2(1./${HN}.,0.); float w=2.*${texel}; float a=texture(uH,vUv+e.xy).x,b=texture(uH,vUv-e.xy).x,c=texture(uH,vUv+e.yx).x,d=texture(uH,vUv-e.yx).x; o=vec4((a-b)/w,(c-d)/w,occ(vUv)); }`, { uH: { value: out.HH.texture } }), out.hero);      // тень от солнца в w здесь черновая: её пересчитывает coast/terrain.js
  h0.dispose(); rockRT.dispose();

  r.setRenderTarget(null); raw.dispose(); flat.dispose(); line.dispose();
  return out;
}
