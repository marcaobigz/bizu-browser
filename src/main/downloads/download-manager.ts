import { app, shell, type BrowserWindow, type DownloadItem, type Session } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { DelayedWriter, readJson } from '../storage/json-file';
import { MAX_REMEMBERED, normalizeDownloads, safeFileName, uniqueFileName, type DownloadInfo } from './downloads';

/**
 * Downloads: o Electron avisa quando um começa (evento will-download) e nos
 * dá o progresso. Aqui guardamos a lista e mandamos para o painel.
 */
export class DownloadManager {
  private list: DownloadInfo[];
  private items = new Map<number, DownloadItem>();
  private nextId: number;
  private readonly writer = new DelayedWriter('downloads.json', () => this.list, 1000);
  private lastSent = 0;

  constructor(
    private readonly onChange: (list: DownloadInfo[]) => void,
    private readonly askWhereToSave: () => boolean,
    private readonly window: () => BrowserWindow | null,
  ) {
    this.list = normalizeDownloads(readJson('downloads.json'));
    this.nextId = this.list.reduce((max, d) => Math.max(max, d.id), 0) + 1;
  }

  get all(): DownloadInfo[] {
    return this.list;
  }

  attach(session: Session): void {
    session.on('will-download', (_event, item) => this.start(item));
  }

  private start(item: DownloadItem): void {
    const id = this.nextId++;
    const folder = app.getPath('downloads');
    const name = uniqueFileName(safeFileName(item.getFilename()), (n) => fs.existsSync(path.join(folder, n)));
    const target = path.join(folder, name);
    if (this.askWhereToSave()) {
      // O Electron mostra a janela "Salvar como" já com a pasta e o nome.
      item.setSaveDialogOptions({ defaultPath: target });
    } else {
      item.setSavePath(target);
    }

    const info: DownloadInfo = {
      id,
      url: item.getURL().slice(0, 4096),
      fileName: name,
      path: target,
      receivedBytes: 0,
      totalBytes: item.getTotalBytes(),
      state: 'progressing',
      startTime: Date.now(),
      speed: 0,
    };
    this.list = [...this.list, info].slice(-MAX_REMEMBERED);
    this.items.set(id, item);

    let lastBytes = 0;
    let lastTime = Date.now();
    item.on('updated', (_e, state) => {
      const now = Date.now();
      const bytes = item.getReceivedBytes();
      if (now - lastTime >= 1000) {
        info.speed = Math.round(((bytes - lastBytes) * 1000) / (now - lastTime));
        lastBytes = bytes;
        lastTime = now;
      }
      info.receivedBytes = bytes;
      info.totalBytes = item.getTotalBytes();
      const savePath = item.getSavePath();
      if (savePath) {
        info.path = savePath;
        info.fileName = path.basename(savePath);
      }
      info.state = state === 'interrupted' ? 'interrupted' : item.isPaused() ? 'paused' : 'progressing';
      this.changed(false);
    });
    item.once('done', (_e, state) => {
      info.receivedBytes = item.getReceivedBytes();
      info.state = state === 'completed' ? 'completed' : state === 'cancelled' ? 'cancelled' : 'interrupted';
      info.speed = 0;
      if (item.getSavePath()) info.path = item.getSavePath();
      this.items.delete(id);
      this.changed(true);
      // Pisca o ícone na barra de tarefas quando termina com o Bizu em segundo plano.
      const win = this.window();
      if (state === 'completed' && win && !win.isFocused()) win.flashFrame(true);
    });
    this.changed(true);
  }

  pause(id: number): void {
    this.items.get(id)?.pause();
  }

  resume(id: number): void {
    const item = this.items.get(id);
    if (item?.canResume()) item.resume();
  }

  cancel(id: number): void {
    this.items.get(id)?.cancel();
  }

  /** Abre o arquivo com o programa padrão do sistema. */
  open(id: number): void {
    const info = this.list.find((d) => d.id === id);
    if (info?.state === 'completed' && fs.existsSync(info.path)) void shell.openPath(info.path);
  }

  showInFolder(id: number): void {
    const info = this.list.find((d) => d.id === id);
    if (info && fs.existsSync(info.path)) shell.showItemInFolder(info.path);
    else void shell.openPath(app.getPath('downloads'));
  }

  openFolder(): void {
    void shell.openPath(app.getPath('downloads'));
  }

  /** Tira da lista os que já terminaram (o arquivo continua no computador). */
  clearFinished(): void {
    this.list = this.list.filter((d) => d.state === 'progressing' || d.state === 'paused');
    this.changed(true);
  }

  /** Antes de fechar o Bizu: há downloads em andamento? */
  get inProgress(): number {
    return this.items.size;
  }

  flush(): void {
    this.writer.flush();
  }

  /** Avisa o painel. Durante o download, no máximo 2 vezes por segundo. */
  private changed(important: boolean): void {
    const now = Date.now();
    if (!important && now - this.lastSent < 500) return;
    this.lastSent = now;
    if (important) this.writer.schedule();
    this.onChange(this.list);
  }
}

