import * as THREE from 'three';
import { HEAD, PATH, MAP, HERO, IRR, SKY, LAMPS } from './glsl.js';
import { stone } from './rocks.js';
// Камешки и комья из-под уса: настоящая баллистика, вращение, один отскок, потом лежат на песке.
// Всё — функция мирового времени, поэтому в замедлении они зависают в воздухе.
export function stonesMesh(u, n = 4200) {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', stone(1, 13, .34));
  const a = new Float32Array(n * 4), b = new Float32Array(n * 4), c = new Float32Array(n * 4); let sd = 4242; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < n * 4; i++) { a[i] = R(); b[i] = R(); c[i] = R(); }
  g.setAttribute('aA', new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute('aB', new THREE.InstancedBufferAttribute(b, 4)); g.setAttribute('aC', new THREE.InstancedBufferAttribute(c, 4)); g.instanceCount = n;
  const m = new THREE.Mesh(g, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: u, side: THREE.DoubleSide,
    vertexShader: HEAD + PATH + MAP + HERO + `in vec3 position; in vec4 aA,aB,aC; out vec3 vP; out vec2 vT; uniform mat4 viewMatrix,projectionMatrix; uniform float uS,uW,uV0,uLaunch,uWake; uniform sampler2D uBirth; uniform sampler3D uN3;
      const float W=74.;
      mat3 rot(vec3 k,float a){ float c=cos(a),s=sin(a),q=1.-c; return mat3(c+k.x*k.x*q,k.y*k.x*q+k.z*s,k.z*k.x*q-k.y*s,k.x*k.y*q-k.z*s,c+k.y*k.y*q,k.z*k.y*q+k.x*s,k.x*k.z*q+k.y*s,k.y*k.z*q-k.x*s,c+k.z*k.z*q); }
      void main(){
        float o=aA.x*W; float s=floor((uS-1.35-o)/W)*W+o; float a=uW-texture(uBirth,vec2(((s+1.35)/uPathStep+.5)/1024.,.5)).x;
        vec3 P,T; float bank; pathAt(s,P,T,bank); vec3 S=cross(vec3(0,1,0),T); float side=-sin(bank); if(uWake>.5) side*=sign(aC.w-.5);
        // вылетают порциями — там же, где пыль бьёт столбом; при выстреле — залпом
        float b0=textureLod(uN3,vec3(s*.043,.37,.11),0.).g; float shot=exp(-pow((s-uLaunch-.6)/2.2,2.)); float hit=step(aA.y,.30+.9*smoothstep(.38,.72,b0)+.35*shot);
        float big=pow(aA.z,9.); float size=mix(.005,.019,aA.w*aA.w)+.058*big; float e=pow(aB.x,1.6)*(1.+.45*shot);
        vec3 v=S*side*(.7+6.4*e*aB.y)+S*(aB.z-.5)*2.6+vec3(0,1,0)*(1.1+6.6*e*(.35+.65*aB.w))+T*uV0*(.06+.46*aC.x*aC.x); v*=mix(1.,.72,big);
        vec3 p0=P+S*side*1.2+T*(aC.y-.5)*.7+S*(aC.x-.5)*.3; p0.y+=.03;
        float G=9.8, t1=2.*v.y/G; vec3 p; float spin;
        float k=.35; vec3 hv=vec3(v.x,0,v.z);
        if(a<t1){ p=p0+hv*(1.-exp(-k*a))/k; p.y=p0.y+v.y*a-.5*G*a*a; spin=a; }
        else { vec3 l=p0+hv*(1.-exp(-k*t1))/k; float r=.32, t2=2.*v.y*r/G, q=a-t1; vec3 h2=hv*.38; float qm=min(q,t2); p=l+h2*qm; p.y=p0.y+max(0.,v.y*r*qm-.5*G*qm*qm); float roll=max(q-t2,0.); p+=h2*.35*(1.-exp(-roll*4.))/4.; spin=t1+qm*.8+(1.-exp(-roll*4.))*.12; 
          float gr=inHero(p.xz)>.5?textureLod(uHH,heroUv(p.xz),0.).x:P.y; p.y=mix(p.y,gr+size*.35,smoothstep(0.,.12,q)*(q<t2?0.:1.)+(q<t2?smoothstep(0.,t2,q)*.8:0.)); }
        float on=hit*step(0.,s)*step(0.0,a)*step(a,1e2)*smoothstep(0.,.015,a);
        vec3 ax=normalize(aC.yzw-.5+1e-3); vec3 q=rot(ax,spin*(9.+34.*aC.w)*(aC.z>.5?1.:-1.))*(position*vec3(1.35,.70+.35*aC.z,.95))*size*on;
        vP=p+q; vT=vec2(aB.w,aA.w); gl_Position=on>0.?projectionMatrix*viewMatrix*vec4(vP,1.):vec4(2,2,2,1); }`,
    fragmentShader: HEAD + SKY + IRR + LAMPS + `in vec3 vP; in vec2 vT; out vec4 o; uniform vec3 cameraPosition;
      void main(){ vec3 N=normalize(cross(dFdx(vP),dFdy(vP))),V=normalize(cameraPosition-vP); if(dot(N,V)<0.) N=-N;
        vec3 alb=mix(vec3(.0215,.021,.0205),vec3(.079,.070,.059),vT.x*vT.x); alb=mix(alb,vec3(.160,.155,.146),step(.88,vT.x));
        float L=0.; for(int i=0;i<6;i++) L+=uLA[i].w*segN(vP,N,uLA[i].xyz,uLB[i].xyz);
        vec3 c=alb*(irr(N)*.95+KEYC*max(dot(N,KEY),0.)*1.2+uLamp*L*uGlow*1.45); o=enc(c); }` }));
  m.frustumCulled = false; return m;
}
