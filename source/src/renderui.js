import { bridge } from './render.js';
// Панель рендера: что, размер, качество, файл — и карточка с ходом работы
const STORE = 'arrow-dust-render', $ = id => document.getElementById(id), even = v => Math.round(v / 2) * 2, num = (v, n = 2) => v.toFixed(n);
const GROUPS = [
  ['what', 'What to render', [['all', 'Whole take'], ['part', 'Range'], ['still', 'Frame']], 'all'],
  ['quality', 'Quality', [['2', 'Draft'], ['8', 'Good'], ['16', 'High'], ['32', 'Max']], '8'],
  ['size', 'Size', [['1080', '1080p'], ['1440', '1440p'], ['2160', '4K']], '2160'],
  ['shape', 'Aspect ratio', [['16/9', '16:9'], ['64/27', '21:9'], ['1/1', '1:1'], ['9/16', '9:16']], '16/9'],
  ['fps', 'Frame rate', [['24', '24'], ['25', '25'], ['30', '30'], ['60', '60']], '30', 'video'],
  ['shutter', 'Motion blur', [['90', 'Less'], ['180', 'Cinematic'], ['300', 'More']], '180', 'video'],
  ['file', 'File', [['avc', 'MP4'], ['hevc', 'MP4 HEVC'], ['png', 'PNG frames']], 'avc', 'video'],
];
const span = s => { s = Math.max(1, Math.round(s)); if (s < 55) return `${s} s`; const m = Math.floor(s / 60), r = Math.round((s % 60) / 10) * 10; return s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : m >= 10 ? `${Math.round(s / 60)} min` : r === 60 ? `${m + 1} min` : r && m ? `${m} min ${r} s` : m ? `${m} min` : `${r} s`; };
export function initRender({ state, view, offline, phase, range: whole, onOpen }) {
  const v = {}, segs = {}, box = $('ropts'); let saved = {}; try { saved = JSON.parse(localStorage.getItem(STORE)) || {}; } catch { /* хранилище закрыто */ }
  const range = () => state.a > whole.a + 1e-3 || state.b < whole.b - 1e-3 ? [state.a, state.b, 'Selected range'] : phase(state.t);
  const options = () => {
    const [p, q] = v.shape.split('/').map(Number), s = +v.size, r = p / q, w = even(r >= 1 ? s * r : s), h = even(r >= 1 ? s : s / r), still = v.what === 'still', [a, b] = still ? [state.t, state.t] : v.what === 'part' ? range() : [whole.a, whole.b], d = new Date(), z = n => String(n).padStart(2, '0');
    return { w, h, still, a, b, samples: +v.quality * (still ? 2 : 1), fps: +v.fps, shutter: +v.shutter, format: still || v.file === 'png' ? 'png' : 'mp4', codec: v.file === 'hevc' ? 'hevc' : 'avc', name: `bereg-${state.take}-${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}-${w}x${h}` };
  };
  const refresh = () => {
    const o = options(), n = offline.frames(o); box.classList.toggle('still', o.still); const [a, b, name] = range();
    $('rnote').textContent = o.still ? `Current frame, ${num(state.t - whole.a)} s` : v.what === 'part' ? `${name}: ${num(a - whole.a)}–${num(b - whole.a)} s` : '';
    $('rcost').textContent = o.still ? `${o.w}×${o.h}, PNG, ${span(offline.guess(o) + 2)}` : `${o.w}×${o.h}, ${n} frames, ≈ ${span(offline.guess(o))}`.replace(/(\d) (min|s|h)\b/g, '$1\u00a0$2');
  };
  for (const [id, title, items, def, only] of GROUPS) {
    const f = document.createElement('fieldset'); if (only) f.className = 'video'; const l = document.createElement('legend'); l.textContent = title; const s = document.createElement('div'); s.className = 'seg wide'; f.append(l, s); if (id === 'what') { const p = document.createElement('p'); p.id = 'rnote'; f.append(p); } box.append(f);
    const pick = q => { v[id] = q; for (const b of s.children) b.setAttribute('aria-pressed', b.value === q); }; for (const [value, text] of items) { const b = document.createElement('button'); b.value = value; b.textContent = text; b.onclick = () => { pick(value); refresh(); try { localStorage.setItem(STORE, JSON.stringify(v)); } catch { /* не страшно */ } }; s.append(b); }
    segs[id] = pick; pick(items.some(i => i[0] === saved[id]) ? saved[id] : def);
  }
  // ---------- ход рендера ----------
  const job = $('job'), title = document.title; let last = null;
  const card = (head, text, k, btns) => { job.hidden = false; $('jhead').textContent = head; $('jtext').textContent = text; $('jbar').hidden = k == null; $('jfill').style.width = (k || 0) * 100 + '%'; for (const id of ['jstop', 'jshow', 'jclose']) $(id).hidden = !btns.includes(id); };
  const start = async () => {
    if (offline.busy) return; const o = options(); onOpen(false); card('Preparing the render', `${o.w}×${o.h}`, 0, ['jstop']); await new Promise(r => setTimeout(r, 60));
    try {
      const r = await offline.run(o, (i, n, left) => { card(o.still ? 'Rendering the frame' : `Frame ${i} of ${n}`, i > 2 ? `About ${span(left)} left` : 'Estimating time', i / n, ['jstop']); document.title = `${Math.floor(i / n * 100)}% render`; });
      if (r.stopped) card('Render stopped', `${r.frames} of ${offline.frames(o)} frames were done, no file was saved`, null, ['jclose']);
      else { last = r; const mb = r.size ? `${num(r.size / 1e6, r.size > 2e7 ? 0 : 1)} MB, ` : ''; card('Render complete', `${r.file || r.name + ' — in your browser downloads'}. ${mb}took ${span(r.sec)}`, null, r.file ? ['jshow', 'jclose'] : ['jclose']); }
    } catch (e) { card('Render failed', String(e?.message || e), null, ['jclose']); }
    document.title = title;
  };
  $('rgo').onclick = start; $('jstop').onclick = () => { offline.halt = true; $('jtext').textContent = 'Stopping'; }; $('jclose').onclick = () => { job.hidden = true; }; $('jshow').onclick = () => bridge('show', { name: last.name, dir: last.dir });
  addEventListener('beforeunload', e => { if (offline.busy) e.preventDefault(); });
  offline.info().then(i => { $('rwhere').textContent = i ? `Will be saved to ${i.out}` : 'Will be saved to your browser downloads'; });
  let mark = ''; return { start, options, refresh, tick() { const m = state.t.toFixed(2) + state.a + state.b; if (m !== mark) { mark = m; refresh(); } } };
}
