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
  /** Aba adormecida: o processo foi fechado para liberar memória. */
  sleeping: boolean;
  /** Miniatura (data:image/jpeg) tirada antes de dormir, se houver. */
  thumbnail: string | null;
  /** A aba tentou abrir um site de golpe: a interface mostra o aviso no lugar da página. */
  scam: ScamWarning | null;
}

export interface ScamWarning {
  /** Endereço que a aba tentou abrir. */
  url: string;
  /** Domínio da lista que bateu (ex.: "pix-falso.com.br"). */
  domain: string;
}

interface Tab {
  id: number;
  /** null quando a aba está dormindo (sem processo). */
  view: WebContentsView | null;
  /** Momento em que a pessoa usou a aba pela última vez (Date.now()). */
  lastActiveAt: number;
  /** Guardados quando a aba dorme, para mostrar e para acordar. */
  savedUrl: string;
  savedTitle: string;
  thumbnail: string | null;
  scam: ScamWarning | null;
}

/** Informações que a regra de "quem dorme" precisa saber de cada aba. */
export interface TabActivity {
  id: number;
  active: boolean;
  sleeping: boolean;
  audible: boolean;
  lastActiveAt: number;
}

/**
 * Cuida das abas: cria, fecha, troca a aba ativa e posiciona cada uma
 * na janela. Cada aba é uma WebContentsView com o seu próprio processo.
 */
export class TabManager {
  private tabs: Tab[] = [];
  private activeId: number | null = null;
  private nextId = 1;
  /** Largura (px) reservada à direita para o painel de RAM. 0 = fechado. */
  private sidePanelWidth = 0;
  private closed = false;

  constructor(
    private readonly window: BaseWindow,
    private readonly onChange: (tabs: TabState[]) => void,
  ) {
    window.on('resize', () => this.layout());
    // Ao fechar a janela, as abas são destruídas mas ainda disparam alguns
    // eventos (parou de carregar, som...). Depois disso, não avisamos mais nada.
    window.on('closed', () => (this.closed = true));
  }

  create(input = 'https://duckduckgo.com'): number {
    const tab: Tab = { id: this.nextId++, view: null, lastActiveAt: Date.now(), savedUrl: '', savedTitle: '', thumbnail: null, scam: null };
    this.tabs.push(tab);
    const view = this.attachView(tab);
    this.activate(tab.id);
    void view.webContents.loadURL(normalizeInput(input));
    return tab.id;
  }

  /** Cria o processo (WebContentsView) de uma aba e liga os eventos. */
  private attachView(tab: Tab): WebContentsView {
    const view = new WebContentsView({ webPreferences: tabWebPreferences() });
    tab.view = view;
    view.setVisible(false);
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

    // Som começou ou parou: avisa (a regra de dormir respeita abas com som).
    wc.on('audio-state-changed', emit);

    // A aba foi para outro endereço: o aviso de golpe some.
    wc.on('did-start-navigation', (details) => {
      if (details.isMainFrame && !details.isSameDocument && tab.scam && details.url !== tab.scam.url) this.hideScam(tab);
    });
    return view;
  }

  /**
   * Adormece a aba: guarda endereço, título e (opcional) uma miniatura,
   * e fecha o processo. A aba ativa e abas tocando som não dormem.
   * Devolve true se a aba dormiu de fato (conta no relatório de economia).
   */
  async sleep(id: number, withThumbnail = true): Promise<boolean> {
    const tab = this.find(id);
    if (!tab?.view || tab.id === this.activeId) return false;
    const view = tab.view;
    const wc = view.webContents;
    if (wc.isDestroyed() || wc.isCurrentlyAudible()) return false;

    // Aba com aviso de golpe guarda o endereço do golpe: ao acordar, o aviso volta.
    tab.savedUrl = tab.scam?.url ?? wc.getURL();
    tab.savedTitle = tab.scam ? 'Site de golpe bloqueado' : wc.getTitle() || 'Nova aba';
    tab.thumbnail = null;
    if (withThumbnail) {
      try {
        // Miniatura pequena em JPEG: ocupa poucos KB, bem menos que o processo.
        const image = await wc.capturePage();
        if (!image.isEmpty()) {
          tab.thumbnail = 'data:image/jpeg;base64,' + image.resize({ width: 240 }).toJPEG(60).toString('base64');
        }
      } catch {
        // Sem miniatura não tem problema: a aba dorme mesmo assim.
      }
    }

    // Enquanto tirávamos a foto, a pessoa pode ter aberto ou fechado a aba.
    if (tab.view !== view || tab.id === this.activeId || !this.find(id)) return false;
    tab.view = null;
    tab.scam = null;
    this.window.contentView.removeChildView(view);
    wc.close();
    this.emit();
    return true;
  }

  /** Acorda a aba: cria um processo novo e carrega o endereço guardado. */
  private wake(tab: Tab): void {
    const view = this.attachView(tab);
    const url = isAllowedTabUrl(tab.savedUrl) ? tab.savedUrl : 'about:blank';
    tab.thumbnail = null;
    void view.webContents.loadURL(url);
  }

  /** Dados de uso de cada aba, para decidir quem dorme. */
  activity(): TabActivity[] {
    return this.tabs.map((t) => ({
      id: t.id,
      active: t.id === this.activeId,
      sleeping: t.view === null,
      audible: liveContents(t.view)?.isCurrentlyAudible() ?? false,
      lastActiveAt: t.lastActiveAt,
    }));
  }

  /** Abre ou fecha o espaço do painel de RAM à direita das páginas. */
  setSidePanelWidth(width: number): void {
    this.sidePanelWidth = Math.max(0, Math.round(width));
    this.layout();
  }

  close(id: number): void {
    const index = this.tabs.findIndex((t) => t.id === id);
    if (index === -1) return;
    const [tab] = this.tabs.splice(index, 1);
    if (tab.view) {
      this.window.contentView.removeChildView(tab.view);
      tab.view.webContents.close();
    }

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
    const target = this.find(id);
    if (!target) return;
    const now = Date.now();
    const previous = this.active();
    if (previous) previous.lastActiveAt = now; // a aba que deixamos de ver
    target.lastActiveAt = now;
    this.activeId = id;
    if (!target.view) this.wake(target);
    this.updateVisibility();
    this.layout();
    target.view?.webContents.focus();
    this.emit();
  }

  /**
   * O escudo barrou um site de golpe nesta aba. A página fica escondida e a
   * interface (que está por baixo das páginas) mostra o aviso.
   */
  showScam(webContentsId: number, warning: ScamWarning): void {
    const tab = this.tabs.find((t) => liveContents(t.view)?.id === webContentsId);
    if (!tab) return;
    tab.scam = warning;
    this.updateVisibility();
    this.emit();
  }

  /** Tira o aviso de golpe de uma aba e devolve o que ele dizia. */
  private hideScam(tab: Tab): ScamWarning | null {
    const warning = tab.scam;
    if (!warning) return null;
    tab.scam = null;
    this.updateVisibility();
    this.emit();
    return warning;
  }

  /** Botão "Voltar para a segurança": volta à página anterior (ou à inicial). */
  leaveScam(id: number): void {
    const tab = this.find(id);
    const wc = liveContents(tab?.view ?? null);
    if (!tab || !wc) return;
    const warning = this.hideScam(tab);
    if (!warning) return;
    // A tentativa barrada pode ter ficado no histórico como página de erro.
    const stuckOnScam = wc.getURL() === warning.url || wc.getURL() === '';
    if (stuckOnScam && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
    else if (stuckOnScam) void wc.loadURL(normalizeInput('https://duckduckgo.com'));
  }

  /**
   * Botão "Abrir mesmo assim": devolve o aviso para o main.ts liberar o
   * domínio e abre a página.
   */
  openScamAnyway(id: number, allow: (domain: string) => void): void {
    const tab = this.find(id);
    const wc = liveContents(tab?.view ?? null);
    if (!tab || !wc) return;
    const warning = this.hideScam(tab);
    if (!warning) return;
    allow(warning.domain);
    void wc.loadURL(warning.url);
  }

  navigate(input: string): void {
    void this.active()?.view?.webContents.loadURL(normalizeInput(input));
  }

  back(): void {
    this.active()?.view?.webContents.navigationHistory.goBack();
  }

  forward(): void {
    this.active()?.view?.webContents.navigationHistory.goForward();
  }

  reload(): void {
    this.active()?.view?.webContents.reload();
  }

  closeActive(): void {
    if (this.activeId !== null) this.close(this.activeId);
  }

  activeUrl(): string | null {
    return this.active()?.view?.webContents.getURL() ?? null;
  }

  /** Lista de [id da aba, pid do processo] usada pelo painel de memória. */
  processIds(): Array<{ tabId: number; webContentsId: number; pid: number }> {
    const result: Array<{ tabId: number; webContentsId: number; pid: number }> = [];
    for (const t of this.tabs) {
      const wc = liveContents(t.view);
      if (!wc) continue; // aba dormindo não tem processo
      result.push({ tabId: t.id, webContentsId: wc.id, pid: wc.getOSProcessId() });
    }
    return result;
  }

  states(): TabState[] {
    return this.tabs.map(({ id, view, savedUrl, savedTitle, thumbnail, scam }) => {
      const wc = liveContents(view);
      if (!wc) {
        return {
          id,
          title: savedTitle || 'Nova aba',
          url: savedUrl,
          loading: false,
          canGoBack: false,
          canGoForward: false,
          active: id === this.activeId,
          sleeping: true,
          thumbnail,
          scam: null,
        };
      }
      return {
        id,
        title: scam ? 'Site de golpe bloqueado' : wc.getTitle() || 'Nova aba',
        url: scam ? scam.url : wc.getURL(),
        loading: wc.isLoading(),
        canGoBack: wc.navigationHistory.canGoBack(),
        canGoForward: wc.navigationHistory.canGoForward(),
        active: id === this.activeId,
        sleeping: false,
        thumbnail: null,
        scam,
      };
    });
  }

  /** Só a aba ativa aparece, e só se não estiver mostrando o aviso de golpe. */
  private updateVisibility(): void {
    for (const tab of this.tabs) tab.view?.setVisible(tab.id === this.activeId && tab.scam === null);
  }

  private layout(): void {
    const { width, height } = this.window.getContentBounds();
    const pageWidth = Math.max(0, width - this.sidePanelWidth);
    for (const tab of this.tabs) {
      tab.view?.setBounds({ x: 0, y: TOOLBAR_HEIGHT, width: pageWidth, height: Math.max(0, height - TOOLBAR_HEIGHT) });
    }
  }

  private find(id: number): Tab | undefined {
    return this.tabs.find((t) => t.id === id);
  }

  private active(): Tab | undefined {
    return this.activeId === null ? undefined : this.find(this.activeId);
  }

  private emit(): void {
    if (this.closed || this.window.isDestroyed()) return;
    this.onChange(this.states());
  }
}

/**
 * O webContents de uma aba, se ele ainda existe. Quando a janela fecha, a
 * view é destruída e `view.webContents` pode virar undefined: foi isso que
 * causou o erro "Cannot read properties of undefined (reading 'isDestroyed')".
 */
function liveContents(view: WebContentsView | null): Electron.WebContents | null {
  const wc = view?.webContents;
  return wc && !wc.isDestroyed() ? wc : null;
}
