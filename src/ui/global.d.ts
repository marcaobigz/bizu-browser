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
}

interface MemorySettings {
  sleepAfterMinutes: number | null;
  ramLimitMb: number | null;
  lowEndMode: boolean;
}

interface SettingsInfo {
  settings: MemorySettings;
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
  setPanelOpen(open: boolean): void;
  setSettings(changes: Partial<MemorySettings>): void;
  onSettings(callback: (info: SettingsInfo) => void): void;
  onTabs(callback: (tabs: TabState[]) => void): void;
  onStats(callback: (stats: Stats) => void): void;
  onFocusAddress(callback: () => void): void;
}

interface Window {
  bizu: BizuApi;
}
