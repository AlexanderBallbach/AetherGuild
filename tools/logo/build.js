// Makes every star the front site shows, with the Guild's logo tool. Never draw or edit one by hand.
//   curl -O https://logo.aetherguild.org/polylogo.js -O https://logo.aetherguild.org/poly.js     (in a folder of its own)
//   node tools/logo/build.js path/to/polylogo.js
// star.svg is the logo. fill-N has the colors of the first N questions, only-COLOR has one; the rest is neutral, for a light or dark page.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const cli = path.resolve(process.argv[2] || 'polylogo.js'), out = path.join(__dirname, '..', '..', 'site', 'logo');
const spec = JSON.parse(fs.readFileSync(path.join(__dirname, 'logo.spec.json'), 'utf8'));
const NAMES = ['mint', 'sky', 'sun', 'indigo', 'rose', 'violet'];               // the order of the palette in the spec
const ASKED = ['sun', 'rose', 'sky', 'indigo', 'mint', 'violet'];               // the order of the questions on the page
const NEUTRAL = { light: '#E2DED6', dark: '#38342F' };
fs.mkdirSync(out, { recursive: true });
const render = (name, palette) => execFileSync('node', [cli, 'render', '-', '-o', path.join(out, name + '.svg')], { input: JSON.stringify({ ...spec, palette }) });
render('star', spec.palette);
for (const [theme, gray] of Object.entries(NEUTRAL)) {
  const some = (names) => spec.palette.map((c, i) => (names.includes(NAMES[i]) ? c : gray));
  for (let n = 1; n < ASKED.length; n++) render('fill-' + n + '-' + theme, some(ASKED.slice(0, n)));
  for (const c of ASKED) render('only-' + c + '-' + theme, some([c]));
}
