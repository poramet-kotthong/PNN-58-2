const fs = require('node:fs'),
  crypto = require('node:crypto');
const { version } = require('./package.json');
const gas = 'google-apps-script/Code.gs';
const stamp = /const GAS_BUILD\s*=\s*['"][^'"]+['"];/;
const source = fs
  .readFileSync(gas, 'utf8')
  .replace(/const RELEASE\s*=\s*['"][^'"]+['"];/, "const RELEASE = '" + version + "';");
const backend = crypto.createHash('sha256');
for (const f of fs
  .readdirSync('google-apps-script')
  .filter((x) => /\.(gs|json)$/.test(x) && !x.startsWith('.'))
  .sort()) {
  backend.update(f === 'Code.gs' ? source.replace(stamp, '') : fs.readFileSync('google-apps-script/' + f));
}
const gasId = backend.digest('hex').slice(0, 12);
fs.writeFileSync(gas, source.replace(stamp, "const GAS_BUILD = '" + gasId + "';"));
const hash = crypto.createHash('sha256');
const files = ['public', 'google-apps-script', 'netlify']
  .flatMap((dir) => fs.readdirSync(dir, { recursive: true }).map((f) => dir + '/' + f.replaceAll('\\', '/')))
  .concat(['package.json', 'netlify.toml', 'build.cjs'])
  .sort();
for (const f of files) {
  if (
    f.includes('/.') ||
    !fs.statSync(f).isFile() ||
    ['netlify/release.json', 'public/release.js'].includes(f)
  )
    continue;
  let data = fs.readFileSync(f);
  if (f.endsWith('.html'))
    data = data
      .toString()
      .replace(/\?v=[\w.-]+/g, '')
      .replace(/<!-- PNN-HTML-.*?-->/g, '');
  hash.update(f).update(data);
}
const build = hash.digest('hex').slice(0, 12),
  release = JSON.stringify({ version, build });
fs.writeFileSync('netlify/release.json', JSON.stringify({ version, build, gas: gasId }) + '\n');
fs.writeFileSync('public/release.js', 'const RELEASE = ' + release + ';\n');
for (const file of files.filter((x) => x.endsWith('.html'))) {
  let html = fs
    .readFileSync(file, 'utf8')
    .replace(/<!-- PNN-HTML-.*?-->/g, '')
    .replace(/<!doctype html>/i, '<!doctype html><!-- PNN-HTML-' + version + ' ' + build + ' -->')
    .replace(/(src|href)="([\w./-]+\.(?:js|css))(?:\?v=[\w.-]+)?"/g, '$1="$2?v=' + build + '"');
  fs.writeFileSync(file, html);
}
console.log(release);
