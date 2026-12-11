import { app, BrowserWindow, clipboard, ipcMain, Menu, net, session, shell, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';
import { writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TabManager, type TabState } from './tabs/tab-manager';
import { Shield } from './shield/shield';
import { ScamGuard } from './shield/scam-guard';
import { buildScamReport, SCAM_REPORT_ENDPOINT, SCAM_REPORT_URL, scamReportUrl } from './shield/scam-list';
import { siteFromUrl } from './shield/site-list';
import { listSetFor, normalizeShieldSettings } from './shield/shield-settings';
import { loadShieldSettings, saveShieldSettings } from './shield/shield-settings-store';
import { memoryByTab, totalMemoryMb } from './memory/memory';
import { pickTabsToSleep } from './memory/sleep-policy';
import { effectiveRules, isLowEndMachine, normalizeSettings } from './memory/settings';
import { loadSettings, saveSettings } from './memory/settings-store';
import { EventLog } from './diagnostics/event-log';
import { SavingsTracker } from './savings/savings-store';
import { savingsReport, shareText } from './savings/savings';

// Liga a sandbox do Chromium para TODOS os processos de página.
app.enableSandbox();

let uiWindow: BrowserWindow | null = null;
let tabs: TabManager | null = null;
const diagnostics = new EventLog();
// Criado depois do app ficar pronto (precisa da pasta de dados).
let savings: SavingsTracker | null = null;
const shield = new Shield(
  (requestType) => {
    savings?.blocked(requestType);
    scheduleStats();
  },
  (kind, text) => diagnostics.add(kind, text),
);

const scamGuard = new ScamGuard((kind, text) => diagnostics.add(kind, text));
// Antes de abrir cada página, confere a lista de golpes. Se bater, a página
// não é pedida e a aba mostra o aviso.
shield.guardPages((details) => {
  const domain = scamGuard.check(details.url);
  if (domain === null) return false;
  diagnostics.add('golpe bloqueado', `${domain} ${details.url}`);
  if (details.webContents) tabs?.showScam(details.webContents.id, { url: details.url, domain });
  return true;
});

/** Largura do painel de RAM, em pixels. Igual a --panel-width no ui.css. */
const PANEL_WIDTH = 320;
/** De quanto em quanto tempo conferimos se alguma aba deve dormir. */
const SLEEP_CHECK_MS = 10_000;

let settings = loadSettings();
let shieldSettings = loadShieldSettings();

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
  window.webContents.once('did-finish-load', () => {
    sendSettings();
    tabs?.create();
  });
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
  on('tab:sleep', (id) => typeof id === 'number' && void sleepTab(id));
  on('savings:copy', () => savings && clipboard.writeText(shareText(savings.current, new Date())));
  on('savings:reset', () => {
    savings?.reset();
    scheduleStats();
  });
  on('scam:leave', (id) => typeof id === 'number' && tabs?.leaveScam(id));
  on('scam:proceed', (id) => typeof id === 'number' && tabs?.openScamAnyway(id, (domain) => scamGuard.allow(domain)));
  on('scam:report', () => tabs?.create(SCAM_REPORT_URL));
  on('scam:report-site', () => reportScamSite());
  on('scam:send-report', (form) => void sendScamReport(form));
  on('panel:set-open', (open) => typeof open === 'boolean' && tabs?.setSidePanelWidth(open ? PANEL_WIDTH : 0));
  on('settings:set', (changes) => {
    // normalizeSettings descarta qualquer valor que não seja uma das opções do painel.
    settings = normalizeSettings(changes, settings);
    saveSettings(settings);
    sendSettings();
    scheduleStats();
  });
  on('shield:toggle', () => {
    const site = siteFromUrl(tabs?.activeUrl() ?? '');
    if (site && shield.ready) {
      shield.togglePause(site);
      tabs?.reload();
    }
    scheduleStats();
  });
  on('shield:set', (changes) => {
    // normalizeShieldSettings só aceita true/false; o resto é ignorado.
    const next = normalizeShieldSettings(changes, shieldSettings);
    if (next.blockAnnoyances === shieldSettings.blockAnnoyances) return;
    shieldSettings = next;
    saveShieldSettings(shieldSettings);
    sendSettings();
    shield
      .useLists(listSetFor(shieldSettings))
      // Recarrega a aba para o aviso de cookies sumir (ou voltar) na hora.
      .then(() => tabs?.reload())
      .catch((error) => console.error('[escudo] não foi possível trocar as listas:', error));
  });
}

/**
 * "Denunciar golpe": abre, numa aba nova, o formulário de denúncia já com o
 * domínio da página atual. Nada é enviado: a pessoa confere e envia no GitHub.
 */
function reportScamSite(): void {
  const url = scamReportUrl(tabs?.activeUrl() ?? '');
  if (url) tabs?.create(url);
}

/**
 * Denúncia anônima: manda para o receptor do bizu-golpes-br só o domínio da
 * página e o que a pessoa escolheu no formulário. A resposta volta para a
 * interface, que mostra se deu certo.
 */
async function sendScamReport(form: unknown): Promise<void> {
  const reply = (ok: boolean, message: string) => uiWindow?.webContents.send('scam:report-result', { ok, message });
  const report = buildScamReport(tabs?.activeUrl() ?? '', form);
  if (!report) return reply(false, 'Abra o site que você quer denunciar e tente de novo.');
  if (!SCAM_REPORT_ENDPOINT) return reply(false, 'A denúncia sem conta ainda não está ligada nesta versão. Use o link do GitHub abaixo.');
  try {
    const response = await net.fetch(SCAM_REPORT_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(report),
      signal: AbortSignal.timeout(15_000),
    });
    const answer = (await response.json().catch(() => ({}))) as { mensagem?: unknown };
    const message = typeof answer.mensagem === 'string' ? answer.mensagem.slice(0, 200) : `Erro ${response.status}.`;
    reply(response.ok, message);
    diagnostics.add('denúncia', `${report.endereco}: ${response.status}`);
  } catch {
    reply(false, 'Sem conexão com o servidor de denúncias. Tente de novo mais tarde.');
  }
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
        { label: 'Denunciar este site como golpe', click: () => reportScamSite() },
        { label: 'Salvar diagnóstico', click: () => saveDiagnostics() },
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

/** Última memória conhecida de cada aba (MB). Serve para saber quanto a aba dormindo poupou. */
const lastKnownMb = new Map<number, number>();
let lastSleepCheck = 0;

function sendStats(): void {
  if (!uiWindow || uiWindow.isDestroyed() || !tabs) return;
  const metrics = app.getAppMetrics().map((m) => ({ pid: m.pid, workingSetSizeKb: m.memory.workingSetSize }));
  const processes = tabs.processIds();
  const states = tabs.states();
  const active = states.find((t) => t.active);
  const activeProcess = processes.find((p) => p.tabId === active?.id);
  const site = siteFromUrl(active?.url ?? '');
  const byTab = memoryByTab(processes, metrics);
  const totalMb = totalMemoryMb(metrics);
  const rules = effectiveRules(settings);

  for (const [id, mb] of Object.entries(byTab)) lastKnownMb.set(Number(id), mb);
  let savedMb = 0;
  for (const tab of states) if (tab.sleeping) savedMb += lastKnownMb.get(tab.id) ?? 0;

  checkSleep(byTab, totalMb);

  uiWindow.webContents.send('stats:update', {
    memoryByTab: byTab,
    totalMb,
    savedMb,
    ramLimitMb: rules.ramLimitMb,
    blockedTotal: shield.totalBlocked,
    blockedActive: activeProcess ? shield.blockedFor(activeProcess.webContentsId) : 0,
    shieldReady: shield.ready,
    sitePaused: site ? shield.isPaused(site) : false,
    savings: savings ? savingsReport(savings.current, new Date()) : null,
  });
}

/** Adormece as abas paradas há muito tempo ou que fazem passar do limite de RAM. */
function checkSleep(byTab: Record<number, number>, totalMb: number): void {
  const now = Date.now();
  // Depois de adormecer, a memória leva alguns segundos para cair na medição.
  // Esperar evita adormecer abas demais por causa de um número atrasado.
  if (!tabs || now - lastSleepCheck < SLEEP_CHECK_MS) return;
  lastSleepCheck = now;

  const rules = effectiveRules(settings);
  const candidates = tabs.activity().map((t) => ({ ...t, memoryMb: byTab[t.id] }));
  const ids = pickTabsToSleep(candidates, { sleepAfterMinutes: rules.sleepAfterMinutes, ramLimitMb: rules.ramLimitMb, totalMb }, now);
  for (const id of ids) void sleepTab(id);
}

/** Adormece uma aba e, se ela dormiu mesmo, conta no relatório de economia. */
async function sleepTab(id: number): Promise<void> {
  const memoryMb = lastKnownMb.get(id) ?? 0;
  const slept = await tabs?.sleep(id, effectiveRules(settings).thumbnails);
  if (slept) savings?.slept(memoryMb);
}

/** Manda para a interface as preferências e a memória do computador. */
function sendSettings(): void {
  if (!uiWindow || uiWindow.isDestroyed()) return;
  const totalBytes = os.totalmem();
  uiWindow.webContents.send('settings:update', {
    settings,
    shield: shieldSettings,
    effective: effectiveRules(settings),
    machineMemoryGb: Math.round((totalBytes / 1024 ** 3) * 10) / 10,
    lowEndSuggested: isLowEndMachine(totalBytes),
  });
}

// --- Diagnóstico -----------------------------------------------------------

/**
 * Salva o diário de diagnóstico na pasta Downloads e mostra o arquivo.
 * Ele tem os endereços visitados, então só sai do computador se a pessoa
 * quiser mandar para alguém.
 */
function saveDiagnostics(): void {
  const metrics = app.getAppMetrics();
  const header = [
    `Diagnóstico do Bizu ${app.getVersion()} — ${new Date().toISOString()}`,
    `Sistema: ${os.type()} ${os.release()} ${os.arch()}, ${(os.totalmem() / 1024 ** 3).toFixed(1)} GB de RAM, ${os.cpus().length} núcleos (${os.cpus()[0]?.model ?? '?'})`,
    `Electron ${process.versions.electron}, Chromium ${process.versions.chrome}`,
    `Memória: ${JSON.stringify(settings)}`,
    `Escudo: ${JSON.stringify(shieldSettings)}, pronto=${shield.ready}, bloqueios=${shield.totalBlocked}`,
    `Memória agora: ${totalMemoryMb(metrics.map((m) => ({ pid: m.pid, workingSetSizeKb: m.memory.workingSetSize })))} MB em ${metrics.length} processos`,
    `Abas: ${tabs?.states().map((t) => `${t.id}${t.active ? '*' : ''}${t.sleeping ? '(dormindo)' : ''} ${t.url}`).join(' | ') ?? '-'}`,
  ];
  const file = path.join(app.getPath('downloads'), `bizu-diagnostico-${Date.now()}.txt`);
  try {
    writeFileSync(file, diagnostics.format(header));
    shell.showItemInFolder(file);
  } catch (error) {
    console.error('[diagnóstico] não foi possível salvar:', error);
  }
}

/** Liga os eventos de uma aba ao diário de diagnóstico. */
function watchForDiagnostics(contents: Electron.WebContents): void {
  const url = () => contents.getURL().slice(0, 120);
  contents.on('console-message', (event) => {
    const { level, message } = event as unknown as { level: string; message: string };
    if (level === 'warning' || level === 'error') diagnostics.add(`console ${level}`, `${url()} :: ${message}`);
  });
  contents.on('did-navigate', (_e, to) => diagnostics.add('navegou', to));
  contents.on('did-navigate-in-page', (_e, to, isMainFrame) => isMainFrame && diagnostics.add('navegou (mesma página)', to));
  contents.on('did-fail-load', (_e, code, desc, failedUrl, isMainFrame) =>
    diagnostics.add('falhou ao carregar', `${isMainFrame ? 'página' : 'iframe'} ${code} ${desc} ${failedUrl}`),
  );
  contents.on('media-started-playing', () => diagnostics.add('vídeo tocando', url()));
  contents.on('media-paused', () => diagnostics.add('vídeo parou', url()));
  contents.on('unresponsive', () => diagnostics.add('página travou', url()));
  contents.on('responsive', () => diagnostics.add('página voltou', url()));
  contents.on('render-process-gone', (_e, d) => diagnostics.add('processo da página morreu', `${d.reason} ${url()}`));
}

// --- Regras de segurança para qualquer webContents criado -----------------
app.on('web-contents-created', (_event, contents) => {
  // Ninguém pode criar <webview> dentro de uma página.
  contents.on('will-attach-webview', (event) => event.preventDefault());
  // Ao trocar de página, zera o contador de bloqueios daquela aba.
  contents.on('did-navigate', () => shield.resetCount(contents.id));
  watchForDiagnostics(contents);
});

app.whenReady().then(async () => {
  savings = new SavingsTracker();
  registerIpc();
  registerShortcuts();
  createWindow();
  setInterval(sendStats, 2000);
  // A lista de golpes carrega em paralelo; depois, confere a cada 6 horas se já tem um dia.
  void scamGuard.load();
  setInterval(() => void scamGuard.load(), 6 * 60 * 60 * 1000);

  try {
    await shield.enable(session.defaultSession, listSetFor(shieldSettings));
  } catch (error) {
    // Sem internet na primeira execução as listas não baixam; o navegador abre mesmo assim.
    console.error('[escudo] não foi possível carregar as listas de bloqueio:', error);
  }
  scheduleStats();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

// Grava o relatório de economia antes de sair (ele fica na memória entre gravações).
app.on('will-quit', () => savings?.save());

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
