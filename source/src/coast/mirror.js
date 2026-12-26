// ОТРАЖЕНИЯ БЕРЕГА В ВОДЕ. Скалы стоят в море настоящей геометрией, и вода должна их видеть.
// Для отражения хватает силуэта: на каждый угол от камеры — высота верхушки и расстояние до неё. Утёсы берутся из панорамы.
const SLN = 96;
export const MIRR = `
#define SLN ${SLN}
uniform vec4 uSil[SLN]; uniform vec4 uSilA; uniform vec3 uSilC,uSunD; uniform vec2 uSilD; uniform vec4 uSunG;
vec2 silAt(float az,int g){ vec2 A=g==0?uSilA.xy:uSilA.zw; float f=(mod(az-A.x+1.,6.2831853)-1.)/A.y; if(f<=0.||f>=1.) return vec2(-3.,0.); f*=float(SLN-1); int i=int(f); vec4 a=mix(uSil[i],uSil[min(i+1,SLN-1)],f-float(i)); return g==0?a.xy:a.zw; }
// скала g из точки P вдоль r: x — тангенс высоты верхушки над горизонтом, y — расстояние
vec2 silUp(vec3 P,vec2 r,int g){ vec2 q=P.xz-uSilC.xz; float D=g==0?uSilD.x:uSilD.y,b=dot(q,r),c=b*b-dot(q,q),s=c+D*D; if(s<=0.) return vec2(0); vec2 X=q+r*(sqrt(s)-b),h=silAt(atan(X.x,-X.y),g); if(h.y<=0.) return vec2(0);
  s=c+h.y*h.y; if(s<=0.) return vec2(0); float t=sqrt(s)-b; if(t<4.) return vec2(0); X=q+r*t; h=silAt(atan(X.x,-X.y),g); return vec2(max((h.x-P.y)/t,0.),t); }
// Рябь размазывает отражение почти только по высоте, поэтому под скалой темнеет столб её же ширины. s — разброс высот отражённых лучей; ниже горизонта лучей нет.
// Вдали видны все скаты волн сразу, и пологих среди них больше, чем в средней нормали: луч в среднем ниже
vec4 stackMirror(vec3 P,vec3 R,float s){ float l=max(length(R.xz),1e-3),m=R.y/l*mix(1.,.68,smoothstep(.03,.12,s)); if(m-s>.7) return vec4(0); vec2 r=R.xz/l; float F0=smoothstep(m-s,m+s,0.),w=.003+s*.10,cov=0.,T=0.,W=1e-4;
  for(int g=0;g<2;g++){ float c=0.; for(int i=-1;i<=1;i++){ float a=float(i)*w; vec2 u=silUp(P,vec2(r.x-a*r.y,r.y+a*r.x),g); if(u.y<=0.) continue; float k=max(smoothstep(m-s,m+s,u.x)-F0,0.)/(1.001-F0)*(i==0?.5:.25); c+=k; T+=k*u.y; W+=k; } cov=1.-(1.-cov)*(1.-c); }
  if(cov<.004) return vec4(0); float t=T/W; vec3 c=irr(normalize(vec3(-r.x,.35,-r.y)))*.030+KEYC*max(dot(normalize(vec3(-r.x,.25,-r.y)),KEY),0.)*.040; return vec4(air(c,P,P+vec3(r.x,min(m,.06),r.y)*t,t,vec3(r.x,min(m,.06),r.y)),cov); }
// Всё, что стоит между водой и небом: утёсы и скалы
vec3 mirror(vec3 P,vec3 R,vec3 sky,float s){ vec2 u=panUv(R); if(panIn(u)){ vec4 q=textureLod(uPnA,u,clamp(log2(s*1500.),2.,6.5)); if(q.a>.004){ float k=exp(-airTau(P,P+R*1100.,1100.)); sky=mix(sky,q.rgb/q.a*k+airCol(R)*(1.-k),q.a*.92); } } vec4 c=stackMirror(P,R,s); return mix(sky,c.rgb,c.a); }
// Видно ли солнце из точки P: его закрывают скалы, утёсы и горизонт
float sunSeen(vec3 P){ float l=max(length(uSunD.xz),1e-3),m=uSunD.y/l,v=smoothstep(-.004,.010,m); vec2 r=uSunD.xz/l; for(int g=0;g<2;g++) v*=1.-smoothstep(m-.007,m+.007,silUp(P,r,g).x)*step(1e-5,silUp(P,r,g).x); vec2 u=panUv(uSunD); if(panIn(u)) v*=1.-smoothstep(.1,.8,textureLod(uPnA,u,2.).a); return v; }
`;
export class Silhouettes {
  constructor(U, tops, V) { this.U = U; this.tops = tops; this.a = new Float32Array(SLN * 4); this.at = null; U.uSil = V(this.a); U.uSilA = V([0, 1, 0, 1]); U.uSilC = V([0, 0, 0]); U.uSilD = V([1, 1]); }
  // камера сдвинулась — силуэты снимаются заново
  update(e) {
    if (this.at && Math.hypot(e.x - this.at[0], e.y - this.at[1], e.z - this.at[2]) < 6) return; this.at = [e.x, e.y, e.z]; const a = this.a, A = this.U.uSilA.value, D = this.U.uSilD.value; this.U.uSilC.value = this.at;
    this.tops.forEach((P, g) => { const n = P.length / 3; let mx = 0, mz = 0; for (let i = 0; i < n; i++) { mx += P[i * 3]; mz += P[i * 3 + 1]; } mx = mx / n - e.x; mz = mz / n - e.z; const c = Math.atan2(mx, -mz), az = new Float32Array(n), ds = new Float32Array(n); let lo = 1e9, hi = -1e9; D[g] = Math.max(Math.hypot(mx, mz), 1);
      for (let i = 0; i < n; i++) { const x = P[i * 3] - e.x, z = P[i * 3 + 1] - e.z; let q = Math.atan2(x, -z) - c; q -= Math.round(q / 6.2831853) * 6.2831853; az[i] = q; ds[i] = Math.max(Math.hypot(x, z), 1); if (q < lo) lo = q; if (q > hi) hi = q; }
      const pad = (hi - lo) * .02 + 1e-3; lo -= pad; hi += pad; A[g * 2] = c + lo; A[g * 2 + 1] = hi - lo; const top = new Float32Array(SLN).fill(-1e9); for (let j = 0; j < SLN; j++) { a[j * 4 + g * 2] = -3; a[j * 4 + g * 2 + 1] = D[g]; }
      for (let i = 0; i < n; i++) { const j = Math.round((az[i] - lo) / (hi - lo) * (SLN - 1)), k = (P[i * 3 + 2] - e.y) / ds[i]; if (k > top[j]) { top[j] = k; a[j * 4 + g * 2] = P[i * 3 + 2]; a[j * 4 + g * 2 + 1] = ds[i]; } } });
  }
}
