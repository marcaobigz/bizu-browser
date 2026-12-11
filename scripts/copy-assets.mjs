// Copia para a pasta dist os arquivos que o TypeScript não compila:
// HTML e CSS da interface, o processo do tradutor e o tradutor Bergamot.
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';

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
for (const file of ['translator-worker.js', 'bergamot-translator-worker.js', 'bergamot-translator-worker.wasm']) {
  cpSync(`${bergamot}/worker/${file}`, `dist/vendor/bergamot/worker/${file}`);
}
writeFileSync('dist/vendor/bergamot/package.json', '{ "type": "module", "license": "MPL-2.0" }\n');
writeFileSync('dist/vendor/bergamot/worker/package.json', '{ "type": "commonjs", "license": "MPL-2.0" }\n');
