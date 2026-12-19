// Merges the translations into one file per language (src/idiomas/<language>.js).
//   node scripts/junta-idiomas.js <batches-folder>
//
// The batches are JSON { "<phrase number>": [fr, de, it, pt, zh, ja, ko, ar, ru] }:
// that way each phrase is translated at once into all nine languages and none
// gets out of step. What the common dictionary (UI_WORDS, in data.js) already
// translated is copied from there. If a language's file already exists, its
// content is kept and the batches complete or correct it.
const fs = require('fs');
const path = require('path');

const IDIOMAS = ['fr', 'de', 'it', 'pt', 'zh', 'ja', 'ko', 'ar', 'ru'];
const NOMBRES = { fr: 'francés', de: 'alemán', it: 'italiano', pt: 'portugués (de Brasil)', zh: 'chino simplificado', ja: 'japonés', ko: 'coreano', ar: 'árabe', ru: 'ruso' };
const APP = path.join(__dirname, '..');
const DIR = path.join(APP, 'src', 'idiomas');

const lee = (archivo, nombre) => {
  const caja = {};
  new Function('window', fs.readFileSync(archivo, 'utf8'))(caja);
  return caja[nombre];
};
const frases = lee(path.join(DIR, 'frases.js'), 'ODI_FRASES');

global.window = {};
require(path.join(APP, 'src', 'data.js'));
const ui = window.UI_WORDS || {};

const carpeta = process.argv[2];
const tandas = {};
if (carpeta) {
  for (const f of fs.readdirSync(carpeta).filter(x => /^tanda-.*\.json$/.test(x)).sort()) {
    const datos = JSON.parse(fs.readFileSync(path.join(carpeta, f), 'utf8'));
    for (const [k, v] of Object.entries(datos)) {
      if (!Array.isArray(v) || v.length !== IDIOMAS.length) throw new Error(`${f}: la frase ${k} no trae los ${IDIOMAS.length} idiomas`);
      tandas[k] = v;
    }
  }
}

for (const [n, idioma] of IDIOMAS.entries()) {
  const destino = path.join(DIR, idioma + '.js');
  const antes = fs.existsSync(destino) ? (lee(destino, 'ODI_IDIOMAS') || {})[idioma] || {} : {};
  const dic = {};
  frases.forEach(([es], i) => {
    const deTanda = tandas[i] && tandas[i][n];
    const deUi = ui[es] && ui[es][idioma];
    const t = deTanda || antes[i] || deUi;
    if (t) dic[i] = t;
  });
  const lineas = Object.keys(dic).map(Number).sort((a, b) => a - b)
    .map(i => `  ${i}: ${JSON.stringify(dic[i])},`);
  const texto = [
    `// Oddinote en ${NOMBRES[idioma]}: la traducción de cada frase de frases.js, por su número.`,
    '// Lo junta scripts/junta-idiomas.js; ver src/idiomas/traduce.js.',
    'window.ODI_IDIOMAS = window.ODI_IDIOMAS || {};',
    `window.ODI_IDIOMAS.${idioma} = {`,
    ...lineas,
    '};',
    '',
  ].join('\r\n');
  fs.writeFileSync(destino, texto);
  console.log(`${idioma}: ${Object.keys(dic).length} de ${frases.length}`);
}
