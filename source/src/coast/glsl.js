import { MAP, SEAY, FAR, PAN, CONST, ENV } from '../glsl.js';
export { SEAY, FAR, PAN, CONST, ENV };
// ПОБЕРЕЖЬЕ: куски шейдеров, общие для песка, воды и холмов
const f = v => { const s = String(v); return /[.e]/.test(s) ? s : s + '.'; }, v2 = a => `vec2(${a.map(f)})`;
// Расстояние до берега (x: + в море) и до подножия утёсов (y: + вглубь суши)
export const LINES = MAP + `
uniform sampler2D uLineN,uLineF;
vec2 lineAt(vec2 p){ vec2 u=mapUv(p),e=abs(u-.5); return max(e.x,e.y)<.497?textureLod(uLineN,u,0.).xy:textureLod(uLineF,(p-${v2(FAR.c)})/${f(FAR.s)}+.5,0.).xy; }
`;
// НАМЫВ. Вода взбегает на песок языками-дугами: быстро вверх, медленно назад. Три наката идут внахлёст.
// a — метры вдоль берега. x — докуда сейчас добежала вода, y — докуда песок ещё мокрый, z — насколько свежая кромка
// Возвращает функцию: таблица наката на момент t
const SW = { n: 512, z: -1010, step: 2.4 };
export function swashTable() {
  const out = new Float32Array(SW.n * 4), fr = v => v - Math.floor(v), lobe = (a, w, sd) => { const c = a / w, b = Math.floor(c); let m = 0; for (let i = -1; i <= 1; i++) { const k = b + i, r1 = fr(Math.sin((k + sd) * 127.1) * 43758.5453), r2 = fr(Math.sin((k + sd) * 311.7) * 24634.634), x = (c - (k + .5 + .45 * (r1 - .5))) / (.60 + .40 * r2); m = Math.max(m, (.42 + .58 * r2) * Math.sqrt(Math.max(0, 1 - x * x))); } return m; }, ss = (a, b, v) => { v = Math.min(Math.max((v - a) / (b - a), 0), 1); return v * v * (3 - 2 * v); };
  const still = Array.from({ length: SW.n }, (_, j) => { const a = SW.z + j * SW.step; return Math.max(5.5 + 12.5 * lobe(a + 11, 31, 91), 4.5 + 10 * lobe(a, 19, 53)); }); let was = null;
  return t => { if (t === was) return out; was = t; const q = [0, 1, 2].map(i => { const v = t / 8.6 + i * .36, id = Math.floor(v), f = v - id; return [id, f, f < .30 ? Math.sin(f / .30 * 1.5708) : Math.max(Math.cos((f - .30) / .70 * 1.5708), 0) ** 1.25]; });
    for (let j = 0; j < SW.n; j++) { const a = SW.z + j * SW.step; let e = 1.5, fresh = 0; for (let i = 0; i < 3; i++) { const [id, f, up] = q[i], r = 1.5 + (6 + 9 * lobe(a + i * 37, i === 1 ? 17 : 27, id * 7 + i * 13)) * up; if (r > e) { e = r; fresh = ss(.62, .22, f); } } out[j * 4] = e; out[j * 4 + 1] = Math.max(still[j], e + .3); out[j * 4 + 2] = fresh; } return out; };
}
export const SWASH = `
#define SWN ${SW.n}
#define SWZ (${SW.z}.)
#define SWS ${SW.step}
// Пена одна на песок и воду, поэтому стыка нет. c — доля под пеной, far — вдали кружево сливается в ровный тон; ковёр редеет от берега в обе стороны
float foamA(vec2 u,float c,float far){ float w=mix(.16,1.4,far),v=texture(uMistN,u).z; return clamp((v-(1.-c))/w+mix(.5,c,far),0.,1.)*smoothstep(0.,.12,c); }
// крупное кружево задаёт, где пены больше, мелкое (пузыри) прорезано по его плотности: густая пена сплошная, у краёв рвётся в кружево
float foamK(vec2 p,float t,float c,float far,float dist){ if(c<=.004) return 0.; float f=max(far,.26*smoothstep(60.,12.,dist)),C=foamA(p/21.+vec2(.18,.06)*t/21.,c,f)*.55+foamA(p.yx/7.7+vec2(-.1,.2)*t/7.7,c,f)*.45; if(dist>75.) return C;
  float b=foamA(p.yx/2.3+vec2(.05,-.03)*t,C*.96,.06+.8*smoothstep(8.,60.,dist))*.62+foamA(p/.83+.3,C*.96,.10+.9*smoothstep(3.,26.,dist))*.38; return mix(b,C,smoothstep(25.,75.,dist)); }
float foamPat(vec2 p,float t){ return clamp(.5+.62*(texture(uMistN,p/190.+vec2(0,t*.0006)).x-.5)*2.+.35*(texture(uMistN,p/61.).y-.5)*2.,0.,1.); }
float carpet(float pat){ return .10+.70*smoothstep(.20,.82,pat); }
// Сколько пены в намыве: свежая кромка, полоса за ней и ковёр. Одна формула и на песке, и на воде
float shoreCov(vec2 p,float inl,vec3 sw,float pat,float px){ float q=sw.x-inl; float cov=carpet(pat)*.56*exp(-pow(max(inl,0.)/5.5,1.5))*smoothstep(-.3,.8,q)+.50*sw.z*exp(-max(q,0.)/1.7)*step(-.3,q); return min(max(cov,exp(-max(q,0.)/mix(.34,.75,px))*step(-.35,q)*mix(.45,1.,sw.z)*(.72+.5*(texture(uMistN,p/9.).y-.5)*2.)),.95); }
// накат посчитан заранее вдоль всего берега, раз за кадр (swashTable), здесь только чтение
uniform vec4 uSw[SWN];
vec3 swash3(float a,float t){ float f=clamp((a-SWZ)/SWS,0.,float(SWN)-1.01); int i=int(f); return mix(uSw[i].xyz,uSw[i+1].xyz,f-float(i)); }
`;
// Утёсы: угол от точки съёмки -> запечённая картинка. xyz — свет, w — покрытие; расстояние отдельно
export const PANO = `
uniform sampler2D uPnA,uPnD; uniform float uPnL;
vec2 panUv(vec3 d){ float a=atan(d.x,-d.z); if(a>PAZ.y) a-=6.2831853; return vec2((a-PAZ.x)/(PAZ.y-PAZ.x),panV(asin(clamp(d.y,-1.,1.)))); }
bool panIn(vec2 u){ return u.x>.001&&u.x<.999&&u.y>.002&&u.y<.998; }
`;
// Стрелка в зеркале воды: отражённый луч сравнивается со светящимися отрезками (усы, древко, след). rough — насколько рябь размазывает отражение
export const REFL = `
uniform float uSplash;
vec3 arrowRefl(vec3 P,vec3 R,float rough){ if(uGlow<=0.) return vec3(0); float s=0.; for(int i=0;i<6;i++){ vec3 a=uLA[i].xyz-P,d=uLB[i].xyz-uLA[i].xyz; float dd=dot(d,d),b=dot(R,d),c=dot(R,a),e=dot(d,a),u=clamp((b*c-e)/max(dd-b*b,1e-3),0.,1.); vec3 q=a+d*u; float t=dot(q,R); if(t<=0.) continue;
    vec3 off=q-R*t; float g=length(off),r=i<2?.24:.31,w=rough*t+.015,k=1.; if(i>=2){ float D=length(uLA[i].xyz+d*u-uTip); k=mix(1.,(.10+.90*exp(-D/17.))*(.86+.14*sin(off.y*26.+1.)),smoothstep(2.,5.,D)); } s=max(s,k*smoothstep(r+w,max(r-w,0.),g)*r/(r+w*.75)); if(i>0){ float m=1.05+.02*t; s=max(s,s+.014*exp(-g*g/(m*m))*(i<3?.6:1.)*uSplash); } } return uLamp*uGlow*s*5.2; }
// СЛЕД НА ВОДЕ. Нижний ус режет воду: за ним ложбина, по бокам валики, внутри взбитая рябь, а дальше круги от упавших капель.
// pm — карта траектории. x — доля пены, y и z — уклон вдоль и поперёк хода, w — насколько вода взболтана
vec4 wakeS(vec4 pm,float S){ float fw=fwidth(pm.y),x=S-pm.x-1.22,y=abs(pm.y),sg=pm.y<0.?-1.:1.; float X=max(x,0.),q=pm.x; if(x<-.35||x>70.||y>1.5+.30*min(X,18.)) return vec4(0);
  float yy=y+(.03+.030*min(X,12.))*gn(vec2(q*1.6,sg*3.),0,911)+(.015+.010*min(X,10.))*gn(vec2(q*6.3,sg*5.),0,912), c=.15+.055*min(X,8.),arm=.26+.17*X,wd=.075+.040*X, on=smoothstep(-.30,.05,x);
  float d=.060*exp(-X/2.6),r=.050*exp(-X/7.)*(.7+.6*gn(vec2(q*2.7,sg),0,913)), e1=exp(-yy*yy/(c*c)),z=(yy-arm)/wd,e2=exp(-z*z); float across=(d*2.*yy/(c*c)*e1-r*2.*z/wd*e2)*on, along=0.;
  float tb=exp(-X/11.)*smoothstep(arm+.75+.05*X,arm*.55,y)*smoothstep(-.05,.35,x); vec2 w=vec2(q,pm.y); if(tb>.01){ float t=X*.035; vec2 n1=vec2(gn(w*vec2(7.,8.5)+t*3.,0,914),gn(w*vec2(7.6,8.)-t*3.,0,915)),n2=vec2(gn(w*vec2(19.,23.)+t*9.,0,916),gn(w*vec2(21.,20.)-t*9.,0,917))*smoothstep(.040,.010,fw); along+=tb*(n1.x*.42+n2.x*.34); across+=tb*sg*(n1.y*.42+n2.y*.34); }
  // круги от капель
  if(x>1.2&&y<2.6+.1*X&&x<26.&&fw<.014){ vec2 cl=w/.21; ivec2 b=ivec2(floor(cl)); for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ ivec2 k=b+ivec2(i,j); vec2 r2=h2(ivec3(k,921)); float xl=1.4+9.*h1(ivec3(k,923)),ta=(x-xl)/26.; if(ta<=0.||ta>.42) continue; vec2 o=w-(vec2(k)+.5+(r2-.5)*.8)*.21; float l=length(o),g=l-.012-.36*ta,a=cos(g*230.)*exp(-g*g*2600.)*exp(-ta*7.)*.34*smoothstep(.014,.004,fw); along+=a*o.x/max(l,1e-3); across+=sg*a*o.y/max(l,1e-3); } }
  float n=.55+.9*gn(vec2(q*2.3,pm.y*3.1),0,918)+.5*gn(vec2(q*7.,pm.y*8.),0,919), core=exp(-pow(yy/(.20+.045*X),2.))*exp(-X/9.),old=.34*exp(-X/38.)*smoothstep(arm+.3,arm*.4,y); float fo=on*clamp(core*(.36+.62*n)+e2*exp(-X/10.)*(.20+.45*n)+old*(.35+n),0.,.86);
  return vec4(fo,along,across*sg,tb); }
vec3 wakeN(vec4 w,vec2 gy){ gy/=max(length(gy),.05); return vec3(-(gy.y*w.y+gy.x*w.z),0.,-(-gy.x*w.y+gy.y*w.z)); }
`;
// Луч из камеры в панораму: ищем, где он входит в склон, поэтому холмы честно сдвигаются и перекрывают друг друга, даже если камера ушла далеко
export const PANRAY = `
float panR(vec3 q,out float D,out vec2 u){ q-=PC; float R=length(q); u=panUv(q/R); D=panIn(u)?textureLod(uPnD,u,0.).x*1000.:0.; return D>0.&&R>=D?1.:0.; }
vec4 panRay(vec3 cam,vec3 d,float tmax,out float t){ t=0.; if(d.y>.42||d.y<-.12) return vec4(0); float D,a=560.,b=a; vec2 u; bool hit=panR(cam+d*a,D,u)>0.;
  // шаги равномерны по сдвигу картинки, а не по метрам: у далёких скал не теряются верхушки
  if(!hit){ for(int i=1;i<=40;i++){ b=1./mix(1./560.,1./9500.,float(i)/40.); if(a>tmax) return vec4(0); if(panR(cam+d*b,D,u)>0.){ hit=true; break; } a=b; } if(!hit) return vec4(0); for(int i=0;i<5;i++){ float m=2./(1./a+1./b); if(panR(cam+d*m,D,u)>0.) b=m; else a=m; } panR(cam+d*b,D,u); }
  // луч зашёл в «тень» за краем холма сбоку, а не через его склон: это уже фон, иначе край распухает, пока камера едет
  float R=length(cam+d*b-PC); if(R-D>D*.05+20.){ vec2 u2; float D2; panR(cam+d*a,D2,u2); if(D2<=0.) return vec4(0); D=D2; u=u2; }
  t=max(D,150.); vec4 l=textureLod(uPnA,u,uPnL); return l.a>.02?vec4(l.rgb/l.a,smoothstep(.02,.45,l.a)):vec4(0); }
`;
// Копия материала с правками под побережье: extra меняет текст шейдера
export function variant(m, THREE, extra = s => s) {
  const n = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: m.uniforms, defines: { ...m.defines }, vertexShader: extra(m.vertexShader), fragmentShader: extra(m.fragmentShader) });
  for (const k of ['side', 'transparent', 'depthTest', 'depthWrite', 'depthFunc', 'blending', 'blendSrc', 'blendDst', 'blendSrcAlpha', 'blendDstAlpha', 'blendEquation']) n[k] = m[k]; return n;
}
