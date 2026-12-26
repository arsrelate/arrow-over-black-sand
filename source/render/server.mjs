// Мост между демо и диском: складывает готовые рендеры в папку renders. Работает только в dev-сервере и только для этой страницы.
import fs from 'node:fs'; import path from 'node:path'; import { execFile } from 'node:child_process';
const ROOT = path.resolve(import.meta.dirname, '..'), OUT = path.join(ROOT, 'renders');
const clean = s => path.basename(String(s || '')).replace(/[^\w.\-а-яё ]/gi, '').replace(/^\.+/, '').slice(0, 90);
export function renderBridge() {
  return { name: 'arrow-render', configureServer(server) {
    server.middlewares.use('/__render', (q, r) => {
      const send = (code, data) => { r.statusCode = code; r.setHeader('content-type', 'application/json; charset=utf-8'); r.end(JSON.stringify(data ?? {})); };
      // чужие сайты сюда не достучатся: свой хост, свой источник и свой заголовок
      const host = q.headers.host || '', org = q.headers.origin; if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host) || (org && org !== `http://${host}`) || q.headers['x-arrow'] !== '1') return send(403, { error: 'Только со страницы демо' });
      const u = new URL(q.url, 'http://x'), act = u.pathname.slice(1), name = clean(u.searchParams.get('name')), dir = clean(u.searchParams.get('dir'));
      try {
        if (act === 'info') return send(200, { out: path.relative(path.dirname(ROOT), OUT) });
        if (q.method !== 'POST') return send(405, { error: 'POST' });
        if (act === 'save' && name) { const to = path.join(OUT, dir), f = path.join(to, name); fs.mkdirSync(to, { recursive: true }); const w = fs.createWriteStream(f + '.part'); q.pipe(w); q.on('aborted', () => { w.destroy(); fs.rm(f + '.part', () => {}); }); w.on('error', e => send(500, { error: e.message })); w.on('finish', () => { fs.renameSync(f + '.part', f); send(200, { file: path.relative(ROOT, f) }); }); return; }
        if (act === 'show') { const f = path.join(OUT, dir, name), t = fs.existsSync(f) ? f : OUT; if (process.platform === 'darwin') execFile('open', fs.statSync(t).isDirectory() ? [t] : ['-R', t], () => {}); return send(200); }
        send(404, { error: act });
      } catch (e) { send(500, { error: String(e.message || e) }); }
    });
  } };
}
