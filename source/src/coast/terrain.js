import * as THREE from 'three';
import { fsMaterial, pass, rt, OCC, bakeShot } from '../bake.js';
import { NOISE, MAP, IRR } from '../glsl.js';
import { CONST, LINES, PAN, SEAY, FAR } from './glsl.js';
// РЕЛЬЕФ ПОБЕРЕЖЬЯ. Две линии на плане: берег и подножие утёсов. Точки [x, z] в метрах, из-за спины камеры и вдаль; +x — море.
const SHORE = [[-500, 2800], [-260, 1700], [-60, 900], [30, 420], [64, 170], [72, 60], [74, 12], [88, -28], [105, -74], [114, -125], [117, -185], [112, -260], [92, -370], [46, -540], [-25, -780], [-95, -1060], [-110, -1300], [-20, -1480], [70, -1600], [90, -1720], [10, -1880], [-180, -2050], [-270, -2350], [-130, -2680], [110, -2930], [225, -3100], [190, -3290], [-60, -3520], [-260, -4150], [60, -4800], [360, -5200], [450, -5480], [330, -5800], [-400, -6500]];
const CLIFF = [[-1500, 2800], [-1050, 1500], [-800, 800], [-640, 300], [-560, -100], [-490, -500], [-410, -850], [-310, -1130], [-180, -1350], [-60, -1500], [20, -1610], [45, -1720], [-40, -1860], [-300, -1960], [-430, -2300], [-270, -2640], [10, -2900], [160, -3080], [130, -3260], [-150, -3450], [-420, -4100], [-100, -4750], [260, -5180], [370, -5460], [240, -5780], [-700, -6500]];
// Скалы в море: x, z, радиус у воды, высота
const STACKS = [[438, -612, 24, 43], [474, -632, 11, 23], [532, -622, 15, 57], [553, -640, 9, 30], [612, -704, 8, 14], [175, -1668, 34, 58], [232, -1712, 18, 44]];
const BOXES = [[404, -742, 240, 164], [116, -1770, 175, 160]];           // участки со скалами: угол x, z и размеры. Скалы стоят настоящей геометрией, в панораме их нет: тонкие пики в ней дрожат
const CUT = 40, LIT = 20;
const F = THREE.FloatType, HF = THREE.HalfFloatType, U8 = THREE.UnsignedByteType, V = v => ({ value: v }), g1 = v => { const s = String(v); return s.includes('.') ? s : s + '.'; };
// Промоины: вода режет склон вниз, каждая следующая октава ветвится от предыдущей. Полосы строятся вдоль стока по уклону
const GULLY = `vec3 gul(vec2 p,vec2 side,int seed){ ivec2 ip=ivec2(floor(p)); vec2 fp=fract(p); vec3 v=vec3(0); float wt=0.; for(int y=-1;y<=2;y++) for(int x=-1;x<=2;x++){ ivec2 o=ivec2(x,y); vec2 q=fp-vec2(o)-(h2(ivec3(ip+o,seed))-.5)*.7; float w=exp(-dot(q,q)*2.2),m=dot(q,side)*6.2831853; v+=vec3(cos(m),-sin(m)*side)*w; wt+=w; } return v/wt; }
  float carve(vec2 p,vec2 g){ float a=1.,lam=260.,h=0.; for(int i=0;i<4;i++){ float s=length(g); vec2 side=vec2(-g.y,g.x)/max(s,1e-3)*clamp(s*2.2,0.,1.); vec3 v=gul(p/lam,side,700+i); float on=smoothstep(.10,.50,s)*a; h+=(v.x-.35)*lam*.030*on; g+=v.yz*.19*on; lam*=.50; a*=.62; } return h; }`;

// мысы и скальные пояса: x, z, радиус
const CAPES = [[-30, -1640, 330], [140, -3090, 460], [340, -5430, 620], [-370, -1000, 210], [-545, -330, 190], [-470, -640, 110]];
const HEIGHT = `const vec3 CAPE[6]=vec3[6](${CAPES.map(c => `vec3(${c.map(g1)})`)});
float ridge(vec2 p,int oct,int seed){ float a=.5,s=0.,w=1.; for(int i=0;i<oct;i++){ float n=1.-abs(gn(p,0,seed+i))*1.55; n*=n; s+=a*n*w; w=clamp(n*1.5,0.,1.); p=mat2(1.6,1.2,-1.2,1.6)*p; a*=.5; } return s; }
// пляж: вал у воды, за ним ровная чёрная равнина, дальше пологий подъём к утёсам
float beachH(float s){ return s<0.?max(s*.050,-9.):.046*min(s,24.)+.85*smoothstep(15.,48.,s)+.50*(1.-exp(-max(s-20.,0.)/50.))+.0068*min(s,520.); }
float farH(vec2 p){
  vec2 L=lineAt(p); float s=-L.x, far=smoothstep(30.,240.,s);
  float plain=SEAY+beachH(s)+far*(3.6*fbm(p/230.,0,4,401)+1.0*fbm(p/64.,0,3,402));
  // Холмы округлые и травяные; отвесные стены — только на мысах, где их подмывает море, и пара скальных поясов поближе
  float big=gn(p/620.,0,410), mid=gn(p/260.,0,409); float c=L.y+100.*big+44.*mid+6.*gn(p/110.,0,408);
  float sheer=0.; for(int i=0;i<6;i++){ vec3 k=CAPE[i]; vec2 q=(p-k.xy)/k.z; sheer=max(sheer,exp(-dot(q,q)*1.6)); } float rag=gn(p/150.,0,407)+.24*gn(p/61.,0,405)+.05*gn(p/24.,0,404); sheer=smoothstep(.34,.60,sheer*(.92+.35*mid)+.34*rag);      // край скал рваный: трава затекает в расщелины
  float cut=30.*(1.-abs(gn(p/118.,0,411))*1.6)+15.*(1.-abs(gn(p/46.,0,412))*1.6)+7.*(1.-abs(gn(p/19.,0,413))*1.6)+3.*(1.-abs(gn(p/9.,0,406))*1.6);
  float H=(74.+62.*smoothstep(-300.,-1500.,p.y)+30.*smoothstep(-2300.,-3200.,p.y))*(1.02+.62*gn(p/520.+3.7,0,415)+.20*gn(p/190.,0,414)); H=max(H,34.);
  float cs=c-(cut-26.)*.95, cl=clamp(cs/26.,0.,1.); cl=mix(cl,cl*cl*(3.-2.*cl),.6);
  float ct=c-(cut-26.)*.16, hs=H*.34*pow(clamp((ct+165.)/167.,0.,1.),1.9)+H*.50*cl+H*.24*(1.-exp(-max(cs-20.,0.)/230.));                   // обрыв с осыпью
  float u=clamp((c+190.)/520.,0.,1.); float hg=H*1.10*mix(u*u*(3.-2.*u),pow(u,.85),.30);                                   // покатый склон
  float h=mix(hg,hs,sheer)+smoothstep(20.,460.,c)*13.*fbm(p/300.,0,3,416);
  float k=(h+5.*gn(p/140.,0,417))/12.5, f=fract(k); float st=(floor(k)+smoothstep(.12,.72,f))*12.5-5.*gn(p/140.,0,417); h=mix(h,st,.50*sheer*smoothstep(.02,.2,cl)*smoothstep(1.,.86,cl));   // слои лавы
  h+=smoothstep(380.,2100.,c)*(210.*ridge(p/2100.,3,420)-20.);                              // горы в глубине
  return plain+h; }`;
const STK = `float stacks(vec2 p,float h){ ${STACKS.map(([x, z, r, H], i) => `{ vec2 q=p-vec2(${g1(x)},${g1(z)}); float d=length(q*vec2(1.,1.35)); if(d<${g1(r * 1.9)}){ d+=${g1(r * .50)}*gn(q/${g1(r * .8)},0,${430 + i})+${g1(r * .30)}*gn(q/${g1(r * .3)},0,${440 + i})+${g1(r * .20)}*(abs(gn(q/${g1(r * .14)},0,${445 + i}))-.3)+${g1(r * .09)}*(abs(gn(q/${g1(r * .055)},0,${455 + i}))-.3); float t=clamp(1.-d/${g1(r)},0.,1.); float e=pow(t,.60)*(.86+.22*t)+(.16*gn(q/${g1(r * .42)},0,${460 + i})+.10*gn(q/${g1(r * .16)},0,${450 + i}))*sqrt(t);
  float kk=e*${g1(H * .13)}+.8*gn(q/${g1(r * .5)},0,${470 + i}), ff=fract(kk); e=mix(e,(floor(kk)+smoothstep(.0,.55,ff)-.8*gn(q/${g1(r * .5)},0,${470 + i}))/${g1(H * .13)},.45); h=max(h,SEAY-7.+${g1(H + 7)}*e); } }`).join('\n')} return h; }`;

export class CoastLand {
  constructor(r, U, shot, shared, irr, small) {
    this.r = r; this.U = U; const C = this.C = { uMapC: V(shot.mapC), uMapS: V(shot.mapS), uHeroC: V(shot.heroC) }, NL = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    // 1. линии -> карты расстояний
    const line = (P, k) => { const c = new THREE.CatmullRomCurve3(P.map(p => new THREE.Vector3(p[0], 0, p[1])), false, 'centripetal'), n = (P.length - 1) * 14, a = new Float32Array((n + 1) * 4); for (let i = 0; i <= n; i++) { const q = c.getPoint(i / n); a.set([q.x, q.z, 0, 0], i * 4); } const t = new THREE.DataTexture(a, n + 1, 1, THREE.RGBAFormat, F); t.needsUpdate = true; return [t, n, a]; };
    const [ts, ns, sa] = line(SHORE), [tc, nc] = line(CLIFF), sdf = (near, n) => { const t = rt(n, n, F, { format: THREE.RGFormat, ...NL }); pass(r, fsMaterial(MAP + CONST + `in vec2 vUv; out vec4 o; uniform sampler2D uA,uB; float sd(sampler2D t,int n,vec2 p){ float b=1e18,s=1.; vec2 a=texelFetch(t,ivec2(0),0).xy; for(int i=1;i<=n;i++){ vec2 c=texelFetch(t,ivec2(i,0),0).xy,ab=c-a,q=p-a; float k=clamp(dot(q,ab)/dot(ab,ab),0.,1.); vec2 e=q-ab*k; float d=dot(e,e); if(d<b){ b=d; s=ab.x*q.y-ab.y*q.x>0.?1.:-1.; } a=c; } return sqrt(b)*s; }
      void main(){ vec2 p=${near ? '(vUv-.5)*MAPS+MAPC' : '(vUv-.5)*FARS+FARC'}; o=vec4(sd(uA,${ns},p),-sd(uB,${nc},p),0.,1.); }`, { ...C, uA: V(ts), uB: V(tc) }), t); return t; };
    this.lineN = sdf(true, 1024); this.lineF = sdf(false, 1024); ts.dispose(); tc.dispose(); U.uLineN = V(this.lineN.texture); U.uLineF = V(this.lineF.texture); const Ln = { ...C, uLineN: U.uLineN, uLineF: U.uLineF };

    // сколько метров до воды — на процессоре: где стрелке пылить, а где брызгать
    this.inland = (x, z) => { let b = 1e18, g = 1; for (let i = 0; i < ns; i++) { const ax = sa[i * 4], az = sa[i * 4 + 1], bx = sa[i * 4 + 4] - ax, bz = sa[i * 4 + 5] - az, k = Math.min(Math.max(((x - ax) * bx + (z - az) * bz) / (bx * bx + bz * bz), 0), 1), ex = x - ax - bx * k, ez = z - az - bz * k, d = ex * ex + ez * ez; if (d < b) { b = d; g = bx * (z - az) - bz * (x - ax) > 0 ? 1 : -1; } } return -Math.sqrt(b) * g; };

    // 2. дальний рельеф
const FN = small ? 2048 : 4096, form = rt(FN, FN, F, { format: THREE.RedFormat }); this.far = rt(FN, FN, F, { format: THREE.RedFormat }); this.strips(form, 8, fsMaterial(NOISE + LINES + CONST + HEIGHT + `in vec2 vUv; out vec4 o; void main(){ vec2 p=(vUv-.5)*FARS+FARC; o=vec4(farH(p)); }`, Ln));
    this.strips(this.far, 16, fsMaterial(NOISE + LINES + CONST + GULLY + STK + `in vec2 vUv; out vec4 o; uniform sampler2D uF; float H(vec2 u){ return textureLod(uF,u,0.).x; } void main(){ vec2 p=(vUv-.5)*FARS+FARC,e=vec2(11./FARS,0.); float h=H(vUv); vec2 g=vec2(H(vUv+e.xy)-H(vUv-e.xy),H(vUv+e.yx)-H(vUv-e.yx))/22.; float s=-lineAt(p).x, m=smoothstep(170.,330.,s)*smoothstep(3.,14.,h-SEAY-3.5); if(m>0.) h+=m*carve(p,g); o=vec4(stacks(p,h)); }`, { ...Ln, uF: V(form.texture) })); form.dispose(); U.uFar = V(this.far.texture);

    // 3. ближний рельеф. Сначала карта травы и кочек, потом общий расчёт земли с двумя вмешательствами: берег до дороги стрелки, кочки после
    this.cov = rt(1024, 1024, HF, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    // x — густота травы, y — высота песчаного бугра, z — крупные пятна, w — метры от воды. Бугры стоят порознь у пляжа и срастаются в луг вглубь суши
    pass(r, fsMaterial(NOISE + LINES + `uniform vec2 uHeroC; in vec2 vUv; out vec4 o;
      void hump(vec2 p,vec2 cell,float dens,int sd,inout float H,inout float G){ vec2 u=p/cell; ivec2 b=ivec2(floor(u)); for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ ivec2 c=b+ivec2(x,y); vec2 r1=h2(ivec3(c,sd)),r2=h2(ivec3(c,sd+3)); if(h1(ivec3(c,sd+7))>dens) continue;
          vec2 q=p-(vec2(c)+.5+(r1-.5)*.8)*cell; float a=.35+(r2.x-.5)*1.3; q=mat2(cos(a),-sin(a),sin(a),cos(a))*q; vec2 R=cell*mix(vec2(.26,.24),vec2(.50,.46),r2.y); q+=vec2(fbm(p/5.3,0,3,sd+11),fbm(p/5.3+7.,0,3,sd+14))*R*.75; float d=length(q/R); if(d>=1.25) continue;
          float k=max(1.-d*d,0.); H=max(H,k*k*(.30+.85*r2.y)*(1.+.25*fbm(p/2.6,0,2,sd+17))); G=max(G,smoothstep(1.2,.30,d+.55*fbm(p/2.1,0,3,sd+19))*smoothstep(-.35,.30,q.x/R.x+.45+.5*fbm(p/4.,0,2,sd+23))); } }
      void main(){ vec2 p=(vUv-.5)*MAPS+MAPC; float s=-lineAt(p).x; float a=smoothstep(78.,205.,s); vec2 he=abs(p-uHeroC-vec2(5.,0.)); float k=smoothstep(21.,27.,max(he.x,he.y))*smoothstep(62.,84.,s); float H=0.,G=0.; hump(p,vec2(17.,11.),.40+.45*a,601,H,G); hump(p+31.,vec2(8.,5.5),.22+.40*a,641,H,G);
        float n=fbm(p/vec2(33.,17.),0,4,471), lawn=smoothstep(.30-.75*a,.62-.55*a,n+.20*fbm(p/3.1,0,3,474))*a; G=max(G,lawn*(.45+.55*smoothstep(-.3,.3,fbm(p/5.,0,3,476)))); o=vec4(clamp(G,0.,1.)*k,H*k,.5+.5*n,s); }`, { ...Ln, uHeroC: C.uHeroC }), this.cov); U.uCov2 = V(this.cov.texture);
    const relief = (raw, pm) => { const t = rt(raw.width, raw.width, raw.texture.type); pass(r, fsMaterial(NOISE + LINES + CONST + HEIGHT + `in vec2 vUv; out vec4 o; uniform vec2 uHeroC; uniform sampler2D uM,uPm;
      void main(){ vec2 p=(vUv-.5)*MAPS+MAPC; float h=textureLod(uM,vUv,0.).x; vec4 pm=textureLod(uPm,vUv,0.); vec2 L=lineAt(p); float s=-L.x; vec2 he=abs(p-uHeroC); float hk=1.-smoothstep(27.,40.,max(he.x,he.y)), keep=max(hk,exp(-pow(pm.y/9.,2.))*smoothstep(28.,56.,s));
        float shore=SEAY+beachH(s)+.30*gn(p/9.,0,461)*smoothstep(18.,34.,s)+.75*fbm(p/38.,0,3,462)*smoothstep(18.,52.,s);
        h=mix(h,mix(shore,h,.30),(1.-keep)*smoothstep(110.,45.,s)); h=mix(h,shore,smoothstep(30.,14.,s));
        vec2 e=abs(vUv-.5); h=mix(h,farH(p),smoothstep(.36,.475,max(e.x,e.y))); o=vec4(h,0,0,1); }`, { ...Ln, uHeroC: C.uHeroC, uM: V(raw.texture), uPm: V(pm.texture) }), t); return t; };
    const cover = (flat, raw) => { const t = rt(flat.width, flat.width, flat.texture.type); pass(r, fsMaterial(LINES + `in vec2 vUv; out vec4 o; uniform sampler2D uH,uR,uG; void main(){ vec4 g=textureLod(uG,vUv,0.); o=vec4(mix(textureLod(uH,vUv,0.).x,textureLod(uR,vUv,0.).x,smoothstep(36.,20.,g.w))+g.y,0.,0.,1.); }`, { ...Ln, uH: V(flat.texture), uR: V(raw.texture), uG: V(this.cov.texture) }), t); return t; };
    const b = shot.baked = bakeShot(r, shot.path, shot, small, { relief, cover }); this.macro = b.macro;
    this.floor(shot);
    this.macroL = rt(1024, 1024, U8); this.mL = fsMaterial(NOISE + MAP + IRR + `in vec2 vUv; out vec4 o; uniform sampler2D uH; uniform vec2 uTerO;\n#define SZ MAPS\nfloat HT(vec2 u){return texture(uH,u).x;}` + OCC(1024, .25, 9).replace('smoothstep(.02,.34,sl)', 'smoothstep(KEY.y/length(KEY.xz)-.173,KEY.y/length(KEY.xz)+.147,sl)') + `void main(){ vec2 p=(vUv-.5)*MAPS+MAPC+uTerO; o=vec4(occ(vUv),.5+.5*fbm(p*.17,0,4,95),.5+.5*fbm(p*.55+5.,0,2,96)); }`, { ...C, uTerO: V(new THREE.Vector2(shot.ter[0], shot.ter[1])), uH: V(this.macro.texture), uKey: U.uKey, uKeyC: U.uKeyC });
    // затенение мелких форм у стрелки: рельеф тот же, меняется только тень от солнца
    const HN = b.hero.width, tx = 56 / HN; this.hero = rt(HN, HN, HF, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 });
    this.mH = fsMaterial(IRR + `in vec2 vUv; out vec4 o; uniform sampler2D uH,uO; const float SZ=56.; float HT(vec2 u){return texture(uH,u).y;} void main(){ vec4 a=textureLod(uO,vUv,0.); float h=HT(vUv); vec2 kd=normalize(KEY.xz); float sl=-1e3,t=${(tx * 1.6).toFixed(5)}; for(int i=0;i<44;i++){ sl=max(sl,(HT(vUv+kd*t/SZ)-h)/t); t*=${Math.pow(16 / (tx * 1.6), 1 / 43).toFixed(4)}; } float el=KEY.y/length(KEY.xz); o=vec4(a.xyz,1.-smoothstep(el-.173,el+.147,sl)); }`, { uH: V(b.HH.texture), uO: V(b.hero.texture), uKey: U.uKey, uKeyC: U.uKeyC });

    // 4. панорама дальних утёсов: сначала форма и материал, потом свет
const W = this.pw = small ? 5120 : 10240, Hh = this.ph = small ? 416 : 832; this.g0 = rt(W, Hh, HF, { count: 2, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); this.at = V(new THREE.Vector3(...PAN.c)); U.uPC = V(new THREE.Vector3(...PAN.c));
    this.mG = fsMaterial(NOISE + LINES + CONST + `layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; in vec2 vUv; uniform sampler2D uFar; uniform highp sampler3D uN3;
      float HT(vec2 p){ ${BOXES.map(([x, z, w, h]) => `if(p.x>${g1(x)}&&p.x<${g1(x + w)}&&p.y>${g1(z)}&&p.y<${g1(z + h)}) return -12.;`).join(' ')} return textureLod(uFar,farUv(p),0.).x; }
      void main(){ float az=mix(PAZ.x,PAZ.y,vUv.x),el=panE(vUv.y); vec3 d=vec3(sin(az)*cos(el),sin(el),-cos(az)*cos(el)); float t=150.,pt=t; bool hit=false; const int N=860;
        for(int i=0;i<N;i++){ vec3 p=PC+d*t; if(t>8200.||(p.y>620.&&d.y>0.)) break; float h=HT(p.xz); if(p.y<h){ hit=true; break; } pt=t; t+=max(t*.0048,min((p.y-h)*.4,t*.03)); }      // высоко над землёй шаг длинный, у самой поверхности короткий
        o0=vec4(0); o1=vec4(0); if(!hit) return; for(int i=0;i<9;i++){ float m=.5*(pt+t); vec3 p=PC+d*m; if(p.y<HT(p.xz)) t=m; else pt=m; }
        vec3 p=PC+d*t; if(p.y<SEAY+.02) return; float e=max(2.4,t*.0011); vec2 g=vec2(HT(p.xz+vec2(e,0))-HT(p.xz-vec2(e,0)),HT(p.xz+vec2(0,e))-HT(p.xz-vec2(0,e)))/(2.*e); vec3 N0=normalize(vec3(-g.x,1.,-g.y)); float sl=1.-N0.y;
        // мелкие формы: столбы и трещины на стенах, промоины на осыпях
        float rock=smoothstep(.27,.44,sl+.06*(textureLod(uN3,p/29.,0.).g-.5)); vec3 q=p*vec3(1.,.16,1.); 
        #define NZ(v) (textureLod(uN3,(v)/61.,0.).w+.55*textureLod(uN3,(v)/23.,0.).w+.35*textureLod(uN3,(v)/9.,0.).x)
        vec3 q2=mix(p*.55,q,rock); float ee=1.1; vec3 gn3=vec3(NZ(q2+vec3(ee,0,0)),NZ(q2+vec3(0,ee,0)),NZ(q2+vec3(0,0,ee)))-NZ(q2); vec3 N1=normalize(N0-gn3*mix(.26,2.1,rock));
        float ao=0.; for(int a=0;a<10;a++){ float w=float(a)*.6283; vec2 dr=vec2(cos(w),sin(w)); float m=0.,r=5.; for(int i=0;i<7;i++){ m=max(m,(HT(p.xz+dr*r)-p.y)/r); r*=1.9; } ao+=1.-m/sqrt(1.+m*m); } ao/=10.; ao*=mix(1.,.55+.60*smoothstep(.55,1.25,NZ(q)),rock*.75);
        vec2 L=lineAt(p.xz); float s=-L.x, hs=p.y-SEAY; float n1=fbm(p.xz/85.,0,4,481),n2=fbm(p.xz/17.,0,3,482),n3=textureLod(uN3,p/37.,0.).g;
        vec3 sand=vec3(.0245,.0258,.0268)*(1.+.5*n2);
        // выпуклое — сухое и светлее, ложбины сырые, темнее и зеленее
        vec2 e2=vec2(9.,0.); float cv=(HT(p.xz+e2.xy)+HT(p.xz-e2.xy)+HT(p.xz+e2.yx)+HT(p.xz-e2.yx)-4.*HT(p.xz))/9.; float n0=fbm(p.xz/310.,0,3,483), dry=clamp(.46-cv*.75+.70*n0+.62*n1+.26*n2,0.,1.);
        vec3 grass=mix(vec3(.027,.027,.019),vec3(.076,.061,.040),dry*dry*(3.-2.*dry)); grass=mix(grass,vec3(.050,.037,.028)*(1.+.6*n2),smoothstep(-.05,.30,n0+.7*n1)*.65); grass*=(.76+.30*textureLod(uN3,p/6.1,0.).x+.22*textureLod(uN3,p/2.7,0.).w); grass=mix(grass,vec3(.094,.070,.043)*(1.+.7*n2),smoothstep(13.,5.,hs)*.75);
        float band=textureLod(uN3,vec3(p.x*.0052,(p.y+13.*n1+5.*n2)*.026,p.z*.0052),0.).g; vec3 bas=mix(vec3(.025,.024,.024),vec3(.052,.046,.040),smoothstep(.36,.68,band)*.55+.35*n3); bas*=vec3(1.04,1.,.95)*mix(.50,1.22,smoothstep(.28,.70,textureLod(uN3,q/13.,0.).x*.6+textureLod(uN3,q/5.1,0.).w*.4)); bas=mix(bas,vec3(.044,.045,.026),.75*smoothstep(.38,.58,n3)*smoothstep(.66,.42,sl));
        vec3 scree=mix(vec3(.036,.032,.027),vec3(.064,.052,.036),smoothstep(.35,.65,n3));
        float gr=max(smoothstep(95.,190.,s+90.*n1),smoothstep(9.,24.,hs+14.*n1))*smoothstep(.50,.30,sl+.10*(n3-.5)); vec3 alb=mix(sand,grass,gr); alb=mix(alb,scree,smoothstep(.20,.34,sl+.14*(n3-.5))*(1.-.70*smoothstep(.36,.60,n3))*max(smoothstep(90.,170.,s),smoothstep(6.,16.,hs))); alb=mix(alb,bas,rock);
        if(s<-8.) alb=bas*.8;
        alb=mix(alb,vec3(.62,.66,.72),smoothstep(400.,480.,p.y+60.*n1+40.*n2)*smoothstep(.45,.25,sl)*.8);
        alb*=mix(.55,1.,smoothstep(0.,5.,hs));                                        // мокрая кромка
        o0=vec4(alb,t*.001); o1=vec4(N1,ao); }`, { ...Ln, uFar: U.uFar, uN3: V(shared.noise3), uPC: this.at }); this.strips(this.g0, 16, this.mG, true);
    this.pans = [0, 1].map(() => ({ lit: rt(W, Hh, HF, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 }), far: rt(W, Hh, HF, { format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }) })); this.pan = this.pans[0];
    this.mPan = fsMaterial(IRR + `in vec2 vUv; out vec4 o; uniform sampler2D uG0,uG1,uFar; float HT(vec2 p){ return textureLod(uFar,farUv(p),0.).x; }
      void main(){ ivec2 c=ivec2(gl_FragCoord.xy); vec4 a=texelFetch(uG0,c,0),n=texelFetch(uG1,c,0); if(a.w==0.){ o=vec4(0); return; } a.w=abs(a.w); float az=mix(PAZ.x,PAZ.y,vUv.x),el=panE(vUv.y); vec3 p=PC+vec3(sin(az)*cos(el),sin(el),-cos(az)*cos(el))*a.w*1000.;
        float sh=1.,t=7.; float ky=KEY.y/length(KEY.xz); vec2 kd=normalize(KEY.xz); for(int i=0;i<34;i++){ float h=(HT(p.xz+kd*t)-p.y)/t-ky; sh=min(sh,1.-smoothstep(-.07,.05,h)); t*=1.17; } vec3 N=n.xyz;
        vec3 mt=a.rgb*(irr(N)*n.w*1.10+KEYC*max(dot(N,KEY)*.93+.07,0.)*sh*cloudSh(p.xz)*1.35); mt+=a.rgb*a.rgb*irr(vec3(0,1,0))*2.2*n.w; o=vec4(mt,1.); }`, { uG0: V(this.g0.textures[0]), uG1: V(this.g0.textures[1]), uFar: U.uFar, uIrr: V(irr), uKey: U.uKey, uKeyC: U.uKeyC, uMistN: U.uMistN, uShade: U.uShade, uPC: this.at });
    this.mD = fsMaterial(`uniform sampler2D uG; out vec4 o; void main(){ o=vec4(texelFetch(uG,ivec2(gl_FragCoord.xy),0).w); }`, { uG: V(this.g0.textures[0]) }); pass(r, this.mD, this.pan.far);
    U.uPnA = V(this.pan.lit.texture); U.uPnD = V(this.pan.far.texture); U.uPnL = V(0); this.cut = -1; r.setRenderTarget(null);
  }
  // Камера ушла далеко — панорама холмов переснимается с нового места: вживую полосами, по одной за кадр, при рендере сразу целиком
  follow(eye, now, near = 7) {
    const far = Math.hypot(eye.x - this.at.value.x, eye.z - this.at.value.z) + Math.abs(eye.y - this.at.value.y) * 1.5; if (this.cut < 0 && far < (now ? near : 26)) return false;
    if (this.cut < 0) { this.at.value.copy(eye); this.cut = 0; } if (now) { this.at.value.copy(eye); this.strips(this.g0, 16, this.mG, true); this.cut = CUT; } else if (this.cut < CUT) { this.strip(this.g0, CUT, this.mG, this.cut++); return true; }
    const r = this.r, q = this.pans[this.pan === this.pans[0] ? 1 : 0];
    if (now) { q.lit.texture.generateMipmaps = true; pass(r, this.mD, q.far); pass(r, this.mPan, q.lit); } else {      // свет на холмах — тоже по полосе за кадр, иначе на смене панорамы кадр запинается
      if (this.cut < CUT) return true; const i = this.cut++ - CUT; if (i === 0) { pass(r, this.mD, q.far); q.lit.texture.generateMipmaps = false; } if (i < LIT) { if (i === LIT - 1) q.lit.texture.generateMipmaps = true; this.strip(q.lit, LIT, this.mPan, i); r.setRenderTarget(null); return true; }
    }
    r.setRenderTarget(null); this.pan = q; this.U.uPnA.value = q.lit.texture; this.U.uPnD.value = q.far.texture; this.U.uPC.value.copy(this.at.value); this.cut = -1; return true;
  }
  // высота земли (или воды) в любой точке — для камеры
  floor(shot) {
    const r = this.r, read = (n, frag, u) => { const t = rt(n, n, F, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), m = fsMaterial(frag, u), px = new Float32Array(n * n * 4); pass(r, m, t); r.readRenderTargetPixels(t, 0, 0, n, n, px); t.dispose(); m.dispose(); r.setRenderTarget(null); return px; };
    const N = 512, A = read(N, `in vec2 vUv; out vec4 o; uniform sampler2D uH; void main(){ o=textureLod(uH,vUv,0.); }`, { uH: V(this.macro.texture) }), B = read(N, `in vec2 vUv; out vec4 o; uniform sampler2D uH; void main(){ o=textureLod(uH,vUv,0.); }`, { uH: this.U.uFar });
    const get = (px, u, v) => { u = Math.min(Math.max(u * N - .5, 0), N - 1.01); v = Math.min(Math.max(v * N - .5, 0), N - 1.01); const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, g = (I, J) => px[(J * N + I) * 4]; return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b; };
    shot.path.ground = (x, z) => { const u = (x - shot.mapC.x) / shot.mapS + .5, v = (z - shot.mapC.y) / shot.mapS + .5, e = Math.max(Math.abs(u - .5), Math.abs(v - .5)), k = Math.min(Math.max((.495 - e) / .03, 0), 1); let h = 0; if (k > 0) h += k * get(A, u, v); if (k < 1) h += (1 - k) * get(B, (x - FAR.c[0]) / FAR.s + .5, (z - FAR.c[1]) / FAR.s + .5); return Math.max(h, SEAY); };
  }
  // тяжёлые карты считаются полосами, чтобы видеокарта не задыхалась на одном огромном проходе
  strip(t, n, m, i) { const a = Math.floor(t.width * i / n), b = Math.floor(t.width * (i + 1) / n); t.scissorTest = true; t.scissor.set(a, 0, b - a, t.height); pass(this.r, m, t); t.scissorTest = false; t.scissor.set(0, 0, t.width, t.height); }
  strips(t, n, m, keep) { for (let i = 0; i < n; i++) { this.strip(t, n, m, i); this.r.getContext().flush(); } if (!keep) m.dispose(); }
  // верхушки скал списком точек x, z, высота — для силуэтов в отражениях
  tops(n) {
    const [x, z, w, h] = BOXES[n], W = w * 2, H = h * 2, r = this.r, t = rt(W, H, F, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), m = fsMaterial(NOISE + `const float SEAY=-3.;` + STK + `in vec2 vUv; out vec4 o; void main(){ o=vec4(stacks(vec2(${g1(x)},${g1(z)})+vUv*vec2(${g1(w)},${g1(h)}),-12.)); }`), px = new Float32Array(W * H * 4), out = [];
    pass(r, m, t); r.readRenderTargetPixels(t, 0, 0, W, H, px); t.dispose(); m.dispose(); r.setRenderTarget(null); for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const y = px[(j * W + i) * 4]; if (y > SEAY + .5) out.push(x + (i + .5) / 2, z + (j + .5) / 2, y); } return new Float32Array(out);
  }
  // скалы: сетка по своей карте высот. n — какой участок
  stacks(U0, wrap, n) {
    const U = Object.create(U0), [x, z, w, h] = BOXES[n], r = this.r, W = n ? 700 : 960, H = 656, t = rt(W, H, F, { format: THREE.RedFormat }); const m = fsMaterial(NOISE + `const float SEAY=-3.;` + STK + `in vec2 vUv; out vec4 o; void main(){ o=vec4(stacks(vec2(${g1(x)},${g1(z)})+vUv*vec2(${g1(w)},${g1(h)}),-12.)); }`); pass(r, m, t); m.dispose(); r.setRenderTarget(null); U.uStk = V(t.texture); U.uN3b = U0.uN3;
    const nx = n ? 300 : 400, nz = 274, p = new Float32Array(nx * nz * 3), id = []; for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i; p[k * 3] = i / (nx - 1); p[k * 3 + 1] = j / (nz - 1); if (i < nx - 1 && j < nz - 1) id.push(k, k + 1, k + nx, k + 1, k + nx + 1, k + nx); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setIndex(id); const box = `const vec4 BX=vec4(${[x, z, w, h].map(g1)}); uniform sampler2D uStk;`;
    const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, side: THREE.DoubleSide, uniforms: U, vertexShader: wrap[0] + box + `in vec3 position; out vec3 vP; uniform mat4 viewMatrix,projectionMatrix; void main(){ float h=textureLod(uStk,position.xy,0.).x; vP=vec3(BX.x+position.x*BX.z,h,BX.y+position.y*BX.w); vec4 q=projectionMatrix*viewMatrix*vec4(vP,1.); q.z=min(q.z,q.w*.999999); gl_Position=q; }`,
      fragmentShader: wrap[0] + wrap[1] + IRR + box + `in vec3 vP; out vec4 o; uniform vec3 cameraPosition; uniform highp sampler3D uN3b;
      float H(vec2 u){ return textureLod(uStk,u,0.).x; }
      void main(){ if(vP.y<SEAY-1.5) discard; vec2 u=(vP.xz-BX.xy)/BX.zw,e=vec2(.8)/BX.zw; vec2 g=vec2(H(u+vec2(e.x,0))-H(u-vec2(e.x,0)),H(u+vec2(0,e.y))-H(u-vec2(0,e.y)))/1.6; vec3 N0=normalize(vec3(-g.x,1.,-g.y)); vec3 q=vP*vec3(1.,.22,1.);
        #define NZ(v) (textureLod(uN3b,(v)/31.,0.).w+.6*textureLod(uN3b,(v)/11.,0.).w+.4*textureLod(uN3b,(v)/4.3,0.).x)
        float n0=NZ(q); vec3 N=normalize(N0-(vec3(NZ(q+vec3(.7,0,0)),NZ(q+vec3(0,.7,0)),NZ(q+vec3(0,0,.7)))-n0)*3.2); float up=clamp((vP.y-SEAY)/40.,0.,1.);
        vec3 alb=mix(vec3(.026,.027,.029),vec3(.062,.059,.054),smoothstep(.36,.66,textureLod(uN3b,vec3(vP.x*.004,vP.y*.045,vP.z*.004),0.).g)*.8); alb*=.55+.65*smoothstep(.6,1.35,n0); alb=mix(alb,vec3(.105,.103,.096),smoothstep(.45,.85,N0.y)*smoothstep(.30,.75,up)*smoothstep(.35,.65,textureLod(uN3b,vP/7.,0.).x)*.7); alb*=mix(.45,1.,smoothstep(.6,3.4,vP.y-SEAY));
        vec3 rd=vP-cameraPosition; float d=length(rd); rd/=d; float ao=mix(.55,1.,up)*(.5+.5*smoothstep(.5,1.2,n0)); vec3 c=alb*(irr(N)*ao*1.1+KEYC*cloudSh(vP.xz)*max(dot(N,KEY),0.)*1.35*smoothstep(-.1,.35,dot(N0,KEY)));
        o=enc(air(c,cameraPosition,vP,d,rd)); }` });
    const q = new THREE.Mesh(g, mat); q.frustumCulled = false; return q;
  }
  // пересвет после смены солнца или неба
  light(quick, sun = true) { const r = this.r; if (sun) pass(r, this.mL, this.macroL); if (!quick) pass(r, this.mH, this.hero); if (this.cut >= 0) { const e = this.at.value.clone(); this.follow(e, true); } else pass(r, this.mPan, this.pan.lit); r.setRenderTarget(null); }
}
