import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DelayedWriter, readJson } from '../storage/json-file';
import { findByUrl, mergeImported, normalizeBookmarks, parseChromeBookmarks, toggleBookmark, type Bookmark } from './bookmarks';

/** Guarda os favoritos em bookmarks.json, na pasta de dados do Bizu. */
export class BookmarkStore {
  private list: Bookmark[];
  private readonly writer = new DelayedWriter('bookmarks.json', () => this.list, 500);

  constructor(private readonly onChange: (list: Bookmark[]) => void) {
    this.list = normalizeBookmarks(readJson('bookmarks.json'));
  }

  get all(): Bookmark[] {
    return this.list;
  }

  has(url: string): boolean {
    return findByUrl(this.list, url) !== undefined;
  }

  toggle(url: string, title: string): void {
    this.list = toggleBookmark(this.list, url, title, Date.now(), this.nextId());
    this.changed();
  }

  remove(id: number): void {
    this.list = this.list.filter((b) => b.id !== id);
    this.changed();
  }

  /**
   * Importa os favoritos do Chrome deste computador (perfil padrão).
   * Só lê o arquivo; nada sai do computador. Devolve quantos entraram,
   * ou null se o Chrome não foi encontrado.
   */
  importFromChrome(): number | null {
    for (const file of chromeBookmarkFiles()) {
      let raw: unknown;
      try {
        raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      } catch {
        continue;
      }
      const result = mergeImported(this.list, parseChromeBookmarks(raw), Date.now(), this.nextId());
      this.list = result.list;
      this.changed();
      return result.added;
    }
    return null;
  }

  flush(): void {
    this.writer.flush();
  }

  private nextId(): number {
    return this.list.reduce((max, b) => Math.max(max, b.id), 0) + 1;
  }

  private changed(): void {
    this.writer.schedule();
    this.onChange(this.list);
  }
}

/** Onde o Chrome (e o Edge, que usa o mesmo formato) guarda os favoritos. */
function chromeBookmarkFiles(): string[] {
  const home = os.homedir();
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local');
    return [
      path.join(local, 'Google', 'Chrome', 'User Data', 'Default', 'Bookmarks'),
      path.join(local, 'Microsoft', 'Edge', 'User Data', 'Default', 'Bookmarks'),
    ];
  }
  if (process.platform === 'darwin') {
    return [path.join(home, 'Library', 'Application Support', 'Google', 'Chrome', 'Default', 'Bookmarks')];
  }
  return [
    path.join(home, '.config', 'google-chrome', 'Default', 'Bookmarks'),
    path.join(home, '.config', 'chromium', 'Default', 'Bookmarks'),
    path.join(home, '.config', 'microsoft-edge', 'Default', 'Bookmarks'),
  ];
}
