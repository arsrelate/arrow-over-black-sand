// Офлайн-газодинамика для пыли. swiftc -O dustsim.swift -o dustsim && ./dustsim <папка со scene.json и ground.bin> <куда положить wind.bin> [превью-папка]
import Metal
import Foundation
import ImageIO
import CoreGraphics
let args = CommandLine.arguments, inDir = args[1], outFile = args[2], prev = args.count > 3 ? args[3] : ""
struct Scene: Codable { let org: [Float]; let size: [Float]; let nx: Int; let nz: Int; let wind: [Float]; let timeline: [[Float]]; let events: [[Float]] }
let sc = try JSONDecoder().decode(Scene.self, from: Data(contentsOf: URL(fileURLWithPath: inDir + "/scene.json")))
let dx: Float = sc.size[0] / Float(sc.nx), N = SIMD3<UInt32>(UInt32(sc.nx), UInt32((sc.size[1] / dx).rounded()), UInt32(sc.nz)), cells = Int(N.x) * Int(N.y) * Int(N.z)
let ON = SIMD3<UInt32>(200, 24, 192), VMAX: Float = 18, OUTH: Float = 6   // в файл идут нижние 6 м
struct U { var n: SIMD3<UInt32>; var on: SIMD3<UInt32>; var org: SIMD3<Float>; var aP: SIMD3<Float>; var aT: SIMD3<Float>; var aU: SIMD3<Float>; var tip: SIMD3<Float>; var tipN: SIMD3<Float>; var wind: SIMD2<Float>; var dx: Float; var dt: Float; var t: Float; var eps: Float; var buoy: Float; var aV: Float; var vmax: Float; var pad: Float }
struct Ev { var p: SIMD4<Float>; var n: SIMD4<Float>; var o: SIMD4<UInt32>; var m: SIMD4<Float> }
let src = """
#include <metal_stdlib>
using namespace metal;
struct U { uint3 n; uint3 on; float3 org; float3 aP; float3 aT; float3 aU; float3 tip; float3 tipN; float2 wind; float dx; float dt; float t; float eps; float buoy; float aV; float vmax; float pad; };
struct Ev { float4 p; float4 n; uint4 o; float4 m; };
constexpr sampler S(filter::linear, address::clamp_to_edge, coord::normalized);
#define G constant U& u [[buffer(0)]], const device float* gh [[buffer(1)]]
inline bool solid(int3 c, constant U& u, const device float* gh){ if(c.x<0||c.z<0||c.x>=int(u.n.x)||c.z>=int(u.n.z)) return false; return u.org.y+(float(c.y)+.5)*u.dx < gh[c.z*int(u.n.x)+c.x]; }
inline float3 windAt(float h, constant U& u){ float k=pow(clamp(h*.5,.02,3.),.30); return float3(u.wind.x*k,0,u.wind.y*k); }
inline uint id(uint3 c, constant U& u){ return (c.z*u.n.y+c.y)*u.n.x+c.x; }
kernel void init(texture3d<float,access::write> o [[texture(0)]], G, uint3 c [[thread_position_in_grid]]){
  float3 p=u.org+(float3(c)+.5)*u.dx; float h=p.y-gh[c.z*u.n.x+c.x]; float3 v=windAt(max(h,0.),u);
  // порывистый воздух: вихри от 6 м до 0.8 м, сумма волн случайного направления
  float3 g=0; float A=.95,F=1.05; for(int o_=0;o_<4;o_++){ for(int j=0;j<5;j++){ float q=float(o_*5+j); float3 k=normalize(sin(float3(q*12.99+1.,q*78.23+2.,q*37.72+3.))); float3 e=normalize(cross(k,sin(float3(q*5.1+.7,q*9.7+2.1,q*3.3+4.)))); g+=e*A*sin(dot(p,k)*F*(1.+.13*float(j))+q*1.7); } A*=.62; F*=1.9; }
  v+=g*.42*smoothstep(0.,.8,h); o.write(solid(int3(c),u,gh)?float4(0):float4(v,0),c); }
kernel void adv1(texture3d<float> a [[texture(0)]], texture3d<float,access::write> o [[texture(1)]], G, uint3 c [[thread_position_in_grid]]){
  if(solid(int3(c),u,gh)){ o.write(float4(0),c); return; } float3 n=float3(u.n), p=float3(c)+.5; float k=u.dt/u.dx; float3 v=a.read(c).xyz; float3 m=a.sample(S,(p-.5*k*v)/n).xyz; o.write(a.sample(S,(p-k*m)/n),c); }
kernel void adv2(texture3d<float> a [[texture(0)]], texture3d<float> b [[texture(1)]], texture3d<float,access::write> o [[texture(2)]], G, uint3 c [[thread_position_in_grid]]){
  if(solid(int3(c),u,gh)){ o.write(float4(0),c); return; } float3 n=float3(u.n), p=float3(c)+.5; float k=u.dt/u.dx; float3 v=a.read(c).xyz; float3 m=a.sample(S,(p-.5*k*v)/n).xyz; float3 bp=p-k*m;
  float4 f=b.read(c), r=b.sample(S,(p+k*m)/n), x=f+.5*(a.read(c)-r); int3 q=int3(floor(bp-.5)); float4 lo=1e9,hi=-1e9; for(int i=0;i<8;i++){ int3 w=clamp(q+int3(i&1,(i>>1)&1,i>>2),int3(0),int3(u.n)-1); float4 s=a.read(uint3(w)); lo=min(lo,s); hi=max(hi,s); }
  x=clamp(x,lo,hi); x.w=max(x.w*(1.-.10*u.dt),0.); o.write(x,c); }
kernel void curlK(texture3d<float> a [[texture(0)]], texture3d<float,access::write> o [[texture(1)]], G, uint3 c [[thread_position_in_grid]]){
  int3 p=int3(c), M=int3(u.n)-1;
  #define R(dx_,dy_,dz_) a.read(uint3(clamp(p+int3(dx_,dy_,dz_),int3(0),M))).xyz
  float3 X=R(1,0,0)-R(-1,0,0),Y=R(0,1,0)-R(0,-1,0),Z=R(0,0,1)-R(0,0,-1); float3 w=float3(Y.z-Z.y,Z.x-X.z,X.y-Y.x)*.5/u.dx; o.write(float4(w,length(w)),c); }
kernel void force(texture3d<float> a [[texture(0)]], texture3d<float> w [[texture(1)]], texture3d<float,access::write> o [[texture(2)]], G, uint3 c [[thread_position_in_grid]]){
  if(solid(int3(c),u,gh)){ o.write(float4(0),c); return; } int3 p=int3(c), M=int3(u.n)-1; float4 v=a.read(c);
  #define L(dx_,dy_,dz_) w.read(uint3(clamp(p+int3(dx_,dy_,dz_),int3(0),M))).w
  float3 g=float3(L(1,0,0)-L(-1,0,0),L(0,1,0)-L(0,-1,0),L(0,0,1)-L(0,0,-1)); float gl=length(g); if(gl>1e-4){ float3 f=u.eps*u.dx*cross(g/gl,w.read(c).xyz); f*=min(1.,60./max(length(f),1e-3)); v.xyz+=f*u.dt; }
  #define A6(dx_,dy_,dz_) ({ int3 q=clamp(p+int3(dx_,dy_,dz_),int3(0),M); solid(q,u,gh)?v.xyz:a.read(uint3(q)).xyz; })
  v.xyz=mix(v.xyz,(A6(1,0,0)+A6(-1,0,0)+A6(0,1,0)+A6(0,-1,0)+A6(0,0,1)+A6(0,0,-1))/6.,.05);
  float h=u.org.y+(float(c.y)+.5)*u.dx-gh[c.z*u.n.x+c.x]; v.y-=u.buoy*min(v.w,2.5)*u.dt; if(h<.22) v.xz*=1.-3.*u.dt;
  float3 e=min(float3(c),float3(u.n)-1.-float3(c)); float b=min(min(e.x,e.z),float(u.n.y)-1.-float(c.y)); v.xyz=mix(v.xyz,windAt(max(h,0.),u),(1.-smoothstep(0.,14.,b))*.25); o.write(v,c); }
kernel void puff(texture3d<float,access::read_write> a [[texture(0)]], G, constant Ev& e [[buffer(2)]], uint3 i [[thread_position_in_grid]]){
  uint3 c=i+e.o.xyz; if(any(c>=u.n)||solid(int3(c),u,gh)) return; float3 p=u.org+(float3(c)+.5)*u.dx; float3 r=p-e.p.xyz; float d2=dot(r,r)/(e.p.w*e.p.w); float w=exp(-d2*1.4); if(w<.02) return;
  float4 v=a.read(c); float3 rad=r/max(length(r),.02); float3 tgt=e.n.xyz*e.n.w+rad*e.n.w*.22; v.xyz=mix(v.xyz,tgt,w*(1.-exp(-u.dt/.018))); v.w+=e.m.x*w*u.dt; a.write(v,c); }
kernel void arrow(texture3d<float,access::read_write> a [[texture(0)]], G, constant Ev& e [[buffer(2)]], uint3 i [[thread_position_in_grid]]){
  uint3 c=i+e.o.xyz; if(any(c>=u.n)||solid(int3(c),u,gh)) return; float3 p=u.org+(float3(c)+.5)*u.dx, r=p-u.aP; float3 B=cross(u.aT,u.aU); float x=dot(r,u.aT)-1.0,y=dot(r,u.aU),z=dot(r,B);
  float ch=max(abs(x+abs(y))-.30,max(abs(y)-1.35,0.)), sh=max(abs(y)-.32,max(x+.4,-x-1.4)); float d=max(min(ch,sh),abs(z)-.16); float w=1.-smoothstep(0.,.22,d); if(w<=0.) return;
  float4 v=a.read(c); v.xyz=mix(v.xyz,u.aT*u.aV*.55,w*(1.-exp(-u.dt/.05))); a.write(v,c); }
kernel void divg(texture3d<float> a [[texture(0)]], G, device float* D [[buffer(2)]], uint3 c [[thread_position_in_grid]]){
  int3 p=int3(c), M=int3(u.n)-1;
  #define VV(o_) ({ int3 q=clamp(p+o_,int3(0),M); solid(q,u,gh)?float3(0):a.read(uint3(q)).xyz; })
  float3 l=VV(int3(-1,0,0)),r=VV(int3(1,0,0)),d=VV(int3(0,-1,0)),t=VV(int3(0,1,0)),b=VV(int3(0,0,-1)),f=VV(int3(0,0,1)); D[id(c,u)]=.5*(r.x-l.x+t.y-d.y+f.z-b.z)*u.dx/u.dt; }
kernel void sor(G, device float* P [[buffer(2)]], const device float* D [[buffer(3)]], constant uint& col [[buffer(4)]], uint3 g [[thread_position_in_grid]]){
  uint3 c=uint3(g.x*2+((g.y+g.z+col)&1),g.y,g.z); if(c.x>=u.n.x||solid(int3(c),u,gh)) return; uint i=id(c,u); float pc=P[i], s=0; int3 p=int3(c); 
  const int3 O[6]={int3(1,0,0),int3(-1,0,0),int3(0,1,0),int3(0,-1,0),int3(0,0,1),int3(0,0,-1)}; for(int k=0;k<6;k++){ int3 q=p+O[k]; if(q.y<0) s+=pc; else if(any(q<0)||any(q>=int3(u.n))) s+=0; else if(solid(q,u,gh)) s+=pc; else s+=P[id(uint3(q),u)]; }
  P[i]=mix(pc,(s-D[i])/6.,1.72); }
kernel void proj(texture3d<float> a [[texture(0)]], texture3d<float,access::write> o [[texture(1)]], G, const device float* P [[buffer(2)]], uint3 c [[thread_position_in_grid]]){
  if(solid(int3(c),u,gh)){ o.write(float4(0),c); return; } float pc=P[id(c,u)]; int3 p=int3(c);
  #define PP(o_) ({ int3 q=p+o_; q.y<0?pc:(any(q<0)||any(q>=int3(u.n)))?0.f:solid(q,u,gh)?pc:P[id(uint3(q),u)]; })
  float4 v=a.read(c); v.xyz-=.5*u.dt/u.dx*float3(PP(int3(1,0,0))-PP(int3(-1,0,0)),PP(int3(0,1,0))-PP(int3(0,-1,0)),PP(int3(0,0,1))-PP(int3(0,0,-1))); float m=length(v.xyz); if(m>30.) v.xyz*=30./m; o.write(v,c); }
kernel void outK(texture3d<float> a [[texture(0)]], G, device uchar* O [[buffer(2)]], uint3 c [[thread_position_in_grid]]){
  float3 q=(float3(c)+.5)/float3(u.on), e=.25/float3(u.on); float yk=u.pad/(float(u.n.y)*u.dx); q.y*=yk; e.y*=yk; float3 v=0; for(int i=0;i<8;i++) v+=a.sample(S,q+e*(float3(i&1,(i>>1)&1,i>>2)*2.-1.)).xyz*.125;
  float3 P=u.org+q*float3(u.n)*u.dx; uint2 g2=min(uint2(q.xz*float2(u.n.xz)),u.n.xz-1); v-=windAt(max(P.y-gh[g2.y*u.n.x+g2.x],0.),u); float m=length(v); v*=smoothstep(.10,.30,m);
  float3 k=clamp(v/u.vmax,-1.,1.); k=128.+127.*sign(k)*sqrt(abs(k)); uint i=((c.z*u.on.y+c.y)*u.on.x+c.x)*3; for(int j=0;j<3;j++) O[i+j]=uchar(clamp(k[j]+.5,0.,255.)); }
kernel void prevK(texture3d<float> a [[texture(0)]], G, device uchar* O [[buffer(2)]], uint2 c [[thread_position_in_grid]]){ float s=0,m=0; for(uint y=0;y<u.n.y;y++){ float4 v=a.read(uint3(c.x,y,c.y)); s+=v.w; m=max(m,length(v.xyz)); } uint i=(c.y*u.n.x+c.x)*4; float g=gh[c.y*u.n.x+c.x]*20.+45.; O[i]=uchar(clamp(g*.5+255.*(1.-exp(-s*.12)),0.,255.)); O[i+1]=uchar(clamp(g*.5+200.*(1.-exp(-s*.12)),0.,255.)); O[i+2]=uchar(clamp(g*.6+m*14.,0.,255.)); O[i+3]=255; }
"""
let dev = MTLCreateSystemDefaultDevice()!, q = dev.makeCommandQueue()!, opt = MTLCompileOptions(); opt.fastMathEnabled = true
let lib = try dev.makeLibrary(source: src, options: opt)
func K(_ n: String) -> MTLComputePipelineState { try! dev.makeComputePipelineState(function: lib.makeFunction(name: n)!) }
let kInit = K("init"), kA1 = K("adv1"), kA2 = K("adv2"), kC = K("curlK"), kF = K("force"), kP = K("puff"), kArr = K("arrow"), kD = K("divg"), kS = K("sor"), kPr = K("proj"), kO = K("outK"), kV = K("prevK")
func T3() -> MTLTexture { let d = MTLTextureDescriptor(); d.textureType = .type3D; d.pixelFormat = .rgba16Float; d.width = Int(N.x); d.height = Int(N.y); d.depth = Int(N.z); d.usage = [.shaderRead, .shaderWrite]; d.storageMode = .private; return dev.makeTexture(descriptor: d)! }
var A = T3(), B = T3(), C = T3(); let W = T3()
let gd = try Data(contentsOf: URL(fileURLWithPath: inDir + "/ground.bin")), gh = gd.withUnsafeBytes { dev.makeBuffer(bytes: $0.baseAddress!, length: gd.count, options: .storageModeShared)! }
let P = dev.makeBuffer(length: cells * 4, options: .storageModePrivate)!, D = dev.makeBuffer(length: cells * 4, options: .storageModePrivate)!
let outLen = Int(ON.x * ON.y * ON.z) * 3, O = dev.makeBuffer(length: outLen, options: .storageModeShared)!, V = dev.makeBuffer(length: sc.nx * sc.nz * 4, options: .storageModeShared)!
let tl = sc.timeline
func arrowAt(_ t: Float) -> ([Float], Float) { var lo = 0, hi = tl.count - 1; while hi - lo > 1 { let m = (lo + hi) / 2; if tl[m][0] <= t { lo = m } else { hi = m } }; let a = tl[lo], b = tl[hi], d = max(b[0] - a[0], 1e-5), k = min(max((t - a[0]) / d, 0), 1); return (zip(a, b).map { $0 + ($1 - $0) * k }, min((b[1] - a[1]) / d, 34)) }
let dt: Float = 1 / 80, t0 = (sc.events.map { $0[0] }.min() ?? 0) - 0.35, tEnd = tl.last![0], launch = sc.events.map { $0[0] }.max()!
var u = U(n: N, on: ON, org: SIMD3(sc.org[0], sc.org[1], sc.org[2]), aP: .zero, aT: .zero, aU: .zero, tip: .zero, tipN: .zero, wind: SIMD2(sc.wind[0], sc.wind[1]), dx: dx, dt: dt, t: t0, eps: 0.55, buoy: 0.9, aV: 0, vmax: VMAX, pad: OUTH)
func grp(_ e: MTLComputeCommandEncoder, _ k: MTLComputePipelineState, _ tx: [MTLTexture], _ bf: [MTLBuffer], _ size: MTLSize) { e.setComputePipelineState(k); for (i, t) in tx.enumerated() { e.setTexture(t, index: i) }; e.setBytes(&u, length: MemoryLayout<U>.stride, index: 0); e.setBuffer(gh, offset: 0, index: 1); for (i, b) in bf.enumerated() { e.setBuffer(b, offset: 0, index: 2 + i) }; let w = k.threadExecutionWidth; e.dispatchThreads(size, threadsPerThreadgroup: MTLSize(width: min(w, size.width), height: 4, depth: 4)) }
let full = MTLSize(width: Int(N.x), height: Int(N.y), depth: Int(N.z)), half = MTLSize(width: (Int(N.x) + 1) / 2, height: Int(N.y), depth: Int(N.z))
do { let c = q.makeCommandBuffer()!, bl = c.makeBlitCommandEncoder()!; bl.fill(buffer: P, range: 0..<cells * 4, value: 0); bl.endEncoding(); let e = c.makeComputeCommandEncoder()!; grp(e, kInit, [A], [], full); e.endEncoding(); c.commit(); c.waitUntilCompleted() }
var times: [Float] = [], nextOut = t0 + 0.05, step = 0, out = Data(), nPrev = 0; let start = Date()
FileManager.default.createFile(atPath: outFile, contents: nil); let fh = FileHandle(forWritingAtPath: outFile)!
print("grid", N, "cells", cells, "t", t0, "->", tEnd, "events", sc.events.count)
while u.t < tEnd {
  let (a, v) = arrowAt(u.t); u.aP = SIMD3(a[2], a[3], a[4]); u.aT = SIMD3(a[5], 0, a[6]); u.aU = SIMD3(a[7], a[8], a[9]); u.aV = v
  let c = q.makeCommandBuffer()!, e = c.makeComputeCommandEncoder()!
  // порывы: струя живёт ~0.07 c, слабые укрупняем до размера сетки, сохраняя импульс
  for ev in sc.events where u.t >= ev[0] && u.t < ev[0] + 0.07 {
    let r0 = ev[8], big = ev[11] < 0.5, R = max(r0 * (big ? 1.7 : 1.5), 0.17), f = min(1, pow(r0 * 1.7 / R, 1.2)); let age = u.t - ev[0], sp = ev[7] * (big ? 0.95 : 0.8) * f
    var E = Ev(p: SIMD4(ev[1] + ev[4] * sp * age * 0.6, ev[2] + ev[5] * sp * age * 0.6, ev[3] + ev[6] * sp * age * 0.6, R), n: SIMD4(ev[4], ev[5], ev[6], sp), o: .zero, m: SIMD4(ev[10] * (big ? 22 : 9), 0, 0, 0)); let b = R * 2.2, o = (SIMD3(E.p.x, E.p.y, E.p.z) - u.org - SIMD3(repeating: b)) / dx, w = Int(2 * b / dx) + 2
    if o.x < 0 || o.z < 0 { continue }; E.o = SIMD4(UInt32(max(o.x, 0)), UInt32(max(o.y, 0)), UInt32(max(o.z, 0)), 0); e.setBytes(&E, length: MemoryLayout<Ev>.stride, index: 2); e.setComputePipelineState(kP); e.setTexture(A, index: 0); e.setBytes(&u, length: MemoryLayout<U>.stride, index: 0); e.setBuffer(gh, offset: 0, index: 1); e.dispatchThreads(MTLSize(width: w, height: w, depth: w), threadsPerThreadgroup: MTLSize(width: 8, height: 4, depth: 4))
  }
  do { let o = (u.aP - u.org - SIMD3(repeating: 4)) / dx; if o.x > -30, o.z > -30, o.x < Float(N.x), o.z < Float(N.z) { var E = Ev(p: .zero, n: .zero, o: SIMD4(UInt32(max(o.x, 0)), UInt32(max(o.y, 0)), UInt32(max(o.z, 0)), 0), m: .zero); e.setBytes(&E, length: MemoryLayout<Ev>.stride, index: 2); e.setComputePipelineState(kArr); e.setTexture(A, index: 0); e.setBytes(&u, length: MemoryLayout<U>.stride, index: 0); e.setBuffer(gh, offset: 0, index: 1); e.dispatchThreads(MTLSize(width: 80, height: 60, depth: 80), threadsPerThreadgroup: MTLSize(width: 8, height: 4, depth: 4)) } }
  grp(e, kC, [A, W], [], full); grp(e, kF, [A, W, B], [], full); grp(e, kD, [B], [D], full)
  for i in 0..<44 { var col = UInt32(i & 1); e.setBytes(&col, length: 4, index: 4); grp(e, kS, [], [P, D], half) }
  grp(e, kPr, [B, A], [P], full); grp(e, kA1, [A, B], [], full); grp(e, kA2, [A, B, C], [], full)
  let write = u.t >= nextOut; if write { grp(e, kO, [C], [O], MTLSize(width: Int(ON.x), height: Int(ON.y), depth: Int(ON.z))) }
  let pv = !prev.isEmpty && step % 60 == 0; if pv { e.setComputePipelineState(kV); e.setTexture(C, index: 0); e.setBytes(&u, length: MemoryLayout<U>.stride, index: 0); e.setBuffer(gh, offset: 0, index: 1); e.setBuffer(V, offset: 0, index: 2); e.dispatchThreads(MTLSize(width: Int(N.x), height: Int(N.z), depth: 1), threadsPerThreadgroup: MTLSize(width: 16, height: 16, depth: 1)) }
  e.endEncoding(); c.commit(); c.waitUntilCompleted(); if let er = c.error { print(er); exit(1) }
  if write { fh.write(Data(bytesNoCopy: O.contents(), count: outLen, deallocator: .none)); times.append(u.t); nextOut += u.t > 5.4 && u.t < launch ? 0.05 : 0.10 }
  if pv { let cs = CGColorSpaceCreateDeviceRGB(), cx = CGContext(data: V.contents(), width: Int(N.x), height: Int(N.z), bitsPerComponent: 8, bytesPerRow: Int(N.x) * 4, space: cs, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!; let dst = CGImageDestinationCreateWithURL(URL(fileURLWithPath: String(format: "%@/p%03d.jpg", prev, nPrev)) as CFURL, "public.jpeg" as CFString, 1, nil)!; CGImageDestinationAddImage(dst, cx.makeImage()!, nil); CGImageDestinationFinalize(dst); nPrev += 1 }
  swap(&A, &C); u.t += dt; step += 1; if step % 100 == 0 { print(String(format: "t %.2f  шаг %d  %.0f с", u.t, step, Date().timeIntervalSince(start))); fflush(stdout) }
}
fh.closeFile(); let meta: [String: Any] = ["times": times.map { Double($0) }, "n": [Int(ON.x), Int(ON.y), Int(ON.z)], "vmax": Double(VMAX), "org": sc.org.map { Double($0) }, "size": [Double(sc.size[0]), Double(OUTH), Double(sc.size[2])], "wind": sc.wind.map { Double($0) }]
try JSONSerialization.data(withJSONObject: meta).write(to: URL(fileURLWithPath: outFile + ".json")); print("frames", times.count, "MB", times.count * outLen / 1_000_000, String(format: "%.0f с", Date().timeIntervalSince(start)))
