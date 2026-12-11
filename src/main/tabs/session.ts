/**
 * Abas da última vez: o que é guardado ao fechar o Bizu e trazido de volta
 * ao abrir. As abas voltam dormindo (sem gastar memória); só a ativa carrega.
 *
 * Lógica pura (sem Electron), com teste em test/session.test.ts.
 */
import { GROUP_COLORS, MAX_GROUP_NAME, type GroupColor, type TabGroup } from './tab-order';

export interface SavedTab {
  url: string;
  title: string;
  pinned: boolean;
  groupId: number | null;
}

export interface SavedSession {
  tabs: SavedTab[];
  groups: TabGroup[];
  /** Posição (em tabs) da aba que estava aberta. */
  activeIndex: number;
}

/** Mais que isto é engano; o arquivo não deve crescer sem fim. */
export const MAX_SAVED_TABS = 500;

export const EMPTY_SESSION: SavedSession = { tabs: [], groups: [], activeIndex: 0 };

function isRestorableUrl(url: unknown): url is string {
  return typeof url === 'string' && url.length <= 4096 && /^https?:\/\//i.test(url);
}

/** Confere o arquivo salvo: endereços que não são http(s) ficam de fora. */
export function normalizeSession(raw: unknown): SavedSession {
  if (typeof raw !== 'object' || raw === null) return { ...EMPTY_SESSION };
  const input = raw as Record<string, unknown>;

  const groups: TabGroup[] = [];
  for (const g of Array.isArray(input.groups) ? input.groups : []) {
    if (typeof g !== 'object' || g === null) continue;
    const { id, name, color, collapsed } = g as Record<string, unknown>;
    if (typeof id !== 'number' || !Number.isInteger(id) || groups.some((x) => x.id === id)) continue;
    groups.push({
      id,
      name: typeof name === 'string' ? name.slice(0, MAX_GROUP_NAME) : '',
      color: (GROUP_COLORS as readonly unknown[]).includes(color) ? (color as GroupColor) : 'cinza',
      collapsed: collapsed === true,
    });
  }
  const groupIds = new Set(groups.map((g) => g.id));

  const tabs: SavedTab[] = [];
  const rawTabs = Array.isArray(input.tabs) ? input.tabs : [];
  let activeIndex = 0;
  const rawActive = typeof input.activeIndex === 'number' ? input.activeIndex : 0;
  rawTabs.forEach((t, index) => {
    if (tabs.length >= MAX_SAVED_TABS || typeof t !== 'object' || t === null) return;
    const { url, title, pinned, groupId } = t as Record<string, unknown>;
    if (!isRestorableUrl(url)) return;
    if (index === rawActive) activeIndex = tabs.length;
    tabs.push({
      url,
      title: typeof title === 'string' ? title.slice(0, 300) : '',
      pinned: pinned === true,
      groupId: typeof groupId === 'number' && groupIds.has(groupId) && pinned !== true ? groupId : null,
    });
  });

  // Grupo sem nenhuma aba não precisa voltar.
  const usedGroups = groups.filter((g) => tabs.some((t) => t.groupId === g.id));
  return { tabs, groups: usedGroups, activeIndex: Math.min(activeIndex, Math.max(0, tabs.length - 1)) };
}
