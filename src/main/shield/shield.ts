import { app, ipcMain, net, Session } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { ElectronBlocker, Request } from '@ghostery/adblocker-electron';
import { siteFromUrl } from './site-list';
import { cacheFileFor, type ListSet } from './shield-settings';

/**
 * Escudo: bloqueio nativo de anúncios e rastreadores.
 *
 * Usa o motor do Ghostery (@ghostery/adblocker-electron), que lê as mesmas
 * listas do EasyList e do uBlock Origin. O bloqueio acontece na sessão de
 * rede do Electron, antes de a requisição sair do computador.
 */
export class Shield {
  private blocker: ElectronBlocker | null = null;
  private blockedTotal = 0;
  private blockedByWebContents = new Map<number, number>();
  private pausedSites = new Set<string>();

  constructor(private readonly onBlocked: () => void) {}

  private session: Session | null = null;
  /** Conta as trocas de listas, para ignorar uma troca que ficou velha. */
  private loadCount = 0;

  async enable(session: Session, listSet: ListSet): Promise<void> {
    this.session = session;
    this.injectScriptletsEarly(session);
    await this.useLists(listSet);
  }

  /**
   * Troca o conjunto de listas (por exemplo, ao ligar ou desligar o bloqueio
   * de avisos de cookies). Enquanto as listas novas carregam, as antigas
   * continuam bloqueando: a página nunca fica sem escudo.
   */
  async useLists(listSet: ListSet): Promise<void> {
    const session = this.session;
    if (!session) return;
    const myLoad = ++this.loadCount;

    // As listas vêm prontas e compiladas do CDN do Ghostery e ficam em cache no disco.
    const fetchImpl = (url: string) => net.fetch(url);
    const caching = {
      path: path.join(app.getPath('userData'), cacheFileFor(listSet)),
      read: fs.readFile,
      write: fs.writeFile,
    };
    const blocker =
      listSet === 'full'
        ? await ElectronBlocker.fromPrebuiltFull(fetchImpl, caching)
        : await ElectronBlocker.fromPrebuiltAdsAndTracking(fetchImpl, caching);

    // A pessoa clicou de novo enquanto carregava: vale só o último clique.
    if (myLoad !== this.loadCount) return;

    blocker.on('request-blocked', (request) => {
      this.blockedTotal += 1;
      // No Electron, tabId é o id do webContents que fez a requisição.
      const count = this.blockedByWebContents.get(request.tabId) ?? 0;
      this.blockedByWebContents.set(request.tabId, count + 1);
      this.onBlocked();
    });
    this.respectPausedSites(blocker);
    this.cssOnly(blocker);

    // Tira o bloqueador antigo e põe o novo no mesmo instante (código
    // síncrono), então nenhuma requisição passa no meio da troca.
    this.blocker?.disableBlockingInSession(session);
    this.blocker = blocker;
    blocker.enableBlockingInSession(session);
    this.onlyFramesForHeaders(session, blocker);
  }

  /**
   * Desempenho: cada "ouvinte" de webRequest faz a requisição parar no
   * processo principal (o mesmo que desenha a janela) antes de seguir.
   * O Ghostery escuta onHeadersReceived em TODAS as requisições, mas só
   * usa isso em páginas e iframes (regras de CSP). Registramos de novo só
   * para esses tipos: imagens, scripts e vídeos pulam esse passo
   * (otimização do Electron 44.1 em diante).
   */
  private onlyFramesForHeaders(session: Session, blocker: ElectronBlocker): void {
    session.webRequest.onHeadersReceived({ urls: ['<all_urls>'], types: ['mainFrame', 'subFrame'] }, (details, callback) =>
      blocker.onHeadersReceived(details, callback),
    );
  }

  /**
   * Scriptlets são pequenos scripts das listas que "desarmam" anúncios por
   * dentro da página (o YouTube depende deles). Eles só funcionam se rodarem
   * ANTES dos scripts do próprio site.
   *
   * O Ghostery pede os scriptlets por uma mensagem assíncrona e eles chegam
   * atrasados: o site já leu os anúncios (e, às vezes, o player quebra no meio).
   * Por isso usamos o nosso preload (shield-preload.ts), que pede os scriptlets
   * de forma síncrona assim que a página nasce, e tiramos os scripts da
   * resposta do Ghostery para não rodarem duas vezes.
   */
  private injectScriptletsEarly(session: Session): void {
    session.registerPreloadScript({
      type: 'frame',
      filePath: path.join(__dirname, '..', '..', 'preload', 'shield-preload.js'),
    });

    // Atenção: no Electron, a resposta síncrona vai embora na PRIMEIRA vez
    // que event.returnValue recebe um valor. Por isso ele é definido uma vez só.
    ipcMain.on('bizu-shield:scriptlets', (event, url: unknown) => {
      event.returnValue = this.scriptletsFor(event, url);
    });
  }

  /**
   * Na primeira chamada o Ghostery devolve CSS + scriptlets. Os scriptlets já
   * rodaram cedo (veja injectScriptletsEarly), então pedimos só o CSS
   * (getInjectionRules: false). Vale para cada bloqueador novo.
   */
  private cssOnly(blocker: ElectronBlocker): void {
    blocker.onInjectCosmeticFilters = async (event, url, msg) => {
      if (this.pausedSites.has(siteFromUrl(event.sender.getURL()) ?? '')) return;
      const { hostname, domain } = Request.fromRawDetails({ url, type: 'main_frame' });
      const isFirstRun = msg === undefined;
      const { active, styles } = blocker.getCosmeticsFilters({
        url,
        hostname,
        domain,
        classes: msg?.classes,
        hrefs: msg?.hrefs,
        ids: msg?.ids,
        getBaseRules: isFirstRun,
        getInjectionRules: false,
        getExtendedRules: false,
        getRulesFromHostname: isFirstRun,
        getRulesFromDOM: !isFirstRun,
        callerContext: { frameId: event.frameId, processId: event.processId, lifecycle: msg?.lifecycle },
      });
      if (active !== false && styles.length > 0) void event.sender.insertCSS(styles, { cssOrigin: 'user' });
    };
  }

  /**
   * Envolve os métodos do bloqueador para pular os sites em que a pessoa
   * desligou o escudo. Olhamos a URL da página (a aba), não a de cada
   * requisição, porque o anúncio vem de outro domínio.
   */
  private respectPausedSites(blocker: ElectronBlocker): void {
    const pageSite = (details: { url: string; resourceType?: string; webContents?: Electron.WebContents }) => {
      const pageUrl = details.resourceType === 'mainFrame' ? details.url : details.webContents?.getURL();
      return pageUrl ? siteFromUrl(pageUrl) : null;
    };
    const paused = (site: string | null) => site !== null && this.pausedSites.has(site);

    const onBeforeRequest = blocker.onBeforeRequest;
    blocker.onBeforeRequest = (details, callback) =>
      paused(pageSite(details)) ? callback({}) : onBeforeRequest(details, callback);

    const onHeadersReceived = blocker.onHeadersReceived;
    blocker.onHeadersReceived = (details, callback) =>
      paused(pageSite(details)) ? callback({}) : onHeadersReceived(details, callback);
  }

  /** Scriptlets para a página principal de uma aba. Lista vazia se não houver. */
  private scriptletsFor(event: Electron.IpcMainEvent, url: unknown): string[] {
    if (!this.blocker) return [];
    // Só a página principal da aba, e só endereços http(s) de verdade.
    if (event.senderFrame !== event.sender.mainFrame || typeof url !== 'string' || !/^https?:/.test(url)) return [];
    if (this.pausedSites.has(siteFromUrl(url) ?? '')) return [];
    const { hostname, domain } = Request.fromRawDetails({ url, type: 'main_frame' });
    const { active, scripts } = this.blocker.getCosmeticsFilters({
      url,
      hostname,
      domain,
      getBaseRules: false,
      getInjectionRules: true,
      getExtendedRules: false,
      getRulesFromHostname: true,
      getRulesFromDOM: false,
    });
    return active === false ? [] : scripts;
  }

  get ready(): boolean {
    return this.blocker !== null;
  }

  get totalBlocked(): number {
    return this.blockedTotal;
  }

  blockedFor(webContentsId: number): number {
    return this.blockedByWebContents.get(webContentsId) ?? 0;
  }

  /** Esquece a contagem de uma aba (ao fechar ou ao navegar para outro site). */
  resetCount(webContentsId: number): void {
    this.blockedByWebContents.delete(webContentsId);
  }

  isPaused(site: string): boolean {
    return this.pausedSites.has(site);
  }

  /** Liga ou desliga o escudo para um site. Devolve o novo estado (true = pausado). */
  togglePause(site: string): boolean {
    if (this.pausedSites.has(site)) {
      this.pausedSites.delete(site);
      return false;
    }
    this.pausedSites.add(site);
    return true;
  }
}
