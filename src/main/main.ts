import { app, BrowserWindow, ipcMain, Menu, session, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';
import path from 'node:path';
import { TabManager, type TabState } from './tabs/tab-manager';
import { Shield } from './shield/shield';
import { siteFromUrl } from './shield/site-list';
import { memoryByTab, totalMemoryMb } from './memory/memory';

// Liga a sandbox do Chromium para TODOS os processos de página.
app.enableSandbox();

let uiWindow: BrowserWindow | null = null;
let tabs: TabManager | null = null;
const shield = new Shield(() => scheduleStats());

function createWindow(): void {
  uiWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 600,
    minHeight: 400,
    title: 'Bizu',
    backgroundColor: '#1e1f22',
    autoHideMenuBar: true, // menu escondido (aparece com Alt); os atalhos continuam valendo
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'ui-preload.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const window = uiWindow;
  tabs = new TabManager(window, (states: TabState[]) => {
    if (!window.isDestroyed()) window.webContents.send('tabs:update', states);
    scheduleStats();
  });

  void window.loadFile(path.join(__dirname, '..', 'ui', 'index.html'));
  window.webContents.once('did-finish-load', () => tabs?.create());
  window.on('closed', () => {
    uiWindow = null;
    tabs = null;
  });
}

/** Só aceita mensagens vindas da interface do navegador, nunca de um site. */
function fromUi(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
  return uiWindow !== null && event.sender === uiWindow.webContents;
}

function registerIpc(): void {
  const on = (channel: string, handler: (...args: unknown[]) => void) =>
    ipcMain.on(channel, (event, ...args) => {
      if (fromUi(event)) handler(...args);
    });

  on('tab:new', () => tabs?.create());
  on('tab:close', (id) => typeof id === 'number' && tabs?.close(id));
  on('tab:activate', (id) => typeof id === 'number' && tabs?.activate(id));
  on('nav:go', (text) => typeof text === 'string' && tabs?.navigate(text));
  on('nav:back', () => tabs?.back());
  on('nav:forward', () => tabs?.forward());
  on('nav:reload', () => tabs?.reload());
  on('shield:toggle', () => {
    const site = siteFromUrl(tabs?.activeUrl() ?? '');
    if (site && shield.ready) {
      shield.togglePause(site);
      tabs?.reload();
    }
    scheduleStats();
  });
}

/** Atalhos de teclado. O menu fica escondido, mas os atalhos funcionam. */
function registerShortcuts(): void {
  const menu = Menu.buildFromTemplate([
    {
      label: 'Bizu',
      submenu: [
        { label: 'Nova aba', accelerator: 'CmdOrCtrl+T', click: () => tabs?.create() },
        { label: 'Fechar aba', accelerator: 'CmdOrCtrl+W', click: () => tabs?.closeActive() },
        { label: 'Recarregar', accelerator: 'CmdOrCtrl+R', click: () => tabs?.reload() },
        { label: 'Recarregar', accelerator: 'F5', click: () => tabs?.reload(), visible: false },
        { label: 'Barra de endereço', accelerator: 'CmdOrCtrl+L', click: () => uiWindow?.webContents.send('ui:focus-address') },
        { label: 'Voltar', accelerator: 'Alt+Left', click: () => tabs?.back() },
        { label: 'Avançar', accelerator: 'Alt+Right', click: () => tabs?.forward() },
        { type: 'separator' },
        { label: 'Ferramentas de desenvolvedor', accelerator: 'CmdOrCtrl+Shift+I', role: 'toggleDevTools' },
        { role: 'quit', label: 'Sair' },
      ],
    },
  ]);
  Menu.setApplicationMenu(menu);
}

// --- Estatísticas: memória por aba e anúncios bloqueados -------------------
let statsTimer: NodeJS.Timeout | null = null;

function scheduleStats(): void {
  if (statsTimer) return;
  statsTimer = setTimeout(() => {
    statsTimer = null;
    sendStats();
  }, 250);
}

function sendStats(): void {
  if (!uiWindow || uiWindow.isDestroyed() || !tabs) return;
  const metrics = app.getAppMetrics().map((m) => ({ pid: m.pid, workingSetSizeKb: m.memory.workingSetSize }));
  const processes = tabs.processIds();
  const active = tabs.states().find((t) => t.active);
  const activeProcess = processes.find((p) => p.tabId === active?.id);
  const site = siteFromUrl(active?.url ?? '');

  uiWindow.webContents.send('stats:update', {
    memoryByTab: memoryByTab(processes, metrics),
    totalMb: totalMemoryMb(metrics),
    blockedTotal: shield.totalBlocked,
    blockedActive: activeProcess ? shield.blockedFor(activeProcess.webContentsId) : 0,
    shieldReady: shield.ready,
    sitePaused: site ? shield.isPaused(site) : false,
  });
}

// --- Regras de segurança para qualquer webContents criado -----------------
app.on('web-contents-created', (_event, contents) => {
  // Ninguém pode criar <webview> dentro de uma página.
  contents.on('will-attach-webview', (event) => event.preventDefault());
  // Ao trocar de página, zera o contador de bloqueios daquela aba.
  contents.on('did-navigate', () => shield.resetCount(contents.id));
});

app.whenReady().then(async () => {
  registerIpc();
  registerShortcuts();
  createWindow();
  setInterval(sendStats, 2000);

  try {
    await shield.enable(session.defaultSession);
  } catch (error) {
    // Sem internet na primeira execução as listas não baixam; o navegador abre mesmo assim.
    console.error('[escudo] não foi possível carregar as listas de bloqueio:', error);
  }
  scheduleStats();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
