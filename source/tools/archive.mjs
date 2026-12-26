// Архив, чтобы отдать другому человеку: npm run archive. Внутри — страница, которая открывается двойным щелчком, и исходники без рендеров и старых версий
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { execFileSync } from 'node:child_process';
const root = path.resolve(import.meta.dirname, '..'), NAME = 'arrow-over-black-sand', tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arrow-')), top = path.join(tmp, NAME), zip = path.resolve(root, '..', NAME + '.zip'), PIECE = 6 * 1024 * 1024;
fs.mkdirSync(path.join(top, 'air'), { recursive: true }); fs.copyFileSync(path.join(root, 'dist/index.html'), path.join(top, 'index.html'));
const air = fs.readFileSync(path.join(root, 'public/wind.z')), n = Math.ceil(air.length / PIECE); fs.writeFileSync(path.join(top, 'air/list.js'), `__air('list',{n:${n},size:${air.length}});`);
for (let i = 0; i < n; i++) fs.writeFileSync(path.join(top, 'air', String(i).padStart(2, '0') + '.js'), `__air(${i},"${air.subarray(i * PIECE, (i + 1) * PIECE).toString('base64')}");`);
fs.copyFileSync(path.join(root, 'tools/READ ME.txt'), path.join(top, 'READ ME.txt'));
for (const f of ['src', 'render', 'sim', 'tools', 'reference', 'index.html', 'package.json', 'package-lock.json', 'vite.config.js', 'README.md', 'CLAUDE.md']) fs.cpSync(path.join(root, f), path.join(top, 'source', f), { recursive: true, filter: q => path.basename(q) !== '.DS_Store' });
// Для Claude того, кто получит архив: контекст подхватывается из корня папки, сервер запускается его кнопкой. Старые варианты в архив не входят, поэтому и рассказ о них из описания убираем
const readme = path.join(top, 'source/README.md'); fs.writeFileSync(readme, fs.readFileSync(readme, 'utf8').replace(/\n+Варианты \([\s\S]*$/, '\n'));
fs.writeFileSync(path.join(top, 'CLAUDE.md'), '# Стрелка по чёрному песку\n\nПроект лежит в папке `source`, команды запускай из неё. `index.html` и `air` в корне — готовая страница для просмотра, её правит только сборка. Папку `air` не удаляй: из неё собирается воздух для пыли.\n\n@source/CLAUDE.md\n');
fs.mkdirSync(path.join(top, '.claude')); fs.writeFileSync(path.join(top, '.claude/launch.json'), JSON.stringify({ version: '0.0.1', configurations: [{ name: 'arrow', runtimeExecutable: 'npm', runtimeArgs: ['--prefix', 'source', 'run', 'dev'], port: 5187 }] }, null, 2) + '\n');
fs.rmSync(zip, { force: true }); execFileSync('zip', ['-r', '-q', '-X', '-6', zip, NAME], { cwd: tmp }); fs.rmSync(tmp, { recursive: true, force: true }); console.log(zip, Math.round(fs.statSync(zip).size / 1e6) + ' MB');
