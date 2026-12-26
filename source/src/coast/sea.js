import * as THREE from 'three';
import { fsMaterial, pass, rt } from '../bake.js';
import { HEAD, NOISE, LAMPS, SKY, IRR } from '../glsl.js';
import { LINES, PANO, PANRAY, SWASH, REFL } from './glsl.js';
import { MIRR } from './mirror.js';
// МОРЕ. Пока без физики: плоскость с рябью, накат рядами и пена у берега. Отражает настоящее небо и утёсы.
export function waves(r) {                                   // повторяющаяся рябь: наклон по x и z, высота
  const t = rt(512, 512, THREE.HalfFloatType, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 8 });
  const m = fsMaterial(NOISE + `in vec2 vUv; out vec4 o; float H(vec2 u){ float s=0.,a=.5,f=4.; vec2 w=vec2(gn(u*3.,3,506),gn(u*3.,3,507))*.05; u+=w; for(int i=0;i<6;i++){ float n=gn(u*vec2(f,f*2.),int(f)*2,500+i); s+=a*(1.-abs(n)*1.6); f*=2.; a*=.47; } return s; }
    void main(){ float e=1./512.; o=vec4(H(vUv+vec2(e,0))-H(vUv-vec2(e,0)),H(vUv+vec2(0,e))-H(vUv-vec2(0,e)),(H(vUv)-.55)*3.4,1.); }`); pass(r, m, t); m.dispose(); r.setRenderTarget(null); return t;
}
// Кружево пены: стенки ячеек. Значения выровнены так, что порог сразу задаёт долю поверхности под пеной
export function foamTile(r) {
  const N = 512, t = rt(N, N, THREE.FloatType), m = fsMaterial(NOISE + `in vec2 vUv; out vec4 o; vec2 F(vec2 p,int per,int sd){ ivec2 b=ivec2(floor(p)); float a=9.,c=9.; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ ivec2 k=b+ivec2(x,y); vec2 q=vec2(k)+.5+(h2(ivec3(((k%per)+per)%per,sd))-.5)*.95-p; float d=length(q); if(d<a){ c=a; a=d; } else if(d<c) c=d; } return vec2(a,c); }
    void main(){ vec2 u=vUv; u+=vec2(fbm(vUv*6.,6,4,601),fbm(vUv*6.,6,4,611))*.055; vec2 a=F(u*9.,9,621),b=F(u*23.+.3,23,622),c=F(u*57.+.7,57,623); float v=(1.-(a.y-a.x)*1.5)*.42+(1.-(b.y-b.x)*1.4)*.36+(1.-(c.y-c.x)*1.3)*.22+.34*fbm(vUv*4.,4,5,631); o=vec4(v); }`); pass(r, m, t); const px = new Float32Array(N * N * 4); r.readRenderTargetPixels(t, 0, 0, N, N, px); r.setRenderTarget(null); m.dispose(); t.dispose();
  const id = new Uint32Array(N * N).map((_, i) => i).sort((a, b) => px[a * 4] - px[b * 4]), out = new Uint8Array(N * N); id.forEach((k, i) => { out[k] = i / (N * N) * 255.99; }); return out;
}
// x, y — клочья тумана, z — кружево пены
export function mistNoise(r) {
  const N = 512, t = rt(N, N, THREE.UnsignedByteType), m = fsMaterial(NOISE + `in vec2 vUv; out vec4 o; void main(){ vec2 w=vec2(fbm(vUv*3.,3,3,521),fbm(vUv*3.,3,3,525))*.16; o=vec4(.5+.62*fbm((vUv+w)*4.,4,6,531),.5+.62*fbm((vUv-w)*5.,5,6,541),0.,1.); }`); pass(r, m, t); const px = new Uint8Array(N * N * 4), f = foamTile(r); r.readRenderTargetPixels(t, 0, 0, N, N, px); m.dispose(); t.dispose(); r.setRenderTarget(null); for (let i = 0; i < N * N; i++) px[i * 4 + 2] = f[i];
  const T = new THREE.DataTexture(px, N, N, THREE.RGBAFormat); Object.assign(T, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: 8, needsUpdate: true }); return T;
}
export function seaGeometry(nr = 640, na = 260) {
  const pos = new Float32Array(nr * na * 3), idx = []; for (let j = 0; j < nr; j++) for (let i = 0; i < na; i++) { const k = (j * na + i) * 3; pos[k] = i / (na - 1) * 2 - 1; pos[k + 1] = j / (nr - 1); if (j < nr - 1 && i < na - 1) { const a = j * na + i; idx.push(a, a + 1, a + na, a + 1, a + na + 1, a + na); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); return g;
}
// Волны прибоя: гребни идут к берегу, на мелководье встают крутой стеной, рассыпаются и докатываются пенным валом
const SURF = `uniform float uW2; uniform vec4 uSea;       // волнение, пена, —, —
  // x — высота, y — место на волне (.5 — гребень, меньше — передняя стена, больше — спина), z — сила волны, w — рассыпалась ли
  vec4 surf(vec2 p,float d,float t,float bend){ float ph=(d+bend)/36.+t/8.6,f=fract(ph),id=floor(ph); float r=fract(sin(id*91.7)*4375.85), g=smoothstep(120.,46.,d)*smoothstep(-3.,20.,d); float q=(f-.5)*(f<.5?7.6:2.7); float up=exp(-q*q)*smoothstep(1.,.78,f);
    float brk=smoothstep(52.,26.,d+10.*sin(p.y*.043+id*2.1)+6.*sin(p.y*.117+id*5.3)); return vec4(up*g*uSea.x*(.95+.45*r)*mix(1.,.36,smoothstep(26.,6.,d)),f,g,brk); }
  float swell(vec2 p,float d,float t){ float a=(min(d,420.)+.25*p.x)/47.+t/9.1+.35*sin(p.y*.013+1.)+.12*sin(p.y*.041); return sin(a*6.2831853)+.45*sin(a*2.17*6.2831853+p.y*.021+2.); }`;
export function seaMaterial(U) {
  return new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, side: THREE.DoubleSide, uniforms: U,
    vertexShader: HEAD + NOISE + LINES + `const float SY=-3.;` + SURF + `in vec3 position; out vec3 vP; out vec2 vD; uniform mat4 viewMatrix,projectionMatrix; uniform vec3 cameraPosition; uniform float uYaw,uSpan;
      void main(){ float v=position.y, r=v<.78?1.1*pow(305.,v/.78):336.*pow(110.,(v-.78)/.22); if(v<.0001) r=.02; float a=uYaw+position.x*uSpan; vec2 p=cameraPosition.xz+vec2(sin(a),-cos(a))*r; float d=lineAt(p).x, bend=9.*gn(p/71.,0,551)+3.*gn(p/19.,0,552); float y=SY; if(r<900.) y+=(surf(p,d,uW2,bend).x+.16*uSea.x*swell(p,d,uW2)*smoothstep(20.,90.,d))*smoothstep(900.,350.,r);
        vP=vec3(p.x,y,p.y); vD=vec2(d,bend); vec4 q=projectionMatrix*viewMatrix*vec4(vP,1.); q.z=min(q.z,q.w*.9999995); gl_Position=q; }`,
    fragmentShader: HEAD + NOISE + SKY + IRR + LINES + PANO + MIRR + PANRAY + LAMPS + SURF + SWASH + REFL + `in vec3 vP; in vec2 vD; out vec4 o; uniform vec3 cameraPosition; uniform sampler2D uWav,uMacro,uFar,uPm,uCl; uniform float uS,uDrift;
      vec4 wv(vec2 p,float s,vec2 dr){ return texture(uWav,p/s+dr*uW2/s); }
      void main(){ vec2 p=vP.xz; vec3 V=cameraPosition-vP; float dist=length(V); V/=dist; float d=dist<900.?lineAt(p).x:vD.x; if(d<-16.&&dist<700.) discard;
        // суша перед водой: дальше сетки рельефа её знает только панорама
        vec4 land=vec4(0); float ld=0.; if(dist>560.) land=panRay(cameraPosition,-V,dist*.99,ld);
        // рябь: мелкая от ветра, средняя и длинная; у берега спокойнее
        float calm=mix(.45,1.,smoothstep(4.,45.,d)); vec4 a=wv(p,3.9,vec2(.50,.18)),b=wv(p.yx*vec2(1.,-1.),11.,vec2(-.6,.45)),c=wv(p,33.,vec2(1.0,.3)),e=wv(p.yx,150.,vec2(1.5,.5)); vec4 a2=wv(p.yx,1.37,vec2(.30,-.22)),a3=wv(p,.46,vec2(-.16,.20)); vec2 g=((a2.yx*.55*smoothstep(34.,5.,dist)+a3.xy*.42*smoothstep(12.,1.5,dist))*mix(.55,1.,smoothstep(1.,20.,d))+a.xy*.60*smoothstep(150.,15.,dist)+vec2(-b.y,b.x)*.80+c.xy*.62+e.yx*.50)*uSea.x*1.55*calm;
        vec4 sf=vec4(0); vec2 dn=vec2(0); if(dist<900.){ sf=surf(p,d,uW2,vD.y); float s0=lineAt(p+vec2(1.,0.)).x,s1=lineAt(p+vec2(0.,1.)).x; dn=vec2(s0-d,s1-d); float z=smoothstep(900.,350.,dist); float hh=surf(p+dn*.6,d+.6,uW2,vD.y).x-surf(p-dn*.6,d-.6,uW2,vD.y).x; float ss=(swell(p+dn,d+1.,uW2)-swell(p-dn,d-1.,uW2))*.5*.42*uSea.x*smoothstep(20.,90.,d); g+=dn*(hh/1.2+ss)*z; }
        // след стрелки на воде
        vec4 pm=vec4(1e6,1e3,0.,0.); vec4 wk=vec4(0); { vec2 mu=mapUv(p),me=abs(mu-.5); if(max(me.x,me.y)<.49){ pm=texture(uPm,mu); if(pm.x<uS&&abs(pm.y)<9.){ wk=wakeS(pm,uS); vec2 ex=vec2(.5,0.); vec3 wn=wakeN(wk,vec2(texture(uPm,mapUv(p+ex.xy)).y-pm.y,texture(uPm,mapUv(p+ex.yx)).y-pm.y)); g-=wn.xz; } } }
        vec3 N=normalize(vec3(-g.x,1.,-g.y)); float nv=max(dot(N,V),0.),F=.02+.98*pow(1.-nv,5.),rough=smoothstep(30.,1100.,dist); F=min(F,mix(.78,.50,rough));
        vec3 R=reflect(-V,N); R.y=abs(R.y)+.035+.15*rough; R=normalize(R); vec3 sky=mirror(vP,R,skyPhoto(R,mix(3.,5.5,rough)),mix(.025,.12,smoothstep(8.,260.,dist)));
        // тело воды: тёмная зелёно-серая, на тонкой стене волны просвечивает
        sky+=arrowRefl(vP,normalize(reflect(-V,N)),mix(.020,.10,smoothstep(10.,140.,dist))+.05*wk.w)*mix(1.,.55,rough);
        vec3 up=irr(vec3(0,1,0)); float thinW=clamp(sf.x*1.5,0.,1.)*smoothstep(.56,.44,sf.y)*smoothstep(.20,.36,sf.y); vec3 body=up*mix(vec3(.030,.043,.039),vec3(.066,.076,.068),smoothstep(30.,2.,d))+up*vec3(.034,.072,.058)*thinW*2.2; sky=mix(sky,vec3(dot(sky,vec3(.2126,.7152,.0722))),.30); { float Lw=0.; for(int i=0;i<6;i++) Lw+=uLA[i].w*segN(vP,vec3(0,1,0),uLA[i].xyz,uLB[i].xyz); body+=uLamp*uGlow*Lw*vec3(.012,.028,.024); }
        vec3 sk2=min(sky,vec3(9.)); vec3 col=mix(body,sk2*vec3(.75,.785,.76),F);
        // дорожка на воде бывает только от солнца, которое видно: не за дымкой, не за тучей и не за скалой
        if(uSunG.w>0.){ float sv=sunSeen(vP)*(1.-textureLod(uCl,envUv(uSunD)+vec2(uDrift,0.),0.).a); vec3 H=normalize(uSunD+V); col+=uSunG.rgb*pow(max(dot(N,H),0.),mix(420.,60.,rough))*mix(2.0,.30,rough)*F*2.1*sv; }
        if(dist<1100.){ float gh=texture(uMacro,mapUv(p)).x; vec2 me=abs(mapUv(p)-.5); if(max(me.x,me.y)>.49) gh=textureLod(uFar,farUv(p),0.).x; float dep=vP.y-gh; { vec3 T=exp(-vec3(1.9,1.15,1.25)*max(dep,0.)*(1.+1./max(V.y+.25,.3))); vec3 bed=vec3(.0105,.0112,.0112)*(up*(1.+.35*wv(p+N.xz*dep*1.5,2.1,vec2(0)).z)+KEYC*max(KEY.y,0.)*.8); col=mix(col,bed*(1.-F)+sk2*vec3(.75,.785,.76)*F,T*.85*step(d,60.)*smoothstep(90.,25.,dist)); } float far=smoothstep(35.,260.,dist),k=smoothstep(1100.,650.,dist);
          float n=wv(p,15.,vec2(.2,.1)).z*.6+.5*gn(p/7.,0,561), pat=foamPat(p,uW2);
          // белый гребень рассыпается кусками; за ним остаётся пена, у берега она лежит ковром
          float tum=sf.w*sf.z*smoothstep(.30,.42,sf.y)*smoothstep(.60,.52,sf.y)*smoothstep(.22,.55,pat+.25*n), wake=sf.w*sf.z*pow(smoothstep(1.02,.52,sf.y),2.2)*step(.52,sf.y);
          float cov=clamp(max(max(smoothstep(34.,2.,d)*carpet(pat)*mix(.56,.50,smoothstep(0.,7.,d)),wake*(.34+.56*pat)),tum*1.15)*uSea.y,0.,1.); cov=max(cov,.05*uSea.y*smoothstep(90.,30.,d)*pat);
          cov=max(cov,step(60.,d)*smoothstep(3.4,.4,dep)*(.55+.5*n)*uSea.y); if(d<14.&&dist<900.) cov=max(cov,shoreCov(p,-d+.35*gn(p/2.3,0,494)+.14*gn(p/.7,0,495),swash3(p.y,uW2),pat,smoothstep(30.,170.,dist))*uSea.y); cov=max(cov,wk.x); float fo=foamK(p,uW2,min(cov,.94),far,dist); fo=max(fo,smoothstep(.35,.85,tum)*(.82+.25*n))*k;
          float L=0.; for(int i=0;i<6;i++) L+=uLA[i].w*segN(vP,vec3(0,1,0),uLA[i].xyz,uLB[i].xyz); float sh=mix(.62,1.,smoothstep(.36,.54,sf.y+.10*n))*(.84+.22*n); sh=mix(1.,sh,smoothstep(0.,9.,d));
          col=mix(col,vec3(.90,.92,.93)*((up*.86+skyPhoto(normalize(vec3(-V.x,.35,-V.z)),6.)*.56)*sh+KEYC*(max(dot(N,KEY),0.)*.35+.02)+uLamp*L*uGlow*.8),clamp(fo,0.,1.)*.93);
          // тонкая вода у кромки — та же плёнка, что на песке: море входит в берег без линии
          float thin=smoothstep(.50,.0,dep)*(1.-fo); vec3 Rf=normalize(vec3(-V.x,abs(V.y)+.015,-V.z)); vec3 film=up*vec3(.012,.016,.015)+(thin>.01?mirror(vP,Rf,skyPhoto(Rf,3.2),.035):vec3(0))*(.022+.978*pow(1.-max(V.y,0.),5.)); col=mix(col,film,thin*.95*step(d,60.)); }
        // редкие барашки вдали
        { float n=wv(p,37.,vec2(.8,.3)).z+.8*wv(p,140.,vec2(1.,.4)).z; col=mix(col,vec3(.70)*up+sky*.25,smoothstep(mix(1.5,.75,clamp(uSea.x-.9,0.,1.)),2.1,n*mix(1.,uSea.x,.7))*.35*smoothstep(120.,260.,d)*smoothstep(3500.,300.,dist)); }
        col=air(col,cameraPosition,vP,min(dist,24000.),-V); if(land.a>.004) col=mix(col,air(land.rgb,cameraPosition,cameraPosition-V*ld,ld,-V),land.a);
        o=enc(col); }` });
}
// Небо за всем: атмосфера, плывущие облака, утёсы панорамы и диск солнца
export function domeMaterial(U) {
  return new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, side: THREE.BackSide, depthWrite: false, uniforms: U,
    vertexShader: HEAD + `in vec3 position; out vec3 vD; uniform mat4 viewMatrix,projectionMatrix; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position=p.xyww; }`,
    fragmentShader: HEAD + SKY + PANO + PANRAY + `in vec3 vD; out vec4 o; uniform vec3 uCam,uSunD,uDisc,uDisc2; uniform sampler2D uAtm,uCl; uniform float uDrift;
      void main(){ vec3 d=normalize(vD); vec2 u=envUv(d); vec2 cu=u+vec2(uDrift,0.); vec4 c=textureLod(uCl,cu,0.); vec3 col=textureLod(uAtm,u,0.).rgb; float m=dot(d,uSunD); col+=(uDisc*smoothstep(.999945,.999988,m)+uDisc2*(exp((m-1.)*2600.)*.22+exp((m-1.)*330.)*.10))*smoothstep(-.004,.004,d.y); col=col*(1.-c.a)+c.rgb;
        // у самого горизонта небо уходит в ту же дымку, что и земля
        float far=9000./(1.+max(d.y,0.)*60.); col=air(col,uCam,uCam+d*far,far*step(-.002,d.y)+1.,d);
        float ds; vec4 l=panRay(uCam,d,9000.,ds); if(l.a>0.) col=mix(col,air(l.rgb,uCam,uCam+d*ds,ds,d),l.a);
        o=enc(col); }` });
}
