// Packt public/ und shared/ in ein Modul, das der Cloudflare Worker direkt ausliefert.
import fs from 'node:fs';
import path from 'node:path';
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const files = {};
function add(dir, prefix) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) { add(p, prefix + f + '/'); continue; }
    const type = TYPES[path.extname(f)]; if (!type) continue;
    files[prefix + f] = { type, body: fs.readFileSync(p, 'utf8') };
  }
}
add('public', '/');
add('shared', '/shared/');
files['/'] = files['/index.html'];
files['/bike/'] = files['/bike/index.html'];
files['/monster/'] = files['/monster/index.html'];
files['/fahrrad/'] = files['/fahrrad/index.html'];
files['/skate/'] = files['/skate/index.html'];
files['/achterbahn/'] = files['/achterbahn/index.html'];
const babylonVersion = JSON.parse(fs.readFileSync('node_modules/babylonjs/package.json', 'utf8')).version;
fs.writeFileSync('worker/static.gen.js', `// Automatisch erzeugt von scripts/build.js – nicht von Hand ändern.
export const BABYLON_VERSION = ${JSON.stringify(babylonVersion)};
export const FILES = ${JSON.stringify(files)};
`);
console.log('worker/static.gen.js:', Object.keys(files).length, 'Dateien, Babylon', babylonVersion);
