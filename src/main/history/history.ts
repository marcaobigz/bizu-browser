/**
 * Histórico de navegação: quais páginas foram abertas e quando.
 *
 * Lógica pura (sem Electron), com teste em test/history.test.ts. Quem grava
 * no disco é history-store.ts.
 *
 * Guardamos só a página principal de cada aba (nunca anúncios ou iframes),
 * no máximo MAX_ENTRIES visitas e nada com mais de MAX_AGE_DAYS dias.
 */

export interface HistoryEntry {
  /** Número único da visita. */
  id: number;
  url: string;
  title: string;
  /** Momento da visita (Date.now()). */
  time: number;
}

export const MAX_ENTRIES = 20_000;
export const MAX_AGE_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Voltar à mesma página em menos que isto conta como a mesma visita. */
const SAME_VISIT_MS = 30 * 60 * 1000;

export function isRecordable(url: string): boolean {
  return /^https?:\/\//i.test(url) && url.length <= 4096;
}

/**
 * Anota uma visita. Se a mesma página foi a última visita há pouco tempo,
 * só atualiza a hora (recarregar não enche o histórico).
 */
export function addVisit(entries: readonly HistoryEntry[], url: string, title: string, time: number, nextId: number): HistoryEntry[] {
  if (!isRecordable(url)) return [...entries];
  const last = entries[entries.length - 1];
  if (last && last.url === url && time - last.time < SAME_VISIT_MS) {
    return [...entries.slice(0, -1), { ...last, time, title: title || last.title }];
  }
  return prune([...entries, { id: nextId, url, title: title.slice(0, 300), time }], time);
}

/** O título chega depois da página: atualiza a visita mais recente daquele endereço. */
export function setTitle(entries: readonly HistoryEntry[], url: string, title: string): HistoryEntry[] {
  for (let i = entries.length - 1; i >= 0; i--) {
    if (entries[i].url === url) {
      if (entries[i].title === title) return [...entries];
      const copy = [...entries];
      copy[i] = { ...entries[i], title: title.slice(0, 300) };
      return copy;
    }
  }
  return [...entries];
}

/** Tira o que passou do limite de idade ou de quantidade. */
export function prune(entries: readonly HistoryEntry[], now: number): HistoryEntry[] {
  const oldest = now - MAX_AGE_DAYS * DAY_MS;
  return entries.filter((e) => e.time >= oldest).slice(-MAX_ENTRIES);
}

/**
 * Busca no título e no endereço (sem diferenciar maiúsculas nem acentos).
 * Devolve da mais nova para a mais antiga.
 */
export function searchHistory(entries: readonly HistoryEntry[], query: string, limit = 200): HistoryEntry[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const result: HistoryEntry[] = [];
  for (let i = entries.length - 1; i >= 0 && result.length < limit; i--) {
    const e = entries[i];
    const text = fold(`${e.title} ${e.url}`);
    if (words.every((w) => text.includes(w))) result.push(e);
  }
  return result;
}

/** Tira acentos e deixa minúsculo: "Açaí" -> "acai". */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export type ClearRange = 'hour' | 'day' | 'week' | 'all';

/** Apaga as visitas do período escolhido ("última hora", "hoje"...). */
export function clearRange(entries: readonly HistoryEntry[], range: ClearRange, now: number): HistoryEntry[] {
  if (range === 'all') return [];
  const ms = range === 'hour' ? 60 * 60 * 1000 : range === 'day' ? DAY_MS : 7 * DAY_MS;
  return entries.filter((e) => e.time < now - ms);
}

/** Sites mais visitados (para a página de nova aba), um por endereço de site. */
export function topSites(entries: readonly HistoryEntry[], limit = 8): Array<{ url: string; title: string; visits: number }> {
  const bySite = new Map<string, { url: string; title: string; visits: number; last: number }>();
  for (const e of entries) {
    let host: string;
    try {
      host = new URL(e.url).hostname.replace(/^www\./, '');
    } catch {
      continue;
    }
    const current = bySite.get(host);
    if (current) {
      current.visits += 1;
      if (e.time >= current.last) Object.assign(current, { url: new URL(e.url).origin, last: e.time, title: e.title || current.title });
    } else {
      bySite.set(host, { url: new URL(e.url).origin, title: e.title || host, visits: 1, last: e.time });
    }
  }
  return [...bySite.values()]
    .sort((a, b) => b.visits - a.visits || b.last - a.last)
    .slice(0, limit)
    .map(({ url, title, visits }) => ({ url, title, visits }));
}

/** Confere o arquivo salvo. */
export function normalizeHistory(raw: unknown, now: number): HistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: HistoryEntry[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const { id, url, title, time } = item as Record<string, unknown>;
    if (typeof id !== 'number' || typeof url !== 'string' || !isRecordable(url) || typeof time !== 'number') continue;
    entries.push({ id, url, title: typeof title === 'string' ? title.slice(0, 300) : '', time });
  }
  entries.sort((a, b) => a.time - b.time);
  return prune(entries, now);
}

/** "Hoje", "Ontem" ou a data, para agrupar o painel. `now` e `time` em ms. */
export function dayLabel(time: number, now: number): string {
  const day = (t: number) => {
    const d = new Date(t);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  };
  const diff = Math.round((day(now) - day(time)) / DAY_MS);
  if (diff === 0) return 'Hoje';
  if (diff === 1) return 'Ontem';
  return new Date(time).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
}
