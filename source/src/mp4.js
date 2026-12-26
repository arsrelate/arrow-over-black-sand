// Кадры холста -> MP4: кодирует видеокарта (WebCodecs), контейнер собираем сами
const u32 = v => [v >>> 24 & 255, v >>> 16 & 255, v >>> 8 & 255, v & 255], u16 = v => [v >>> 8 & 255, v & 255], str = s => [...s].map(c => c.charCodeAt(0));
const box = (type, ...parts) => { const b = parts.map(p => p instanceof Uint8Array ? p : new Uint8Array(p)), n = 8 + b.reduce((a, x) => a + x.length, 0), o = new Uint8Array(n); o.set([...u32(n), ...str(type)]); let k = 8; for (const x of b) { o.set(x, k); k += x.length; } return o; };
const full = (type, v, flags, ...p) => box(type, [v, flags >> 16 & 255, flags >> 8 & 255, flags & 255], ...p), table = (n, f, w) => { const o = new Uint8Array(n * w); for (let i = 0; i < n; i++) o.set(f(i), i * w); return o; };
export async function videoSupport(w, h, fps, codec) {
  const bits = w * h * fps * (codec === 'hevc' ? .24 : .36), list = codec === 'hevc' ? ['hvc1.1.6.L153.B0', 'hvc1.1.6.L156.B0', 'hvc1.1.6.L183.B0'] : ['avc1.640033', 'avc1.640034', 'avc1.64003C', 'avc1.64003E'];
  for (const c of list) { const cfg = { codec: c, width: w, height: h, framerate: fps, bitrate: Math.min(Math.round(bits), 240e6), bitrateMode: 'variable', latencyMode: 'quality', hardwareAcceleration: 'prefer-hardware', ...(codec === 'hevc' ? {} : { avc: { format: 'avc' } }) }; try { const s = await VideoEncoder.isConfigSupported(cfg); if (s.supported) return cfg; } catch { /* следующий уровень */ } }
  return null;
}
export class Mp4 {
  constructor(cfg, fps) {
    this.cfg = cfg; this.fps = fps; this.s = []; this.err = null; this.n = 0;
    this.enc = new VideoEncoder({ output: (c, m) => { if (m?.decoderConfig?.description) this.desc = new Uint8Array(m.decoderConfig.description.slice ? m.decoderConfig.description.slice(0) : m.decoderConfig.description); const d = new Uint8Array(c.byteLength); c.copyTo(d); this.s.push({ d, key: c.type === 'key', pts: Math.round(c.timestamp * fps / 1e6) }); }, error: e => { this.err = e; } });
    this.enc.configure(cfg);
  }
  async add(canvas) { if (this.err) throw this.err; const f = new VideoFrame(canvas, { timestamp: Math.round(this.n * 1e6 / this.fps), duration: Math.round(1e6 / this.fps) }); this.enc.encode(f, { keyFrame: this.n % Math.round(this.fps) === 0 }); f.close(); this.n++; while (this.enc.encodeQueueSize > 4) await new Promise(r => setTimeout(r, 4)); }
  async end() {
    await this.enc.flush(); if (this.err) throw this.err; const { width: w, height: h } = this.cfg, S = this.s, n = S.length, ts = this.fps * 512, dt = 512, dur = n * dt, hevc = this.cfg.codec.startsWith('hv');
    const lo = Math.min(...S.map((x, i) => x.pts - i)), cts = S.map((x, i) => (x.pts - i - lo) * dt), moved = cts.some(v => v), mat = [...u32(65536), ...Array(12).fill(0), ...u32(65536), ...Array(12).fill(0), ...u32(0x40000000)];
    const vis = box(hevc ? 'hvc1' : 'avc1', [0, 0, 0, 0, 0, 0, 0, 1], Array(16).fill(0), u16(w), u16(h), u32(0x480000), u32(0x480000), u32(0), u16(1), Array(32).fill(0), u16(24), [255, 255], box(hevc ? 'hvcC' : 'avcC', this.desc), box('colr', str('nclx'), u16(1), u16(1), u16(1), [0]));
    const keys = S.map((x, i) => x.key ? i + 1 : 0).filter(Boolean), ftyp = box('ftyp', str('isom'), u32(512), str('isomiso2'), str(hevc ? 'hvc1' : 'avc1'), str('mp41'));
    const moov = off => box('moov', full('mvhd', 0, 0, u32(0), u32(0), u32(ts), u32(dur), u32(65536), u16(256), Array(10).fill(0), mat, Array(24).fill(0), u32(2)),
      box('trak', full('tkhd', 0, 3, u32(0), u32(0), u32(1), u32(0), u32(dur), Array(8).fill(0), Array(8).fill(0), mat, u32(w * 65536), u32(h * 65536)),
        box('mdia', full('mdhd', 0, 0, u32(0), u32(0), u32(ts), u32(dur), u16(0x55c4), u16(0)), full('hdlr', 0, 0, u32(0), str('vide'), Array(12).fill(0), str('Relate'), [0]),
          box('minf', full('vmhd', 0, 1, Array(8).fill(0)), box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))),
            box('stbl', full('stsd', 0, 0, u32(1), vis), full('stts', 0, 0, u32(1), u32(n), u32(dt)), ...(moved ? [full('ctts', 0, 0, u32(n), table(n, i => [...u32(1), ...u32(cts[i])], 8))] : []), full('stss', 0, 0, u32(keys.length), table(keys.length, i => u32(keys[i]), 4)),
              full('stsc', 0, 0, u32(1), u32(1), u32(n), u32(1)), full('stsz', 0, 0, u32(0), u32(n), table(n, i => u32(S[i].d.length), 4)), full('stco', 0, 0, u32(1), u32(off)))))));
    const head = moov(0).length, total = S.reduce((a, x) => a + x.d.length, 8); if (total > 4e9) throw new Error('The file is over 4 GB, lower the quality');
    return new Blob([ftyp, moov(ftyp.length + head + 8), new Uint8Array([...u32(total), ...str('mdat')]), ...S.map(x => x.d)], { type: 'video/mp4' });
  }
  close() { try { this.enc.close(); } catch { /* уже закрыт */ } }
}
