import * as THREE from 'three';
import { fsMaterial as bm, pass, rt } from '../bake.js';
import { NOISE } from '../glsl.js';
import { ENV } from './glsl.js';
// НЕБО ПОБЕРЕЖЬЯ. Атмосфера считается по физике (рассеяние на воздухе, дымке и озоне), в ней два слоя облаков.
// Всё запекается в купол: atm — чистая атмосфера, cloud — облака отдельно (чтобы плыли), env — вместе, для света, тумана и отражений.
const HF = THREE.HalfFloatType, wrap = { wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping };
const DOME = `in vec2 vUv; out vec4 o; vec3 dome(){ float a=(vUv.x-.5)*6.2831853,e=vUv.y*vUv.y*1.5707963; return vec3(sin(a)*cos(e),sin(e),-cos(a)*cos(e)); }`;
const ATM = `
const float RE=6360.,RA=6420.; const vec3 BR=vec3(5.802,13.558,33.1)*1e-3, BO=vec3(.650,1.881,.085)*1e-3; const float BM=3.996e-3;
uniform vec3 uSunD; uniform vec4 uAir;          // uAir: мутность, озон, теплота заката, яркость
vec3 dens(float h){ return vec3(exp(-h/8.),exp(-h/1.2)*uAir.x,max(0.,1.-abs(h-25.)/15.)*uAir.y); }
float edge(vec3 p,vec3 d,float R){ float b=dot(p,d),q=b*b-dot(p,p)+R*R; return q<0.?0.:-b+sqrt(q); }
vec3 sunT(vec3 p){ float L=edge(p,uSunD,RA); vec3 od=vec3(0); float a=0.; for(int i=1;i<=14;i++){ float b=float(i)/14.; b=b*b*L; float h=length(p+uSunD*(a+b)*.5)-RE; od+=dens(max(h,-.5))*(b-a); a=b; }
  float g=dot(normalize(p),uSunD), hz=-sqrt(max(1.-RE*RE/dot(p,p),0.)); return exp(-(BR*od.x+BM*1.11*od.y+BO*od.z))*smoothstep(hz-.006,hz+.006,g); }
float hgA(float m,float g){ float q=1.+g*g-2.*g*m; return .0795775*(1.-g*g)/(q*sqrt(q)); }
vec3 warm(vec3 c){ float l=dot(c,vec3(.2126,.7152,.0722)); return max(mix(vec3(l),c,uAir.z),0.); }`;
const FB = `float fbF(vec2 p,int oct,int seed,float foot){ float a=.5,s=0.; for(int i=0;i<oct;i++){ float k=clamp(2.-foot*2.5,0.,1.); if(k<=0.) break; s+=a*k*gn(p,0,seed+i); p=mat2(1.6,1.2,-1.2,1.6)*p; foot*=2.; a*=.5; } return s; }`;

// Чистое небо референса (кадр с берегом, без облаков): столбцы — градусы от солнца, строки — высота над горизонтом.
// Физика отвечает за то, как небо меняется с солнцем, а эта таблица — за то, чтобы сумерки были ровно те самые.
const REF = { el: [0, 1, 2.6, 5, 9, 13, 16.9, 20], az: [62, 48, 37, 25, 13, 1], c: `
62717a 727f87 828c91 8f9699 949a9b 8e9596
64747d 7a878f 909495 a39f9c b0a49b b0a298
677983 86919a a2a2a2 bdb0a8 cfbca9 d3bca5
6b7f89 90999e b1afad c9c1b8 d9ccbc dfcfb9
728891 96a5ab aeb8bb c0c7c7 cdcdc8 d0d0c8
6e8894 92a4af a6b4bd b4bfc5 bcc4c9 bfc4c6
668695 899fad 9aabb8 a5b3be a9b7c1 aab7bf
618392 819aa9 92a6b4 9bacb9 a0adb9 a5b0b8`, blue: `
3e4d5b 4a5866 566370 626a75 6d6d76 737076
404f5e 4d5c6b 5d6874 6f707b 807679 8a7977
435569 536375 676f7d 827d86 9d8b88 ab9187
465a70 586a7e 6e7a8a 8b8a93 a89b98 b59f94
44586f 566a80 6a7b8f 7d8a99 8f959d 979a9f
3f536a 4e6279 60738a 6f8096 7b899b 828d9d
3a4d64 485c73 586b83 66788e 727f94 778698
35485f 42566d 51647c 5f7188 6a7990 6f7f94`, day: `
b4bfc5 bbc4c9 c4cacc cdd0cf d7d6d1 ddd9d1
b2bec6 bac4ca c4cbce cfd3d3 dad9d5 e1ddd5
abbac5 b4c1ca c1cacf ced4d6 dbdcda e3e0d9
9fb2c1 abbac7 bac5ce cad2d7 d9dcde e2e2de
8ea6ba 9cb1c2 aebecb c0ccd4 d2d9de dee2e3
7e99b1 8ea6bb a0b4c5 b4c3cf c8d2da d8dee2
708da9 819bb3 94abbf a9bbca bfccd6 d1dae0
6583a1 7692ac 8aa3b9 a0b4c5 b6c6d2 cad5dd` };      // blue — синий час по тёмному кадру с дымным следом, day — ясный день при невысоком солнце
for (const k of ['c', 'blue', 'day']) REF[k] = REF[k].trim().split('\n').map(r => r.trim().split(' '));
const lin = h => [0, 2, 4].map(i => { const y = Math.min((parseInt(h.slice(i, i + 2), 16) / 255) ** 2.2, .96), a = 2.51 - 2.43 * y, b = .03 - .59 * y, c = -.14 * y; return (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a) / 1.1; });
const DUSK = .86;                                           // общая яркость сумерек
export const CUTS = 16;
export const SUN0 = { az: 33, el: 3.2 };

export class CoastSky {
  constructor(r, noise3, photo, small) {
    this.r = r; this.small = small; const mip = { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter };
    this.raw = rt(512, 256, HF, wrap); this.tiny = rt(48, 24, THREE.FloatType); const tab = () => { const t = new THREE.DataTexture(new Float32Array(8 * 8 * 4).fill(1), 8, 8, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; }; this.fix = tab(); this.fixB = tab(); this.fixD = tab(); this.atm = rt(512, 256, HF, wrap); this.env = rt(2048, 512, HF, { ...wrap, ...mip }); this.irr = rt(64, 32, HF, { wrapS: THREE.RepeatWrapping });
    this.hi = rt(small ? 4096 : 8192, small ? 512 : 1024, HF, wrap); this.lo = rt(1024, 160, HF, wrap);
    this.u = { uSunD: { value: new THREE.Vector3() }, uAir: { value: new THREE.Vector4(1, 1.2, 1, 1) }, uNorm: { value: 1 }, uRaw: { value: this.raw.texture }, uFix: { value: this.fix }, uFixB: { value: this.fixB }, uFixD: { value: this.fixD }, uPhoto: { value: photo }, uPh: { value: new THREE.Vector4(1, .25, 0, 0) }, uBlue: { value: new THREE.Vector2(0, 1) }, uDay: { value: 0 }, uCov: { value: new THREE.Vector4(.12, 0, 1, 5 * .37) }, uAtm: { value: this.atm.texture }, uCl: { value: null }, uN3: { value: noise3 }, uEnv: { value: this.env.texture }, uGr: { value: 1 } }; this.irrF = rt(64, 32, THREE.FloatType);
    this.m = {
      raw: bm(DOME + ATM + `
        void main(){ vec3 d=dome(),p=vec3(0,RE+.03,0); d.y=max(d.y,.0015); d=normalize(d); float L=edge(p,d,RA),mu=dot(d,uSunD),pr=.0596831*(1.+mu*mu),pm=hgA(mu,.80)*.62+hgA(mu,.35)*.38; vec3 T=vec3(0),S=vec3(0); float a=0.; const int N=40;
          for(int i=1;i<=N;i++){ float b=float(i)/float(N); b=b*b*L; float dt=b-a; vec3 q=p+d*(a+b)*.5; float h=length(q)-RE; vec3 dn=dens(max(h,0.)); vec3 st=sunT(q), e=BR*dn.x+BM*1.11*dn.y+BO*dn.z, od=T+e*dt*.5;
            // многократное рассеяние: рассеянный свет верхней атмосферы, без направления и холоднее
            vec3 ms=sunT(q+vec3(0,14.,0))*.030;
            S+=exp(-od)*(BR*dn.x*(st*pr+ms)+vec3(BM*dn.y)*(st*pm+ms))*dt; T+=e*dt; a=b; }
          o=vec4(S,1.); }`, this.u),
      tiny: bm(`in vec2 vUv; out vec4 o; uniform sampler2D uRaw; void main(){ o=textureLod(uRaw,vUv,0.); }`, this.u),
      atm: bm(DOME + ATM + ENV + `uniform sampler2D uRaw,uFix,uFixB,uFixD; uniform float uNorm; uniform vec2 uBlue; uniform float uDay; void main(){ vec3 d=dome(),r=textureLod(uRaw,vUv,0.).rgb; float el=vUv.y*vUv.y*90.,az=degrees(acos(clamp(dot(normalize(d.xz+1e-6),normalize(uSunD.xz)),-1.,1.)));
          vec2 u=vec2(clamp(az/80.,0.,1.),clamp(sqrt(el/24.),0.,1.)); vec3 k=textureLod(uFix,u*.875+.0625,0.).rgb; vec3 c=r*k*uNorm; u=u*.875+.0625; vec3 high=vec3(smoothstep(20.,80.,el));
          if(uDay>0.) c=mix(c,textureLod(uFixD,u,0.).rgb*mix(vec3(1),vec3(.46,.55,.68),high),uDay*.9);
          if(uBlue.x>0.) c=mix(c,textureLod(uFixB,u,0.).rgb*uBlue.y*mix(vec3(1),vec3(.50,.54,.62),high),uBlue.x); o=vec4(warm(c)*uAir.w,1.); }`, this.u),
      cloud: bm(NOISE + DOME + ATM + FB + ENV.replace('uniform sampler2D uEnv,uMistN;', 'uniform sampler2D uEnv,uMistN,uAtm,uPhoto; uniform highp sampler3D uN3; uniform vec4 uPh;') + `
        uniform vec4 uCov; uniform float uNorm,uDay; uniform vec2 uBlue;                       // высокие облака, низкие облака, плотность, зерно погоды
        vec3 atmA(vec3 d){ return textureLod(uAtm,envUv(d),0.).rgb; }
        vec2 turnW(vec2 p){ return mat2(.819,-.574,.574,.819)*p; }
        // низкий слой: вытянутые линзы, рваные снизу
        float low(vec3 p,float al,float foot){ float z=(al-1.75)/.62; if(z<=0.||z>=1.) return 0.; vec2 q=turnW(p.xz)+uCov.w*vec2(37.,91.); vec2 w=vec2(fbF(q/17.,3,811,foot/17.),fbF(q/17.+7.,3,815,foot/17.))*3.4; vec2 w2=vec2(fbF(q/3.1,3,851,foot/3.1),fbF(q/3.1+9.,3,855,foot/3.1))*1.15; q+=w+w2;
          float n=fbF(q/vec2(19.,4.1),7,821,foot/4.1)+.62*fbF(q/vec2(52.,17.),3,831,foot/17.); float th=mix(.58,-.46,uCov.y)+max(.5-foot*6.,0.)*mix(.55,0.,smoothstep(.55,.95,uCov.y)); float c=smoothstep(th,th+.55,n); if(c<=0.) return 0.;      // над головой низких облаков меньше, у горизонта они складываются в полосы
          float e=textureLod(uN3,vec3(p.x*.7,al*1.9,p.z)*.21,0.).w*.6+textureLod(uN3,vec3(p.x*.7,al*1.9,p.z)*.55,0.).x*.4, k=clamp(1.5-foot*3.,0.,1.); float fib=.62+.9*max(fbF(q/vec2(7.5,.9),4,871,foot/.9)+.28,0.);     // волокна вдоль ветра рвут край
          return clamp((c*1.25*smoothstep(0.,.30,z)*smoothstep(1.,.25,z)-(1.-c)*mix(.45,e,k)*.50)*fib,0.,1.); }
        // облака, снятые с генераций: карта плотности 360° × 20°. a — азимут в оборотах и высота в градусах
        float photo(vec2 a){ float v=a.y/20.; return v<=0.||v>=1.?0.:textureLod(uPhoto,vec2(a.x+uPh.z,v),0.).x; }
        void main(){ vec3 d=dome(); vec2 du=vec2(1)/vec2(textureSize(uAtm,0)); float el=max(d.y,.0012); vec3 dd=normalize(vec3(d.x,el,d.z)); vec3 p0=vec3(0,RE+.03,0); float mu=dot(dd,uSunD);
          vec3 amb=(atmA(normalize(vec3(.3,1.,.2)))+atmA(normalize(vec3(-uSunD.x,.7,-uSunD.z)))*1.3+atmA(normalize(vec3(uSunD.z,.35,-uSunD.x))))*.30, back=atmA(normalize(vec3(uSunD.x,.12,uSunD.z))); vec3 C=vec3(0); float A=0.;
          float an=6.2831853/8192.;
          // низкие облака, марш сквозь слой
          { float t0=edge(p0,dd,RE+1.75),t1=edge(p0,dd,RE+2.37); float foot=t0*an*2./max(el,.03), dt=(t1-t0)/18.; float T=1.; vec3 S=vec3(0); vec3 Ls=warm(sunT(vec3(0,RE+2.,0)))*uAir.w*uNorm*(1.-.88*uBlue.x);
            float jit=h1(ivec3(gl_FragCoord.xy,5)); if(t0<140.) for(int i=0;i<18;i++){ float t=t0+(float(i)+jit)*dt; vec3 p=p0+dd*t; float al=length(p)-RE; float n=low(p,al,foot); if(n<=.003) continue; float ts=0.; for(int k=0;k<4;k++){ float s=.18*pow(2.1,float(k)); vec3 q=p+uSunD*s; ts+=low(q,length(q)-RE,foot)*s*.8; }
              float sig=n*uCov.z*1.7, st=exp(-ts*uCov.z*1.5), st2=exp(-ts*uCov.z*.28), z=clamp((al-1.75)/.62,0.,1.); vec3 L=Ls*(st*(hgA(mu,.72)*.55+hgA(mu,.1)*.30)+st2*.030)+amb*(.34+.42*z)+back*.055*(1.-z); float tr=exp(-sig*dt*min(1.,2.2/dt)); S+=T*(1.-tr)*L; T*=tr; if(T<.01) break; }
            float k=exp(-t0/62.); C=S*k; A=(1.-T)*k; }
          // облака с генераций: собственный цвет — рассеянный свет верхнего неба, края со стороны солнца светятся
          if(uPh.x>0.&&d.y<.35){ vec2 a=vec2(atan(d.x,-d.z)/6.2831853+.5,degrees(asin(clamp(d.y,0.,1.)))); float fr=textureLod(uN3,vec3(a.x*90.,a.y*.9,.3),0.).w*.6+textureLod(uN3,vec3(a.x*210.,a.y*2.3,.7),0.).w*.4; float m=photo(a+vec2(fr-.5,(fr-.5)*.6)*vec2(.0011,.16)); m=clamp(m+(fr-.55)*.55*m*(1.-m),0.,1.);
            if(m>.004){ vec2 to=vec2(fract(atan(uSunD.x,-uSunD.z)/6.2831853+.5-a.x+.5)-.5,degrees(asin(uSunD.y))-a.y); to/=max(length(to*vec2(360.,1.)),.5); float oc=photo(a+to*.5)*.45+photo(a+to*1.3)*.35+photo(a+to*2.8)*.20;
              float tau=-log(1.-.93*m)*uPh.x*uCov.z, k=1.-exp(-tau); vec2 sd=normalize(uSunD.xz); vec3 sl=(atmA(normalize(vec3(sd.y,.17,-sd.x)))+atmA(normalize(vec3(-sd.y,.17,sd.x)))+atmA(normalize(vec3(-sd.x,.25,-sd.y))))*.36; vec3 Ls=warm(sunT(vec3(0,RE+3.,0)))*uAir.w*uNorm*(1.-.88*uBlue.x);
              sl=mix(sl*vec3(1.05,.965,1.02),vec3(dot(sl,vec3(.2126,.7152,.0722)))*1.10,uDay*.75); vec3 L=sl*mix(1.06,.80,m)+uDay*Ls*(.030+.075*exp(-oc*2.2))+atmA(dd)*.16*(1.-m)+Ls*uPh.y*(hgA(mu,.74)*.60+hgA(mu,.15)*.34+.020)*exp(-oc*3.2*uCov.z); C+=(1.-A)*L*k; A+=(1.-A)*k; } }
          // высокая пелена: тонкие волокна по ветру
          { float t=edge(p0,dd,RE+7.2); float foot=t*an*2./max(el,.03); vec2 q=turnW((p0+dd*t).xz)+uCov.w*vec2(113.,57.); vec2 w=vec2(fbF(q/62.,3,841,foot/62.),fbF(q/62.+5.,3,845,foot/62.))*34.; vec2 s=(q+w)/vec2(58.,15.);
            float n=fbF(s,7,851,foot/15.)*.95+.60*fbF(q/vec2(210.,120.),3,861,foot/120.)+.30*fbF(q/vec2(24.,3.4),5,881,foot/3.4); float th=mix(.42,-.62,uCov.x); float c=smoothstep(th,th+.78,n); float tau=c*c*2.3*uCov.z+.05*uCov.x; float a=(1.-exp(-tau*min(1./max(el,.16)*.45,2.2)))*exp(-t/260.);
            vec3 Lh=warm(sunT(vec3(0,RE+7.2,0)))*uAir.w*uNorm*(1.-.88*uBlue.x); vec3 L=Lh*(hgA(mu,.70)*.42*exp(-tau*.8)+hgA(mu,.15)*.26+.012)+amb*.80; C+=(1.-A)*L*a; A+=(1.-A)*a; }
          o=vec4(C,A); }`, this.u),
      env: bm(DOME + ENV.replace('uniform sampler2D uEnv,uMistN;', 'uniform sampler2D uEnv,uMistN,uAtm,uCl;') + `void main(){ vec3 d=dome(); vec2 u=envUv(d); vec4 c=vec4(0); for(int i=0;i<4;i++) c+=textureLod(uCl,u+vec2(i&1,i>>1)*vec2(1./4096.,1./1024.)-vec2(.5/4096.,.5/1024.),0.)*.25; o=vec4(textureLod(uAtm,u,0.).rgb*(1.-c.a)+c.rgb,1.); }`, this.u),
      irr: bm(ENV + `in vec2 vUv; out vec4 o; uniform float uGr,uDay; uniform vec2 uBlue; void main(){ float a=(vUv.x-.5)*6.2831853,e=(vUv.y-.5)*3.14159265; vec3 n=vec3(sin(a)*cos(e),sin(e),-cos(a)*cos(e)); vec3 t=normalize(abs(n.y)<.9?cross(n,vec3(0,1,0)):cross(n,vec3(1,0,0))),b=cross(n,t); vec3 s=vec3(0); const int N=320;
          for(int i=0;i<N;i++){ float u=(float(i)+.5)/float(N),f=float(i)*2.399963; float r=sqrt(u); vec3 d=t*cos(f)*r+b*sin(f)*r+n*sqrt(1.-u); s+=d.y>0.?envAt(d,3.5):vec3(.012,.013,.014)*uGr; } s/=float(N); s=mix(s,vec3(dot(s,vec3(.2126,.7152,.0722))),.52+.24*uBlue.x+.22*uDay)*mix(1.62,1.30,uBlue.x); o=vec4(s,1.); }      // сила и цвет рассеянного света на песке и пыли подобраны по утверждённым кадрам
      `, this.u),
      copy: bm(`uniform sampler2D uT; out vec4 o; void main(){ o=texelFetch(uT,ivec2(gl_FragCoord.xy),0); }`, { uT: { value: this.irr.texture } }),
    };
  }
  // физическое небо для текущего солнца и его общая яркость: днём светлее, в синий час темнее, но в пределах одной экспозиции
  phys() { const r = this.r, px = new Float32Array(48 * 24 * 4); pass(r, this.m.raw, this.raw); pass(r, this.m.tiny, this.tiny); r.readRenderTargetPixels(this.tiny, 0, 0, 48, 24, px); r.setRenderTarget(null); let s = 0, w = 0; for (let j = 0; j < 24; j++) { const v = (j + .5) / 24, k = v * Math.cos(v * v * Math.PI / 2); for (let i = 0; i < 48; i++) { const q = (j * 48 + i) * 4; s += k * (px[q] * .21 + px[q + 1] * .72 + px[q + 2] * .07); w += k; } } return s / w; }
  level() { const e = Math.asin(this.u.uSunD.value.y) * 180 / Math.PI, q = Math.min(Math.max((e + 10) / 5, 0), this.levels.length - 1.001), i = Math.floor(q), m = Math.exp(Math.log(this.levels[i]) * (1 - q + i) + Math.log(this.levels[i + 1]) * (q - i)), up = Math.min(Math.max((e - 3) / 30, 0), 1), dn = Math.min(Math.max((3 - e) / 9, 0), 1); return this.m0 / m * (1 + 1.1 * up) * (1 - .80 * dn); }
  calibrate() {
    const u = this.u, keep = u.uSunD.value.clone(), a = SUN0.az * Math.PI / 180, e = SUN0.el * Math.PI / 180; u.uSunD.value.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)); this.m0 = this.phys(); const px = new Float32Array(512 * 256 * 4), f = rt(512, 256, THREE.FloatType); this.m.copy.uniforms.uT.value = this.raw.texture; pass(this.r, this.m.copy, f); this.r.readRenderTargetPixels(f, 0, 0, 512, 256, px); this.m.copy.uniforms.uT.value = this.irr.texture; f.dispose();
    const at = (el, az) => { const i = Math.round(((SUN0.az - az) / 360 + .5) * 512 - .5), j = Math.round(Math.sqrt(el / 90) * 256 - .5); const q = (Math.max(j, 0) * 512 + i) * 4; return px.subarray(q, q + 3); }, put = (arr, x, dn) => { let i = 0; const n = arr.length; if (dn ? x >= arr[0] : x <= arr[0]) return [0, 0, 0]; if (dn ? x <= arr[n - 1] : x >= arr[n - 1]) return [n - 1, n - 1, 0]; while (dn ? arr[i + 1] > x : arr[i + 1] < x) i++; return [i, i + 1, (x - arr[i]) / (arr[i + 1] - arr[i])]; }, D = this.fix.image.data;
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { const el = (j / 7) ** 2 * 24, az = i / 7 * 80, [a0, a1, k] = put(REF.az, az, true), [e0, e1, m] = put(REF.el, el), mixT = T => [0, 1, 2].map(c => { const g = (e, a) => lin(T[e][a])[c]; return (g(e0, a0) * (1 - k) + g(e0, a1) * k) * (1 - m) + (g(e1, a0) * (1 - k) + g(e1, a1) * k) * m; }), w = mixT(REF.c).map(v => v * DUSK), p = at(Math.max(el, .05), az); D.set([w[0] / p[0], w[1] / p[1], w[2] / p[2], 1], (j * 8 + i) * 4); this.fixB.image.data.set([...mixT(REF.blue), 1], (j * 8 + i) * 4); this.fixD.image.data.set([...mixT(REF.day), 1], (j * 8 + i) * 4); }
    this.fixD.needsUpdate = this.fixB.needsUpdate = this.fix.needsUpdate = true; this.levels = []; for (let q = -10; q <= 50; q += 5) { const v = q * Math.PI / 180; u.uSunD.value.set(Math.sin(a) * Math.cos(v), Math.sin(v), -Math.cos(a) * Math.cos(v)); this.levels.push(Math.max(this.phys(), 1e-7)); }     // яркость физического неба при разном солнце — заранее, чтобы не ждать видеокарту на ходу
    u.uSunD.value.copy(keep); this.set = true;
  }
  // sun — направление на солнце; quick — черновик, пока тянут ручку
  bake(quick) {
    const r = this.r, u = this.u; if (!this.set) this.calibrate(); u.uNorm.value = this.level(); { const e = Math.asin(u.uSunD.value.y) * 180 / Math.PI, k = Math.min(Math.max((1.2 - e) / 4.2, 0), 1); { const q = Math.min(Math.max((e - 4) / 9, 0), 1); u.uDay.value = q * q * (3 - 2 * q); } u.uBlue.value.set(k * k * (3 - 2 * k), 1 - .55 * Math.min(Math.max((-3.5 - e) / 3, 0), 1)); } pass(r, this.m.raw, this.raw); pass(r, this.m.atm, this.atm); const c = quick ? this.lo : this.hi; if (!quick) for (let i = 0; i < CUTS; i++) this.strip(i); else pass(r, this.m.cloud, c); this.join(c);
  }
  // чистовые облака — полосами, по одной за кадр: картинка не замирает, пока отпущенная ручка дорисовывает небо
  strip(i) { const t = this.hi, w = t.width / CUTS; t.scissorTest = true; t.scissor.set(w * i, 0, w, t.height); pass(this.r, this.m.cloud, t); t.scissorTest = false; t.scissor.set(0, 0, t.width, t.height); this.r.setRenderTarget(null); }
  join(c) { const r = this.r, u = this.u; u.uCl.value = c.texture; pass(r, this.m.env, this.env); pass(r, this.m.irr, this.irr); r.setRenderTarget(null); }
  // свет неба со всех сторон — на процессор: из него берётся цвет ключевого света. Асинхронно, чтобы картинка не замирала
  read() { const px = new Float32Array(4 * 64 * 32), r = this.r; pass(r, this.m.copy, this.irrF); r.readRenderTargetPixels(this.irrF, 0, 0, 64, 32, px); r.setRenderTarget(null); return px; }
  readAsync() { const px = new Float32Array(4 * 64 * 32), r = this.r; pass(r, this.m.copy, this.irrF); r.setRenderTarget(null); return r.readRenderTargetPixelsAsync(this.irrF, 0, 0, 64, 32, px).then(() => px); }
}
