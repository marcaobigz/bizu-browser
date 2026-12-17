/**
 * Sugestões da barra de endereço: enquanto a pessoa digita, mostramos páginas
 * do histórico e dos favoritos que combinam com o texto.
 *
 * Lógica pura (sem Electron), com teste em test/suggestions.test.ts.
 */

import { fold, type HistoryEntry } from './history';

export interface Suggestion {
  url: string;
  title: string;
  kind: 'bookmark' | 'history';
}

export interface SuggestionSource {
  url: string;
  title: string;
}

export const MAX_SUGGESTIONS = 6;

/** "https://www.g1.globo.com/x" -> "g1.globo.com/x" (o que a pessoa costuma digitar). */
export function bareUrl(url: string): string {
  return url.replace(/^https?:\/\//i, '').replace(/^www\./i, '');
}

/**
 * Pontua cada página: começar pelo que foi digitado vale mais que conter;
 * favoritos e páginas visitadas muitas vezes sobem na lista.
 */
export function suggest(
  query: string,
  history: readonly HistoryEntry[],
  bookmarks: readonly SuggestionSource[],
  limit = MAX_SUGGESTIONS,
): Suggestion[] {
  const q = fold(query.trim());
  if (!q || q.length > 200) return [];
  const words = q.split(/\s+/).filter(Boolean);
  const candidates = new Map<string, { s: Suggestion; visits: number; last: number }>();

  // Do fim para o começo: a visita mais recente dá o título.
  for (let i = history.length - 1; i >= 0; i--) {
    const e = history[i];
    const c = candidates.get(e.url);
    if (c) c.visits++;
    else candidates.set(e.url, { s: { url: e.url, title: e.title, kind: 'history' }, visits: 1, last: e.time });
  }
  for (const b of bookmarks) {
    const c = candidates.get(b.url);
    if (c) c.s = { url: b.url, title: b.title || c.s.title, kind: 'bookmark' };
    else candidates.set(b.url, { s: { url: b.url, title: b.title, kind: 'bookmark' }, visits: 0, last: 0 });
  }

  const scored: Array<{ s: Suggestion; score: number; last: number }> = [];
  for (const { s, visits, last } of candidates.values()) {
    const bare = fold(bareUrl(s.url));
    const text = `${fold(s.title)} ${bare}`;
    if (!words.every((w) => text.includes(w))) continue;
    let score = Math.min(visits, 20);
    if (bare.startsWith(q)) score += 100;
    else if (fold(s.title).startsWith(q)) score += 40;
    if (s.kind === 'bookmark') score += 30;
    // Endereços curtos (a página inicial do site) primeiro.
    score -= Math.min(bare.length, 100) / 20;
    scored.push({ s, score, last });
  }
  scored.sort((a, b) => b.score - a.score || b.last - a.last);
  return scored.slice(0, limit).map((x) => x.s);
}
