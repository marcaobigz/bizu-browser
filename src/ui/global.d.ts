// Tipos da API que o preload expõe para a interface (window.bizu).
interface TabState {
  id: number;
  title: string;
  url: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  active: boolean;
}

interface Stats {
  memoryByTab: Record<number, number>;
  totalMb: number;
  blockedTotal: number;
  blockedActive: number;
  shieldReady: boolean;
  sitePaused: boolean;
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
  onTabs(callback: (tabs: TabState[]) => void): void;
  onStats(callback: (stats: Stats) => void): void;
  onFocusAddress(callback: () => void): void;
}

interface Window {
  bizu: BizuApi;
}
