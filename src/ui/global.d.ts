// Tipos da API que o preload expõe para a interface (window.bizu).
// Os scripts da interface (ui.ts, ui-panels.ts, ui-pages.ts) são scripts
// comuns de navegador: sem import/export, todos enxergam estes tipos.

interface TranslationState {
  lang: string | null;
  status: 'idle' | 'downloading' | 'translating' | 'done' | 'error';
  message: string;
}

interface TabState {
  id: number;
  title: string;
  url: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  active: boolean;
  sleeping: boolean;
  thumbnail: string | null;
  /** Site de golpe barrado: a interface mostra o aviso no lugar da página. */
  scam: { url: string; domain: string } | null;
  /** A página não abriu: a interface mostra uma explicação. */
  error: { url: string; code: number; description: string } | null;
  /** Aba nova (sem site): a interface mostra a página de nova aba. */
  newTab: boolean;
  pinned: boolean;
  groupId: number | null;
  favicon: string | null;
  audible: boolean;
  muted: boolean;
  zoom: number;
  translation: TranslationState;
  bookmarked: boolean;
}

type GroupColor = 'caramelo' | 'verde' | 'azul' | 'roxo' | 'rosa' | 'vermelho' | 'amarelo' | 'cinza';

interface TabGroup {
  id: number;
  name: string;
  color: GroupColor;
  collapsed: boolean;
}

interface TabsUpdate {
  tabs: TabState[];
  groups: TabGroup[];
}

interface Stats {
  memoryByTab: Record<number, number>;
  totalMb: number;
  /** Memória que as abas dormindo usavam antes de dormir (MB). */
  savedMb: number;
  /** Limite em vigor (já contando o Modo PC fraco). null = sem limite. */
  ramLimitMb: number | null;
  blockedTotal: number;
  blockedActive: number;
  shieldReady: boolean;
  sitePaused: boolean;
  /** Relatório de economia, já em texto. null antes do app ficar pronto. */
  savings: SavingsReport | null;
}

interface SavingsReport {
  since: string;
  blocked: string;
  data: string;
  time: string;
  tabsSlept: string;
  ramFreed: string;
}

interface MemorySettings {
  sleepAfterMinutes: number | null;
  ramLimitMb: number | null;
  lowEndMode: boolean;
}

interface ShieldSettings {
  /** Bloquear avisos de cookies e outras irritações. */
  blockAnnoyances: boolean;
}

interface BrowserSettings {
  searchEngine: string;
  restoreTabs: boolean;
  verticalTabs: boolean;
  askWhereToSave: boolean;
  offerTranslation: boolean;
  googleSignIn: 'electron' | 'firefox' | 'chrome';
}

interface SettingsInfo {
  settings: MemorySettings;
  shield: ShieldSettings;
  browser: BrowserSettings;
  engines: Array<{ id: string; name: string }>;
  effective: { sleepAfterMinutes: number | null; ramLimitMb: number | null; thumbnails: boolean };
  machineMemoryGb: number;
  lowEndSuggested: boolean;
}

interface Suggestion {
  url: string;
  title: string;
  kind: 'bookmark' | 'history';
}

interface HistoryItem {
  id: number;
  url: string;
  title: string;
  time: number;
  day: string;
}

interface Bookmark {
  id: number;
  url: string;
  title: string;
  folder: string;
  added: number;
}

interface DownloadItemInfo {
  id: number;
  url: string;
  fileName: string;
  path: string;
  receivedBytes: number;
  totalBytes: number;
  state: 'progressing' | 'paused' | 'completed' | 'cancelled' | 'interrupted';
  text: string;
}

interface UiCommand {
  name: string;
  id?: number;
}

type Listener<T> = (callback: (value: T) => void) => void;

interface BizuApi {
  newTab(url?: string): void;
  closeTab(id: number): void;
  activateTab(id: number): void;
  sleepTab(id: number): void;
  tabMenu(id: number): void;
  reopenTab(): void;
  closeDuplicates(): void;
  groupMenu(id: number): void;
  setGroup(id: number, change: Partial<Pick<TabGroup, 'name' | 'color' | 'collapsed'>>): void;
  go(text: string): void;
  back(): void;
  forward(): void;
  reload(): void;
  stop(): void;
  setLayout(insets: { top: number; left: number }): void;
  find(text: string, forward: boolean, findNext: boolean): void;
  stopFind(): void;
  zoom(step: -1 | 0 | 1): void;
  translate(): void;
  showOriginal(): void;
  toggleBookmark(): void;
  removeBookmark(id: number): void;
  importChromeBookmarks(): void;
  queryHistory(text: string): void;
  removeHistory(id: number): void;
  clearHistory(range: 'hour' | 'day' | 'week' | 'all'): void;
  queryHome(): void;
  querySuggestions(text: string): void;
  openDownload(id: number): void;
  showDownload(id: number): void;
  pauseDownload(id: number): void;
  resumeDownload(id: number): void;
  cancelDownload(id: number): void;
  clearDownloads(): void;
  openDownloadsFolder(): void;
  toggleShield(): void;
  leaveScam(id: number): void;
  openScamAnyway(id: number): void;
  reportScamMistake(): void;
  reportScamSite(): void;
  sendScamReport(form: { tipo: string; canal: string; descricao: string }): void;
  copySavings(): void;
  resetSavings(): void;
  setSettings(changes: Partial<MemorySettings>): void;
  setShieldSettings(changes: Partial<ShieldSettings>): void;
  setBrowserSettings(changes: Partial<BrowserSettings>): void;
  makeDefaultBrowser(): void;
  clearData(what: { history?: boolean; cookies?: boolean; cache?: boolean }): void;
  saveDiagnostics(): void;
  onTabs: Listener<TabsUpdate>;
  onStats: Listener<Stats>;
  onSettings: Listener<SettingsInfo>;
  onCommand: Listener<UiCommand>;
  onFindResult: Listener<{ active: number; total: number }>;
  onHistory: Listener<{ query: string; items: HistoryItem[] }>;
  onHistoryChanged: Listener<void>;
  onHome: Listener<{ topSites: Array<{ url: string; title: string; visits: number }> }>;
  onSuggestions: Listener<{ query: string; items: Suggestion[] }>;
  onBookmarks: Listener<Bookmark[]>;
  onBookmarksImported: Listener<number | null>;
  onDownloads: Listener<{ items: DownloadItemInfo[]; progress: number | null }>;
  onDataCleared: Listener<void>;
  onScamReportResult: Listener<{ ok: boolean; message: string }>;
}

interface Window {
  bizu: BizuApi;
}
