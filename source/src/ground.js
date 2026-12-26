import * as THREE from 'three';
import { HEAD, MAP, SKY, NOISE, HERO, IRR, LAMPS } from './glsl.js';
import { VOL } from './sand.js';

// Полярная сетка вокруг камеры: плотная вблизи, редкая к горизонту
export function groundGeometry(nr = 580, na = 440) {
  const pos = new Float32Array(nr * na * 3), idx = [];
  for (let j = 0; j < nr; j++) for (let i = 0; i < na; i++) {
    const k = (j * na + i) * 3; pos[k] = i / (na - 1) * 2 - 1; pos[k + 1] = j / (nr - 1);
    if (j < nr - 1 && i < na - 1) { const a = j * na + i; idx.push(a, a + 1, a + na, a + 1, a + na + 1, a + na); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); return g;
}

export function groundMaterial(u) {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, side: THREE.DoubleSide, uniforms: u,
    vertexShader: HEAD + NOISE + MAP + HERO + `
      in vec3 position; out vec3 vP; uniform mat4 viewMatrix,projectionMatrix; uniform vec3 cameraPosition; uniform float uYaw,uSpan; uniform sampler2D uMacro;
      void main(){ float r=.9*pow(800.,position.y)*step(1e-5,position.y); float a=uYaw+position.x*uSpan; vec2 p=cameraPosition.xz+vec2(sin(a),-cos(a))*r;
        float h=0.; vec2 rdir=vec2(sin(a),-cos(a)); float ws=0.; for(int k=-2;k<=2;k++){ vec2 q=p+rdir*r*float(k)*.0075; float w=r<9.?(k==0?1.:0.):3.-abs(float(k)); if(w<=0.) continue; h+=w*(inHero(q)>.5?textureLod(uHH,heroUv(q),0.).x:textureLod(uMacro,mapUv(q),0.).x); ws+=w; } h/=ws;
        // дальний план: пологие чёрные холмы до самого горизонта
        vec2 ee=abs(mapUv(p)-.5); float f=smoothstep(.44,.495,max(ee.x,ee.y)); if(f>0.) h=mix(h,textureLod(uFar,farUv(p),0.).x,f);
        vP=vec3(p.x,h,p.y); gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`,
    fragmentShader: HEAD + NOISE + MAP + SKY + IRR + HERO + LAMPS + `uniform sampler2D uPm; uniform float uS;` + VOL + `
      uniform float uWake,uDust,uWarm;
      in vec3 vP; out vec4 o; uniform vec3 cameraPosition; uniform sampler2D uMacro,uMacroL,uGrain; uniform float uFrame;
      // Зерно без повторов: три случайно сдвинутых и повёрнутых копии на гексагональной сетке
      vec4 grain(vec2 p){
        vec2 q=mat2(1.,0.,-.57735,1.1547)*p*1.35; ivec2 b=ivec2(floor(q)); vec3 t=vec3(fract(q),0.); t.z=1.-t.x-t.y;
        ivec2 c0,c1,c2; vec3 w; if(t.z>0.){ w=t.zyx; c0=b; c1=b+ivec2(0,1); c2=b+ivec2(1,0);} else { w=vec3(-t.z,1.-t.y,1.-t.x); c0=b+1; c1=b+ivec2(1,0); c2=b+ivec2(0,1);} 
        w=pow(w,vec3(5.)); w/=w.x+w.y+w.z; vec2 dx=dFdx(p),dy=dFdy(p); vec4 r=vec4(0);
        for(int i=0;i<3;i++){ ivec2 c=i==0?c0:i==1?c1:c2; float k=i==0?w.x:i==1?w.y:w.z; if(k<.01) continue; float a=h1(ivec3(c,7))*6.2831853; float cs=cos(a),sn=sin(a); mat2 m=mat2(cs,-sn,sn,cs);
          vec4 g=textureGrad(uGrain,m*p+h2(ivec3(c,8)),m*dx,m*dy); g.xy=g.xy*m; r+=g*k; }
        r.xyz/=sqrt(dot(w,w)); return r; }
      // Борозда от нижнего уса, соседние колеи и осыпь; появляется только позади стрелки
      float track(vec2 p,vec4 m){ if(uWake>.5) m.y=-abs(m.y);
        float x=uS-m.x-1.25; float rv=smoothstep(0.,.5,x); if(rv<=0.||abs(m.y)>4.) return 0.;
        float o1=-sign(m.w); float dd=m.y*o1-abs(sin(m.w))*1.22+.12*gn(vec2(m.x*.55,1.),0,3);
        float ld=smoothstep(9.,30.,length(p-cameraPosition.xz)); float r1=gn(vec2(m.x*1.5,dd*2.),0,5)*(1.-.7*ld), r2=ld<1.?gn(vec2(m.x*4.1,dd*6.),0,6)*(1.-ld):0.;   // мельче пикселя — не рисуем, иначе рябит
        float g=-.085*exp(-pow(dd/.16,2.))*(.8+.6*r1)+(.040+.06*r1+.028*r2)*exp(-pow((dd-.32-.14*r2)/(.17+.10*r1),2.));
        float l1=dd+.62+.10*gn(vec2(m.x*.23,4.),0,3), l2=dd+1.42+.16*gn(vec2(m.x*.17,9.),0,3);
        g+=(-.045*exp(-pow(l1/.15,2.))+.020*exp(-pow((l1-.24)/.09,2.)))*(.55+.9*r1)+(-.036*exp(-pow(l2/.20,2.))+.018*exp(-pow((l2+.29)/.11,2.)))*(.55+.9*r1);
        float band=smoothstep(2.0,.6,abs(m.y))*(1.-ld); if(band>0.) g+=band*(.011*gn(vec2(m.y*6.,m.x*.22),0,7)+.007*gn(vec2(m.y*15.,m.x*.5),0,8)+.010*r2);
        return g*rv*smoothstep(75.,35.,length(p-cameraPosition.xz)); }
      float march(vec3 P,vec3 L,float j){ vec3 d=L-P; float l=length(d); d/=l; float mx=min(l*.92,3.2),t=.035,s=1.; float gr=pow(mx/t,.1); t*=mix(1.,gr,j);
        for(int i=0;i<10;i++){ vec2 uv=heroUv(P.xz+d.xz*t); s=min(s,.5+.5*(P.y+d.y*t-textureLod(uHH,uv,0.).y)/(t*.075+.004)); if(s<=0.) break; t*=gr; } s=clamp(s,0.,1.); return s*s*(3.-2.*s); }
      void main(){
        if(vP.y<SEAY-.5){ o=vec4(0.,0.,0.,1.); return; }      // дно под волнами всё равно закрыто водой
        vec2 p=vP.xz; vec3 V=cameraPosition-vP; float dist=length(V); V/=dist; vec2 mu=mapUv(p);
        vec4 mac=texture(uMacro,mu); vec4 mL=texture(uMacroL,mu); vec2 ml=mL.xy; vec2 e=abs(mu-.5); float outm=smoothstep(.44,.495,max(e.x,e.y)); 
        vec4 cv=texture(uCov2,mu); if(outm>0.){ float n=fbm(p/vec2(33.,17.),0,4,471); cv=mix(cv,vec4(smoothstep(-.45,.05,n+.20*fbm(p/3.1,0,3,474))*(.45+.55*smoothstep(-.3,.3,fbm(p/5.,0,3,476)))*smoothstep(2.7,3.7,vP.y-SEAY+.8*n),0.,.5+.5*n,cv.w),outm); } float inl=mix(cv.w,max((vP.y-SEAY)/.0528,-60.),outm);
        if(outm>0.){ vec2 q=farUv(p),e2=vec2(1.2/4096.,0.); vec2 fg=vec2(textureLod(uFar,q+e2.xy,0.).x-textureLod(uFar,q-e2.xy,0.).x,textureLod(uFar,q+e2.yx,0.).x-textureLod(uFar,q-e2.yx,0.).x)/(2.4/4096.*FARS); mac.yz=mix(mac.yz,fg,outm); ml=mix(ml,vec2(.92,.8),outm); }
        vec2 g=mac.yz; float ao=ml.x, sh=ml.y; float hero=0.; vec2 hu=heroUv(p); vec2 he=abs(hu-.5); hero=1.-smoothstep(.44,.49,max(he.x,he.y));
        if(hero>0.){ vec4 H=texture(uHero,hu); g=mix(g,H.xy,hero); ao=mix(ao,H.z*mix(1.,ml.x,.5),hero); sh=mix(sh,H.w*mix(1.,ml.y,.6),hero); }
        vec4 pm=texture(uPm,mu); float x=uS-pm.x-1.25; float ep=.016+dist*.0024; float t0=0.; float swept=0.;
        if(x>0.&&abs(pm.y)<3.2&&dist<60.){ t0=track(p,pm); vec2 q1=p+vec2(ep,0.),q2=p+vec2(0.,ep); vec2 tg=vec2(track(q1,texture(uPm,mapUv(q1)))-t0,track(q2,texture(uPm,mapUv(q2)))-t0)/ep;
          swept=smoothstep(0.,.6,x)*smoothstep(2.3,.8,abs(pm.y)); g=g*(1.-.35*swept)+tg; ao*=1.-.38*smoothstep(0.,-.08,t0); }
        vec4 gr=grain(p/2.5); vec4 g2=texture(uGrain,p.yx/7.9)*vec4(1,1,1,0); float gk=smoothstep(60.,8.,dist);
        vec3 N=normalize(vec3(-g.x-gr.x*1.5*gk-g2.x*.25,1.,-g.y-gr.y*1.5*gk-g2.y*.25)); vec3 Ns=normalize(vec3(-g.x,1.,-g.y));

        // Базальтовый песок: почти чёрный; на гребнях сухой и светлее, во впадинах влажный
        float z1=mL.z*2.-1., z2=mL.w*2.-1.;
        vec3 alb=mix(vec3(.0212,.0250,.0268),vec3(.0268,.0268,.0258),smoothstep(-.1,.5,z1+.4*z2));
        alb*=1.+.50*z1+.35*z2; alb*=mix(.72,1.18,smoothstep(.55,1.,ao));
        alb*=clamp(1.+gr.z*3.4+g2.z*.8,.4,2.);
        alb+=vec3(.150,.158,.162)*gr.w*(.5+.9*smoothstep(-.1,.3,z2));
        alb=mix(alb,alb*vec3(.77,.745,.715),swept*.65); 
        float near=exp(-pow(pm.y/2.8,2.))*smoothstep(0.,3.,x); alb*=mix(vec3(1.),vec3(1.05,1.02,.97),near*.7); alb*=mix(vec3(1.),vec3(1.20,1.,.78),min(uWarm,1.3)*swept*exp(-max(x,0.)*.16)*mix(.35,1.,smoothstep(42.,13.,dist)));
        float wetK=1.,foamG=0.,filmG=0.,wetG=0.; vec4 wakeW=vec4(0);
        // трава: желтоватые кочки, сверху светлее; у воды песок мокрый, тёмный и блестит
        // Под пучками — песок с сухой подстилкой. Вдали пучков уже не видно, и траву заменяет её средний тон: чем положе взгляд, тем меньше между прядями видно песка
        if(cv.x>.003){ float str=gn(p/vec2(.9,.38),0,477)*smoothstep(110.,35.,dist)+.9*gn(p/vec2(3.4,1.5),0,478)*smoothstep(420.,120.,dist), g0=cv.x*(1.+.75*str);
          float lit=smoothstep(.05,.8,g0); alb=mix(alb,alb*.55+vec3(.0085,.0070,.0045),lit*.8); ao*=1.-.30*lit;
          float cvr=(1.-exp(-max(g0,0.)*.22/max(V.y,.045)))*smoothstep(48.,190.,dist)*(.62+.60*clamp(gn(p/vec2(6.3,1.9),0,479)*.9+.4*gn(p/vec2(1.7,.6),0,480)*smoothstep(260.,90.,dist)+.35,0.,1.)); vec3 far=mix(vec3(.031,.029,.020),vec3(.074,.060,.039),clamp(.45+.8*(cv.z-.5)+.35*str+.4*z1,0.,1.)); alb=mix(alb,far,cvr*.72); N=normalize(mix(N,Ns,cvr*.7)); }
        if(inl<26.){ vec3 sw=swash3(p.y,uW2); inl+=.35*gn(p/2.3,0,494)+.14*gn(p/.7,0,495)+.05*gn(p/.17,0,496)*smoothstep(30.,8.,dist); float px=smoothstep(30.,170.,dist);      // намыв: сухо → мокрый блестящий песок → плёнка воды с пеной
          float wet=smoothstep(sw.y+.5+px,sw.y-.5-px,inl); filmG=smoothstep(sw.x+.18+px*.5,sw.x-.30-px*.5,inl); wetG=wet; alb*=mix(1.,.40,wet); ao=mix(ao,1.,wet); N=normalize(mix(N,Ns,wet*.85));
          float in_=sw.x-inl, far=smoothstep(35.,260.,dist), pat=foamPat(p,uW2); vec4 wk=vec4(0); if(pm.x<uS&&abs(pm.y)<9.) wk=wakeS(pm,uS)*max(filmG,.4*wet); wakeW=wk; foamG=clamp(foamK(p,uW2,max(shoreCov(p,inl,sw,pat,px),wk.x*filmG),far,dist)*max(smoothstep(-.35,-.25,in_),step(.02,wk.x*filmG)),0.,1.);
          float old=exp(-pow((inl-sw.y+.5)/.16,2.))*smoothstep(-.1,.4,gn(p/2.7,0,493)); foamG=max(foamG,old*.35*(1.-px)); }

        // Пыль над землёй глушит небо и свет стрелки
        float dsh=1.,dl=1.,db=1.,dk=1.; if(pm.x<uS+3.&&uS-pm.x<XV&&abs(pm.y)<14.){ vec3 dp=vP+vec3(0,.05,0); dsh=.12+.88*exp(-tauS(dp,pm)*.75); dk=exp(-tauS(dp+KEY*1.1,texture(uPm,mapUv(p+KEY.xz*1.1)))*.8); if(uGlow>0.&&uS-pm.x<40.){ float en=smoothstep(40.,26.,uS-pm.x); dl=exp(-tauH(dp)*.95*en); db=exp(-min(tauT(dp,pm),tauH(dp)*1.5+.2)*.95*en); } }
        float NK=max(dot(N,KEY),0.);
        sh*=cloudSh(p);
        vec3 col=alb*(irr(N)*ao*1.12*dsh+KEYC*NK*mix(.16,1.,sh)*1.35*dk);
        // влажный блеск: отражение неба на скользящих углах
        vec3 Rr=reflect(-V,normalize(mix(N,Ns,.55))); Rr.y=abs(Rr.y)+.02; float fr=.020+.55*pow(1.-max(dot(Ns,V),0.),5.); col+=skyPhoto(normalize(Rr),5.)*fr*.105*wetK*ao*mix(.35,1.,sh)*dsh;

        // Стрелка: протяжённые источники + тени от рельефа и камней
        float Lb=uLA[1].w*segN(vP,N,uLA[1].xyz,uLB[1].xyz), Lr=0.; for(int i=0;i<6;i++) if(i!=1) Lr+=uLA[i].w*segN(vP,N,uLA[i].xyz,uLB[i].xyz);
        if(uGlow>0.&&(Lb+Lr)>.010){ float s1=1.,s2=1.;
          if(hero>.5&&(Lb+Lr)>.045){ float j=fract(52.9829189*fract(dot(gl_FragCoord.xy+5.588238*mod(uFrame,64.),vec2(.06711056,.00583715)))); vec3 P=vec3(p.x,textureLod(uHH,hu,0.).x+.006,p.y); s1=march(P,uTip+vec3(0,.10,0),j); s2=march(P,uBody,j); }
          float dA=length(uTip-vP), fr=smoothstep(6.5,1.,dA)*mix(.35,1.,smoothstep(42.,13.,dist));   // вскопанный и освещённый песок у стрелки
          vec3 aw=dot(alb,vec3(.33))*mix(1.17,1.02,smoothstep(1.2,4.5,dA))*mix(vec3(1.05,1.005,.935),vec3(1.135,.985,.845),min(uWarm*fr,1.3)); vec3 LL=uLamp*(Lb*s1*dl+Lr*s2*db); LL*=mix(.6,1.,ao);
          LL*=.20+.80/(1.+dA*dA*.22); col+=aw*LL*uGlow*2.2;
          vec3 hv=normalize(normalize(uBody-vP)+V); col+=uLamp*pow(max(dot(N,hv),0.),26.)*Lr*s2*.010*uGlow; }

        // Воздух: холодная дымка над дальней равниной
        if(wetG>0.){ float rg=mix(.055,.017,filmG); vec3 nw=normalize(vec3(0,1,0)+vec3(-g.x,0.,-g.y)*.25+vec3(gr.x+.5*gn(p/.8,0,501),0.,gr.y+.5*gn(p/.8,0,502))*rg*smoothstep(90.,15.,dist)+(wakeW.w>.004||abs(wakeW.z)>.004?wakeN(wakeW,vec2(texture(uPm,mapUv(p+vec2(.5,0.))).y-pm.y,texture(uPm,mapUv(p+vec2(0.,.5))).y-pm.y)):vec3(0))); vec3 Rf=reflect(-V,nw); Rf.y=abs(Rf.y)+mix(.05,.015,filmG); float F=.022+.978*pow(1.-clamp(dot(nw,V),0.,1.),5.);
          vec3 sk=mirror(vP,normalize(Rf),skyPhoto(normalize(Rf),mix(5.,3.2,filmG)),mix(.09,.030,filmG)); { float up_=smoothstep(.30,.85,V.y); vec3 nr=normalize(nw+vec3(gn(p*3.1+uW2*.5,0,507)+.6*gn(p*8.3-uW2*.8,0,508),0.,gn(p*3.3-uW2*.5,0,509)+.6*gn(p*7.9+uW2*.8,0,510))*.085*up_); sk+=arrowRefl(vP,normalize(reflect(-V,nr)),mix(.060,.026,filmG)+.05*wakeW.w+.05*up_)*mix(1.,.60,up_); } col=mix(col,col*.55+sk*F*mix(.80,1.,filmG)+irr(vec3(0,1,0))*vec3(.010,.013,.012)*filmG,wetG); }      // мокрый песок — зеркало для неба
        if(foamG>0.) col=mix(col,vec3(.90,.92,.93)*(irr(vec3(0,1,0))*.86+skyPhoto(normalize(vec3(-V.x,.35,-V.z)),6.)*.56+KEYC*max(KEY.y,0.)*.35)*(wakeW.x>.01?mix(1.,.78+.42*smoothstep(-.5,.6,gn(p/.055,0,505)+.8*gn(p/.14,0,506)),min(wakeW.x*2.,1.)*smoothstep(26.,8.,dist)):1.),foamG*.88);
        if(dist>330.){ vec2 pu=panUv(normalize(vP-PC)); if(panIn(pu)){ vec4 pn=textureLod(uPnA,pu,uPnL); col=mix(col,pn.rgb/max(pn.a,.01),smoothstep(330.,620.,dist)*smoothstep(.2,.9,pn.a)); } }
        col=air(col,cameraPosition,vP,dist,-V);
        o=enc(col);
      }`,
  });
}
