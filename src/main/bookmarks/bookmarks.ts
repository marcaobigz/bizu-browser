/**
 * Favoritos. Lista simples, com pasta opcional, guardada em bookmarks.json.
 *
 * Lógica pura (sem Electron), com teste em test/bookmarks.test.ts.
 * Também lê o arquivo de favoritos do Chrome, para importar.
 */

export interface Bookmark {
  id: number;
  url: string;
  title: string;
  /** Nome da pasta ("" = sem pasta). */
  folder: string;
  /** Quando foi salvo (Date.now()). */
  added: number;
}

export const MAX_BOOKMARKS = 10_000;

export function isBookmarkable(url: string): boolean {
  return /^https?:\/\//i.test(url) && url.length <= 4096;
}

export function findByUrl(list: readonly Bookmark[], url: string): Bookmark | undefined {
  return list.find((b) => b.url === url);
}

/** Salva ou tira dos favoritos (estrela da barra de endereço, Ctrl+D). */
export function toggleBookmark(list: readonly Bookmark[], url: string, title: string, now: number, nextId: number): Bookmark[] {
  if (!isBookmarkable(url)) return [...list];
  if (findByUrl(list, url)) return list.filter((b) => b.url !== url);
  return [...list, { id: nextId, url, title: title.slice(0, 300) || url, folder: '', added: now }].slice(-MAX_BOOKMARKS);
}

export function normalizeBookmarks(raw: unknown): Bookmark[] {
  if (!Array.isArray(raw)) return [];
  const result: Bookmark[] = [];
  const ids = new Set<number>();
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const { id, url, title, folder, added } = item as Record<string, unknown>;
    if (typeof id !== 'number' || ids.has(id) || typeof url !== 'string' || !isBookmarkable(url)) continue;
    ids.add(id);
    result.push({
      id,
      url,
      title: typeof title === 'string' ? title.slice(0, 300) : url,
      folder: typeof folder === 'string' ? folder.slice(0, 100) : '',
      added: typeof added === 'number' ? added : 0,
    });
  }
  return result.slice(0, MAX_BOOKMARKS);
}

/**
 * Lê o arquivo "Bookmarks" do Chrome (um JSON com pastas dentro de pastas)
 * e devolve uma lista simples. A pasta de cada favorito é o caminho das
 * pastas, por exemplo "Faculdade / Cálculo".
 */
export function parseChromeBookmarks(raw: unknown): Array<{ url: string; title: string; folder: string }> {
  const result: Array<{ url: string; title: string; folder: string }> = [];
  const roots = (raw as { roots?: Record<string, unknown> } | null)?.roots;
  if (typeof roots !== 'object' || roots === null) return result;

  const walk = (node: unknown, path: string[], depth: number) => {
    if (depth > 20 || typeof node !== 'object' || node === null || result.length >= MAX_BOOKMARKS) return;
    const { type, url, name, children } = node as Record<string, unknown>;
    if (type === 'url' && typeof url === 'string' && isBookmarkable(url)) {
      result.push({ url, title: typeof name === 'string' ? name.slice(0, 300) : url, folder: path.join(' / ').slice(0, 100) });
    } else if (Array.isArray(children)) {
      const next = depth === 0 ? path : [...path, typeof name === 'string' ? name : ''];
      for (const child of children) walk(child, next.filter(Boolean), depth + 1);
    }
  };
  // "Barra de favoritos" e "Outros favoritos" viram as pastas de primeiro nível.
  for (const [key, root] of Object.entries(roots)) {
    const label = key === 'bookmark_bar' ? 'Barra de favoritos (Chrome)' : key === 'other' ? 'Outros (Chrome)' : 'Chrome';
    walk({ ...(root as object), name: label }, [], 1);
  }
  return result;
}

/** Junta os favoritos importados, sem repetir endereços que já existem. */
export function mergeImported(
  list: readonly Bookmark[],
  imported: ReadonlyArray<{ url: string; title: string; folder: string }>,
  now: number,
  firstId: number,
): { list: Bookmark[]; added: number } {
  const known = new Set(list.map((b) => b.url));
  const next = [...list];
  let id = firstId;
  for (const item of imported) {
    if (known.has(item.url)) continue;
    known.add(item.url);
    next.push({ id: id++, url: item.url, title: item.title || item.url, folder: item.folder, added: now });
  }
  return { list: next.slice(0, MAX_BOOKMARKS), added: id - firstId };
}
