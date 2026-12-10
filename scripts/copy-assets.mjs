// Copia os arquivos que o TypeScript não compila (HTML e CSS) para a pasta dist.
import { cpSync, mkdirSync } from 'node:fs';

mkdirSync('dist/src/ui', { recursive: true });
for (const file of ['index.html', 'ui.css']) {
  cpSync(`src/ui/${file}`, `dist/src/ui/${file}`);
}
