import fs from 'node:fs';
import { categories } from '../worker/assets.js';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const read = (f) => fs.readFileSync('web/' + f, 'utf8');
const preview = process.argv[2];
const html = read('layout.html')
  .replace('</head>', () => '<!-- ' + read('LICENSE-lucide').replaceAll('--', '—') + ' -->\n</head>')
  .replace('/*CSS*/', () => read('style.css') + '\n' + read('themes.css'))
  .replace('/*CODE*/', () =>
    [
      'const labels=' + JSON.stringify(categories) + ', icons=' + read('icons.json').trim() + ';',
      read('vault.js'),
      read('prefixes.js'),
      fs.readFileSync('worker/reminders.js', 'utf8').replace(/^export /gm, ''),
      fs.readFileSync('worker/assets.js', 'utf8').replace(/^export /gm, ''),
      fs
        .readFileSync('worker/backup.js', 'utf8')
        .split('export async function restoreBackup')[0]
        .replace(/^import .*$/gm, '')
        .replace(/^export /gm, ''),
      read('model.js'),
      read('finance.js'),
      read('backup.js'),
      read('excel.js'),
      preview ? read('demo.js') : read('api.js'),
      read('app.js'),
    ].join('\n')
  );
if (preview === '-') process.stdout.write(html);
else if (preview) fs.writeFileSync(preview, html);
else
  fs.writeFileSync(
    'worker/shell.js',
    '// Generated from web/ by node scripts/build.mjs\nexport const HTML_CONTENT = ' +
      JSON.stringify(html) +
      ';\n'
  );
if (preview && preview !== '-' && process.argv[3]) {
  const src = html.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
  fs.writeFileSync(
    process.argv[3],
    `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>到期提醒助手 · 手机预览</title>
 <style>body{margin:0;display:grid;place-items:center;min-height:100dvh;background:#dfe6f1}iframe{width:min(390px,100vw);height:min(844px,100dvh);border:0;background:white}@media(min-width:440px) and (min-height:600px){iframe{height:min(844px,92dvh);border:7px solid #202739;border-radius:28px;box-shadow:0 16px 50px #24375533}}</style>
 <iframe title="手机预览" srcdoc="${src}"></iframe></html>`
  );
}
