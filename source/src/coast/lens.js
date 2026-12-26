import * as THREE from 'three';
import { fsMaterial, pass } from '../bake.js';
// КАПЛИ НА ОБЪЕКТИВЕ. Камера попала в брызги — на стекле остаются капли: чуть сползают, преломляют картинку и высыхают за пару секунд.
// Набор капель — функция времени дубля и пути камеры, поэтому перемотка, пауза и рендер дают одно и то же
const N = 36, STEP = 1 / 24, KEEP = 2.8, h = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); }, ss = (a, b, v) => { v = Math.min(Math.max((v - a) / (b - a), 0), 1); return v * v * (3 - 2 * v); };
export class Lens {
  constructor(shot, foot, wet) {
    Object.assign(this, { shot, foot, wet, amount: 1, list: new Float32Array(N * 4) });
    this.m = fsMaterial(`uniform sampler2D uT; uniform vec4 uD[${N}]; uniform int uN; uniform float uAsp,uFine; in vec2 vUv; out vec4 o;
      float hs(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      vec3 S(vec2 u){ return textureLod(uT,clamp(u,.001,.999),0.).rgb; }
      void main(){ vec2 a=vec2(uAsp,1.),p=vUv*a; vec3 c=S(vUv);
        // мелкая морось: крошечные линзочки
        if(uFine>.004){ for(int k=0;k<2;k++){ float g=k==0?34.:61.; vec2 q=p*g,i=floor(q),f=fract(q)-.5; float r1=hs(i+float(k)*7.3),r2=hs(i*1.7+3.1),r3=hs(i*2.3+9.7); if(r1<uFine*.34){ vec2 d=f-(vec2(r2,r3)-.5)*.55; float R=.10+.17*r2*r3,l=length(d)/R,m=smoothstep(1.,.45,l)*smoothstep(0.,.35,1.-r1/(uFine*.34)); if(m>0.) c=mix(c,S(vUv-d/g/a*3.4)*(1.02+.25*smoothstep(-.2,.8,d.y/R)),m*.62); } } }
        for(int i=0;i<uN;i++){ vec4 D=uD[i]; vec2 d=p-D.xy*a; float R=D.z; if(abs(d.x)>R*1.3||abs(d.y)>R*1.7) continue; float s=hs(D.xy*91.); d.y*=d.y>0.?.80:1.06; float an=atan(d.y,d.x); float w=1.+.10*sin(an*2.+s*6.)+.06*sin(an*3.+s*17.); float l=length(d)/(R*w); if(l>=1.) continue;
          // капля вне фокуса: край мягкий, внутри — перевёрнутая размытая картинка
          float m=smoothstep(1.,.58,l)*D.w; vec2 k=-d*(1.5+1.1*l*l)/a, u=D.xy+k; float b=R*.16; vec3 q=(S(u)*2.+S(u+vec2(b,0.)/a)+S(u-vec2(b,0.)/a)+S(u+vec2(0.,b))+S(u-vec2(0.,b)))/6.;
          q*=mix(1.06,.72,smoothstep(.45,1.,l)*smoothstep(-.5,.9,d.y/R))+.16*smoothstep(.35,.9,l)*smoothstep(.2,-.9,d.y/R); c=mix(c,q,m*.70); }
        o=vec4(c,1.); }`, { uT: { value: null }, uD: { value: this.list }, uN: { value: 0 }, uAsp: { value: 1 }, uFine: { value: 0 } });
  }
  // насколько камера сейчас в брызгах: 0…1
  splash(t, e) {
    const S = this.shot, P = S.path, s0 = S.s(t) - this.foot, d = P.data, k0 = Math.round(s0 / P.step); let best = 1e9, k = k0; for (let i = k0 - 26; i <= k0 + 3; i++) { if (i < 0 || i > 1023) continue; const x = d[i * 4] - e.x, z = d[i * 4 + 2] - e.z, q = x * x + z * z; if (q < best) { best = q; k = i; } }
    const back = s0 - k * P.step, side = Math.sqrt(best), up = e.y - d[k * 4 + 1], w = this.wet[Math.min(Math.max(k, 0), 1023) * 2]; return w * ss(-.4, .8, back) * ss(15, 5, back) * ss(2.6 + back * .16, .5, side) * ss(1.9, .5, up);
  }
  update(t, eyeAt, tau = q => q) {
    let n = 0, fine = 0; const L = this.list, k1 = Math.floor(t / STEP);
    for (let k = k1; k > k1 - KEEP / STEP; k--) {
      const q = k * STEP, a = t - q; if (q < 0 || a < 0) continue; const e = this.splash(tau(q), eyeAt(q)) * this.amount; if (e < .01) continue; fine += e * STEP * 1.5 * Math.exp(-a * 1.1);
      for (let j = 0; j < 3 && n < N; j++) { if (h(k, j + 1) > e * .40) continue; const big = h(k, j + 11), life = 1.1 + 1.6 * h(k, j + 21); if (a > life) continue; const r = .006 + .021 * big * big * big, slide = .035 * r / .04 * a * a, x = h(k, j + 31), y = h(k, j + 41); L.set([x, y - slide, r * (1 - .15 * a / life), ss(0, .10, a) * ss(life, life * .40, a)], n++ * 4); }
    }
    this.m.uniforms.uN.value = n; this.m.uniforms.uFine.value = Math.min(fine, 1); return n > 0 || fine > .004;
  }
  // кладёт капли поверх готового кадра в линейном свете
  run(r, post, t, eyeAt, tau) { if (this.amount <= 0 || !this.update(t, eyeAt, tau)) return; const u = this.m.uniforms; u.uT.value = post.hdr.texture; u.uAsp.value = post.hdr.width / post.hdr.height; pass(r, this.m, post.sharp); [post.hdr, post.sharp] = [post.sharp, post.hdr]; }
}
