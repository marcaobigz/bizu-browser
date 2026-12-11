// Tipos da API que o preload expõe para a interface (window.bizu).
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

interface SettingsInfo {
  settings: MemorySettings;
  shield: ShieldSettings;
  effective: { sleepAfterMinutes: number | null; ramLimitMb: number | null; thumbnails: boolean };
  machineMemoryGb: number;
  lowEndSuggested: boolean;
}

interface BizuApi {
  newTab(): void;
  closeTab(id: number): void;
  activateTab(id: number): void;
  go(text: string): void;
  back(): void;
  forward(): void;
  reload(): void;
  toggleShield(): void;
  sleepTab(id: number): void;
  leaveScam(id: number): void;
  openScamAnyway(id: number): void;
  reportScamMistake(): void;
  reportScamSite(): void;
  sendScamReport(form: { tipo: string; canal: string; descricao: string }): void;
  onScamReportResult(callback: (result: { ok: boolean; message: string }) => void): void;
  setPanelOpen(open: boolean): void;
  copySavings(): void;
  resetSavings(): void;
  setSettings(changes: Partial<MemorySettings>): void;
  setShieldSettings(changes: Partial<ShieldSettings>): void;
  onSettings(callback: (info: SettingsInfo) => void): void;
  onTabs(callback: (tabs: TabState[]) => void): void;
  onStats(callback: (stats: Stats) => void): void;
  onFocusAddress(callback: () => void): void;
}

interface Window {
  bizu: BizuApi;
}
