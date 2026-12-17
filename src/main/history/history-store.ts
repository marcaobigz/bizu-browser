import { suggest, type Suggestion, type SuggestionSource } from './suggestions';
import { DelayedWriter, readJson } from '../storage/json-file';
import { addVisit, clearRange, normalizeHistory, searchHistory, setTitle, topSites, type ClearRange, type HistoryEntry } from './history';

/**
 * Guarda o histórico em history.json, na pasta de dados do Bizu.
 * As visitas ficam na memória e vão para o disco no máximo a cada 5 segundos.
 */
export class HistoryStore {
  private entries: HistoryEntry[];
  private nextId: number;
  private readonly writer = new DelayedWriter('history.json', () => this.entries, 5000);

  constructor(private readonly onChange: () => void = () => {}) {
    this.entries = normalizeHistory(readJson('history.json'), Date.now());
    this.nextId = this.entries.reduce((max, e) => Math.max(max, e.id), 0) + 1;
  }

  add(url: string, title: string): void {
    const before = this.entries.length;
    const last = this.entries[this.entries.length - 1];
    this.entries = addVisit(this.entries, url, title, Date.now(), this.nextId);
    if (this.entries.length !== before || this.entries[this.entries.length - 1] !== last) {
      this.nextId++;
      this.changed();
    }
  }

  setTitle(url: string, title: string): void {
    const next = setTitle(this.entries, url, title);
    if (next.some((e, i) => e !== this.entries[i])) {
      this.entries = next;
      this.changed();
    }
  }

  search(query: string, limit?: number): HistoryEntry[] {
    return searchHistory(this.entries, query, limit);
  }

  /** Sugestões para a barra de endereço (histórico + favoritos). */
  suggest(query: string, bookmarks: readonly SuggestionSource[]): Suggestion[] {
    return suggest(query, this.entries, bookmarks);
  }

  top(limit?: number): ReturnType<typeof topSites> {
    return topSites(this.entries, limit);
  }

  remove(id: number): void {
    this.entries = this.entries.filter((e) => e.id !== id);
    this.changed();
  }

  clear(range: ClearRange): void {
    this.entries = clearRange(this.entries, range, Date.now());
    this.changed();
  }

  flush(): void {
    this.writer.flush();
  }

  private changed(): void {
    this.writer.schedule();
    this.onChange();
  }
}
