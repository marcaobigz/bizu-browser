import { BaseWindow, WebContentsView, shell } from 'electron';
import { DEFAULT_SEARCH_URL, isAllowedTabUrl, normalizeInput } from './url';
import { tabWebPreferences } from './web-preferences';
import { DEFAULT_INSETS, pageBounds, type Insets } from './layout';
import {
  cycleTab,
  duplicateTabIds,
  nextGroupColor,
  orderTabs,
  rememberClosed,
  tabByNumber,
  type ClosedTab,
  type GroupColor,
  type TabGroup,
} from './tab-order';
import type { SavedSession } from './session';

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
  /** A página não abriu (sem internet, site fora do ar...): a interface explica. */
  error: PageError | null;
  /** Aba nova, ainda sem site: a interface mostra a página de nova aba. */
  newTab: boolean;
  pinned: boolean;
  groupId: number | null;
  /** Ícone do site (imagem data:), se houver. */
  favicon: string | null;
  audible: boolean;
  muted: boolean;
  /** Zoom em porcentagem (100 = normal). */
  zoom: number;
  translation: TranslationState;
}

export interface TranslationState {
  /** Idioma da página ("en", "es"...), se soubermos. */
  lang: string | null;
  status: 'idle' | 'downloading' | 'translating' | 'done' | 'error';
  /** Texto curto para a faixa de tradução (erro ou andamento). */
  message: string;
}

export interface ScamWarning {
  /** Endereço que a aba tentou abrir. */
  url: string;
  /** Domínio da lista que bateu (ex.: "pix-falso.com.br"). */
  domain: string;
}

export interface PageError {
  url: string;
  code: number;
  description: string;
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
  error: PageError | null;
  pinned: boolean;
  groupId: number | null;
  favicon: string | null;
  translation: TranslationState;
}

/** Informações que a regra de "quem dorme" precisa saber de cada aba. */
export interface TabActivity {
  id: number;
  active: boolean;
  sleeping: boolean;
  audible: boolean;
  pinned: boolean;
  lastActiveAt: number;
}

/** Avisos que o TabManager dá ao main.ts. */
export interface TabEvents {
  /** Crachá (user agent) para abrir este endereço. */
  userAgentFor?: (url: string) => string;
  /** Algo mudou nas abas (a interface redesenha). */
  onChange: (tabs: TabState[], groups: TabGroup[]) => void;
  /** Uma aba abriu uma página nova (para o histórico). */
  onVisit?: (url: string, title: string) => void;
  /** O título da página chegou (para o histórico). */
  onTitle?: (url: string, title: string) => void;
  /** Cada aba nova (processo novo) passa por aqui, para ganhar menu, download etc. */
  onContents?: (tabId: number, contents: Electron.WebContents) => void;
  /** A página terminou de carregar (para detectar o idioma). */
  onLoaded?: (tabId: number, contents: Electron.WebContents) => void;
  /** Transforma o endereço do ícone do site numa imagem data: (a interface não baixa nada da internet). */
  resolveFavicon?: (url: string) => Promise<string | null>;
  /** Resultado da busca na página (Ctrl+F). */
  onFound?: (result: { active: number; total: number }) => void;
}

const NEW_TAB_URL = 'about:blank';
const IDLE_TRANSLATION: TranslationState = { lang: null, status: 'idle', message: '' };
/** Códigos de erro do Chromium que não são erro de verdade (ex.: a pessoa parou o carregamento). */
const IGNORED_ERRORS = new Set([-3 /* ABORTED */]);

/**
 * Cuida das abas: cria, fecha, troca a aba ativa e posiciona cada uma
 * na janela. Cada aba é uma WebContentsView com o seu próprio processo.
 */
export class TabManager {
  private tabs: Tab[] = [];
  private groups: TabGroup[] = [];
  private activeId: number | null = null;
  private nextId = 1;
  private nextGroupId = 1;
  private insets: Insets = DEFAULT_INSETS;
  private closedTabs: ClosedTab[] = [];
  private closed = false;
  /** Endereço de busca do buscador escolhido nos Ajustes. */
  searchUrl = DEFAULT_SEARCH_URL;

  constructor(
    private readonly window: BaseWindow,
    private readonly events: TabEvents,
  ) {
    window.on('resize', () => this.layout());
    // Ao fechar a janela, as abas são destruídas mas ainda disparam alguns
    // eventos (parou de carregar, som...). Depois disso, não avisamos mais nada.
    window.on('closed', () => (this.closed = true));
  }

  /** Abre uma aba nova. Sem endereço, mostra a página de nova aba do Bizu. */
  create(input?: string, options: { background?: boolean; groupId?: number | null } = {}): number {
    const tab = this.newTabRecord();
    tab.groupId = options.groupId !== undefined && this.findGroup(options.groupId ?? -1) ? options.groupId : null;
    // Aba aberta a partir de outra entra logo depois dela (e no mesmo grupo).
    this.insertTab(tab);
    const view = this.attachView(tab);
    if (!options.background) this.activate(tab.id);
    else this.emit();
    void view.webContents.loadURL(input ? normalizeInput(input, this.searchUrl) : NEW_TAB_URL);
    return tab.id;
  }

  private newTabRecord(): Tab {
    return {
      id: this.nextId++,
      view: null,
      lastActiveAt: Date.now(),
      savedUrl: '',
      savedTitle: '',
      thumbnail: null,
      scam: null,
      error: null,
      pinned: false,
      groupId: null,
      favicon: null,
      translation: { ...IDLE_TRANSLATION },
    };
  }

  private insertTab(tab: Tab): void {
    this.tabs.push(tab);
    this.tabs = orderTabs(this.tabs);
  }

  /**
   * Traz de volta as abas da última vez. Elas voltam dormindo (sem processo);
   * só a que estava aberta carrega. Devolve false se não havia nada.
   */
  restore(session: SavedSession): boolean {
    if (session.tabs.length === 0) return false;
    const groupIds = new Map<number, number>();
    for (const g of session.groups) {
      const id = this.nextGroupId++;
      groupIds.set(g.id, id);
      this.groups.push({ ...g, id });
    }
    const ids: number[] = [];
    for (const saved of session.tabs) {
      const tab = this.newTabRecord();
      tab.savedUrl = saved.url;
      tab.savedTitle = saved.title;
      tab.pinned = saved.pinned;
      tab.groupId = saved.groupId === null ? null : (groupIds.get(saved.groupId) ?? null);
      tab.lastActiveAt = 0;
      this.tabs.push(tab);
      ids.push(tab.id);
    }
    this.tabs = orderTabs(this.tabs);
    this.activate(ids[session.activeIndex] ?? ids[0]);
    return true;
  }

  /** O que salvar para a próxima vez (veja tabs/session.ts). */
  snapshot(): SavedSession {
    const states = this.states();
    const tabs = states
      .filter((t) => /^https?:/i.test(t.scam?.url ?? t.error?.url ?? t.url))
      .map((t) => ({ url: t.scam?.url ?? t.error?.url ?? t.url, title: t.title, pinned: t.pinned, groupId: t.groupId, active: t.active }));
    return {
      tabs: tabs.map(({ active: _a, ...rest }) => rest),
      groups: this.groups.filter((g) => tabs.some((t) => t.groupId === g.id)),
      activeIndex: Math.max(0, tabs.findIndex((t) => t.active)),
    };
  }

  /** Cria o processo (WebContentsView) de uma aba e liga os eventos. */
  private attachView(tab: Tab): WebContentsView {
    const view = new WebContentsView({ webPreferences: tabWebPreferences() });
    tab.view = view;
    view.setVisible(false);
    view.setBackgroundColor('#ffffff');
    this.window.contentView.addChildView(view);

    const wc = view.webContents;
    const emit = () => this.emit();
    wc.on('page-title-updated', (_e, title) => {
      this.events.onTitle?.(wc.getURL(), title);
      emit();
    });
    wc.on('did-start-loading', emit);
    wc.on('did-stop-loading', emit);
    wc.on('did-navigate', (_e, url) => {
      tab.error = null;
      tab.favicon = null;
      tab.translation = { ...IDLE_TRANSLATION };
      this.events.onVisit?.(url, wc.getTitle());
      emit();
    });
    wc.on('did-navigate-in-page', (_e, _url, isMainFrame) => {
      if (isMainFrame) emit();
    });
    wc.on('page-favicon-updated', (_e, favicons) => {
      const url = favicons.find((f) => /^https:\/\//i.test(f));
      if (!url || !this.events.resolveFavicon) return;
      void this.events.resolveFavicon(url).then((data) => {
        if (data && liveContents(tab.view) === wc) {
          tab.favicon = data;
          emit();
        }
      });
    });
    wc.on('did-fail-load', (_e, code, description, url, isMainFrame) => {
      if (!isMainFrame || IGNORED_ERRORS.has(code) || tab.scam) return;
      tab.error = { url, code, description };
      emit();
    });
    wc.on('did-finish-load', () => this.events.onLoaded?.(tab.id, wc));
    wc.on('found-in-page', (_e, result) => {
      if (tab.id === this.activeId) this.events.onFound?.({ active: result.activeMatchOrdinal, total: result.matches });
    });
    wc.on('zoom-changed', (_e, direction) => {
      this.zoom(direction === 'in' ? 1 : -1, tab.id);
    });

    // Links que abrem nova janela (target=_blank, window.open) viram nova aba.
    wc.setWindowOpenHandler(({ url, disposition }) => {
      if (isAllowedTabUrl(url)) this.create(url, { background: disposition === 'background-tab', groupId: tab.groupId });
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
    // Crachá (user agent) certo para o endereço novo: o login do Google
    // precisa do original (veja user-agent.ts). O cabeçalho da requisição é
    // trocado em main.ts; aqui acertamos o navigator.userAgent da página.
    const fixUserAgent = (url: string) => {
      const ua = this.events.userAgentFor?.(url);
      if (ua && wc.getUserAgent() !== ua) wc.setUserAgent(ua);
    };
    wc.on('did-redirect-navigation', (details) => {
      if (details.isMainFrame) fixUserAgent(details.url);
    });
    wc.on('did-start-navigation', (details) => {
      if (!details.isMainFrame || details.isSameDocument) return;
      fixUserAgent(details.url);
      if (tab.scam && details.url !== tab.scam.url) this.hideScam(tab);
      if (tab.error && details.url !== tab.error.url) tab.error = null;
    });
    this.events.onContents?.(tab.id, wc);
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
    tab.savedUrl = tab.scam?.url ?? tab.error?.url ?? wc.getURL();
    tab.savedTitle = tab.scam ? 'Site de golpe bloqueado' : wc.getTitle() || 'Nova aba';
    tab.thumbnail = null;
    if (withThumbnail && !tab.scam && !tab.error && wc.getURL() !== NEW_TAB_URL) {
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
    tab.error = null;
    tab.translation = { ...IDLE_TRANSLATION };
    this.window.contentView.removeChildView(view);
    wc.close();
    this.emit();
    return true;
  }

  /** Acorda a aba: cria um processo novo e carrega o endereço guardado. */
  private wake(tab: Tab): void {
    const view = this.attachView(tab);
    const url = isAllowedTabUrl(tab.savedUrl) && tab.savedUrl !== '' ? tab.savedUrl : NEW_TAB_URL;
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
      pinned: t.pinned,
      lastActiveAt: t.lastActiveAt,
    }));
  }

  /** A interface avisa quanto espaço as barras e os painéis ocupam. */
  setInsets(insets: Insets): void {
    this.insets = insets;
    this.layout();
  }

  close(id: number): void {
    const index = this.tabs.findIndex((t) => t.id === id);
    if (index === -1) return;
    const [tab] = this.tabs.splice(index, 1);
    const wc = liveContents(tab.view);
    this.closedTabs = rememberClosed(this.closedTabs, {
      url: tab.scam?.url ?? tab.error?.url ?? wc?.getURL() ?? tab.savedUrl,
      title: wc?.getTitle() ?? tab.savedTitle,
    });
    if (tab.view) {
      this.window.contentView.removeChildView(tab.view);
      wc?.close();
    }
    // Grupo que ficou vazio some.
    this.groups = this.groups.filter((g) => this.tabs.some((t) => t.groupId === g.id));

    if (this.tabs.length === 0) {
      this.create();
      return;
    }
    if (this.activeId === id) {
      const visible = this.visibleTabs();
      const next = visible[Math.min(index, visible.length - 1)] ?? this.tabs[Math.min(index, this.tabs.length - 1)];
      this.activate(next.id);
    } else {
      this.emit();
    }
  }

  /** Ctrl+Shift+T: reabre a última aba fechada. */
  reopenClosed(): void {
    const last = this.closedTabs.pop();
    if (last) this.create(last.url);
  }

  activate(id: number): void {
    const target = this.find(id);
    if (!target) return;
    const now = Date.now();
    const previous = this.active();
    if (previous) previous.lastActiveAt = now; // a aba que deixamos de ver
    target.lastActiveAt = now;
    this.activeId = id;
    // Abrir uma aba de um grupo recolhido abre o grupo.
    const group = target.groupId === null ? undefined : this.findGroup(target.groupId);
    if (group?.collapsed) group.collapsed = false;
    if (!target.view) this.wake(target);
    this.updateVisibility();
    this.layout();
    target.view?.webContents.focus();
    this.emit();
  }

  /** Ctrl+Tab e Ctrl+Shift+Tab. */
  cycle(step: 1 | -1): void {
    const next = cycleTab(this.visibleTabs().map((t) => t.id), this.activeId, step);
    if (next !== null) this.activate(next);
  }

  /** Ctrl+1 a Ctrl+9. */
  activateNumber(n: number): void {
    const id = tabByNumber(this.visibleTabs().map((t) => t.id), n);
    if (id !== null) this.activate(id);
  }

  /** Abas que aparecem na faixa (as de grupo recolhido ficam escondidas). */
  private visibleTabs(): Tab[] {
    return this.tabs.filter((t) => t.groupId === null || !this.findGroup(t.groupId)?.collapsed || t.id === this.activeId);
  }

  // --- Fixar, duplicar, grupos ------------------------------------------

  setPinned(id: number, pinned: boolean): void {
    const tab = this.find(id);
    if (!tab) return;
    tab.pinned = pinned;
    if (pinned) tab.groupId = null;
    this.tabs = orderTabs(this.tabs);
    this.emit();
  }

  setMuted(id: number, muted: boolean): void {
    liveContents(this.find(id)?.view ?? null)?.setAudioMuted(muted);
    this.emit();
  }

  duplicate(id: number): void {
    const tab = this.find(id);
    if (!tab) return;
    const url = liveContents(tab.view)?.getURL() ?? tab.savedUrl;
    if (url) this.create(url, { groupId: tab.groupId });
  }

  /** Fecha as abas com endereço repetido. Devolve quantas fechou. */
  closeDuplicates(): number {
    const ids = duplicateTabIds(this.states().map((t) => ({ id: t.id, url: t.url, active: t.active })));
    for (const id of ids) this.close(id);
    return ids.length;
  }

  closeOthers(id: number): void {
    for (const tab of [...this.tabs]) if (tab.id !== id && !tab.pinned) this.close(tab.id);
  }

  /** Põe a aba num grupo (groupId null = grupo novo). Devolve o id do grupo. */
  addToGroup(id: number, groupId: number | null): number | null {
    const tab = this.find(id);
    if (!tab) return null;
    let group = groupId === null ? undefined : this.findGroup(groupId);
    if (!group) {
      group = { id: this.nextGroupId++, name: '', color: nextGroupColor(this.groups), collapsed: false };
      this.groups.push(group);
    }
    tab.pinned = false;
    tab.groupId = group.id;
    this.tabs = orderTabs(this.tabs);
    this.emit();
    return group.id;
  }

  removeFromGroup(id: number): void {
    const tab = this.find(id);
    if (!tab) return;
    tab.groupId = null;
    this.groups = this.groups.filter((g) => this.tabs.some((t) => t.groupId === g.id));
    this.tabs = orderTabs(this.tabs);
    this.emit();
  }

  /**
   * Muda nome, cor ou "recolhido" de um grupo. Recolher devolve as abas que
   * podem dormir (o main.ts adormece e conta no relatório de economia).
   */
  updateGroup(groupId: number, change: Partial<Pick<TabGroup, 'name' | 'color' | 'collapsed'>>): number[] {
    const group = this.findGroup(groupId);
    if (!group) return [];
    Object.assign(group, change);
    let toSleep: number[] = [];
    if (change.collapsed) {
      const members = this.tabs.filter((t) => t.groupId === groupId);
      // A aba ativa sai do grupo recolhido: vamos para outra aba fora dele.
      if (members.some((t) => t.id === this.activeId)) {
        const outside = this.tabs.find((t) => t.groupId !== groupId);
        if (outside) this.activate(outside.id);
        else group.collapsed = false;
      }
      toSleep = members.filter((t) => t.id !== this.activeId && t.view).map((t) => t.id);
    }
    this.emit();
    return toSleep;
  }

  closeGroup(groupId: number): void {
    for (const tab of this.tabs.filter((t) => t.groupId === groupId)) this.close(tab.id);
  }

  ungroup(groupId: number): void {
    for (const tab of this.tabs) if (tab.groupId === groupId) tab.groupId = null;
    this.groups = this.groups.filter((g) => g.id !== groupId);
    this.emit();
  }

  groupList(): TabGroup[] {
    return this.groups.map((g) => ({ ...g }));
  }

  // --- Avisos no lugar da página ----------------------------------------

  /**
   * O escudo barrou um site de golpe nesta aba. A página fica escondida e a
   * interface (que está por baixo das páginas) mostra o aviso.
   */
  showScam(webContentsId: number, warning: ScamWarning): void {
    const tab = this.tabs.find((t) => liveContents(t.view)?.id === webContentsId);
    if (!tab) return;
    tab.scam = warning;
    tab.error = null;
    this.emit();
  }

  /** Tira o aviso de golpe de uma aba e devolve o que ele dizia. */
  private hideScam(tab: Tab): ScamWarning | null {
    const warning = tab.scam;
    if (!warning) return null;
    tab.scam = null;
    this.emit();
    return warning;
  }

  /** Botão "Voltar para a segurança": volta à página anterior (ou à nova aba). */
  leaveScam(id: number): void {
    const tab = this.find(id);
    const wc = liveContents(tab?.view ?? null);
    if (!tab || !wc) return;
    const warning = this.hideScam(tab);
    if (!warning) return;
    // A tentativa barrada pode ter ficado no histórico como página de erro.
    const stuckOnScam = wc.getURL() === warning.url || wc.getURL() === '';
    if (stuckOnScam && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
    else if (stuckOnScam) void wc.loadURL(NEW_TAB_URL);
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

  // --- Navegação ---------------------------------------------------------

  navigate(input: string): void {
    const tab = this.active();
    if (!tab) return;
    if (!tab.view) this.wake(tab);
    void tab.view?.webContents.loadURL(normalizeInput(input, this.searchUrl));
  }

  back(): void {
    this.activeContents()?.navigationHistory.goBack();
  }

  forward(): void {
    this.activeContents()?.navigationHistory.goForward();
  }

  /** Recarrega. Na página de erro, tenta de novo o endereço que falhou. */
  reload(ignoreCache = false): void {
    const tab = this.active();
    const wc = this.activeContents();
    if (!tab || !wc) return;
    if (tab.error) {
      const url = tab.error.url;
      tab.error = null;
      this.emit();
      void wc.loadURL(url);
    } else if (ignoreCache) wc.reloadIgnoringCache();
    else wc.reload();
  }

  stop(): void {
    this.activeContents()?.stop();
  }

  closeActive(): void {
    if (this.activeId !== null) this.close(this.activeId);
  }

  activeUrl(): string | null {
    const tab = this.active();
    return tab?.scam?.url ?? tab?.error?.url ?? this.activeContents()?.getURL() ?? null;
  }

  activeTitle(): string {
    return this.activeContents()?.getTitle() ?? '';
  }

  /** webContents da aba ativa (null se ela não existe ou dorme). */
  activeContents(): Electron.WebContents | null {
    return liveContents(this.active()?.view ?? null);
  }

  contentsOf(id: number): Electron.WebContents | null {
    return liveContents(this.find(id)?.view ?? null);
  }

  /** Ctrl+ +, Ctrl+ - e Ctrl+0. step 0 volta para 100%. */
  zoom(step: -1 | 0 | 1, id = this.activeId): void {
    const wc = id === null ? null : this.contentsOf(id);
    if (!wc) return;
    const levels = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];
    const current = wc.getZoomFactor();
    let next = 1;
    if (step === 1) next = levels.find((l) => l > current + 0.001) ?? 5;
    if (step === -1) next = [...levels].reverse().find((l) => l < current - 0.001) ?? 0.25;
    wc.setZoomFactor(next);
    this.emit();
  }

  /** Busca na página (Ctrl+F). Texto vazio limpa a busca. */
  findInPage(text: string, forward: boolean, findNext: boolean): void {
    const wc = this.activeContents();
    if (!wc) return;
    if (text === '') {
      wc.stopFindInPage('clearSelection');
      this.events.onFound?.({ active: 0, total: 0 });
    } else {
      wc.findInPage(text, { forward, findNext });
    }
  }

  stopFind(): void {
    this.activeContents()?.stopFindInPage('keepSelection');
  }

  setTranslation(id: number, state: Partial<TranslationState>): void {
    const tab = this.find(id);
    if (!tab) return;
    tab.translation = { ...tab.translation, ...state };
    this.emit();
  }

  translationOf(id: number): TranslationState | null {
    return this.find(id)?.translation ?? null;
  }

  /** Id da aba ativa. */
  get activeTabId(): number | null {
    return this.activeId;
  }

  /** Id da aba que é dona de um webContents. */
  tabIdOf(contents: Electron.WebContents): number | null {
    return this.tabs.find((t) => liveContents(t.view) === contents)?.id ?? null;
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
    return this.tabs.map((tab) => {
      const { id, view, savedUrl, savedTitle, thumbnail, scam, error, pinned, groupId, favicon, translation } = tab;
      const wc = liveContents(view);
      const base = { id, active: id === this.activeId, pinned, groupId, thumbnail: null, scam: null, error: null };
      if (!wc) {
        return {
          ...base,
          title: savedTitle || 'Nova aba',
          url: savedUrl,
          loading: false,
          canGoBack: false,
          canGoForward: false,
          sleeping: true,
          thumbnail,
          newTab: false,
          favicon: null,
          audible: false,
          muted: false,
          zoom: 100,
          translation: { ...IDLE_TRANSLATION },
        };
      }
      const url = wc.getURL();
      const newTab = !scam && !error && (url === NEW_TAB_URL || url === '');
      return {
        ...base,
        title: scam ? 'Site de golpe bloqueado' : error ? 'Página não abriu' : newTab ? 'Nova aba' : wc.getTitle() || url,
        url: scam ? scam.url : error ? error.url : newTab ? '' : url,
        loading: wc.isLoading(),
        canGoBack: wc.navigationHistory.canGoBack(),
        canGoForward: wc.navigationHistory.canGoForward(),
        sleeping: false,
        scam,
        error,
        newTab,
        favicon,
        audible: wc.isCurrentlyAudible(),
        muted: wc.isAudioMuted(),
        zoom: Math.round(wc.getZoomFactor() * 100),
        translation,
      };
    });
  }

  /** Só a aba ativa aparece, e só se tiver uma página para mostrar. */
  private updateVisibility(): void {
    const states = this.states();
    for (const tab of this.tabs) {
      const state = states.find((s) => s.id === tab.id);
      tab.view?.setVisible(tab.id === this.activeId && !!state && !state.scam && !state.error && !state.newTab);
    }
  }

  private layout(): void {
    const bounds = pageBounds(this.window.getContentBounds(), this.insets);
    for (const tab of this.tabs) tab.view?.setBounds(bounds);
  }

  private find(id: number): Tab | undefined {
    return this.tabs.find((t) => t.id === id);
  }

  private findGroup(id: number): TabGroup | undefined {
    return this.groups.find((g) => g.id === id);
  }

  private active(): Tab | undefined {
    return this.activeId === null ? undefined : this.find(this.activeId);
  }

  private emit(): void {
    if (this.closed || this.window.isDestroyed()) return;
    this.updateVisibility();
    this.events.onChange(this.states(), this.groupList());
  }
}

export type { TabGroup, GroupColor };

/**
 * O webContents de uma aba, se ele ainda existe. Quando a janela fecha, a
 * view é destruída e `view.webContents` pode virar undefined: foi isso que
 * causou o erro "Cannot read properties of undefined (reading 'isDestroyed')".
 */
function liveContents(view: WebContentsView | null): Electron.WebContents | null {
  const wc = view?.webContents;
  return wc && !wc.isDestroyed() ? wc : null;
}
