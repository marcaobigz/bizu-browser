import { app, net, Session } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { ElectronBlocker } from '@ghostery/adblocker-electron';
import { siteFromUrl } from './site-list';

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

  async enable(session: Session): Promise<void> {
    const cachePath = path.join(app.getPath('userData'), 'shield-engine.bin');

    // As listas vêm prontas e compiladas do CDN do Ghostery e ficam em cache no disco.
    this.blocker = await ElectronBlocker.fromPrebuiltAdsAndTracking((url) => net.fetch(url), {
      path: cachePath,
      read: fs.readFile,
      write: fs.writeFile,
    });

    this.blocker.on('request-blocked', (request) => {
      this.blockedTotal += 1;
      // No Electron, tabId é o id do webContents que fez a requisição.
      const count = this.blockedByWebContents.get(request.tabId) ?? 0;
      this.blockedByWebContents.set(request.tabId, count + 1);
      this.onBlocked();
    });

    this.respectPausedSites(this.blocker);
    this.blocker.enableBlockingInSession(session);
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

    const onInjectCosmeticFilters = blocker.onInjectCosmeticFilters;
    blocker.onInjectCosmeticFilters = async (event, url, msg) => {
      if (paused(siteFromUrl(event.sender.getURL()))) return;
      return onInjectCosmeticFilters(event, url, msg);
    };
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
