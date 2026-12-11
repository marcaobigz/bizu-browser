import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Arquivos JSON na pasta de dados do Bizu (app.getPath('userData')).
 * Quem chama confere o conteúdo com a sua função normalize...() (lógica pura).
 */
export function dataFile(name: string): string {
  return path.join(app.getPath('userData'), name);
}

/** Lê o arquivo. Se não existir ou estiver estragado, devolve undefined. */
export function readJson(name: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(dataFile(name), 'utf8'));
  } catch {
    return undefined;
  }
}

/**
 * Grava o arquivo de forma segura: escreve num arquivo temporário e troca
 * de nome. Se o computador desligar no meio, o arquivo antigo continua inteiro.
 */
export function writeJson(name: string, data: unknown): void {
  const file = dataFile(name);
  try {
    fs.writeFileSync(file + '.tmp', JSON.stringify(data));
    fs.renameSync(file + '.tmp', file);
  } catch (error) {
    console.error(`[dados] não foi possível salvar ${name}:`, error);
  }
}

/**
 * Grava no máximo uma vez a cada `delayMs`. Serve para coisas que mudam
 * muito (histórico, abas abertas) sem ficar escrevendo no disco toda hora.
 */
export class DelayedWriter {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly name: string,
    private readonly snapshot: () => unknown,
    private readonly delayMs = 2000,
  ) {}

  schedule(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => this.flush(), this.delayMs);
  }

  /** Grava agora (por exemplo, ao fechar o navegador). */
  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    writeJson(this.name, this.snapshot());
  }
}
