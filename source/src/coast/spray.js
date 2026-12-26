import * as THREE from 'three';
import { HEAD, NOISE, PATH, LAMPS, SKY, IRR } from '../glsl.js';
import { REFL } from './glsl.js';
// ВОДА ИЗ-ПОД СТРЕЛКИ, по физике тонкой плёнки, а не россыпью частиц:
// 1. кромка срывает воду и поднимает её цельным листом: каждый его кусочек летит по баллистике;
// 2. лист растягивается, тончает и рвётся: дырки растут с постоянной скоростью (закон Тейлора — Кулика), вода собирается в валики по краям;
// 3. дырки сходятся, между ними остаётся сеть нитей; нити перетягиваются и распадаются на капли (Плато — Рэлей);
// 4. чем быстрее стрелка, тем мельче всё это рвётся: встречный воздух дробит каплю крупнее 12·σ/(ρ·v²) — на 26 м/с это 1 мм, на 43 м/с 0,4 мм. Поэтому лист и нити есть только в замедлении, а на ходу вода сразу уходит в росу;
// 5. капли летят оттуда, где порвалась нить, поэтому идут цепочками и гроздьями. Крупных мало, мелких много.
// Всё — функция мирового времени: в замедлении вода застывает в воздухе, на паузе её можно облететь.
export const FOOT = 1.25;           // от точки отсчёта стрелки до нижнего уса, м
const DS = .02;                    // шаг сетки листа вдоль пути, м
export const JET = `
uniform float uS,uW,uDW,uSplash,uWs,uJet,uTear2; uniform sampler2D uBirth,uWetT; uniform mat4 uVP,uPrevVP; uniform vec2 uRes; uniform vec3 uCam;
const vec3 UP=vec3(0,1,0); const float GR=9.8, VH=1.9, KS=.16;
float bornAt(float s){ return texture(uBirth,vec2(((s+${FOOT})/uPathStep+.5)/1024.,.5)).x; }
float wetAt(float s){ return smoothstep(.30,.85,texture(uWetT,vec2((s/uPathStep+.5)/1024.,.5)).x); }
float burst(float s,float sd){ float g=.5+.75*gn(vec2(s*.42,sd*2.3),0,831)+.50*gn(vec2(s*1.27,sd*4.1),0,832)+.34*gn(vec2(s*3.9,sd*6.7),0,833); return clamp(g,.0,1.5); }
float fastAt(float s){ return texture(uWetT,vec2((s/uPathStep+.5)/1024.,.5)).y; }      // 0 — замедление, 1 — полный ход
// Росу несёт воздух: стрелка тянет его за собой, вихри раздувают облако, ветер сносит. Одно поле на всех, поэтому из капелек складываются клубы
uniform highp sampler3D uN3;
vec3 swirl(vec3 p,float a){ vec3 q=p*.21+vec3(.05,-.07,.03)*a, n=textureLod(uN3,q,0.).xyz-.5, m=textureLod(uN3,q*2.6+.31,0.).xyz-.5, l=textureLod(uN3,q*6.7+.77,0.).xyz-.5; return n*2.6*(1.-exp(-a*1.1))+m*1.7*(1.-exp(-a*2.4))+l*.8*(1.-exp(-a*5.)); }
// порции: сколько воды подхватило в этом месте
float jetA(float s,float sd){ return clamp(.64+.66*gn(vec2(s*1.15,sd*3.7),0,801)+.36*gn(vec2(s*3.3,sd*7.1),0,802),.14,1.35)*uJet; }
// q — место на листе: 0 у воды, 1 на верхней кромке. Чем выше сорвало, тем быстрее и круче
vec3 launch(float s,float q,float sd,float A,vec3 T,vec3 S,out vec3 d0){ float g2=gn(vec2(s*2.1,sd*5.3),0,803),g3=gn(vec2(s*9.,q*1.3+sd*11.),0,804),g4=gn(vec2(s*24.,q*.8+sd*13.),0,805);
  float U=(.7+5.7*q*A)*(1.+q*q*(.30*g3+.09*g4)), th=mix(.24,1.04,pow(q,.75))+.34*g2*q+.16*g3; d0=S*sd*(.07+.05*q)+T*(.20*q*A)+UP*(.008+.22*q*A);
  return S*sd*U*cos(th)+UP*U*sin(th)+T*(1.+3.6*q*(.7+.5*g2)); }
vec3 fly(vec3 p,vec3 v,float a,float k){ float e=(1.-exp(-k*a))/k; return p+v*e-UP*GR*(a-e)/k; }
vec3 speed(vec3 v,float a,float k){ float e=exp(-k*a); return v*e-UP*GR*(1.-e)/k; }
float tear(float q,float A,float r){ return (.022+.135*r)*(1.45-q)*(.70+.55*A)*uTear2; }      // через сколько секунд здесь порвётся
`;
// Что видно в направлении d: небо с облаками, а ниже горизонта — тёмная вода с его отражением
const WORLD = `
vec3 around(vec3 d,float lod){ vec3 c=skyPhoto(normalize(vec3(d.x,abs(d.y)+.015,d.z)),lod); if(d.y<0.){ float f=.03+.97*pow(1.-min(-d.y,1.),5.); c=c*f+irr(vec3(0,1,0))*vec3(.020,.026,.026); } return c; }
`;
const lin = 'float lin(float z){ return .1*900./(900.-z*(900.-.1)); }';
const glass = { transparent: true, depthWrite: false, depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
const inst = n => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = n; return g; };
const mesh = (g, U, order, vertexShader, fragmentShader, defines = {}) => { const m = new THREE.Mesh(g, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: U, defines, side: THREE.DoubleSide, ...glass, vertexShader, fragmentShader })); m.frustumCulled = false; m.renderOrder = order; return m; };
// зеркальные копии рисуются только там, где сквозь этот пиксель видна вода
const MIRROR = 'bool onWater(vec3 p,float zp,float z,float y){ return z<zp&&abs(uCam.y+(p.y-uCam.y)*z/zp-y)<.06; }';

// ---------- лист ----------
function sheet(U, small) {
  const ns = small ? 320 : 640, nq = small ? 14 : 26, pos = new Float32Array(ns * nq * 2 * 3), idx = [];
  for (let sd = 0; sd < 2; sd++) for (let j = 0; j < ns; j++) for (let i = 0; i < nq; i++) { const k = sd * ns * nq + j * nq + i; pos.set([j * (small ? 2 : 1), i / (nq - 1), sd * 2 - 1], k * 3); if (j < ns - 1 && i < nq - 1) idx.push(k, k + 1, k + nq, k + 1, k + nq + 1, k + nq); }
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); g.instanceCount = 2;
  return mesh(g, U, 1, HEAD + NOISE + PATH + LAMPS + JET + `in vec3 position; uniform float uCopies; out vec3 vP; out vec4 vM; out vec4 vL; out float vG,vF; flat out float vK;
    void main(){ int id=gl_InstanceID,n=int(uCopies); float mir=id>=n?1.:0.,sub=mir>.5?.5*uWs:uCopies>1.?(float(id)+.5)/uCopies*uWs:0.; float sd=position.z,q=position.y,head=uS-${FOOT};
      float s=position.x<.5?head:(floor(head/${DS})-position.x+1.)*${DS},a=max(uW-uDW*sub-bornAt(s),0.),on=wetAt(s)*uSplash*step(0.,s); float ff=fastAt(s); if(on<.02||a>.62||ff>.85){ gl_Position=vec4(2,2,2,1); return; } float A=jetA(s,sd); vec3 P,T,d0; float bank; pathAt(s,P,T,bank); vec3 S=cross(UP,T),v=launch(s,q,sd,A,T,S,d0);
      vec3 p=fly(P+d0,v,a,KS); float y0=P.y; vec4 c;
      float up=p.y-y0; vP=p; vec3 g=mir>.5?vec3(p.x,2.*y0-p.y,p.z):p; { vec4 h0=uVP*vec4(g,1.),h1=uPrevVP*vec4(g,1.); c=mix(h0,h1,sub); vG=h0.w>.1&&h1.w>.1?length((h0.xy/h0.w-h1.xy/h1.w)*uRes)*.5*uWs/(mir>.5?2.:uCopies):0.; } float L=0.; for(int i=0;i<6;i++) L+=uLA[i].w*segO(p,uLA[i].xyz,uLB[i].xyz);
      vM=vec4(s,q,a,A); vL=vec4(min(L,12.),up,c.w,y0); vF=ff; vK=sd+(mir>.5?10.:0.); gl_Position=c; }`,
  HEAD + NOISE + SKY + IRR + LAMPS + REFL + WORLD + MIRROR.replace('bool onWater', 'uniform vec3 uCam; uniform vec4 uSunG; bool onWater') + `in vec3 vP; in vec4 vM,vL; in float vG,vF; flat in float vK; out vec4 o; uniform sampler2D uDepth,uBg; uniform vec2 uRes; uniform float uCopies,uSheet,uFoc,uTear2; uniform vec2 uCoc; const float VH=1.9; ${lin}
    float tear(float q,float A,float r){ return (.022+.135*r)*(1.45-q)*(.70+.55*A)*uTear2; }
    void main(){ float mir=step(5.,vK),sd=vK-mir*10.,q=vM.y,a=vM.z,A=vM.w; if(vL.y<-.004) discard; float z=lin(texelFetch(uDepth,ivec2(gl_FragCoord.xy),0).x); vec3 vp=vP; if(mir>.5){ vp.y=2.*vL.w-vP.y; if(!onWater(vp,vL.z,z,vL.w)) discard; } else if(z<vL.z-.03) discard;
      // дырки: у каждой свой момент рождения, края разбегаются с одной скоростью
      float st=A*(.30+5.7*a); vec2 cell=vec2(.15,.17), m=vM.xy+vec2(gn(vM.xy*vec2(13.,7.),0,821),gn(vM.xy*vec2(9.,11.),0,822))*vec2(.035,.045); ivec2 b=ivec2(floor(m/cell)); float D1=9.,D2=9.; int sk=sd>0.?830:840;
      for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ ivec2 c=b+ivec2(x,y); vec2 r=h2(ivec3(c,sk)); vec2 o2=(vec2(c)+.5+(r-.5)*.86)*cell; float t0=tear(clamp(o2.y,0.,1.),A,h1(ivec3(c,sk+3)))*(1.-.80*vF),d=length((m-o2)*vec2(1.,st))-max((a-t0)*VH,-.06); if(d<D1){ D2=D1; D1=d; } else if(d<D2) D2=d; }
      float open=max(-D1,0.)/VH, e=(D2-D1)*.5, bead=gn(vec2(m.x,q*st)*31.,0,851)+.5*gn(vec2(m.x,q*st)*67.,0,852);
      float wl=(.0058+.0062*h1(ivec3(b,sk+5)))*(1.+min(open*17.,1.9)*bead)*smoothstep(.24,.09,open); float F=max(D1,wl-e);
      F=min(F,(1.-q)*st-.45*a+.045*gn(vec2(vM.x*13.,sd),0,853)+.02*gn(vec2(vM.x*31.,sd),0,854));                 // верхняя кромка втягивается и пускает пальцы
      float coc=clamp(abs(1./vL.z-1./uFoc)*uCoc.x-.0006,0.,uCoc.y*1.6)*uRes.y, px=max(length(vec2(dFdx(F),dFdy(F))),1e-5), gap=max(vG-2.5,0.), w=px*(.75+coc*.6+gap*.6); float cov=smoothstep(-w,w,F);
      // смаз шире самой нити: вместо отдельных нитей — их средняя густота
      cov=mix(cov,mix(.26*smoothstep(.24,.05,open),1.,smoothstep(-w,w,D1))*smoothstep(-w,w,(1.-q)*st-.45*a),smoothstep(.0035,.012,w)); if(cov<.01) discard;
      vec3 V=normalize(uCam-vP),Ng=normalize(cross(dFdx(vP),dFdy(vP))); if(dot(Ng,V)<0.) Ng=-Ng; vec3 X=normalize(cross(vec3(0,1,0),V)),Y=cross(V,X);
      // валик по краю дырки и круглая нить работают как линза; сам лист покрыт мелкой рябью вдоль струй
      vec2 gd=vec2(dFdx(F),dFdy(F))/px; float rb=.013,tl=pow(1.-clamp(F/rb,0.,1.),1.5)*1.6; vec2 rp=vec2(gn(vec2(vM.x*19.,q*st*9.+sd),0,861)+.45*gn(vec2(vM.x*47.,q*st*35.),0,862),gn(vec2(vM.x*15.,q*st*17.),0,863)+.45*gn(vec2(vM.x*41.,q*st*39.),0,864))*.40; vec2 bend=-gd*tl+rp;
      vec3 N=normalize(Ng+X*bend.x+Y*bend.y); if(dot(N,V)<.03) N=normalize(N+V*(.03-dot(N,V))); float nv=dot(N,V),Fr=.02+.98*pow(1.-nv,5.); Fr=min(2.*Fr/(1.+Fr),.95);
      vec2 uv=gl_FragCoord.xy/uRes, off=-(bend*(.022+.055*min(tl,1.)))*vec2(uRes.y/uRes.x,1.)*min(7./vL.z,3.); vec3 bg=max(textureLod(uBg,clamp(uv+off,.002,.998),0.).rgb,vec3(0)); if(mir>.5) bg=max(textureLod(uBg,uv,0.).rgb,vec3(0));
      vec3 R=reflect(-V,N), rf=around(R,3.)+arrowRefl(vP,R,.12)*.55; vec3 up=irr(vec3(0,1,0)),lamp=uLamp*uGlow*vL.x;
      // пузырьки и невидимый глазу распыл белят воду полосами вдоль струй
      float str=gn(vec2(vM.x*51.,q*2.6+sd*3.),0,871)+.6*gn(vec2(vM.x*117.,q*5.),0,872), fz=clamp(.05+.20*smoothstep(-.05,.9,str)*smoothstep(.02,.45,q)+.30*smoothstep(.05,.0,F)*(1.-smoothstep(.0,.05,open)),0.,.62);
      vec3 milk=up*.62+around(-V,5.)*.30+lamp*.075; float thick=1.-.28*min(tl,1.); vec3 col=mix(bg*vec3(.95,.985,.98)*thick,milk,fz)*(1.-Fr)+rf*Fr; { vec3 H=normalize(KEY+V); col+=uSunG.rgb*pow(max(dot(N,H),0.),240.)*1.6; }
      float al=cov*uSheet*smoothstep(.45,1.7,vL.z)*smoothstep(.85,.35,vF)*mix(1.,.82,min(gap*.12,1.))*smoothstep(.0,.02,vL.y+.012); if(mir>.5) al*=.42; al=mir>.5?al:1.-pow(1.-min(al,.985),1./uCopies); o=vec4(air(col,uCam,vP,length(uCam-vP),-V)*al,al); }`);
}

// ---------- капли ----------
const BEADS = 6;
function drops(U, n) {
  const mirror = Math.round(n * .22), g = inst(n + mirror);
  return mesh(g, U, 3, HEAD + NOISE + PATH + LAMPS + SKY + IRR + WORLD + JET + `in vec3 position; out vec2 vQ; out vec4 vC; out vec4 vR; out vec3 vP; flat out vec3 vX,vY; flat out vec3 vY0; uniform float uFoc,uDrop,uMom,uNear; uniform vec2 uCoc;
    float r1(int i,int k){ return h1(ivec3(i,k,901)); }
    void main(){ int id=gl_InstanceID; float mir=0.; if(id>=${n}){ id-=${n}; mir=1.; } int c=id/${BEADS},j=id%${BEADS}; const float W=36.; float o=W*r1(c,1),s0=floor((uS-${FOOT}-o)/W)*W+o,sd=r1(c,2)<.5?-1.:1.,A=jetA(s0,sd),jj=float(j)-2.5;
      float ff=fastAt(s0); bool dew=r1(c,20)<mix(.22,.82,ff),lip=dew||r1(c,3)<mix(.36,1.,ff); if(!dew&&r1(c,21)<ff*.80){ gl_Position=vec4(2,2,2,1); return; }                                                   // часть воды распыляет сразу у кромки
      float q=lip?.10+.75*r1(c,4):pow(r1(c,4),.62)*.97, sp=dew?.35:lip?.10:.012; float s=s0+(r1(id,5)-.5)*sp*2.+jj*.004*(r1(c,6)-.5); q=clamp(q+jj*(lip?.05:.017)*(.6+.8*r1(id,7)),.02,1.);
      float a=uW-bornAt(s),tb=lip?.004:tear(q,A,r1(c,8))+.022+.035*r1(id,9),wt=wetAt(s)*uSplash*step(0.,s); if(dew) tb=mix(tear(q,A,r1(c,8))*.8+.02,.004,ff); if(a<tb||a>(dew?2.2:1.15)||wt<.01){ gl_Position=vec4(2,2,2,1); return; } vec3 P,T,d0; float bank; pathAt(s,P,T,bank); vec3 S=cross(UP,T),v=launch(s,q,sd,A,T,S,d0);
      // распределение размеров: мелких капель много, крупных единицы
      float u=r1(id,10),r=min((lip?.0008:.0015)*pow(max(u,1e-4),lip?-.36:-.47),mix(lip?.006:.015,.0022,ff))*sqrt(uDrop),k=clamp(.26*.003/r,.09,3.2),b=max(a-tb,0.); vec3 rn=normalize(vec3(r1(id,11),r1(id,12),r1(id,13))-.5+1e-3);
      if(dew){ r=mix(.0006,.0011,ff)+mix(.0009,.0022,ff)*pow(u,5.); k=mix(4.5,7.5,r1(id,15)); }
      vec3 p1=fly(P+d0,v,tb,KS),v1=speed(v,tb,KS)+rn*(lip?1.5:.42)*(.35+r1(id,14)); if(dew) v1=v1*mix(1.,1.45,ff*burst(s0,sd))+rn*mix(1.2,4.2,ff)*r1(id,16); vec3 p=fly(p1,v1,b,k),vn=speed(v1,b,k); if(dew){ p.y+=GR*(b-(1.-exp(-k*b))/k)/k-.22*b; p+=T*mix(1.,4.2,ff)*(1.-exp(-b*2.6))+vec3(-.9,.0,-.25)*b; vec3 w=swirl(p,b); w.y=w.y*.8+.10*b; p+=w; p.y=max(p.y,P.y+.01+.05*r1(id,17)); vn=vec3(0); } float y0=P.y; if(p.y<y0+r*.4){ gl_Position=vec4(2,2,2,1); return; } float on=wt*smoothstep(W,W*.8,uS-s)*(dew?smoothstep(2.2,.5,a)*smoothstep(0.,.03,b):1.);
      vP=p; vec3 g=p,vg=vn; if(mir>.5){ g.y=2.*y0-p.y; vg.y=-vn.y; } vec4 q0=uVP*vec4(g,1.),q1=uPrevVP*vec4(g-vg*uDW,1.); float pm=uRes.y*.5*length(vec3(uVP[0][1],uVP[1][1],uVP[2][1]))/max(q0.w,.05); vec2 d=q1.w>.05?(q0.xy/q0.w-q1.xy/q1.w)*uRes*.5*uWs*mix(uWs>.9?1.:.2,1.,smoothstep(.004,.012,uDW)):vec2(0); float len=min(length(d),uRes.y*.22)*(dew?.35:1.); vec2 dr=len>.01?normalize(d):vec2(1,0);
      float coc=clamp(abs(1./max(q0.w,.1)-1./uFoc)*uCoc.x*(1.+uNear)-.0006*(1.-uNear),0.,uCoc.y*1.6)*uRes.y, rp=r*pm, R=sqrt(rp*rp+coc*coc*.8), Rm=max(R,.62), al=(dew?mix(1.3,9.*burst(s0,sd)*burst(s0,sd),ff):1.)*(rp*rp)/(Rm*Rm)/(1.+len/(1.2*Rm)); R=min(Rm,90.); float wob=1.+.32*exp(-b*7.)*sin(b*(9.+.05/r)+u*40.)*step(1.8,rp); vec2 rr=vec2(R*wob+len*.5,R/wob); if(q0.w<.12||al*on<.0015){ gl_Position=vec4(2,2,2,1); return; } { vec2 nd=abs(q0.xy/q0.w)-(rr.x+rr.y)*2./uRes; if(max(nd.x,nd.y)>1.02){ gl_Position=vec4(2,2,2,1); return; } }
      vec2 off=(dr*position.x*(rr.x+.6)+vec2(-dr.y,dr.x)*position.y*(rr.y+.6))/uRes*2.; vQ=position.xy*(rr+.6)/R; vR=vec4(rr.x/R-rr.y/R,R,q0.w,rp/Rm);
      // мелкая капля: свет неба вокруг и вспышка от стрелки, сильнее всего, когда капля между ней и камерой
      vec3 rd=normalize(p-uCam),up=irr(UP); float L=0.; for(int i=0;i<6;i++) L+=uLA[i].w*segO(p,uLA[i].xyz,uLB[i].xyz); float mu=max(dot(rd,normalize(uTip-p)),max(dot(rd,normalize(uBody-p)),dot(rd,normalize((uLA[3].xyz+uLB[3].xyz)*.5-p))));
      vec3 lit=around(normalize(vec3(rd.x,.10,rd.z)),5.)*.62+up*.16+KEYC*pow(max(dot(rd,KEY),0.),10.)*.9+uLamp*uGlow*min(L,10.)*(.10+.60*pow(max(mu,0.),4.));
      vC=vec4(air(lit,uCam,p,length(p-uCam),rd),min(al*1.9*min(uDrop,1.),1.)*on*(mir>.5?.40:1.)); vX=normalize(cross(rd,UP)); vY=cross(vX,rd); { vec3 a1=vX*dr.x+vY*dr.y; vec3 a2=-vX*dr.y+vY*dr.x; vX=a1; vY=a2; } vY0=vec3(y0,mir,1./(1.+max(len*uMom/R-.35,0.)*1.6)); vec4 h=q0; h.xy+=off*h.w; gl_Position=(on<.01||q0.w<.12||al<.002)?vec4(2,2,2,1):h; }`,
  HEAD + NOISE + SKY + IRR + LAMPS + REFL + WORLD + MIRROR.replace('bool onWater', 'uniform vec3 uCam; uniform vec4 uSunG; bool onWater') + `in vec2 vQ; in vec4 vC,vR; in vec3 vP; flat in vec3 vX,vY; flat in vec3 vY0; out vec4 o; uniform sampler2D uDepth,uBg; uniform mat4 uVP; ${lin}
    // вниз капля видит то, что под ней на самом деле: пену, песок, отражение
    vec3 seen(vec3 d){ vec3 c=around(d,2.); if(d.y<-.02){ vec4 h=uVP*vec4(vP+d*min((vP.y-vY0.x+.01)/-d.y,14.),1.); vec2 u=h.xy/h.w*.5+.5; vec2 e=smoothstep(.0,.06,u)*smoothstep(1.,.94,u); if(h.w>.1) c=mix(c,max(textureLod(uBg,clamp(u,.002,.998),0.).rgb,vec3(0)),e.x*e.y); } return c; }
    void main(){ float z=lin(texelFetch(uDepth,ivec2(gl_FragCoord.xy),0).x); if(vY0.y>.5){ vec3 m=vP; m.y=2.*vY0.x-vP.y; if(!onWater(m,vR.z,z,vY0.x)) discard; } else if(z<vR.z) discard;
      vec2 k=mix(vec2(vQ.x/(1.+max(vR.x,0.)),vQ.y),vec2(sign(vQ.x)*max(abs(vQ.x)-max(vR.x,0.),0.),vQ.y),smoothstep(1.2,3.5,vR.x)); float b=length(k), al=vC.a*(1.-smoothstep(1.-.75/vR.y,1.+.55/vR.y,b)); al*=mix(1.,1.-smoothstep(.15,1.,abs(vQ.x)/(1.+vR.x)),min(vR.x,1.)); if(al<.003) discard; vec3 col=vC.rgb;
      // капля крупнее пикселя — честная линза: мир в ней перевёрнут, по краю тёмный ободок, внутри горит стрелка
      float res=smoothstep(1.3,2.6,vR.y)*vR.w*vY0.z; if(res>0.){ b=min(b,.985); vec3 rd=normalize(vP-uCam),n=b>1e-3?normalize(vX*k.x+vY*k.y):vX; float dl=2.*(asin(b)-asin(b/1.333)),F=.02+.98*pow(1.-sqrt(1.-b*b),5.); vec3 t=rd*cos(dl)-n*sin(dl),N=n*b-rd*sqrt(1.-b*b),R=reflect(rd,N);
        vec3 c=(seen(t)+arrowRefl(vP,t,.03)*.8)*(1.-F)*mix(1.,.62,smoothstep(.80,.99,b))*1.15+(seen(R)+arrowRefl(vP,R,.03))*F+uSunG.rgb*pow(max(dot(R,KEY),0.),90.)*1.2; col=mix(col,c,res); }
      o=vec4(col*al,al); }`);
}

// ---------- облако росы ----------
// Капли мельче пикселя видны только вместе — как туман. Клубы рвутся тем же вихрем, что несёт отдельные капельки
function cloud(U, n) {
  return mesh(inst(n), U, 2, HEAD + NOISE + PATH + LAMPS + SKY + IRR + WORLD + JET + `in vec3 position; out vec2 vQ; out vec4 vC; out vec4 vK; uniform float uSpume;
    float r1(int i,int k){ return h1(ivec3(i,k,951)); }
    void main(){ int id=gl_InstanceID; const float W=84.; float o=W*(float(id)+r1(id,1))/${n}.,s=floor((uS-${FOOT}-o)/W)*W+o,a=uW-bornAt(s),ff=fastAt(s),wt=wetAt(s)*uSplash*step(0.,s),life=mix(1.1,2.6,ff)*(.6+.7*r1(id,5)); if(a<0.||a>life||wt<.01){ gl_Position=vec4(2,2,2,1); return; }
      float sd=r1(id,2)<.5?-1.:1.,A=jetA(s,sd),q=.10+.80*r1(id,3); vec3 P,T,d0; float bank; pathAt(s,P,T,bank); vec3 S=cross(UP,T),v=launch(s,q,sd,A,T,S,d0)*mix(.75,1.55*(.45+.75*burst(s,sd)),ff)*(.6+.7*r1(id,4)); float k=mix(5.,6.5,r1(id,9)),e=(1.-exp(-k*a))/k;
      vec3 p=P+d0*1.2+v*e+T*mix(.8,4.2,ff)*(1.-exp(-a*2.6))+vec3(-.9,0.,-.25)*a+T*(r1(id,10)-.5)*.5; vec3 w=swirl(p,a); w.y=w.y*.8+.12*a; p+=w; float g=a*(.8+.4*r1(id,7)), r0=mix(.07,.10,ff)+.10*r1(id,6)*r1(id,11)+mix(.40,.52,ff)*(1.-exp(-g*1.7))*(.5+.9*r1(id,12))+.24*g; p.y=max(p.y,P.y+r0*.30);
      vec4 c=uVP*vec4(p,1.),c1=uPrevVP*vec4(p,1.); float pm=uRes.y*.5*length(vec3(uVP[0][1],uVP[1][1],uVP[2][1]))/max(c.w,.05),r=min(r0*pm,uRes.y*.42); vec4 cT=uVP*vec4(p+T*r0,1.); vec2 d=(cT.xy/max(cT.w,.05)-c.xy/max(c.w,.05))*uRes*.5; float len=min(length(d),r)*mix(.5,1.7,ff)*exp(-a*.8); vec2 dr=len>.01?normalize(d):vec2(1,0);      // клуб вытянут вдоль хода: его раздирает потоком
      vec3 rd=normalize(p-uCam); float L=0.; for(int i=0;i<6;i++) L+=uLA[i].w*segO(p,uLA[i].xyz,uLB[i].xyz); float mu=max(dot(rd,normalize(uBody-p)),dot(rd,normalize((uLA[3].xyz+uLB[3].xyz)*.5-p)));
      // рассеянный свет неба, просвет к закату и свет стрелки изнутри облака; снизу и в глубине темнее
      vec3 lit=irr(UP)*.58+around(normalize(vec3(rd.x,.10,rd.z)),5.)*.46+KEYC*pow(max(dot(rd,KEY),0.),5.)*.22+uLamp*uGlow*min(L,8.)*.075*(.7+1.3*pow(max(mu,0.),3.)); lit*=mix(.80,1.08,smoothstep(0.,1.1,p.y-P.y));
      float bu=burst(s,sd),dens=mix(.030+.05*A*q,.020+.24*bu*bu*(.3+.7*r1(id,13)),ff)*pow(.20/r0,1.15); float al=uSpume*wt*dens*smoothstep(0.,mix(.10,.02,ff),a)*pow(1.-a/life,1.3)*smoothstep(.4,2.2,c.w)/(1.+len/(r*2.));
      vQ=position.xy; vK=vec4(c.w,r0,r1(id,8),a); vC=vec4(air(lit,uCam,p,length(p-uCam),rd),al); c.xy+=(dr*position.x*(r+len*.5)+vec2(-dr.y,dr.x)*position.y*r)/uRes*2.*c.w; gl_Position=(al<.0015||c.w<.12)?vec4(2,2,2,1):c; }`,
  HEAD + `in vec2 vQ; in vec4 vC; in vec4 vK; out vec4 o; uniform sampler2D uDepth; uniform highp sampler3D uN3; uniform float uDewK; ${lin}
    void main(){ float q=dot(vQ,vQ); if(q>1.) discard; float z=lin(texelFetch(uDepth,min(ivec2(gl_FragCoord.xy*uDewK),textureSize(uDepth,0)-1),0).x); vec3 u=vec3(vQ*(.10+vK.y*.42),vK.z*9.+vK.w*.12); float n=textureLod(uN3,u+vK.z*3.,0.).w*.55+textureLod(uN3,u*2.7+vK.z*5.,0.).w*.30+textureLod(uN3,u*6.1+vK.z,0.).w*.15;
      float a=vC.a*pow(1.-q,1.4)*smoothstep(.43,.68,n+.13*(1.-q))*2.6*clamp((z-vK.x)/(vK.y*.9)+.6,0.,1.); if(a<.0012) discard; a=min(a,.9); o=vec4(vC.rgb*(.90+.22*n)*a,a); }`);
}
// Облако рисуется в уменьшенный кадр, здесь ложится поверх сцены
const veil = U => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); return mesh(g, U, 0, 'in vec3 position; out vec2 vU; void main(){ vU=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }', 'precision highp float; uniform sampler2D uDew; in vec2 vU; out vec4 o; void main(){ o=texture(uDew,vU); if(o.a<.001) discard; }'); };
export function spray(U, small) { const V = v => ({ value: v }); U.uCopies = V(1); U.uWs = V(.3); U.uSheet = V(1); U.uBg = V(null); U.uDew = V(null); U.uDewK = V(3); U.uMom = V(1); for (const k of ['uJet', 'uTear2', 'uDrop', 'uSpume']) U[k] = V(1); return { sheet: sheet(U, small), drops: drops(U, small ? 30000 : 170000), dew: cloud(U, small ? 700 : 4200), veil: veil(U) }; }
