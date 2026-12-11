// Copia para a pasta dist os arquivos que o TypeScript não compila:
// HTML e CSS da interface, o processo do tradutor e o tradutor Bergamot.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

mkdirSync('dist/src/ui', { recursive: true });
for (const file of ['index.html', 'ui.css']) {
  cpSync(`src/ui/${file}`, `dist/src/ui/${file}`);
}

mkdirSync('dist/src/main/translate', { recursive: true });
cpSync('src/main/translate/translator-process.mjs', 'dist/src/main/translate/translator-process.mjs');

// Bergamot (MPL-2.0). O pacote mistura módulo ES (translator.js) com
// CommonJS (a pasta worker); os package.json abaixo dizem ao Node qual é qual.
const bergamot = 'node_modules/@browsermt/bergamot-translator';
mkdirSync('dist/vendor/bergamot/worker', { recursive: true });
cpSync(`${bergamot}/translator.js`, 'dist/vendor/bergamot/translator.js');
for (const file of ['bergamot-translator-worker.js', 'bergamot-translator-worker.wasm']) {
  cpSync(`${bergamot}/worker/${file}`, `dist/vendor/bergamot/worker/${file}`);
}

// Correção para o Windows: o worker do Bergamot monta caminhos de arquivo à
// mão ("file://" + caminho e url.pathname), o que vira "/D:/..." no Windows e
// o tradutor nunca termina de abrir. Trocamos pelas funções certas do Node.
const fixes = [
  ['readFile(url.pathname)', "readFile(require('node:url').fileURLToPath(url))"],
  ['return new URL(`file://${__filename}`);', "return require('node:url').pathToFileURL(__filename);"],
];
let worker = readFileSync(`${bergamot}/worker/translator-worker.js`, 'utf8');
for (const [from, to] of fixes) {
  if (!worker.includes(from)) throw new Error(`Bergamot mudou: não achei "${from}" em translator-worker.js`);
  worker = worker.replace(from, to);
}
writeFileSync('dist/vendor/bergamot/worker/translator-worker.js', worker);

writeFileSync('dist/vendor/bergamot/package.json', '{ "type": "module", "license": "MPL-2.0" }\n');
writeFileSync('dist/vendor/bergamot/worker/package.json', '{ "type": "commonjs", "license": "MPL-2.0" }\n');
