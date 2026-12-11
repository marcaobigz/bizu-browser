/**
 * Diário de diagnóstico: guarda os últimos acontecimentos do navegador
 * (pedidos bloqueados, erros das páginas, vídeo tocando ou parando...).
 *
 * Fica só na memória, com um limite de linhas, e só vai para o disco
 * quando a pessoa pede "Salvar diagnóstico" no menu. Serve para investigar
 * problemas que só acontecem no computador dela.
 *
 * Lógica pura (sem Electron), testada em test/event-log.test.ts.
 */

export interface LogEntry {
  /** Momento, em ms (Date.now()). */
  at: number;
  /** Tipo curto: "bloqueado", "erro na página", "vídeo tocando"... */
  kind: string;
  text: string;
}

/** Textos maiores que isto são cortados (URLs de vídeo podem ser enormes). */
export const MAX_TEXT = 1500;

export class EventLog {
  private entries: LogEntry[] = [];

  constructor(private readonly maxEntries = 2000) {}

  add(kind: string, text: string, at = Date.now()): void {
    const clean = text.replace(/\s+/g, ' ').trim();
    this.entries.push({ at, kind, text: clean.length > MAX_TEXT ? clean.slice(0, MAX_TEXT) + '…' : clean });
    // Passou do limite: esquece as mais antigas.
    if (this.entries.length > this.maxEntries) this.entries.splice(0, this.entries.length - this.maxEntries);
  }

  get size(): number {
    return this.entries.length;
  }

  /** Texto pronto para salvar: um cabeçalho e uma linha por acontecimento. */
  format(header: string[]): string {
    const lines = this.entries.map((e) => `${new Date(e.at).toISOString()}  [${e.kind}]  ${e.text}`);
    return [...header, '', ...lines, ''].join('\n');
  }
}
