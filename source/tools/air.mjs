// В архиве посчитанный воздух лежит один раз, кусками рядом со страницей. Перед запуском исходников он собирается обратно в public/wind.z
import fs from 'node:fs'; import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..'), out = path.join(root, 'public/wind.z'), air = path.join(root, '../air');
if (!fs.existsSync(out) && fs.existsSync(path.join(air, 'list.js'))) {
  const got = {}, run = f => new Function('__air', fs.readFileSync(path.join(air, f), 'utf8'))((i, v) => { got[i] = v; }); run('list.js'); fs.mkdirSync(path.dirname(out), { recursive: true });
  const w = fs.openSync(out + '.part', 'w'); for (let i = 0; i < got.list.n; i++) { run(String(i).padStart(2, '0') + '.js'); fs.writeSync(w, Buffer.from(got[i], 'base64')); delete got[i]; } fs.closeSync(w); fs.renameSync(out + '.part', out); console.log('Air data unpacked to public/wind.z');
}
