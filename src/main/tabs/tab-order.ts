/**
 * Regras de organização das abas: fixadas, grupos, duplicadas, abas
 * fechadas recentemente e Ctrl+Tab.
 *
 * Lógica pura (sem Electron), com teste em test/tab-order.test.ts.
 */

/** O mínimo que estas regras precisam saber de uma aba. */
export interface OrderedTab {
  id: number;
  pinned: boolean;
  groupId: number | null;
}

export const GROUP_COLORS = ['caramelo', 'verde', 'azul', 'roxo', 'rosa', 'vermelho', 'amarelo', 'cinza'] as const;
export type GroupColor = (typeof GROUP_COLORS)[number];

export interface TabGroup {
  id: number;
  name: string;
  color: GroupColor;
  /** Grupo recolhido: as abas somem da faixa e adormecem. */
  collapsed: boolean;
}

export const MAX_GROUP_NAME = 40;

/**
 * Põe as abas na ordem que a faixa mostra: fixadas primeiro e as abas de um
 * mesmo grupo sempre juntas (na posição da primeira aba do grupo). Fora
 * isso, a ordem em que foram abertas não muda.
 */
export function orderTabs<T extends OrderedTab>(tabs: readonly T[]): T[] {
  const pinned = tabs.filter((t) => t.pinned);
  const rest = tabs.filter((t) => !t.pinned);
  const result: T[] = [];
  const placedGroups = new Set<number>();
  for (const tab of rest) {
    if (tab.groupId === null) {
      result.push(tab);
    } else if (!placedGroups.has(tab.groupId)) {
      placedGroups.add(tab.groupId);
      result.push(...rest.filter((t) => t.groupId === tab.groupId));
    }
  }
  // Aba fixada não fica em grupo.
  return [...pinned.map((t) => (t.groupId === null ? t : { ...t, groupId: null })), ...result];
}

/** Ids das abas repetidas (mesmo endereço), mantendo a primeira de cada endereço e a ativa. */
export function duplicateTabIds(tabs: ReadonlyArray<{ id: number; url: string; active: boolean }>): number[] {
  const keep = new Map<string, number>();
  const key = (url: string) => url.replace(/#.*$/, '').replace(/\/$/, '');
  // A aba ativa nunca é fechada: ela "ganha" o endereço dela.
  for (const tab of tabs) if (tab.active && tab.url) keep.set(key(tab.url), tab.id);
  const result: number[] = [];
  for (const tab of tabs) {
    if (!tab.url || tab.url === 'about:blank') continue;
    const k = key(tab.url);
    const owner = keep.get(k);
    if (owner === undefined) keep.set(k, tab.id);
    else if (owner !== tab.id) result.push(tab.id);
  }
  return result;
}

/**
 * Próxima aba para Ctrl+Tab (step = 1) ou Ctrl+Shift+Tab (step = -1),
 * dando a volta no fim. `visibleIds` já vem na ordem da faixa.
 */
export function cycleTab(visibleIds: readonly number[], activeId: number | null, step: 1 | -1): number | null {
  if (visibleIds.length === 0) return null;
  const index = activeId === null ? -1 : visibleIds.indexOf(activeId);
  if (index === -1) return visibleIds[0];
  return visibleIds[(index + step + visibleIds.length) % visibleIds.length];
}

/** Ctrl+1 a Ctrl+8 vão para a aba N; Ctrl+9 vai sempre para a última. */
export function tabByNumber(visibleIds: readonly number[], n: number): number | null {
  if (visibleIds.length === 0 || n < 1 || n > 9) return null;
  if (n === 9) return visibleIds[visibleIds.length - 1];
  return visibleIds[n - 1] ?? null;
}

export interface ClosedTab {
  url: string;
  title: string;
}

/** Quantas abas fechadas o Ctrl+Shift+T lembra. */
export const MAX_CLOSED_TABS = 25;

/** Guarda uma aba fechada (a mais recente fica no fim). Páginas em branco não contam. */
export function rememberClosed(stack: readonly ClosedTab[], tab: ClosedTab): ClosedTab[] {
  if (!/^https?:/i.test(tab.url)) return [...stack];
  return [...stack, tab].slice(-MAX_CLOSED_TABS);
}

/** Confere o que a interface mandou para mudar um grupo. Devolve null se não for válido. */
export function normalizeGroupChange(raw: unknown): Partial<Pick<TabGroup, 'name' | 'color' | 'collapsed'>> | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const input = raw as Record<string, unknown>;
  const change: Partial<Pick<TabGroup, 'name' | 'color' | 'collapsed'>> = {};
  if (typeof input.name === 'string') change.name = input.name.trim().slice(0, MAX_GROUP_NAME);
  if (typeof input.color === 'string' && (GROUP_COLORS as readonly string[]).includes(input.color)) change.color = input.color as GroupColor;
  if (typeof input.collapsed === 'boolean') change.collapsed = input.collapsed;
  return Object.keys(change).length > 0 ? change : null;
}

/** Cor do próximo grupo: a primeira que ainda não está em uso. */
export function nextGroupColor(groups: readonly TabGroup[]): GroupColor {
  const used = new Set(groups.map((g) => g.color));
  return GROUP_COLORS.find((c) => !used.has(c)) ?? GROUP_COLORS[groups.length % GROUP_COLORS.length];
}
