import * as THREE from 'three';
import { HEAD, PATH, NOISE, LAMPS, IRR } from './glsl.js';

// Пропорции сняты с рефов: единица = половина высоты стрелки
export const SH = .24, TH = .075; // полутолщина древка и полуглубина

export function headGeometry() {
  const s = new THREE.Shape(); const e = .70;
  s.moveTo(0, 0); s.lineTo(-1, 1); s.lineTo(-1.21, .79); s.lineTo(-.676, SH); s.lineTo(-e - .06, SH);
  s.lineTo(-e - .06, -SH); s.lineTo(-.676, -SH); s.lineTo(-1.21, -.79); s.lineTo(-1, -1); s.closePath();
  const b = .014;
  const g = new THREE.ExtrudeGeometry(s, { depth: 2 * (TH - b), bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 2 });
  g.translate(0, 0, -(TH - b)); g.deleteAttribute('uv'); return g;
}
const frameU = `uniform float uS;`;
export function headMaterial(u) {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: u, side: THREE.DoubleSide,
    vertexShader: HEAD + PATH + frameU + `in vec3 position,normal; out vec3 vN,vP; out vec3 vL; uniform mat4 viewMatrix,projectionMatrix;
      void main(){ vec3 P,T,U,B; frameAt(uS-.9*H,P,T,U,B); vec3 w=P+T*(position.x+.9)*H+U*position.y*H+B*position.z*H;
        vL=normal; vN=T*normal.x+U*normal.y+B*normal.z; vP=w; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`,
    fragmentShader: HEAD + `in vec3 vN,vP,vL; out vec4 o; uniform vec3 cameraPosition; uniform float uGlow;
      void main(){ float face=smoothstep(.55,.95,abs(normalize(vL).z)); vec3 N=normalize(vN);
        // торцы чуть темнее, чтобы читался объём
        vec3 c=mix(vec3(1.05,1.16,1.28)*(1.+.35*abs(N.y)),vec3(5.2,5.4,5.6),face); o=vec4(enc(c*uGlow).rgb,0.); }`,
  });
}

// СЛЕД. Как фары на длинной выдержке: каждая нить — путь одной светящейся точки задней кромки стрелки.
// Нити параллельны, не сужаются и не двигаются, они только гаснут.
const FADE = `
  uniform sampler2D uBirth; uniform float uW,uTail;
  // угасание считаем и по расстоянию, и по времени: пока время замедлено, след держится
  float worn(float s,float x){ float age=uW-texture(uBirth,vec2((s/uPathStep+.5)/1024.,.5)).x; return min(x,max(age,0.)*27.)/uTail; }
  float fade(float q,float len){ float k=clamp(q/(28.*len),0.,1.); return pow(1.-k,1.6)*(1.-smoothstep(.75,1.,k)); }
`;
// 1) литое тело сразу за усами: короб, который растворяется, оставляя нити
export function trailGeometry(nu = 120, nv = 24) {
  const a = [], idx = []; let base = 0;
  for (const [k, off] of [[0, -1], [0, 1], [1, -1], [1, 1]]) {           // [ориентация листа, сдвиг]
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { a.push(i / nu, j / nv * 2 - 1, off, k); if (i < nu && j < nv) { const q = base + i * (nv + 1) + j; idx.push(q, q + 1, q + nv + 1, q + 1, q + nv + 2, q + nv + 1); } }
    base += (nu + 1) * (nv + 1);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('aT', new THREE.BufferAttribute(new Float32Array(a), 4)); g.setIndex(idx); return g;
}
const OVER = { transparent: true, depthWrite: true, depthFunc: THREE.AlwaysDepth, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor };
export function trailMaterial(u) {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: u, side: THREE.DoubleSide, ...OVER,
    vertexShader: HEAD + PATH + frameU + `in vec4 aT; out vec4 vT; out float vX,vBack; uniform mat4 viewMatrix,projectionMatrix; uniform vec3 cameraPosition;
      const float SH=${SH},TH=${TH};
      void main(){ float x=.70*H+pow(aT.x,1.4)*13.; vec3 P,T,U,B; frameAt(uS-x,P,T,U,B);
        if(x<.9*H){ vec3 P0; frameAt(uS-.9*H,P0,T,U,B); P=P0+T*(.9*H-x); }
        vec2 yz=aT.w<.5?vec2(aT.y*SH*1.25,aT.z*TH):vec2(aT.z*SH,aT.y*TH);
        vec3 w=P+U*yz.x*H+B*yz.y*H; vT=aT; vX=x; vBack=dot((aT.w<.5?B:U)*aT.z,cameraPosition-w); gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`,
    fragmentShader: HEAD + NOISE + `in vec4 vT; in float vX,vBack; out vec4 o; uniform float uS,uGlow,uTail,uNear; uniform sampler2D uDepth;
      void main(){ if(uNear>.5&&vBack<0.) discard;                      // вплотную дальние стенки не просвечивают сквозь ближние
        if(gl_FragCoord.z>texelFetch(uDepth,ivec2(gl_FragCoord.xy),0).x+1e-6) discard;
        float x=vX; bool cap=vT.w>.5; float v=cap?vT.z:vT.y*1.25, s=uS-x, fw=cap?.02:fwidth(v), z=max(x-.95,0.);
        // у каждой полоски своя длина — фронт растворения рваный вдоль хода, а не ровный поперёк
        float len=1.+.55*gn(vec2(v*3.1,7.),0,71)+.45*gn(vec2(v*8.7,3.),0,72)+.30*gn(vec2(v*21.,5.),0,73)*smoothstep(.16,.04,fw);
        float zi=z/(max(len,.35)*uTail), e=max(fw*1.2,.26*(1.-exp(-z*.45)));
        float dens=6.*exp(-zi*zi*.17-zi*.30)*(1.-smoothstep(1.-e,1.+e*.8,abs(v)));
        if(cap) dens*=1.-smoothstep(.2,3.,z); dens*=1.+uNear;
        float al=(1.-exp(-dens))*(1.-smoothstep(8.,13.,x)); if(al<.002) discard;
        vec3 c=mix(vec3(.62,.72,.82),vec3(5.2,5.4,5.6),exp(-zi*.62)); if(cap) c*=mix(.40,1.,smoothstep(0.,1.6,z));
        o=vec4(c*al*uGlow,al*min(uGlow,1.));
      }`,
  });
}
// 2) сами нити: [y, z] в сечении, толщина, яркость, длина, оттенок
export function threadsGeometry(nu = 340) {
  let sd = 91; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647; const T = [];
  // две «фары» по краям и ось — ярче; три широкие и бледные — шёлковое свечение между ними; дальше тонкие
  for (const [y, w, i, l] of [[-.86, .034, .62, 1.0], [-.73, .020, .40, .8], [.86, .034, .62, 1.05], [.72, .019, .38, .85], [.05, .040, .50, .95], [-.36, .026, .34, .8], [.41, .028, .38, .85],
    [-.60, .15, .085, .80], [0, .17, .10, .85], [.60, .15, .085, .80]]) T.push([y, w > .1 ? 0 : (R() - .5) * .5, w, i, l, w > .1 ? .3 : R()]);
  for (let k = 0; k < 24; k++) T.push([-.95 + 1.9 * (k + .1 + .8 * R()) / 24, (R() - .5) * 1.7, .005 + .011 * R() * R(), .10 + .42 * R() * R(), .35 + .65 * R(), R()]);
  const g = new THREE.InstancedBufferGeometry(), p = [], idx = [];
  for (let i = 0; i <= nu; i++) { p.push(i / nu, -1, 0, i / nu, 1, 0); if (i < nu) { const q = i * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); } }
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3)); g.setIndex(idx);
  g.setAttribute('aA', new THREE.InstancedBufferAttribute(new Float32Array(T.flatMap(t => t.slice(0, 3))), 3)); g.setAttribute('aB', new THREE.InstancedBufferAttribute(new Float32Array(T.flatMap(t => t.slice(3))), 3)); g.instanceCount = T.length; return g;
}
export function threadsMaterial(u) {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: u, side: THREE.DoubleSide, ...OVER,
    vertexShader: HEAD + PATH + frameU + FADE + `in vec3 position,aA,aB; out float vV; out vec4 vC; uniform mat4 viewMatrix,projectionMatrix; uniform vec3 cameraPosition; uniform vec2 uRes; uniform float uGlow,uNear;
      const float SH=${SH},TH=${TH};
      void main(){ float x=.86*H+pow(position.x,1.45)*64.; vec3 P,T,U,B; frameAt(uS-x,P,T,U,B);
        // пучок имеет толщину, поэтому и с ребра виден той же шириной
        float th=TH*mix(.85,2.3,smoothstep(1.2,7.,x)); vec3 c=P+(U*aA.x*SH+B*aA.y*th)*H;
        vec4 q=projectionMatrix*viewMatrix*vec4(c,1.); float px=projectionMatrix[1][1]*uRes.y*.5/max(q.w,.1);
        float r=aA.z*H*1.15, mr=max(r,.85/px), cov=r/mr;                  // тоньше пикселя не рисуем, а приглушаем
        vec3 side=normalize(cross(T,cameraPosition-c)); vec2 fl=vec2(dot(side,U),dot(side,B)*.22); mr*=mix(1.,length(fl)/max(length(vec2(fl.x,fl.y/.22)),.01),uNear*smoothstep(.03,.10,aA.z));   // вплотную широкая нить — плоская лента, а не диск
        vec3 w=c+side*position.y*mr*2.1;
        float s=uS-x, a=fade(worn(s,x),aB.y)*(1.-smoothstep(30.,62.,x))*smoothstep(.86*H,2.6,x)*step(0.,s);
        a*=mix(1.,max(smoothstep(.15,.55,length(cross(T,normalize(cameraPosition-c)))),smoothstep(2.2,6.,x)),uNear);   // вплотную нить, повёрнутая торцом, у стрелки не рисуется
        vec3 tint=mix(vec3(.90,1.0,1.12),vec3(1.12,1.0,.86),smoothstep(.72,1.,aB.z)); // большинство холодные, несколько тёплых
        float hot=exp(-max(x-1.2,0.)*.46); vC=vec4(tint*mix(.80,4.4,hot)*uGlow,a*aB.x*cov); vV=position.y*2.1;
        gl_Position=(q.w<.15||a<=0.)?vec4(2,2,2,1):projectionMatrix*viewMatrix*vec4(w,1.); }`,
    fragmentShader: HEAD + `in float vV; in vec4 vC; out vec4 o; uniform sampler2D uDepth;
      void main(){ if(gl_FragCoord.z>texelFetch(uDepth,ivec2(gl_FragCoord.xy),0).x+1e-6) discard;
        float k=(exp(-vV*vV*1.9)*.8+exp(-vV*vV*.75)*.2)*vC.a*smoothstep(2.1,1.5,abs(vV)); if(k<.002) discard; o=vec4(vC.rgb*k,min(k*.62,1.)); }`,   // чуть аддитивно: свет, а не краска
  });
}

// Песчинки: баллистика с сопротивлением воздуха, позиция — функция от хода стрелки
export function grainsGeometry(n) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  const a = new Float32Array(n * 4), b = new Float32Array(n * 4);
  let sd = 7; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < n * 4; i++) { a[i] = R(); b[i] = R(); }
  g.setAttribute('aA', new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute('aB', new THREE.InstancedBufferAttribute(b, 4)); g.instanceCount = n; return g;
}
export function grainsMaterial(u) {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: u, transparent: true, depthWrite: false, depthTest: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: HEAD + PATH + LAMPS + IRR + `in vec3 position; in vec4 aA,aB; out vec2 vQ; out vec4 vC; uniform mat4 viewMatrix,projectionMatrix; uniform float uS,uV0,uW,uLaunch,uWake; uniform sampler2D uBirth; uniform vec2 uRes;
      const float W=60.;
      // песок летит по баллистике, взвесь быстро тормозит о воздух и долго плывёт
      vec3 at(float a,vec3 v,vec3 P,float mote,vec4 r){ float k=mix(2.1,4.6,mote); vec3 p=P+v*(1.-exp(-k*a))/k; p.y-=mix(4.9*a*a/(1.+.55*a*k),.055*a*a,mote);
        float f=mote*(1.-exp(-a*1.6)); p+=f*(vec3(.55,.10,-.18)*a+vec3(sin(a*1.3+r.x*40.+P.x),.6*sin(a*1.1+r.y*40.),cos(a*1.2+r.z*40.+P.z))*.22*sqrt(a+.05)); return p; }
      void main(){
        float o=aA.x*W; float s=floor((uS-1.35-o)/W)*W+o; float x=uS-1.35-s; float a=uW-texture(uBirth,vec2(((s+1.35)/uPathStep+.5)/1024.,.5)).x;
        float mote=step(.52,aA.y);
        vec3 P,T; float bank; pathAt(s,P,T,bank); vec3 S=cross(vec3(0,1,0),T); float side=-sin(bank); if(uWake>.5) side*=sign(fract(aB.y*17.3)-.5);
        vec3 P0=P+S*side*(1.18+.25*(aB.x-.5)); P0.y+=.02;
        float shot=exp(-pow((s-uLaunch-.8)/2.4,2.)); float burst=mote>.5?pow(aB.y,1.3)*.9:pow(aA.y/.52,2.6);
        vec3 v=S*side*(.6+7.*burst*aB.y)+S*(aB.z-.5)*mix(2.2,5.,mote)+vec3(0,1,0)*(.5+mix(6.8,8.5,mote)*burst*aB.w)+T*(uV0*(.05+.42*aA.z*aA.z)); v*=1.+.7*shot;
        vec3 p=at(a,v,P0,mote,aB), p1=at(max(a-.007,0.),v,P0,mote,aB);
        float lf=mix(.45+.9*aB.z,1.4+2.2*aB.z,mote);
        float life=step(.02,x)*step(0.,s)*smoothstep(0.,.02,a)*(1.-smoothstep(mix(.55,.15,mote),1.,a/lf))*mix(1.,.85,mote); if(p.y<P.y-.02) life=0.;
        vec4 c=projectionMatrix*viewMatrix*vec4(p,1.), c1=projectionMatrix*viewMatrix*vec4(p1,1.);
        vec2 d=(c.xy/c.w-c1.xy/c1.w)*uRes*.5; float len=length(d); vec2 dir=len>.01?d/len:vec2(1,0);
        float r=(mote>.5?.0030+.0040*aA.w*aA.w:.0026+.013*pow(aA.w,12.))*projectionMatrix[1][1]*uRes.y*.5/c.w; float cov=min(1.,r/.75); r=max(r,.75);
        vec2 off=(dir*position.x*(r+min(len,r*7.)*.5)+vec2(-dir.y,dir.x)*position.y*r)/uRes*2.;
        c.xy+=off*c.w; gl_Position=(life<=0.||c.w<.2)?vec4(2,2,2,1):c; vQ=position.xy;
        float L=0.; for(int i=0;i<6;i++) L+=uLA[i].w*segO(p,uLA[i].xyz,uLB[i].xyz);
        vec3 alb=mix(vec3(.028,.027,.0255),vec3(.392,.338,.268),mix(aB.x*aB.x,.55+.45*aB.x,mote));
        vC=vec4(alb*(irr(vec3(0,1,0))*.9+uLamp*L*uGlow*.20),cov*life/(1.+len/r*.35)); }`,
    fragmentShader: HEAD + `in vec2 vQ; in vec4 vC; out vec4 o; uniform sampler2D uDepth,uTr; uniform vec2 uRes;
      void main(){ if(gl_FragCoord.z>texelFetch(uDepth,ivec2(gl_FragCoord.xy),0).x) discard; float a=vC.a*smoothstep(1.,.35,length(vQ)); a*=mix(.35,1.,exp(-texelFetch(uTr,ivec2(gl_FragCoord.xy),0).x)); o=vec4(vC.rgb*a,a); }`,
  });
}
