export const HEAD = `precision highp float; precision highp int; precision highp sampler2D; precision highp sampler3D;
// Сцена хранится сжатой, чтобы MSAA гладко усреднял яркие края; post.js разжимает
vec4 enc(vec3 c){ return vec4(c/(1.+max(c.r,max(c.g,c.b))),1.); }`;

export const NOISE = `
uint hu(uvec3 v){ v=v*1664525u+1013904223u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; v^=v>>16u; v.x+=v.y*v.z; return v.x^(v.x>>15u); }
float h1(ivec3 p){ return float(hu(uvec3(p+32768))&0xffffffu)/16777215.; }
vec2 h2(ivec3 p){ float a=h1(p); float b=h1(p+ivec3(91,17,53)); return vec2(a,b); }
// периодический градиентный шум
float gn(vec2 p, int per, int seed){
  ivec2 i=ivec2(floor(p)); vec2 f=fract(p); vec2 u=f*f*f*(f*(f*6.-15.)+10.);
  float r[4];
  for(int k=0;k<4;k++){ ivec2 o=ivec2(k&1,k>>1); ivec2 c=i+o; if(per>0) c=((c%per)+per)%per;
    float a=h1(ivec3(c,seed))*6.2831853; r[k]=dot(vec2(cos(a),sin(a)),f-vec2(o)); }
  return mix(mix(r[0],r[1],u.x),mix(r[2],r[3],u.x),u.y)*1.5;
}
float fbm(vec2 p,int per,int oct,int seed){ float a=.5,s=0.; for(int i=0;i<oct;i++){ s+=a*gn(p,per,seed+i); p*=2.; per*=2; a*=.5; } return s; }
`;

// Данные траектории в шейдерах
export const PATH = `
uniform sampler2D uPathTex; uniform float uPathStep; float gLift;
void pathAt(float s, out vec3 P, out vec3 T, out float bank){
  float f=clamp(s/uPathStep,0.,1022.99); int i=int(f); f-=float(i);
  vec4 a=mix(texelFetch(uPathTex,ivec2(i,0),0),texelFetch(uPathTex,ivec2(i+1,0),0),f);
  P=a.xyz; bank=a.w;
  vec4 t4=mix(texelFetch(uPathTex,ivec2(i,1),0),texelFetch(uPathTex,ivec2(i+1,1),0),f); T=normalize(t4.xyz); gLift=t4.w;
}
const float H=1.3; // половина высоты стрелки, м
// след неподвижен: положение зависит только от точки траектории, а не от того, где сейчас стрелка
void frameAt(float s,out vec3 P,out vec3 T,out vec3 U,out vec3 Nn){
  float bank; pathAt(s,P,T,bank);
  vec3 S=cross(vec3(0,1,0),T);
  U=normalize(vec3(0,1,0)*cos(bank)+S*sin(bank));
  Nn=cross(T,U);
  P.y+=H*cos(bank)-.05+gLift;
}
`;

export const MAP = `
uniform vec2 uMapC; uniform float uMapS;
#define MAPC uMapC
#define MAPS uMapS
vec2 mapUv(vec2 xz){ return (xz-MAPC)/MAPS+.5; }
`;

export const FSQ = `precision highp float;
out vec2 vUv; void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); vUv=p; gl_Position=vec4(p*2.-1.,0.,1.); }`;

// ВОЗДУХ, НЕБО И СВЕТ — общие для всех материалов. Метры настоящие: до утёсов 0,6–5 км.
export const SEAY = -3.0;                                   // уровень моря относительно нуля сцены
export const FAR = { c: [-2400, -1800], s: 9216 };           // карта дальнего рельефа: центр и сторона, м
export const PAN = { c: [4, 5, 12], az: [-3.4907, .9076] };   // панорама утёсов: откуда снята при старте, азимуты в радианах. Высоты от −0,1 до 0,42 рад, гуще у горизонта
const fl = v => { const s = String(v); return /[.e]/.test(s) ? s : s + '.'; }, v2 = a => `vec2(${a.map(fl)})`, v3 = a => `vec3(${a.map(fl)})`;

export const CONST = `const float SEAY=${fl(SEAY)}; const vec2 FARC=${v2(FAR.c)}; const float FARS=${fl(FAR.s)}; uniform vec3 uPC;
#define PC uPC
const vec2 PAZ=${v2(PAN.az)};
float panV(float e){ return (asinh(9.*e)+.8089)/2.8497; } float panE(float v){ return sinh(v*2.8497-.8089)/9.; }

vec2 farUv(vec2 p){ return (p-FARC)/FARS+.5; }`;

// Небо из запечённого купола (uEnv: атмосфера и облака вместе), туман и свет стрелки в тумане
export const ENV = `
#ifndef ENV_
#define ENV_
${CONST}
uniform sampler2D uEnv,uMistN; uniform vec4 uFog,uFog2; uniform vec3 uFogT; uniform vec4 uHalo[4]; uniform vec3 uHaloC; uniform vec2 uShade;
vec2 envUv(vec3 d){ return vec2(atan(d.x,-d.z)/6.2831853+.5,sqrt(asin(clamp(abs(d.y),0.,1.))/1.5707963)); }
vec3 envAt(vec3 d,float lod){ return textureLod(uEnv,envUv(d),lod).rgb; }
// Тени облаков на земле: при дневном солнце свет лежит пятнами, а не ровным слоем
float cloudSh(vec2 p){ if(uShade.x<=0.) return 1.; vec2 q=p+vec2(-9.,-2.5)*uShade.y; float n=textureLod(uMistN,q/2300.+vec2(.35,0.),0.).x*.68+textureLod(uMistN,q/720.+vec2(.085,0.),0.).y*.32; return mix(1.,mix(.14,1.,smoothstep(.40,.53,n)),uShade.x); }
// Сколько тумана между a и b. uFog: дымка на метр, низовой туман на метр, толщина низового слоя, клочковатость
float airTau(vec3 a,vec3 b,float dist){
  float H=uFog.z, y0=max(a.y-SEAY,0.)/H, y1=max(b.y-SEAY,0.)/H, dy=y1-y0; float m=abs(dy)<.01?exp(-.5*(y0+y1)):(exp(-y0)-exp(-y1))/dy;
  // низовой туман лежит пластами и тянется с ветром; у самой камеры его меньше, чтобы стрелка оставалась чистой
  vec2 q=mix(a.xz,b.xz,.72), w=vec2(-2.4,-.7)*uFog2.x; float n=textureLod(uMistN,(q+w)/vec2(620.,410.),0.).x*.62+textureLod(uMistN,(q+w*1.6)/vec2(170.,115.)+.37,0.).y*.38; n=mix(1.,smoothstep(.34,.74,n)*2.1,uFog.w*(1.-smoothstep(2500.,9000.,dist)));
  float near=mix(1.,smoothstep(12.,240.,dist),uFog2.y);
  return uFog.x*dist+uFog.y*m*dist*n*near; }
// Свет стрелки, рассеянный в тумане по дороге к точке: интеграл 1/r² вдоль луча считается точно
vec3 airGlow(vec3 cam,vec3 rd,float dist){ if(uHaloC.x<=0.) return vec3(0); float s=0.; for(int i=0;i<4;i++){ vec3 q=uHalo[i].xyz-cam; float b=dot(q,rd),r=.4+float(i*i)*.42,h=sqrt(max(dot(q,q)-b*b,0.)+r*r); s+=uHalo[i].w*(atan((dist-b)/h)+atan(b/h))/h; } return uHaloC*s*(uFog.x+uFog.y*.55); }
vec3 airCol(vec3 rd){ vec3 h=normalize(vec3(rd.x,.030+max(rd.y,0.)*.6,rd.z)); return envAt(h,4.5)*uFogT; }
vec3 air(vec3 c,vec3 cam,vec3 p,float dist,vec3 rd){ float k=exp(-airTau(cam,p,dist)); return c*k+airCol(rd)*(1.-k)+airGlow(cam,rd,dist); }
#endif
`;
export const SKY = `uniform float uTime;${ENV}
vec3 skyPhoto(vec3 d,float lod){ return envAt(d,max(lod-2.,0.)); }
`;
export const IRR = `uniform sampler2D uIrr;${ENV}
vec3 irr(vec3 n){ return textureLod(uIrr,vec2(atan(n.x,-n.z)/6.2831853+.5,asin(clamp(n.y,-1.,1.))/3.14159265+.5),0.).rgb; }
uniform vec3 uKey,uKeyC;
#define KEY uKey
#define KEYC uKeyC
`;
// Герой-карта: область 56×56 м вокруг главного кадра с точностью ~2 см
export const HERO = `
uniform vec2 uHeroC; const float HS=56.;
#define HC uHeroC
uniform sampler2D uHH,uHero;
vec2 heroUv(vec2 p){ return (p-HC)/HS+.5; }
float inHero(vec2 p){ vec2 e=abs(heroUv(p)-.5); return step(max(e.x,e.y),.496); }
`;
// Стрелка и хвост как протяжённые источники (отрезки), интеграл берётся аналитически
export const LAMPS = `
// стрелка белая — и свет у неё белый, чуть теплее пасмурного неба
uniform vec3 uLamp;
uniform vec4 uLA[6],uLB[6]; uniform float uGlow; uniform vec3 uTip,uBody;
float segN(vec3 P,vec3 N,vec3 A,vec3 B){ vec3 a=A-P,d=B-A; float l=length(d); d/=l; float s0=dot(a,d),s1=s0+l; vec3 h=a-s0*d; float h2=dot(h,h)+.012;
  float r0=1./sqrt(h2+s0*s0),r1=1./sqrt(h2+s1*s1); return max(0.,dot(N,h)/h2*(s1*r1-s0*r0)-dot(N,d)*(r1-r0)); }
float segO(vec3 P,vec3 A,vec3 B){ vec3 a=A-P,d=B-A; float l=length(d); d/=l; float s0=dot(a,d),s1=s0+l; float h=sqrt(dot(a,a)-s0*s0+.03); return (atan(s1/h)-atan(s0/h))/h; }
`;
