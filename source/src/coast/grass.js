import * as THREE from 'three';
import { fsMaterial, pass, rt } from '../bake.js';
import { HEAD, MAP, SKY, IRR, LAMPS } from '../glsl.js';
// ТРАВА: редкие светлые пряди на тёмных песчаных буграх. По гребню длиннее и стоит, к краям короче, реже и стелется.
// Пучки разложены по клеткам 32 м: те, что не в кадре, видеокарта не считает
export function grassMesh(r, U, land, shot, n = 15000) {
  const W = land.cov.width, tmp = rt(W, W, THREE.FloatType), px = new Float32Array(W * W * 4), cp = fsMaterial(`uniform sampler2D uT; out vec4 o; void main(){ o=texelFetch(uT,ivec2(gl_FragCoord.xy),0); }`, { uT: { value: land.cov.texture } }); pass(r, cp, tmp); r.readRenderTargetPixels(tmp, 0, 0, W, W, px); tmp.dispose(); cp.dispose(); r.setRenderTarget(null);
  let sd = 977; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647, S = shot.mapS, cx = shot.mapC.x, cz = shot.mapC.y, cells = new Map(); let got = 0;
  for (let k = 0; k < 900000 && got < n; k++) {
    const u = R(), v = R(), i = (Math.floor(v * W) * W + Math.floor(u * W)) * 4, c = px[i]; if (c < .05 || R() > c) continue; const x = (u - .5) * S + cx, z = (v - .5) * S + cz, d = Math.hypot(x - 5, z - 13); if (d < 17 || R() > Math.exp(-(d - 17) / 70)) continue;
    const top = Math.min(px[i + 1] / .7, 1), len = (.12 + .16 * R() + .34 * R() ** 4) * (.50 + .50 * c) * (.70 + .75 * top), key = Math.floor(x / 32) + ',' + Math.floor(z / 32); if (!cells.has(key)) cells.set(key, { a: [], b: [] }); const q = cells.get(key); q.a.push(x, z, len, R() * 6.283); q.b.push(R(), R(), R(), top); got++; }
  const p = [], q = [], id = [], B = 30, SEG = 3; for (let k = 0; k < B; k++) { const s = [R(), R(), R(), R()], o = p.length / 3; for (let i = 0; i <= SEG; i++) for (const e of i === SEG ? [0] : [-1, 1]) { p.push(e, i / SEG, k / B); q.push(...s); } for (let i = 0; i < SEG; i++) { const m = o + i * 2; if (i < SEG - 1) id.push(m, m + 1, m + 2, m + 1, m + 3, m + 2); else id.push(m, m + 1, m + 2); } }
  const pos = new THREE.BufferAttribute(new Float32Array(p), 3), aR = new THREE.BufferAttribute(new Float32Array(q), 4), ix = new THREE.BufferAttribute(new Uint16Array(id), 1);
  const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: U, side: THREE.DoubleSide,
    vertexShader: HEAD + MAP + `in vec3 position; in vec4 aR,aA,aB; out vec3 vP,vN; out vec4 vT; uniform mat4 viewMatrix,projectionMatrix; uniform vec3 cameraPosition; uniform sampler2D uMacro,uMacroL; uniform float uW2,uTanH; uniform vec2 uRes;
      void main(){ float t=position.y, an=aR.x*6.2831853+aA.w, rad=aR.y*(.10+.42*aB.y*aB.y); vec2 o=vec2(cos(an),sin(an)), base=aA.xy+o*rad; vec4 mc=textureLod(uMacro,mapUv(base),0.); vec2 ml=textureLod(uMacroL,mapUv(base),0.).xy;
        // гребень держит траву стоя, на склоне пряди ложатся вниз и по ветру
        float up=aB.w, h=aA.z*(.35+1.35*aR.z*aR.z*aR.z+.25*aB.y); float gust=sin(uW2*2.1+aA.x*.35+aA.y*.22)*.5+sin(uW2*4.7+aR.w*6.+aA.x)*.22; vec2 dn=-mc.yz/max(length(mc.yz),.05)*min(length(mc.yz)*2.2,1.); vec2 lean=o*(.25+1.05*aR.w*aR.w)*mix(1.25,.75,up)+vec2(-.95,-.30)*(.35+.9*aB.x+.40*gust)*mix(.7,1.,up)+dn*mix(1.1,.3,up);
        float L=length(lean), bend=1./sqrt(1.+L*L*t*t*.9); vec3 p=vec3(base.x,mc.x-.02,base.y)+vec3(lean.x*t*t,t,lean.y*t*t)*bend*h; vec3 tg=normalize(vec3(lean.x*2.*t,1.,lean.y*2.*t)), v=cameraPosition-p; float dist=length(v); vec3 sd=normalize(cross(tg,v/dist));
        // тоньше пикселя не рисуем: вместо этого часть прядей пропускается, и средняя густота остаётся верной
        float w=(.0024+.0020*aR.w)*(1.-t*.82), wm=.0034, px=uTanH*dist/(uRes.y*.5), cov=min(wm/(px*.36),1.); bool off=fract(aR.y*7.31+aB.z*3.7+aR.z*1.9)>cov*1.15+.05; float WW=max(w,px*.33*(1.-t*.6));
        vP=p+sd*position.x*WW; vN=cross(sd,tg); vT=vec4(t,aB.x*.55+aR.z*.45,ml.y,ml.x*mix(.55,1.,up)); gl_Position=off?vec4(2,2,2,1):projectionMatrix*viewMatrix*vec4(vP,1.); }`,
    fragmentShader: HEAD + SKY + IRR + LAMPS + `in vec3 vP,vN; in vec4 vT; out vec4 o; uniform vec3 cameraPosition;
      void main(){ vec3 r=vP-cameraPosition; float d=length(r); r/=d; vec3 N=normalize(vN); if(dot(N,r)>0.) N=-N; vec3 Nu=normalize(N*.75+vec3(0,.8,0)); float big=.5+.5*sin(vP.x*.083+sin(vP.z*.061)*1.7)*sin(vP.z*.071+1.3);
        // от тёмного корня к соломенному кончику; зелёного почти нет
        vec3 straw=mix(vec3(.088,.081,.050),vec3(.232,.196,.130),clamp(vT.y*1.25+big*.35-.28,0.,1.)); vec3 alb=mix(vec3(.018,.016,.010),straw,smoothstep(.0,.62,vT.x)); float ao=mix(.30,1.,smoothstep(0.,.60,vT.x))*vT.w, back=pow(max(dot(r,KEY),0.),3.);
        vec3 c=alb*(irr(Nu)*ao+KEYC*vT.z*cloudSh(vP.xz)*(max(dot(Nu,KEY),0.)*.60+.10+.55*back)*mix(.35,1.,vT.x)); float L=0.; for(int i=0;i<6;i++) L+=uLA[i].w*segO(vP,uLA[i].xyz,uLB[i].xyz); c+=alb*uLamp*L*uGlow*.5*ao; o=enc(air(c,cameraPosition,vP,d,r)); }` });
  const G = new THREE.Group(); G.count = got; for (const { a, b } of cells.values()) { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', pos); g.setAttribute('aR', aR); g.setIndex(ix); g.setAttribute('aA', new THREE.InstancedBufferAttribute(new Float32Array(a), 4)); g.setAttribute('aB', new THREE.InstancedBufferAttribute(new Float32Array(b), 4)); g.instanceCount = a.length / 4;
    let x = 0, z = 0; const m = a.length / 4; for (let i = 0; i < a.length; i += 4) { x += a[i] / m; z += a[i + 1] / m; } g.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, 0, z), 27); G.add(new THREE.Mesh(g, mat)); } G.material = mat; return G;
}
