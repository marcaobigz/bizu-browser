import { app, net } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { isCacheStale } from './list-cache';
import { parseScamList, scamDomainFor, SCAM_LIST_MAX_BYTES, SCAM_LIST_URL } from './scam-list';

/**
 * Proteção contra golpes: guarda a lista Bizu Golpes BR e decide se uma
 * página deve ser trocada pelo aviso de golpe.
 *
 * A lista é baixada do GitHub uma vez por dia e fica em cache no disco.
 * Sem internet, vale o cache; sem cache, vale só o domínio de teste.
 */
export class ScamGuard {
  private domains = parseScamList('');
  /** Sites que a pessoa decidiu abrir mesmo assim. Só até fechar o Bizu. */
  private allowed = new Set<string>();

  constructor(private readonly note: (kind: string, text: string) => void = () => {}) {}

  private get cacheFile(): string {
    return path.join(app.getPath('userData'), 'golpes-br.txt');
  }

  /** Lê o cache e, se ele tiver mais de um dia, baixa a lista de novo. */
  async load(): Promise<void> {
    const file = this.cacheFile;
    const mtimeMs = await fs.stat(file).then((s) => s.mtimeMs, () => null);
    if (mtimeMs !== null) this.use(await fs.readFile(file, 'utf8'), 'cache');
    if (!isCacheStale(mtimeMs, Date.now())) return;

    try {
      const response = await net.fetch(SCAM_LIST_URL);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const text = await response.text();
      if (text.length > SCAM_LIST_MAX_BYTES) throw new Error('lista grande demais');
      this.use(text, 'baixada');
      await fs.writeFile(file, text);
    } catch (error) {
      this.note('golpes', `não foi possível baixar a lista (${String(error)}); usando ${mtimeMs === null ? 'só o teste' : 'o cache'}`);
    }
  }

  private use(text: string, from: string): void {
    this.domains = parseScamList(text);
    this.note('golpes', `lista ${from}: ${this.domains.size} sites`);
  }

  /** Domínio de golpe que bate com o endereço, ou null se a página pode abrir. */
  check(url: string): string | null {
    const domain = scamDomainFor(url, this.domains);
    return domain !== null && !this.allowed.has(domain) ? domain : null;
  }

  /** A pessoa clicou em "Abrir mesmo assim". */
  allow(domain: string): void {
    this.allowed.add(domain);
    this.note('golpes', `aberto mesmo assim: ${domain}`);
  }
}
