import { BaseWindow, WebContentsView, shell } from 'electron';
import { isAllowedTabUrl, normalizeInput } from './url';
import { tabWebPreferences } from './web-preferences';

/** Altura da área da interface (barra de abas + barra de endereço), em pixels. */
export const TOOLBAR_HEIGHT = 84;

export interface TabState {
  id: number;
  title: string;
  url: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  active: boolean;
}

interface Tab {
  id: number;
  view: WebContentsView;
}

/**
 * Cuida das abas: cria, fecha, troca a aba ativa e posiciona cada uma
 * na janela. Cada aba é uma WebContentsView com o seu próprio processo.
 */
export class TabManager {
  private tabs: Tab[] = [];
  private activeId: number | null = null;
  private nextId = 1;

  constructor(
    private readonly window: BaseWindow,
    private readonly onChange: (tabs: TabState[]) => void,
  ) {
    window.on('resize', () => this.layout());
  }

  create(input = 'https://duckduckgo.com'): number {
    const view = new WebContentsView({ webPreferences: tabWebPreferences() });
    const tab: Tab = { id: this.nextId++, view };
    this.tabs.push(tab);
    this.window.contentView.addChildView(view);

    const wc = view.webContents;
    const emit = () => this.emit();
    wc.on('page-title-updated', emit);
    wc.on('did-start-loading', emit);
    wc.on('did-stop-loading', emit);
    wc.on('did-navigate', emit);
    wc.on('did-navigate-in-page', emit);

    // Links que abrem nova janela (target=_blank, window.open) viram nova aba.
    wc.setWindowOpenHandler(({ url }) => {
      if (isAllowedTabUrl(url)) this.create(url);
      return { action: 'deny' };
    });

    // Protocolos externos (mailto:, etc.) vão para o app padrão do sistema.
    wc.on('will-navigate', (event, url) => {
      if (!isAllowedTabUrl(url)) {
        event.preventDefault();
        if (url.startsWith('mailto:')) void shell.openExternal(url);
      }
    });

    this.activate(tab.id);
    void wc.loadURL(normalizeInput(input));
    return tab.id;
  }

  close(id: number): void {
    const index = this.tabs.findIndex((t) => t.id === id);
    if (index === -1) return;
    const [tab] = this.tabs.splice(index, 1);
    this.window.contentView.removeChildView(tab.view);
    tab.view.webContents.close();

    if (this.tabs.length === 0) {
      this.create();
      return;
    }
    if (this.activeId === id) {
      const next = this.tabs[Math.min(index, this.tabs.length - 1)];
      this.activate(next.id);
    } else {
      this.emit();
    }
  }

  activate(id: number): void {
    if (!this.find(id)) return;
    this.activeId = id;
    for (const tab of this.tabs) tab.view.setVisible(tab.id === id);
    this.layout();
    this.active()?.view.webContents.focus();
    this.emit();
  }

  navigate(input: string): void {
    const tab = this.active();
    if (tab) void tab.view.webContents.loadURL(normalizeInput(input));
  }

  back(): void {
    this.active()?.view.webContents.navigationHistory.goBack();
  }

  forward(): void {
    this.active()?.view.webContents.navigationHistory.goForward();
  }

  reload(): void {
    this.active()?.view.webContents.reload();
  }

  closeActive(): void {
    if (this.activeId !== null) this.close(this.activeId);
  }

  activeUrl(): string | null {
    return this.active()?.view.webContents.getURL() ?? null;
  }

  /** Lista de [id da aba, pid do processo] usada pelo painel de memória. */
  processIds(): Array<{ tabId: number; webContentsId: number; pid: number }> {
    return this.tabs
      .filter((t) => !t.view.webContents.isDestroyed())
      .map((t) => ({
        tabId: t.id,
        webContentsId: t.view.webContents.id,
        pid: t.view.webContents.getOSProcessId(),
      }));
  }

  states(): TabState[] {
    return this.tabs.map(({ id, view }) => {
      const wc = view.webContents;
      return {
        id,
        title: wc.getTitle() || 'Nova aba',
        url: wc.getURL(),
        loading: wc.isLoading(),
        canGoBack: wc.navigationHistory.canGoBack(),
        canGoForward: wc.navigationHistory.canGoForward(),
        active: id === this.activeId,
      };
    });
  }

  private layout(): void {
    const { width, height } = this.window.getContentBounds();
    for (const tab of this.tabs) {
      tab.view.setBounds({ x: 0, y: TOOLBAR_HEIGHT, width, height: Math.max(0, height - TOOLBAR_HEIGHT) });
    }
  }

  private find(id: number): Tab | undefined {
    return this.tabs.find((t) => t.id === id);
  }

  private active(): Tab | undefined {
    return this.activeId === null ? undefined : this.find(this.activeId);
  }

  private emit(): void {
    this.onChange(this.states());
  }
}
