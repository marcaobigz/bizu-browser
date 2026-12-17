import { app, utilityProcess, type UtilityProcess } from 'electron';
import path from 'node:path';
import { MODELS, TARGET_LANGUAGE } from './languages';

/** Depois deste tempo sem traduzir nada, o processo do tradutor é fechado. */
const IDLE_MS = 60_000;
/** Um pedaço que demora mais que isto (download incluído) é dado como falho. */
const REQUEST_TIMEOUT_MS = 5 * 60_000;

interface Pending {
  resolve: (html: string[]) => void;
  reject: (error: Error) => void;
  onProgress: (status: 'downloading' | 'translating', message: string) => void;
}

/**
 * Abre e fecha o processo do tradutor (translator-process.mjs) e conversa
 * com ele. O processo só existe enquanto alguém está traduzindo.
 */
export class TranslatorHost {
  private child: UtilityProcess | null = null;
  private pending = new Map<number, Pending>();
  private nextId = 1;
  private idleTimer: NodeJS.Timeout | null = null;

  /** Traduz trechos de HTML de `from` para o português. */
  translate(from: string, html: string[], onProgress: Pending['onProgress']): Promise<string[]> {
    const child = this.ensureChild();
    const id = this.nextId++;
    if (this.idleTimer) clearTimeout(this.idleTimer);
    let timer: NodeJS.Timeout | undefined;
    return new Promise<string[]>((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onProgress });
      timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('timeout do tradutor'));
        // Um tradutor travado é fechado; o próximo pedido abre outro.
        this.stop();
      }, REQUEST_TIMEOUT_MS);
      child.postMessage({ type: 'translate', id, from, to: TARGET_LANGUAGE, html });
    }).finally(() => {
      clearTimeout(timer);
      this.scheduleIdle();
    });
  }

  private ensureChild(): UtilityProcess {
    if (this.child) return this.child;
    // Fora do app.asar: o tradutor abre arquivos e "workers" pelo caminho.
    const file = path.join(__dirname, 'translator-process.mjs').replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
    const child = utilityProcess.fork(file, [], { serviceName: 'Tradutor do Bizu' });
    child.postMessage({ type: 'init', cacheDir: path.join(app.getPath('userData'), 'translation-models'), models: MODELS });
    child.on('message', (message: { type: string; id: number; html?: string[]; message?: string; status?: 'downloading' | 'translating' }) => {
      const pending = this.pending.get(message.id);
      if (!pending) return;
      if (message.type === 'progress' && message.status) pending.onProgress(message.status, message.message ?? '');
      if (message.type === 'result') {
        this.pending.delete(message.id);
        pending.resolve(Array.isArray(message.html) ? message.html : []);
      }
      if (message.type === 'error') {
        this.pending.delete(message.id);
        pending.reject(new Error(message.message ?? 'erro no tradutor'));
      }
    });
    child.on('exit', () => {
      if (this.child === child) this.child = null;
      for (const p of this.pending.values()) p.reject(new Error('o tradutor fechou'));
      this.pending.clear();
    });
    this.child = child;
    return child;
  }

  private scheduleIdle(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    if (this.pending.size > 0) return;
    this.idleTimer = setTimeout(() => this.stop(), IDLE_MS);
  }

  stop(): void {
    this.child?.kill();
    this.child = null;
  }
}
