import { initRender } from './renderui.js';
// Плеер-отладчик: таймлайн, покадровый шаг, скорости, повтор участка, облёт камеры и панель настроек
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const num = (v, n = 2) => v.toFixed(n);
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
const STORE = 'arrow-dust-knobs-coast-2', OPEN = 'arrow-dust-groups-2', TAKE = 'arrow-dust-take', FRAME = 1 / 24;
const memo = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* хранилище может быть закрыто */ } } };

export function initUI(state, view, api, offline) {
  const $ = id => document.getElementById(id), { canvas: c, range, free } = api, body = document.body; let marks = api.marks;      // range — какой кусок проезда в этом дубле
  // ---------- запуск, пауза, перемотка ----------
  let playing = null;
  const setPlay = v => { if (v && !state.loop && state.t >= state.b - .02) state.t = state.a; state.playing = v; wake(); };
  const seek = t => { state.t = clamp(t, range.a, range.b - 1e-3); };
  const step = d => { setPlay(false); seek(state.t + d); };
  const toast = $('toast'); let tt; const say = s => { toast.textContent = s; toast.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => toast.classList.remove('on'), 1900); };
  $('play').onclick = () => setPlay(!state.playing);
  $('start').onclick = () => { seek(state.a); };
  $('prev').onclick = () => step(-FRAME); $('next').onclick = () => step(FRAME);

  // ---------- таймлайн ----------
  const line = $('line'), head = $('head'), hover = $('hover'), hint = $('hint'), zone = $('zone'), phases = $('phases'), X = t => clamp((t - range.a) / (range.b - range.a), 0, 1) * 100 + '%', len = () => range.b - range.a;
  const phase = t => { let i = 0; while (i < marks.length - 1 && t >= marks[i + 1][0]) i++; return [marks[i][0], marks[i + 1]?.[0] ?? range.b, marks[i][1], i]; };
  let tabs = [], lastPhase = -1; const drawLine = () => {               // фазы и кривая скорости стрелки — под текущий дубль
    marks = api.marks.filter((m, i, all) => m[0] < range.b && (all[i + 1]?.[0] ?? 1e9) > range.a + .15).map(([t, name]) => [Math.max(t, range.a), name]); lastPhase = -1;
    const n = 160, v = Array.from({ length: n + 1 }, (_, i) => Math.sqrt(api.speedAt(range.a + i / n * len()))), top = Math.max(...v), pt = v.map((q, i) => `${(i / n * 1000).toFixed(1)},${(100 - q / top * 86).toFixed(1)}`).join(' ');
    $('curve').innerHTML = `<polygon points="0,100 ${pt} 1000,100"/><polyline points="${pt}" vector-effect="non-scaling-stroke"/>`; phases.textContent = '';
    tabs = marks.map(([t, name], i) => { const b = el('button', '', name); b.style.left = X(t); b.style.width = ((marks[i + 1]?.[0] ?? range.b) - t) / len() * 100 + '%'; b.title = `Go to ${name}, ${num(t - range.a, 1)} s`; b.onclick = () => seek(t + .001); phases.append(b); return b; });
    $('total').textContent = `of ${num(len())} s`; line.setAttribute('aria-valuemax', len().toFixed(1)); setLoop(0);
  };
  const at = e => { const r = line.getBoundingClientRect(); return range.a + clamp((e.clientX - r.left) / r.width, 0, 1) * len(); };
  let scrub = null;
  line.addEventListener('pointerdown', e => { scrub = state.playing; state.playing = false; line.setPointerCapture(e.pointerId); seek(at(e)); });
  line.addEventListener('pointermove', e => { const t = at(e); hover.style.left = hint.style.left = X(t); hint.textContent = num(t - range.a) + ' s'; if (scrub !== null) seek(t); });
  const drop = () => { if (scrub !== null) { state.playing = scrub; scrub = null; } }; line.addEventListener('pointerup', drop); line.addEventListener('pointercancel', drop);
  line.addEventListener('keydown', e => { if (e.key === 'Home') seek(range.a); else if (e.key === 'End') seek(range.b); });

  // ---------- скорость и повтор ----------
  const speeds = [...$('speed').children]; const setSpeed = v => { state.speed = v; speeds.forEach(b => b.setAttribute('aria-pressed', +b.value === v)); }; speeds.forEach(b => { b.onclick = () => setSpeed(+b.value); }); setSpeed(1);
  const loop = $('loop'); let mode = 0;                                  // 0 — весь дубль, 1 — участок, 2 — без повтора
  const setLoop = (m, a = range.a, b = range.b) => { mode = m; state.loop = m !== 2; state.a = a; state.b = b; const part = a > range.a + 1e-3 || b < range.b - 1e-3; zone.hidden = !part; zone.style.left = X(a); zone.style.width = X(b - a); loop.querySelector('span').textContent = m === 2 ? 'No loop' : part ? 'Range' : 'Whole take'; loop.classList.toggle('off', m === 2); };
  loop.onclick = () => { if (mode === 0) { const [a, b, name] = phase(state.t); setLoop(1, a, b); say(`Looping: ${name}`); } else if (mode === 1) setLoop(2); else setLoop(0); };
  const markIn = () => { const a = state.t, b = state.b > a + .1 ? state.b : range.b; setLoop(1, a, b); say(`Range start: ${num(a - range.a)} s`); }, markOut = () => { const b = state.t, a = state.a < b - .1 ? state.a : range.a; setLoop(1, a, b); say(`Range end: ${num(b - range.a)} s`); };
  drawLine();

  // ---------- камера: облёт мышью ----------
  let drag = null, moved = 0, two = null; const pts = new Map(), home = () => { if (free.on) setFree(false); view.ty = view.tp = 0; view.tz = 1; };
  const mid = () => { const [p, q] = [...pts.values()]; return { x: (p[0] + q[0]) / 2, y: (p[1] + q[1]) / 2, d: Math.hypot(p[0] - q[0], p[1] - q[1]) }; };
  c.addEventListener('pointerdown', e => { if (offline.busy) return; pts.set(e.pointerId, [e.clientX, e.clientY]); two = pts.size === 2 ? mid() : null; drag = [e.clientX, e.clientY, view.ty, view.tp]; moved = 0; c.setPointerCapture(e.pointerId); });
  c.addEventListener('pointermove', e => { if (!drag || !pts.has(e.pointerId)) return; const was = pts.get(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); moved = Math.max(moved, Math.hypot(e.clientX - drag[0], e.clientY - drag[1]));
    if (free.on) { if (pts.size > 1) { const m = mid(); if (two) free.slide(-(m.x - two.x) * 1.2, (m.y - two.y) * 1.2, (m.d - two.d) * 2.2); two = m; } else if (e.buttons & 6) free.slide(-(e.clientX - was[0]) * 1.4, (e.clientY - was[1]) * 1.4, 0); else free.look(e.clientX - was[0], e.clientY - was[1]); return; }
    view.ty = drag[2] - (e.clientX - drag[0]) * .004; view.tp = clamp(drag[3] - (e.clientY - drag[1]) * .003, -.8, .5); });
  const lift = e => { pts.delete(e.pointerId); two = null; }; c.addEventListener('pointerup', e => { lift(e); if (drag && moved < 5) { view.ty = drag[2]; view.tp = drag[3]; if (body.classList.contains('clean')) clean(false); else if (!free.on) setPlay(!state.playing); } if (!pts.size) drag = null; });
  c.addEventListener('pointercancel', e => { lift(e); drag = null; }); c.addEventListener('contextmenu', e => { if (free.on) e.preventDefault(); });
  c.addEventListener('wheel', e => { e.preventDefault(); if (free.on) free.wheel(e.deltaY); else view.tz = clamp(view.tz * Math.exp(e.deltaY * .001), .55, 1.7); }, { passive: false });
  $('home').onclick = home;

  // ---------- дубли и свободная камера ----------
  const cams = $('cams'), takes = api.takes;
  const showCam = () => { for (const b of cams.children) b.setAttribute('aria-pressed', b.value === (free.on ? 'free' : state.take)); $('fly').hidden = !free.on; body.classList.toggle('free', free.on); };
  const setFree = v => { if (v === free.on) return; if (v) { free.start(); c.focus?.(); } else free.stop(); api.touch(); showCam(); wake(); };
  const setTake = id => { if (free.on) free.stop(); view.ty = view.tp = 0; view.tz = 1; api.setTake(id); memo.set(TAKE, id); state.t = range.a; drawLine(); showCam(); };
  const mountCams = () => { [...takes, { id: 'free', name: 'Free', hint: 'Fly anywhere — V' }].forEach((t, i) => { const b = el('button', '', t.name); b.value = t.id; b.title = t.hint + (t.id === 'free' ? '' : ` — ${i + 5}`); b.onclick = () => t.id === 'free' ? setFree(!free.on) : setTake(t.id); cams.append(b); }); drawLine(); showCam(); };

  // ---------- настройки ----------
  const panel = $('panel'), list = $('knobs'), looks = $('looks'), groups = api.knobs, all = groups.flatMap(g => g.items), rows = {}, val = {}, opened = memo.get(OPEN, {}).coast;      // какие группы раскрыты
  const keep = () => { const look = new Set(groups.filter(q => q.look).flatMap(q => q.items.map(k => k.id))), ready = api.looks.some(([, v]) => [...look].every(id => val[id] === (v[id] ?? all.find(k => k.id === id).def))); memo.set(STORE, Object.fromEntries(all.filter(k => val[k.id] !== k.def && !(ready && look.has(k.id))).map(k => [k.id, val[k.id]]))); };      // погода, выбранная кнопкой, не запоминается: сцена всегда открывается в «Сумерках». Своя настройка запоминается
  const count = () => { const n = all.filter(k => val[k.id] !== k.def).length; $('badge').textContent = n || ''; $('reset').disabled = $('peek').disabled = !n; for (const g of groups) if (g.tag) { const m = g.items.filter(k => val[k.id] !== k.def).length; g.tag.textContent = m || ''; } markLook(); };
  const set = (k, v, quiet) => { v = clamp(Math.round(v), k.min, k.max); val[k.id] = v; k.apply(v); const r = rows[k.id]; r.range.value = v; r.num.value = v + (k.unit && (k.unit === '°' ? '' : ' ') + k.unit); r.row.classList.toggle('mod', v !== k.def); r.range.style.setProperty('--p', (v - k.min) / (k.max - k.min) * 100 + '%'); r.range.style.setProperty('--d', (k.def - k.min) / (k.max - k.min) * 100 + '%'); if (!quiet) { api.touch(); keep(); count(); } };
  const mount = () => {
    groups.forEach((g, n) => {
      const s = el('details', 'grp'), h = el('summary', '', `<span>${g.name}</span>`), box = el('div'); g.tag = el('b', 'tag'); h.append(g.tag); s.append(h, box); s.open = opened ? opened.includes(g.name) : n < 2; h.onclick = () => setTimeout(() => memo.set(OPEN, { coast: [...list.children].filter(d => d.open).map(d => d.dataset.name) })); s.dataset.name = g.name;
      for (const k of g.items) {
        const row = el('div', 'row'), id = 'k-' + k.id, lab = el('label', '', k.label), num = el('input', 'num'), range = el('input'), undo = el('button', 'undo', '<svg viewBox="0 0 20 20"><path d="M5 8h7a4 4 0 0 1 0 8H8M5 8l3-3M5 8l3 3"/></svg>');
        lab.htmlFor = id; if (k.hint) row.title = k.hint; Object.assign(range, { type: 'range', id, min: k.min, max: k.max, step: 1 }); Object.assign(num, { type: 'text', inputMode: 'numeric' }); num.setAttribute('aria-label', k.label + ', value'); undo.title = 'Back to default'; undo.setAttribute('aria-label', 'Back to default: ' + k.label);
        range.oninput = () => set(k, +range.value); undo.onclick = () => set(k, k.def); num.onfocus = () => num.select(); num.onchange = () => { const v = parseFloat(num.value.replace(',', '.').replace('−', '-')); set(k, Number.isFinite(v) ? v : val[k.id]); num.blur(); };
        row.append(lab, undo, num, range); box.append(row); rows[k.id] = { row, range, num };
      }
      list.append(s);
    });
    const saved = memo.get(STORE, {}); all.forEach(k => { const v = saved?.[k.id]; set(k, typeof v === 'number' ? v : k.def, true); });
    for (const [name, v] of api.looks) { const b = el('button', '', name); b.onclick = () => { for (const g of groups) if (g.look) g.items.forEach(k => set(k, v[k.id] ?? k.def, true)); api.touch(); keep(); count(); }; looks.append(b); } count(); api.touch();
  };
  const markLook = () => { const ks = groups.filter(q => q.look).flatMap(q => q.items); api.looks.forEach(([, v], i) => looks.children[i]?.setAttribute('aria-pressed', ks.every(k => val[k.id] === (v[k.id] ?? k.def)))); };
  $('reset').onclick = () => { all.forEach(k => set(k, k.def, true)); api.touch(); keep(); count(); say('All settings are back to default'); };
  { const b = $('peek'), on = () => { if (!b.disabled) { all.forEach(k => k.apply(k.def)); api.touch(); b.classList.add('on'); } }, off = () => { if (b.classList.contains('on')) { all.forEach(k => k.apply(val[k.id])); api.touch(); b.classList.remove('on'); } };
    b.onpointerdown = on; ['pointerup', 'pointerleave', 'pointercancel', 'blur'].forEach(n => b.addEventListener(n, off)); b.onkeydown = e => { if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); e.stopPropagation(); if (!e.repeat) on(); } }; b.onkeyup = off; }
  // текущий кадр и изменённые ручки — одной строкой, чтобы переслать или повторить
  const dump = () => ({ take: state.take, ...(free.on ? { free: free.pose.map(v => +v.toFixed(3)) } : {}), t: +state.t.toFixed(3), view: { yaw: +view.yaw.toFixed(3), pitch: +view.pitch.toFixed(3), zoom: +view.zoom.toFixed(3) }, set: Object.fromEntries(all.filter(k => val[k.id] !== k.def).map(k => [k.id, val[k.id]])) });
  const load = o => { if (o.take) setTake(o.take); if (o.free) { setFree(true); free.pose = o.free; } if (o.set) all.forEach(k => set(k, o.set[k.id] ?? k.def, true)); if (o.view) { view.yaw = view.ty = o.view.yaw || 0; view.pitch = view.tp = o.view.pitch || 0; view.zoom = view.tz = o.view.zoom || 1; } if (o.t != null) { setPlay(false); seek(o.t); } api.touch(); keep(); count(); };
  $('copy').onclick = async () => { const s = JSON.stringify(dump()); try { await navigator.clipboard.writeText(s); say('Frame and settings copied'); } catch { prompt('Copy this line:', s); } };
  const res = [...$('res').children]; const setRes = v => { res.forEach(b => b.setAttribute('aria-pressed', b.value === String(v))); api.res(v === 'auto' ? v : +v); }; res.forEach(b => { b.onclick = () => setRes(b.value); });
  const rp = $('rpanel'), openPanel = v => { panel.hidden = !v; $('gear').setAttribute('aria-expanded', v); if (v) openRender(false); wake(); }, openRender = v => { rp.hidden = !v; $('film').setAttribute('aria-expanded', v); if (v) { openPanel(false); render.refresh(); } wake(); };
  const render = initRender({ state, view, offline, phase, range, onOpen: openRender }); $('film').onclick = () => openRender(rp.hidden); $('rclose').onclick = () => { openRender(false); $('film').focus(); };
  $('gear').onclick = () => openPanel(panel.hidden); $('close').onclick = () => { openPanel(false); $('gear').focus(); };

  // ---------- снимок, весь экран, чистый кадр ----------
  $('snap').onclick = () => { api.snapshot(); say('Saving the frame as PNG'); };
  $('full').onclick = () => { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.(); };
  const clean = v => { body.classList.toggle('clean', v); if (v) say('Press H or click the picture to bring the panels back'); else wake(); }; $('hide').onclick = () => clean(true);

  // ---------- клавиши (по месту на клавиатуре — раскладка не важна) ----------
  addEventListener('keydown', e => {
    const f = e.target; if (offline.busy) return; if (e.metaKey || e.ctrlKey || f.classList?.contains('num')) return; if (free.on && free.uses(e.code)) { free.key(e.code, true); e.preventDefault(); return; } if (e.altKey) return; const range = f.type === 'range', big = e.shiftKey ? .5 : FRAME;
    const act = { Space: () => setPlay(!state.playing), ArrowLeft: () => step(-big), ArrowRight: () => step(big), Home: () => seek(range.a), End: () => seek(range.b), KeyV: () => setFree(!free.on), ...Object.fromEntries(takes.map((t, i) => ['Digit' + (i + 5), () => setTake(t.id)])), Digit1: () => setSpeed(.1), Digit2: () => setSpeed(.25), Digit3: () => setSpeed(.5), Digit4: () => setSpeed(1), KeyL: () => loop.click(), KeyI: markIn, KeyO: markOut, KeyR: () => { seek(state.a); setPlay(true); }, KeyC: home, KeyS: () => $('snap').click(), KeyF: () => $('full').click(), KeyP: () => openPanel(panel.hidden), KeyE: () => openRender(rp.hidden), KeyH: () => clean(!body.classList.contains('clean')), Escape: () => { if (body.classList.contains('clean')) clean(false); else if (free.on) setFree(false); else if (!panel.hidden) openPanel(false); else if (!rp.hidden) openRender(false); } }[e.code];
    if (!act || (range && /Arrow|Home|End/.test(e.code)) || (e.repeat && !/Arrow/.test(e.code))) return;
    if (e.code === 'Space' && f.tagName === 'BUTTON' && f.id === 'peek') return; e.preventDefault(); act();
  });
  addEventListener('blur', () => free.held.clear());
  addEventListener('keyup', e => { free.key(e.code, false); if (e.code === 'Space' && e.target.tagName === 'BUTTON' && e.target.id !== 'peek') e.preventDefault(); });

  // панели прячутся, только когда дубль играет и мышь не двигается
  let idle; function wake() { body.classList.remove('idle'); clearTimeout(idle); idle = setTimeout(() => { if (state.playing && panel.hidden && rp.hidden && scrub === null) body.classList.add('idle'); }, 2600); }
  ['pointermove', 'pointerdown', 'keydown'].forEach(n => addEventListener(n, wake)); wake();

  let tick = 0; const time = $('time'), stat = $('stat'); api.setTake(memo.get(TAKE, null)); mount(); mountCams();      // дубль и ручки — как в прошлый раз
  return {
    dump, load, setFree, setTake,
    sync() {
      if (playing !== state.playing) { playing = state.playing; const b = $('play'); b.classList.toggle('is', playing); b.setAttribute('aria-label', playing ? 'Pause' : 'Play'); b.title = (playing ? 'Pause' : 'Play') + ' — Space'; if (!playing) body.classList.remove('idle'); }
      head.style.left = X(state.t); $('past').style.width = X(state.t); time.textContent = num(state.t - range.a); line.setAttribute('aria-valuenow', (state.t - range.a).toFixed(2)); line.setAttribute('aria-valuetext', `${num(state.t - range.a)} seconds`);
      const i = phase(state.t)[3]; if (i !== lastPhase) { tabs[lastPhase]?.removeAttribute('aria-current'); tabs[i]?.setAttribute('aria-current', 'true'); lastPhase = i; }
      $('home').hidden = !free.on && Math.abs(view.ty) + Math.abs(view.tp) + Math.abs(view.tz - 1) < .01;
      if (!rp.hidden) render.tick();
      if (!panel.hidden && ++tick % 20 === 0) { const s = api.stats(); stat.textContent = s.hq ? `Paused: full resolution, ${s.rows} lines` : `${Math.round(s.fps)} fps, rendering ${s.rows} lines`; }
    },
  };
}
