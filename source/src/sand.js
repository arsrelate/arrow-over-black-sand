import * as THREE from 'three';
import { fsMaterial, pass } from './bake.js';
import { frameAt } from './path.js';
import { makeEvents, KINDS, EMIT } from './events.js';
import { HEAD, MAP, IRR, LAMPS } from './glsl.js';

// ПЫЛЬ, вторая версия движка. Миллионы песчинок летят в воздухе, который заранее посчитан газодинамикой,
// и каждая рисуется сама: резкой точкой со своим светом, тенью и глубиной резкости.
// Свет: «глубокие карты теней» — сколько пыли лежит между песчинкой и головой стрелки, следом, небом и камерой.
const V = v => ({ value: v });
const SUB = 6;            // в карты теней идёт каждая шестая песчинка
const PW = 2048, STEP = 1 / 50, T0 = -3, SNAP = 1.5;
// карты: ячеек по двум осям × слоёв, слоёв в ряду атласа
const VOLS = { C: { n: [288, 162, 48], tc: 8 }, H: { n: [256, 256, 32], tc: 8 }, T: { n: [640, 64, 24], tc: 4 }, S: { n: [640, 128, 16], tc: 4 } };
const at = v => [v.n[0] * v.tc, v.n[1] * v.n[2] / v.tc];

// Координаты каждой карты. f — номер слоя (дробный), area — площадь ячейки на этом расстоянии, м²
export const VOL = `
uniform sampler2D uVC,uVH,uVT,uVS; uniform mat4 uVP; uniform float uFoc,uTanA,uTanH;
${Object.entries(VOLS).map(([k, v]) => `const vec3 N${k}=vec3(${v.n.join('.,')}.); const vec2 A${k}=vec2(${at(v).join('.,')}.); const float K${k}=${v.tc}.;`).join('\n')}
vec2 cellUv(vec2 uv,float k,vec3 n,float tc,vec2 a){ return (vec2(mod(k,tc),floor(k/tc))*n.xy+clamp(uv*n.xy,vec2(.5),n.xy-.5))/a; }
float pre(sampler2D t,vec3 c,vec3 n,float tc,vec2 a){ float f=clamp(c.z,0.,n.z-.001),k=floor(f); float b=textureLod(t,cellUv(c.xy,k,n,tc,a),0.).x,z=k>0.?textureLod(t,cellUv(c.xy,k-1.,n,tc,a),0.).x:0.; return mix(z,b,f-k); }
const float XV=112.; // метров следа в картах теней; дальше пыль тень не бросает, у края тень плавно гаснет
float ash(float x){ return sign(x)*log(abs(x)+sqrt(x*x+1.)); }
vec3 volC(vec3 p,out float area){ vec4 c=uVP*vec4(p,1.); float z=max(c.w,.05); area=4.*z*z*uTanA*uTanH/(NC.x*NC.y*.81); return vec3(.5+.45*c.xy/z,(.5+.5*ash((z-uFoc)*1.2)/4.9)*NC.z); }
vec3 volH(vec3 p,out float area){ vec3 d=p-mix(uBody,uTip,.30); float r=max(length(d),1e-3); d/=r; vec3 q=d/(abs(d.x)+abs(d.y)+abs(d.z)); float l=length(q); vec2 e=q.y>=0.?q.xz:(1.-abs(q.zx))*vec2(q.x>=0.?1.:-1.,q.z>=0.?1.:-1.); area=r*r*4./(NH.x*NH.y*l*l*l); return vec3(e*.5+.5,log(r/.22)/5.1*NH.z); }
// вокруг следа: вдоль × угол × расстояние
vec3 volT(vec3 p,vec4 m,out float area){ float x=max(uS-m.x,0.),u=sqrt(x/XV); vec2 q=vec2(m.y,p.y-m.z-1.25*cos(m.w)); float r=max(length(q),.02); area=2.*XV*max(u,.02)/NT.x*r*6.2831853/NT.y; return vec3(u,atan(q.x,q.y)/6.2831853+.5,log(r/.12)/4.8*NT.z); }
vec3 volS(vec3 p,vec4 m,out float area){ float x=max(uS-m.x,0.),u=sqrt(x/XV); float h=clamp((p.y-m.z+.25)/6.5,0.,1.); area=2.*XV*max(u,.02)/NS.x*28./NS.y; return vec3(u,m.y/28.+.5,(1.-sqrt(h))*NS.z); }
float tauC(vec3 p){ float a; return pre(uVC,volC(p,a),NC,KC,AC); }
float tauH(vec3 p){ float a; vec3 c=volH(p,a); return pre(uVH,c,NH,KH,AH); }
float tauT(vec3 p,vec4 m){ float a; vec3 c=volT(p,m,a); float x=uS-m.x; return x<-.5||x>XV?0.:smoothstep(XV,XV*.8,x)*pre(uVT,c,NT,KT,AT); }
float tauS(vec3 p,vec4 m){ float a; vec3 c=volS(p,m,a); float x=uS-m.x,e=smoothstep(14.,10.,abs(m.y))*smoothstep(XV,XV*.8,x); return x<-.5||x>XV?0.:e*pre(uVS,c,NS,KS,AS); }
`;
const PART = `
uniform sampler2D uPos,uEvId,uEv; uniform float uT; uniform int uStride;
uint hh(uint x){ x^=x>>16; x*=0x7feb352du; x^=x>>15; x*=0x846ca68bu; x^=x>>16; return x; }
float rnd(uint i,uint k){ return float(hh(i*16u+k)&0xffffffu)/16777216.; }
vec4 E0,E1,E2,E3; uint ID,SK;
void loadEv(int id){ ID=uint(id); ivec2 t=ivec2(id%${PW},id/${PW}); int e=int(texelFetch(uEvId,t,0).x+.5); E0=texelFetch(uEv,ivec2(e,0),0); E1=texelFetch(uEv,ivec2(e,1),0); E2=texelFetch(uEv,ivec2(e,2),0); E3=texelFetch(uEv,ivec2(e,3),0); SK=uint(e)*64u+uint(rnd(ID,15u)*rnd(ID,15u)*22.); }
// разброс без жёстких границ: далёких и быстрых песчинок просто всё меньше
float along(){ float q=clamp(rnd(ID,0u),.002,.998); return log(q/(1.-q))*.17*E3.z; }
float birthP(){ return E0.x+along()*E3.w-log(1.-.98*rnd(ID,2u))*.022; }
`;
const EXTINCT = `uniform highp sampler3D uN3; uniform vec2 uWnd; uniform float uTear;
// густота песчинки: струи внутри порыва неравные, а старое облако ветер рвёт на клочья
// насколько пыль «состарилась»: за пару секунд турбулентность перемешивает клочья в ровную взвесь
float oldP(float a){ return smoothstep(1.7,4.2,a); }
float massP(float a,vec3 p){ float k=E2.z, q=rnd(SK,23u), st=rnd(ID,16u)<.80&&k<1.5?.55+1.35*q*q:1.; vec3 w=p-vec3(uWnd.x,.12,uWnd.y)*uT*.6; float n=textureLod(uN3,w*vec3(.16,.24,.16),0.).g*.60+textureLod(uN3,w*vec3(.52,.70,.52)+.4,0.).b*.40; float tr=k<1.5?mix(1.,clamp((n-.36)*3.6,.04,2.),uTear*smoothstep(.15,1.1,a)*(1.-.92*oldP(a))):1.;
  return E2.y*st*tr*smoothstep(0.,.03,a)*(1.-smoothstep(3.4,6.9,a))*exp(-a*(k<1.5?.24:.5)); }`;
// Свет один на песок и пыль: то же небо, те же тени рельефа, то же ослабление стрелки с расстоянием, та же воздушная даль.
// uKl: небо, низкое солнце, прямой свет стрелки, рассеяние внутри облака
// Цвет пыли — из измерений, не на глаз: доля рассеянного света у пыли с Мирдальссандура (чёрный песок юга Исландии)
// 0.940 красный, 0.935 зелёный, 0.919 синий — Baldo et al. 2023, doi 10.5194/acp-23-7975-2023, табл. S2.
// Один акт рассеяния почти нейтрален; в толще света проходит много раз и чуть теплеет: предел для плотного облака 1 : 0.954 : 0.855.
const LIGHT = `vec3 dustC(float tau){ return mix(vec3(1.006,1.,.984),vec3(1.048,1.,.896),1.-exp(-tau*.7)); }
uniform vec4 uKl; uniform float uWarm; uniform sampler2D uMacroL; uniform vec3 uCam;
float hg(float m,float g){ float q=1.+g*g-2.*g*m; return (1.-g*g)/(q*sqrt(q)); }
vec3 lightP(vec3 p,vec4 mp,vec3 alb,float fine){
  float th=tauH(p),tt=tauT(p,mp),ts=tauS(p,mp),tk=tauS(p+KEY*1.1+vec3(0,.25,0),mp), hh=p.y-mp.z; vec2 ml=textureLod(uMacroL,mapUv(p.xz),0.).xy; ml=mix(ml,vec2(1),vec2(smoothstep(0.,1.4,hh),smoothstep(.2,3.2,hh)));
  vec3 rv=p-uCam; float dist=length(rv); vec3 rd=rv/dist, kl=normalize(mix(uBody,uTip,exp(-max(uS-mp.x-1.2,0.)*.35))-p);
  float LH=0.,LT=0.; for(int i=0;i<3;i++) LH+=uLA[i].w*segO(p,uLA[i].xyz,uLB[i].xyz); for(int i=3;i<6;i++) LT+=uLA[i].w*segO(p,uLA[i].xyz,uLB[i].xyz);
  float dA=length(uTip-p), fall=.04+.96/(1.+dA*dA*.11); LT*=.75;
  float mu=dot(rd,kl), ph=mix(.60*hg(mu,.60)+.40*hg(mu,-.20),.75*hg(mu,.72)+.25,fine), mk=dot(rd,KEY), pk=.55*hg(mk,.55)+.45*hg(mk,-.15);
  float dir=LH*exp(-th*1.9)+LT*exp(-tt*1.8), mul=LH*exp(-th*.30)+LT*exp(-tt*.30), deep=(th*LH+tt*LT)/max(LH+LT,1e-4);
  vec3 sky=irr(vec3(0,1,0))*.62+irr(normalize(vec3(-rd.x,.25,-rd.z)))*.38;
  vec3 S=alb*(sky*dustC(ts)*ml.x*(exp(-ts*1.35)*.93+.07)*uKl.x+KEYC*dustC(tk)*exp(-tk*.8)*ml.y*pk*uKl.y+uGlow*fall*uLamp*dustC(deep)*(dir/(1.+dir*.10)*ph*uKl.z+mul*uKl.w));
  return air(S,uCam,p,dist,rd); }
// Стрелка вскрывает нижний, бурый слой песка: свежий выброс у неё тёплый. Бурые зёрна тяжёлые и быстро оседают,
// дальше остаётся нейтрально-серая взвесь (измеренный цвет выше). Вдали от камеры цвет гасит воздух.
float freshP(float a,vec3 p){ float d=length(uTip-p); return uWarm*mix(.62,1.,smoothstep(.02,.40,a))*(1.-smoothstep(.35,2.1,a))/(1.+d*d*.022)*mix(.30,1.,smoothstep(42.,13.,length(p-uCam)))*mix(.72,1.15,E2.w); }
vec3 albP(float a,float kind,float r6,float r7,vec3 p){ vec3 c=mix(.117,.107,smoothstep(.4,2.4,a))*mix(.94,1.07,E2.w)*mix(vec3(.985,1.,1.015),vec3(1.02,1.,.975),E2.w); if(kind>1.5) c=mix(.022,.060,r7*r7)*vec3(1.03,1.,.94);
  return c*mix(vec3(1),vec3(1.25,.950,.745),min(freshP(a,p),1.3))*(.98+.04*r6); }
`;

export class Sand {
  constructor(u, wind, seed, count) {
    this.u = u; this.wind = wind; this.seed = seed; const H = this.h = Math.ceil(count / PW), N = this.n = PW * H; this.t = null; this.snaps = new Map();
    const tex = (d, w, h, f) => { const t = new THREE.DataTexture(d, w, h, f, THREE.FloatType); t.needsUpdate = true; return t; };
    const st = () => new THREE.WebGLRenderTarget(PW, H, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    this.a = st(); this.b = st(); this.tex = tex;
    Object.assign(u, { uPos: V(null), uEvId: V(null), uEv: V(null), uT: V(0), uStride: V(1), uDust: V(.40), uVP: V(new THREE.Matrix4()), uPrevVP: V(new THREE.Matrix4()), uFoc: V(12), uTanA: V(1), uTanH: V(1), uCoc: V(new THREE.Vector2(.02, .0048)), uKl: V(new THREE.Vector4(2.6, .5, 1.8, .08)), uMist: V(1.5), uWarm: V(1), uTear: V(.8), uWnd: V(new THREE.Vector2(...(wind?.wind || [-2.5, -.6]))), uMRes: V(new THREE.Vector2()), uZ: V(null), uPan: V(0), uLayer: V(0), uQo: V(new THREE.Vector2()) });

    // ---------- 1. полёт ----------
    const B = wind || { org: [0, 0, 0], size: [1, 1, 1], vmax: 1, wind: [-2.5, -.6] };
    this.move = fsMaterial(MAP + PART + `layout(location=0) out vec4 o; uniform sampler2D uMacro; uniform sampler3D uA0,uA1,uCurl; uniform float uAf,uT1,uOn;
      const vec3 BO=vec3(${B.org.map(v => v.toFixed(3))}),BS=vec3(${B.size.map(v => v.toFixed(3))}); const vec2 WND=vec2(${B.wind.map(v => v.toFixed(3))});
      vec3 dec(vec3 c){ c=(c*255.-128.)/127.; return c*abs(c)*${(+B.vmax).toFixed(2)}; }
      vec3 curl(vec3 p){ return textureLod(uCurl,p,0.).xyz; }
      float inBox; vec3 RES;
      vec3 air(vec3 p,float gy){ vec3 q=(p-BO)/BS, e=min(q,1.-q)*BS; e.y=BS.y*(1.-q.y); inBox=uOn*smoothstep(0.,2.,min(min(e.x,e.z),e.y)); RES=inBox>0.?mix(dec(textureLod(uA0,q,0.).xyz),dec(textureLod(uA1,q,0.).xyz),uAf)*inBox:vec3(0); float k=pow(clamp((p.y-gy)*.5,.02,3.),.30); return RES+vec3(WND.x*k,0.,WND.y*k); }
      void main(){
        ivec2 t=ivec2(gl_FragCoord.xy); loadEv(t.y*${PW}+t.x); vec4 s=texelFetch(uPos,t,0); float b=birthP(); if(uT1<b||uT1-b>7.6){ o=s; return; }
        float r3=rnd(ID,3u),r4=rnd(ID,4u),r5=rnd(ID,5u),r6=rnd(ID,6u),r7=rnd(ID,7u),r8=rnd(ID,8u); float kind=E2.z; vec3 p=s.xyz; float t0=uT;
        float ph=r3*6.2831853,cz=r4*2.-1.,sn=sqrt(1.-cz*cz); vec3 ball=vec3(cos(ph)*sn,cz,sin(ph)*sn)*sqrt(-log(1.-.988*r5))*.62;
        if(uT<b){ p=E0.yzw+vec3(E3.x,0.,E3.y)*along()+ball*E2.x*vec3(1.,.5,1.)*.8; t0=b; s.w=0.; }
        if(s.w>.5){ o=s; return; }
        float dt=uT1-t0, a=(t0+uT1)*.5-b;
        // начальный бросок гаснет о воздух: пыль — мгновенно, песок летит по баллистике
        float tau=kind<.5?.028-log(1.-.985*r6)*.030:kind<1.5?.026-log(1.-.985*r6)*.038:mix(.22,.95,r6*r6); float V=E1.w*(kind<1.5?.30-log(1.-.982*r7)*.46:mix(.45,1.3,r7*r7)); uint sk=SK; float q1=rnd(sk,20u)*6.2831853,q2=rnd(sk,21u)*2.-1.; vec3 sd=vec3(cos(q1)*sqrt(1.-q2*q2),q2,sin(q1)*sqrt(1.-q2*q2)); float strand=step(rnd(ID,16u),.80);
        vec3 v0=E1.xyz*V*mix(1.,.7+.6*rnd(sk,22u),strand)+mix(ball*(kind<1.5?.30:.24),sd*(.40+.25*q2)+ball*.13,strand)*V; float ex=exp(-a/tau), vs=kind<1.5?.02+.10*r8*r8:9.8*tau;
        int n=a<.35?2:1; for(int i=0;i<n;i++){ float h=dt/float(n); float gy=textureLod(uMacro,mapUv(p.xz),0.).x; vec3 w=air(p,gy);
          // завитки мельче сетки воздуха
          float am=(.17+.42*min(length(RES),5.)+E1.w*(.10+.22*(1.-inBox))*exp(-a*2.6))*(kind<1.5?1.:.12); vec3 q=p-vec3(WND.x,0.,WND.y)*t0*.5; vec3 tb=(curl(q*.42+7.3)*.42*(1.-.5*inBox)+curl(q*.95)*.54+curl(q*2.3+3.1)*.44+curl(q*5.6+1.7)*.20)*am;
          vec3 v=w*(kind<1.5?1.:.45*(1.-ex))+tb+v0*ex; v.y-=vs*(1.-ex); v+=ball*(.05+.34*step(.74,rnd(ID,14u)))*(kind<1.5?1.:0.)*min(length(RES)+.25,1.3)*(1.-ex); vec3 np=p+v*h; float g2=textureLod(uMacro,mapUv(np.xz),0.).x+.012; if(np.y<g2){ if(kind>1.5){ np.y=g2; s.w=1.; } else { np=p+v*h*vec3(.45,0.,.45); np.y=textureLod(uMacro,mapUv(np.xz),0.).x+.012+.02*r8; } } p=np; if(s.w>.5) break; }
        o=vec4(p,s.w); }`, { ...u, uA0: V(null), uA1: V(null), uAf: V(0), uT1: V(0), uOn: V(wind ? 1 : 0), uT: V(0), uPos: V(null) });
    this.copy = fsMaterial(`uniform sampler2D uP; uniform vec2 uQo; layout(location=0) out highp uvec4 o; void main(){ vec4 p=texelFetch(uP,ivec2(gl_FragCoord.xy),0); o=uvec4(clamp(vec3((p.xz+uQo)/400.,(p.y+8.)/40.)*65535.+.5,0.,65535.),uint(p.w)); }`, { uP: V(null), uQo: u.uQo });
    this.back = fsMaterial(`uniform highp usampler2D uP; uniform vec2 uQo; layout(location=0) out vec4 o; void main(){ uvec4 q=texelFetch(uP,ivec2(gl_FragCoord.xy),0); vec3 p=vec3(q.xyz)/65535.; o=vec4(p.x*400.-uQo.x,p.z*40.-8.,p.y*400.-uQo.y,float(q.w)); }`, { uP: V(null), uQo: u.uQo });

    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Uint8Array(N), 1)); geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4); this.geo = geo; this.cam = new THREE.Camera();
    const add = { depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor };
    const points = m => { const p = new THREE.Points(geo, m); p.frustumCulled = false; const s = new THREE.Scene(); s.add(p); return s; };
    const shared = MAP + LAMPS + `uniform float uS,uDust; uniform sampler2D uPm;` + VOL + PART + EXTINCT;

    // ---------- 2. карты теней ----------
    this.vol = Object.entries(VOLS).map(([k, v]) => {
      const [w, h] = at(v), rt = () => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RedFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false }), raw = rt(), sum = rt(); u['uV' + k] = V(sum.texture);
      const splat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: u, ...add, defines: { SUB }, vertexShader: HEAD + shared + `in float position; flat out float vM; flat out vec2 vP; flat out vec4 vB;
          void main(){ gl_Position=vec4(2,2,2,1); gl_PointSize=3.; vM=0.; vP=vec2(0); vB=vec4(0); int id=gl_VertexID*uStride*SUB+int(hh(uint(gl_VertexID))%uint(SUB))*uStride; if(id>=${N}) return; loadEv(id); float a=uT-birthP(); if(a<0.||a>7.2) return; vec4 s=texelFetch(uPos,ivec2(id%${PW},id/${PW}),0); if(s.w>.5) return; vec3 p=s.xyz; float area;
            ${k === 'C' ? 'vec3 c=volC(p,area); if((uVP*vec4(p,1.)).w<.3) return;' : k === 'H' ? 'vec3 c=volH(p,area);' : `vec4 m=textureLod(uPm,mapUv(p.xz),0.); if(m.x>uS+.5) return; vec3 c=vol${k}(p,m,area);`}
            if(any(lessThan(c.xy,vec2(0)))||any(greaterThan(c.xy,vec2(1)))||c.z>=N${k}.z) return; float z=clamp(floor(c.z+rnd(ID,9u)-.5),0.,N${k}.z-1.); vec2 g=vec2(mod(z,K${k}),floor(z/K${k}))*N${k}.xy; vB=vec4(g,g+N${k}.xy); vP=g+clamp(c.xy*N${k}.xy,vec2(1),N${k}.xy-1.); vM=min(massP(a,p)*float(uStride*SUB)*uDust/area,50.); gl_Position=vec4(vP/A${k}*2.-1.,0.,1.); }`,
        fragmentShader: HEAD + `flat in float vM; flat in vec2 vP; flat in vec4 vB; out vec4 o; void main(){ vec2 f=gl_FragCoord.xy; if(f.x<vB.x||f.y<vB.y||f.x>vB.z||f.y>vB.w) discard; vec2 q=abs(f-vP), w=mix(.75-q*q,.5*(1.5-q)*(1.5-q),step(.5,q))*step(q,vec2(1.5)); o=vec4(vM*w.x*w.y); }` });
      const acc = fsMaterial(`uniform sampler2D uR; out vec4 o; const vec3 n=vec3(${v.n.join('.,')}.); const vec2 A=vec2(${at(v).join('.,')}.); void main(){ vec2 f=gl_FragCoord.xy,t=floor(f/n.xy),c=f-t*n.xy; float k=t.y*${v.tc}.+t.x,s=0.; for(float i=0.;i<=k;i++){ float e=mod(i,2.)-.5; s+=textureLod(uR,(vec2(mod(i,${v.tc}.),floor(i/${v.tc}.))*n.xy+clamp(c+vec2(e,mod(i,4.)<2.?e:-e),vec2(.5),n.xy-.5))/A,0.).x; } o=vec4(s); }`, { uR: V(raw.texture) });
      return { raw, sum, scene: points(splat), acc };
    });

    // ---------- 3. сами песчинки ----------
    this.mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: u, ...add, depthTest: true, vertexShader: HEAD + IRR + shared + LIGHT + `in float position; flat out vec4 vS; flat out vec4 vK; flat out vec2 vC; uniform mat4 uPrevVP; uniform vec2 uRes,uCoc; uniform sampler2D uTrailDepth,uZ; uniform float uLayer;
      void main(){
        gl_Position=vec4(2,2,2,1); gl_PointSize=1.; vS=vec4(0); vK=vec4(0); vC=vec2(0); int id=gl_VertexID*uStride; if(id>=${N}) return; loadEv(id); float a=uT-birthP(); if(a<0.||a>4.7) return;   // старше — только в слое дымки
        vec4 st=texelFetch(uPos,ivec2(id%${PW},id/${PW}),0); vec3 p=st.xyz; float kind=E2.z;
        vec4 c=uVP*vec4(p,1.); float z=c.w; if(z<.35) return; if(step(uFoc*(2.0+.6*rnd(ID,18u)),z)!=uLayer) return;   // дальняя пыль рисуется до расфокуса сцены и размывается вместе с ней
        vec2 nd=c.xy/z; if(max(abs(nd.x),abs(nd.y))>1.12) return;
        float pm=uRes.y*.5/(uTanH*z);                                     // пикселей в метре
        float r5=rnd(ID,10u),r6=rnd(ID,11u),r7=rnd(ID,12u); // две фракции: пыль рисует завитки, зёрна дают резкость (дымка — отдельным слоем ниже)
        float cl=rnd(ID,14u), grit=kind>1.5?1.:step(.74,cl); float ms=grit>.5?(kind>1.5?.75:.075)*(1.-oldP(a)):1.10; float mk=massP(a,p)*ms*float(uStride)*uDust, rw=grit>.5?.0035+.006*r5*r5*r5:(.017+.034*sqrt(a))*(.55+.9*r5)+.105*pow(max(a-1.6,0.),1.25)*(.6+.8*r5); 
        // глубина резкости у каждой песчинки своя: в фокусе — точка, вне фокуса — мягкое пятно
        float coc=uLayer>.5?0.:clamp(abs(1./z-1./uFoc)*uCoc.x-.0006,0.,uCoc.y*1.6)*uRes.y; float ar; vec3 cc=volC(p,ar); float near=pre(uVC,cc+vec3(0,0,1.6),NC,KC,AC)-pre(uVC,cc-vec3(0,0,1.6),NC,KC,AC);   // сколько пыли рядом
        if(grit<.5) rw=max(rw,sqrt(mk*.955/min(.008+.09*near,uLayer>.5?.05:.085))*(.75+.5*r5)); float R=min(sqrt(pow(max(rw*pm,1.),2.)+coc*coc*.30),mix(19.,44.,oldP(a))*max(uRes.y/1080.,1.));
        float an=r6*6.2831853; vec2 off=vec2(cos(an),sin(an))*sqrt(r7)*coc*.85;
        // выдержка: песчинка попадает в случайный момент кадра — на проводке облако тянется, на паузе остаётся резким
        vec4 cp=uPrevVP*vec4(p,1.); vec2 mv=cp.w>.1&&uLayer<.5?nd-cp.xy/cp.w:vec2(0); mv*=min(1.,.11/max(length(mv),1e-5));
        // вдали, вне фокуса и на проводке видимость решает сама песчинка, со случайным сдвигом в пару пикселей: край гребня сглаживается сам,
        // а пыль у земли плавно сходит на нет, а не режется рельефом на ступеньки
        float zo=c.z/z, vis=1.; if(z>12.||coc+length(mv*uRes)*.25>1.){ float ja=rnd(ID,19u)*6.2831853; vec2 jp=(nd*.5+.5)*uRes+vec2(cos(ja),sin(ja))*sqrt(rnd(ID,20u))*1.7*max(uRes.y/1080.,1.);
          float zs=texelFetch(uZ,ivec2(clamp(jp,vec2(0),uRes-1.)),0).x; vis=smoothstep(0.,.03+z*.012+.0009*z*z,zs-z); if(vis<=.004) return; zo=-.999; }
        nd-=mv*(rnd(ID,13u)-.5); vC=(nd*.5+.5)*uRes+off; float zt=texelFetch(uTrailDepth,ivec2(clamp(vC,vec2(0),uRes-1.)),0).x; float behind=c.z/z*.5+.5>zt?1.:0.;
        float m=mk*vis*(kind>1.5?1.5:1.)*(1.-smoothstep(2.4,4.6,a)); float tau=m*pm*pm*.954930/(R*R); if(grit<.5) tau=min(tau,.16); if(st.w>.5) tau*=.6*exp(-a*.7);
        vec4 mp=textureLod(uPm,mapUv(p.xz),0.); float tc=tauC(p); vec3 S=lightP(p,mp,albP(a,kind,r6,r7,p),0.);
        vS=vec4(S,exp(-tc*1.15)); vK=vec4(tau,behind,R,0.); gl_PointSize=ceil(2.*R)+1.; gl_Position=vec4(vC/uRes*2.-1.,zo,1.); }`,
      fragmentShader: HEAD + `flat in vec4 vS; flat in vec4 vK; flat in vec2 vC; layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; void main(){ vec2 d=(gl_FragCoord.xy-vC)/vK.z; float k=1.-dot(d,d); if(k<=0.) discard; float t=vK.x*k*k, w=t*vS.w; o0=vec4(vS.rgb*w,w); o1=vec4(t*(1.-vK.y),t*vK.y,0.,0.); }` });
    this.scene = points(this.mat);

    // ---------- 4. остаточная дымка: мельчайшая взвесь, которая не оседает ----------
    // Мягкая по природе, поэтому считается в четверть разрешения; рваность даёт трёхмерный шум, плывущий с ветром
    this.fine = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: u, ...add, defines: { EACH: this.each = N < 1e6 ? 6 : 28 }, vertexShader: HEAD + IRR + shared + LIGHT + `in float position; flat out vec4 vS; flat out vec4 vK; flat out vec3 vP,vX,vY; flat out vec2 vC; flat out float vO; uniform mat4 uPrevVP; uniform vec2 uMRes,uCoc; uniform float uMist,uLayer;
      void main(){
        gl_Position=vec4(2,2,2,1); gl_PointSize=1.; vS=vec4(0); vK=vec4(0); vC=vec2(0); vP=vX=vY=vec3(0); vO=0.; int id=gl_VertexID*uStride*EACH+int(hh(uint(gl_VertexID)+77u)%uint(EACH))*uStride; if(id>=${N}) return; loadEv(id); float a=uT-birthP(); if(a<0.||a>7.5||E2.z>1.5) return;
        vec3 p=texelFetch(uPos,ivec2(id%${PW},id/${PW}),0).xyz; float r5=rnd(ID,10u),r6=rnd(ID,11u),r7=rnd(ID,12u),r8=rnd(ID,17u); float an=r6*6.2831853,cz=r7*2.-1.; vec3 ball=vec3(cos(an)*sqrt(1.-cz*cz),cz,sin(an)*sqrt(1.-cz*cz))*pow(r8,.5);
        p+=ball*(.08+1.15*(1.-exp(-a*.55))+.34*max(a-1.8,0.))*vec3(1.,.62,1.)+vec3(0,.12*a,0); vec4 c=uVP*vec4(p,1.); float z=c.w; if(z<.6||step(14.+7.*rnd(ID,18u),z)!=uLayer) return; vec2 nd=c.xy/z; if(max(abs(nd.x),abs(nd.y))>1.25) return;
        float pm=uMRes.y*.5/(uTanH*z), rw=(.12+.29*sqrt(a)+.26*max(a-1.6,0.))*(.45+.95*r5), coc=uLayer>.5?0.:clamp(abs(1./z-1./uFoc)*uCoc.x-.0006,0.,uCoc.y*1.6)*uMRes.y, R=clamp(sqrt(pow(rw*pm,2.)+coc*coc),1.4,mix(24.,38.,oldP(a))*max(uMRes.y/270.,1.));  { float mm=E2.y*float(EACH*uStride)*uMist*uDust; R=max(R,min(sqrt(mm*.955/.09)*pm,34.*max(uMRes.y/270.,1.))); };
        vec4 cp=uPrevVP*vec4(p,1.); vec2 mv=cp.w>.1&&uLayer<.5?nd-cp.xy/cp.w:vec2(0); mv*=min(1.,.11/max(length(mv),1e-5)); coc+=min(length(mv*uMRes)*.25,5.); nd-=mv*(rnd(ID,13u)-.5);
        vO=oldP(a); vec4 mp=textureLod(uPm,mapUv(p.xz),0.); float m=E2.y*float(EACH*uStride)*uMist*uDust*smoothstep(.05,.55,a)*(1.-smoothstep(3.2,7.4,a))*smoothstep(.2,1.4,uS-mp.x)*smoothstep(.6,2.5,z); { float ar; vec3 cc=volC(p,ar); float near=pre(uVC,cc+vec3(0,0,2.),NC,KC,AC)-pre(uVC,cc-vec3(0,0,2.),NC,KC,AC); m*=.10+.90*exp(-near*2.6); }   // в гуще дымки не видно, она живёт на краях
        vC=(nd*.5+.5)*uMRes; vec3 S=lightP(p,mp,vec3(.1070,.1055,.1130),1.); vS=vec4(S,exp(-tauC(p)*.9)); vK=vec4(min(m*pm*pm*.954930/(R*R),.5),z,R,coc);
        vec3 f=normalize(p-uCam), x=normalize(cross(f,vec3(0,1,0))); vP=p-vec3(${B.wind[0].toFixed(2)},.1,${B.wind[1].toFixed(2)})*uT*.55; vX=x*R/pm; vY=cross(x,f)*R/pm; gl_PointSize=ceil(2.*R)+1.; gl_Position=vec4(nd,0.,1.); }`,
      fragmentShader: HEAD + `flat in vec4 vS; flat in vec4 vK; flat in vec3 vP,vX,vY; flat in vec2 vC; flat in float vO; uniform sampler2D uZ,uTrailDepth; uniform highp sampler3D uN3; uniform vec2 uMRes; layout(location=0) out vec4 o0; layout(location=1) out vec4 o1;
      float lin(float z){ return .1*900./(900.-z*(900.-.1)); }
      void main(){ vec2 d=(gl_FragCoord.xy-vC)/vK.z; float k=1.-dot(d,d); if(k<=0.) discard; vec2 uv=gl_FragCoord.xy/uMRes; float zt=textureLod(uTrailDepth,uv,0.).x, rg=.45+vK.y*.10; 
        #define FADE(e_) smoothstep(-.35*rg,rg,textureLod(uZ,uv+(e_)/uMRes,0.).x-vK.y)
        float s=FADE(vec2(0)); if(vK.w>.35){ float e=vK.w*.9+.4; s=(s+FADE(vec2(e,e*.4))+FADE(vec2(-e*.4,e))+FADE(vec2(-e,-e*.4))+FADE(vec2(e*.4,-e)))*.2; } if(s<=0.) discard;
        vec3 q=vP+vX*d.x+vY*d.y; vec2 nn=textureLod(uN3,q*vec3(.42,.62,.42),0.).gb; float n=nn.x*.5+nn.y*.5; float t=vK.x*k*k*s*mix(clamp((n-.38)*4.4,0.,2.4),.72+.36*n,vO*.94); float b=zt<1.&&vK.y>lin(zt)?1.:0.; float w=t*vS.w; o0=vec4(vS.rgb*w,w); o1=vec4(t*(1.-b),t*b,0.,0.); }` });
    this.fscene = points(this.fine);
  }
  // таблица порывов для проезда: какие песчинки какому порыву принадлежат
  table(shot) {
    this.shot = shot;
    const N = this.n, seed = this.seed, hero = new THREE.Vector2(...shot.hero), path = shot.path, end = shot.wd(shot.dur), bs = s => { const f = Math.min(Math.max((s + EMIT) / path.step, 0), 1022.99), i = Math.floor(f); return shot.birthD[i] + (shot.birthD[i + 1] - shot.birthD[i]) * (f - i); };
    const ev = makeEvents(path, seed, shot.launchS).map(e => ({ ...e, f: frameAt(path, e.s), b: bs(e.s) })).filter(e => e.b < end && e.b > T0 - 4 && e.mass > .004);
    if (shot.dry) for (const e of ev) e.mass *= shot.dry(e.s);
    for (const e of ev) { const d = Math.hypot(e.f.P.x - hero.x, e.f.P.z - hero.y) / 17; e.w = Math.pow(e.mass, .95) * (1 / (1 + d * d * 2.2) + .035); }
    const W = ev.reduce((a, e) => a + e.w, 0), ids = new Float32Array(N), tab = new Float32Array(ev.length * 16), M = ev.length; let k = 0;
    ev.forEach((e, i) => {
      const n = i === M - 1 ? N - k : Math.min(N - k, Math.max(24, Math.round(e.w / W * (N - 24 * M)) + 12)); ids.fill(i, k, k + n); k += n;
      const o = e.f.P, S = e.f.S; tab.set([e.b, o.x + S.x * e.side * 1.2, e.f.ground + .05, o.z + S.z * e.side * 1.2], i * 4); tab.set([...e.n, e.V0], (M + i) * 4); tab.set([e.R0, n ? e.mass / n : 0, e.kind, e.tint], (2 * M + i) * 4);
      const D = KINDS[e.kind].D; tab.set([e.f.T.x, e.f.T.z, D, (bs(e.s + .2) - bs(e.s - .2)) / .4], (3 * M + i) * 4);
    });
    return { ids, tab, M };
  }
  // проезд, под который летят песчинки: порывы и история полёта
  load(shot) {
    const { ids, tab, M } = this.table(shot), u = this.u; u.uEvId.value?.dispose(); u.uEv.value?.dispose(); u.uEvId.value = this.tex(ids, PW, this.h, THREE.RedFormat); u.uEv.value = this.tex(tab, M, 4, THREE.RGBAFormat); u.uQo.value.set(...shot.org);
    for (const s of this.snaps.values()) s.dispose(); this.snaps.clear(); this.t = null; this.lit = undefined;
  }
  resize(w, h, depth) { this.zrt?.dispose(); this.zrt = new THREE.WebGLRenderTarget(w, h, { type: THREE.FloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false }); this.u.uZ.value = this.zrt.texture; this.zcopy ||= fsMaterial(`uniform sampler2D uD; out vec4 o; void main(){ float z=texelFetch(uD,ivec2(gl_FragCoord.xy),0).x; o=vec4(.1*900./(900.-z*(900.-.1))); }`, { uD: V(null) }); this.zcopy.uniforms.uD.value = depth; const full = () => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, count: 2, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthTexture: depth }), part = k => new THREE.WebGLRenderTarget(Math.round(w / k), Math.round(h / k), { type: THREE.HalfFloatType, count: 2, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
    for (const t of ['out', 'outF', 'mist', 'mistF']) this[t]?.dispose(); this.out = full(); this.outF = full(); this.mist = part(this.fineMist ? 2 : 4); this.mistF = part(this.fineMist ? 1.5 : 2); return [[...this.out.textures, ...this.mist.textures], [...this.outF.textures, ...this.mistF.textures]]; }
  step(r, t1) { const m = this.move.uniforms, w = this.wind; m.uPos.value = this.a.texture; m.uT.value = this.t; m.uT1.value = t1; if (w) { const [a, b, f] = w.at((this.t + t1) / 2); m.uA0.value = a; m.uA1.value = b; m.uAf.value = f; } pass(r, this.move, this.b); [this.a, this.b] = [this.b, this.a]; this.t = t1; }
  keep(r, k) { if (this.snaps.has(k)) return; const s = new THREE.WebGLRenderTarget(PW, this.h, { type: THREE.UnsignedShortType, format: THREE.RGBAIntegerFormat, internalFormat: 'RGBA16UI', minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false }); this.copy.uniforms.uP.value = this.a.texture; pass(r, this.copy, s); s.t = this.t; this.snaps.set(k, s); }
  // Доводит песок до момента t. Назад — от ближайшего сохранённого состояния.
  goto(r, t) {
    if (this.t === null) { r.setClearColor(0, 0); for (const q of [this.a, this.b]) { r.setRenderTarget(q); r.clear(); } this.t = T0; this.keep(r, 0); }
    let best = null; if (t < this.t - 1e-6 || t > this.t + SNAP) for (const s of this.snaps.values()) if (s.t <= t + 1e-6 && (!best || s.t > best.t)) best = s;
    if (best && (t < this.t || best.t > this.t)) { this.back.uniforms.uP.value = best.texture; pass(r, this.back, this.a); this.t = best.t; }
    while (this.t < t - 1e-6) { const k = Math.floor((this.t - T0) / SNAP + 1e-4) + 1, edge = T0 + k * SNAP, h = this.t < -.5 ? .06 : STEP, n = Math.max(1, Math.ceil((Math.min(t, edge) - this.t) / h)), nt = this.t + (Math.min(t, edge) - this.t) / n; this.step(r, nt); if (nt >= edge - 1e-6) { this.t = edge; this.keep(r, k); } }
    this.u.uPos.value = this.a.texture; this.u.uT.value = t;
  }
  // Один проход по всему дублю при загрузке: дальше перемотка мгновенная и без рывков
  async warm(r, onProgress) { const end = this.shot.wd(this.shot.dur); for (let t = 0; t < end; t += .5) { this.goto(r, t); onProgress?.(t / end); await new Promise(q => setTimeout(q)); } this.goto(r, 0); }
  shade(r, stride) { this.u.uStride.value = stride; r.setClearColor(0, 0); this.geo.setDrawRange(0, Math.floor(this.n / stride / SUB)); const calm = this.lit !== undefined && Math.abs(this.t - this.lit) < .012; this.lit = this.t; this.odd = !this.odd;   // в замедлении свет почти стоит: карты стрелки и неба обновляются через кадр
    for (const [i, v] of this.vol.entries()) { if (calm && i && (i === 3) === this.odd) continue; r.setRenderTarget(v.raw); r.clear(); r.render(v.scene, this.cam); pass(r, v.acc, v.sum); } }
  draw(r, stride) {
    pass(r, this.zcopy, this.zrt); r.setClearColor(0, 0); const u = this.u;
    for (const [layer, dust, mist] of [[1, this.outF, this.mistF], [0, this.out, this.mist]]) {
      u.uLayer.value = layer; u.uMRes.value.set(mist.width, mist.height);
      this.geo.setDrawRange(0, Math.floor(this.n / stride)); r.setRenderTarget(dust); r.clear(true, false, false); r.render(this.scene, this.cam);
      this.geo.setDrawRange(0, Math.floor(this.n / stride / this.each)); r.setRenderTarget(mist); r.clear(); r.render(this.fscene, this.cam);
    }
  }
}
