import { app, BrowserWindow, clipboard, crashReporter, ipcMain, Menu, net, session, shell, type IpcMainEvent, type MenuItemConstructorOptions } from 'electron';
import { writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TabManager, type TabGroup, type TabState } from './tabs/tab-manager';
import { cleanUserAgent, firefoxUserAgent, GOOGLE_SIGN_IN_HOSTS, userAgentFor, type UserAgents } from './tabs/user-agent';
import { normalizeInsets } from './tabs/layout';
import { GROUP_COLORS, normalizeGroupChange } from './tabs/tab-order';
import { normalizeSession } from './tabs/session';
import { isAllowedTabUrl } from './tabs/url';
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
import { normalizeBrowserSettings, SEARCH_ENGINES, searchUrlFor, type BrowserSettings } from './prefs/browser-settings';
import { DelayedWriter, readJson, writeJson } from './storage/json-file';
import { HistoryStore } from './history/history-store';
import { dayLabel, type ClearRange } from './history/history';
import { BookmarkStore } from './bookmarks/bookmarks-store';
import { DownloadManager } from './downloads/download-manager';
import { describeDownload, overallProgress } from './downloads/downloads';
import { TranslatorHost } from './translate/translator-host';
import { downloadSize, isSupportedSource, LANGUAGE_NAMES, pageLanguage } from './translate/languages';
import { applyScript, COLLECT_SCRIPT, DETECT_SCRIPT, RESTORE_SCRIPT, TRANSLATE_WORLD } from './translate/page-translate';
import { showGroupMenu, showPageMenu, showTabMenu } from './menus/context-menu';

// Liga a sandbox do Chromium para TODOS os processos de página.
app.enableSandbox();

// Crachá (user agent): sem "Electron" e "bizu-browser" no geral, mas o
// original na página de login do Google (veja tabs/user-agent.ts).
const ORIGINAL_USER_AGENT = app.userAgentFallback;
const CLEAN_USER_AGENT = cleanUserAgent(ORIGINAL_USER_AGENT, app.getName());
app.userAgentFallback = CLEAN_USER_AGENT;
const USER_AGENTS: UserAgents = {
  clean: CLEAN_USER_AGENT,
  original: ORIGINAL_USER_AGENT,
  firefox: firefoxUserAgent(ORIGINAL_USER_AGENT, Date.now()),
};
const signInUserAgent = (url: string) => userAgentFor(url, USER_AGENTS, browserSettings.googleSignIn);

// Um Bizu só: abrir de novo (ou clicar num link de outro programa com o
// Bizu como navegador padrão) manda o endereço para a janela que já existe.
if (!app.requestSingleInstanceLock()) {
  // Já tem um Bizu aberto: ele recebe o pedido e este fecha na hora.
  console.log('O Bizu já está aberto: mandei o pedido para a janela que já existe.');
  app.quit();
}

let uiWindow: BrowserWindow | null = null;
let tabs: TabManager | null = null;
const diagnostics = new EventLog();
// Criados depois do app ficar pronto (precisam da pasta de dados).
let savings: SavingsTracker | null = null;
let history: HistoryStore | null = null;
let bookmarks: BookmarkStore | null = null;
let downloads: DownloadManager | null = null;
const translator = new TranslatorHost();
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

/** De quanto em quanto tempo conferimos se alguma aba deve dormir. */
const SLEEP_CHECK_MS = 10_000;

let settings = loadSettings();
let shieldSettings = loadShieldSettings();
let browserSettings: BrowserSettings = normalizeBrowserSettings(readJson('browser-settings.json'));

/** Abas abertas, guardadas para voltar na próxima vez. */
const sessionWriter = new DelayedWriter('session.json', () => tabs?.snapshot() ?? { tabs: [], groups: [], activeIndex: 0 }, 2000);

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
  tabs = new TabManager(window, {
    onChange: (states, groups) => {
      sendTabs(states, groups);
      scheduleStats();
      sessionWriter.schedule();
    },
    onVisit: (url, title) => history?.add(url, title),
    onTitle: (url, title) => history?.setTitle(url, title),
    onContents: (_tabId, contents) => {
      contents.on('context-menu', (_e, params) => {
        showPageMenu(contents, params, {
          openTab: (url, background) => tabs?.create(url, { background }),
          search: (text) => tabs?.create(searchUrlFor(browserSettings) + encodeURIComponent(text)),
          translatePage: () => {
            const id = tabs?.tabIdOf(contents);
            if (id != null) void translatePage(id);
          },
          canTranslate: () => {
            const id = tabs?.tabIdOf(contents);
            return id != null && isSupportedSource(tabs?.translationOf(id)?.lang ?? 'en');
          },
        });
      });
    },
    onLoaded: (tabId, contents) => void detectLanguage(tabId, contents),
    onFound: (result) => uiWindow?.webContents.send('find:result', result),
    resolveFavicon: (url) => faviconAsDataUrl(url),
    userAgentFor: (url) => signInUserAgent(url),
  });
  tabs.searchUrl = searchUrlFor(browserSettings);

  void window.loadFile(path.join(__dirname, '..', 'ui', 'index.html'));
  window.webContents.once('did-finish-load', () => {
    sendSettings();
    sendBookmarks();
    sendDownloads();
    const restored = browserSettings.restoreTabs && tabs?.restore(normalizeSession(readJson('session.json')));
    if (!restored) tabs?.create();
    for (const url of urlsFromArgs(process.argv)) tabs?.create(url);
  });
  // Antes de a janela sumir, guarda as abas abertas.
  window.on('close', () => sessionWriter.flush());
  window.on('closed', () => {
    note('a janela foi fechada');
    uiWindow = null;
    tabs = null;
  });
}

/** Manda as abas para a interface, marcando a que está nos favoritos. */
function sendTabs(states: TabState[], groups: TabGroup[]): void {
  if (!uiWindow || uiWindow.isDestroyed()) return;
  const marked = states.map((t) => ({ ...t, bookmarked: !!t.url && (bookmarks?.has(t.url) ?? false) }));
  uiWindow.webContents.send('tabs:update', { tabs: marked, groups });
}

/** Endereços passados ao abrir o Bizu (ex.: link clicado em outro programa). */
function urlsFromArgs(argv: string[]): string[] {
  return argv.slice(1).filter((arg) => /^https?:\/\//i.test(arg) && isAllowedTabUrl(arg));
}

app.on('second-instance', (_event, argv) => {
  if (!uiWindow) return;
  if (uiWindow.isMinimized()) uiWindow.restore();
  uiWindow.focus();
  const urls = urlsFromArgs(argv);
  if (urls.length === 0) tabs?.create();
  for (const url of urls) tabs?.create(url);
});

/** Só aceita mensagens vindas da interface do navegador, nunca de um site. */
function fromUi(event: IpcMainEvent): boolean {
  return uiWindow !== null && event.sender === uiWindow.webContents;
}

const isId = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0;

function registerIpc(): void {
  const on = (channel: string, handler: (...args: unknown[]) => void) =>
    ipcMain.on(channel, (event, ...args) => {
      if (fromUi(event)) handler(...args);
    });

  // --- Abas ---
  on('tab:new', (url) => tabs?.create(typeof url === 'string' && isAllowedTabUrl(url) ? url : undefined));
  on('tab:close', (id) => isId(id) && tabs?.close(id));
  on('tab:activate', (id) => isId(id) && tabs?.activate(id));
  on('tab:sleep', (id) => isId(id) && void sleepTab(id));
  on('tab:menu', (id) => isId(id) && showTabContextMenu(id));
  on('tab:reopen', () => tabs?.reopenClosed());
  on('tabs:close-duplicates', () => tabs?.closeDuplicates());
  on('group:menu', (id) => isId(id) && showGroupContextMenu(id));
  on('group:set', (id, change) => {
    const valid = normalizeGroupChange(change);
    if (!isId(id) || !valid || !tabs) return;
    for (const tabId of tabs.updateGroup(id, valid)) void sleepTab(tabId);
  });

  // --- Navegação ---
  on('nav:go', (text) => typeof text === 'string' && tabs?.navigate(text.slice(0, 8192)));
  on('nav:back', () => tabs?.back());
  on('nav:forward', () => tabs?.forward());
  on('nav:reload', () => tabs?.reload());
  on('nav:stop', () => tabs?.stop());
  on('layout:set', (insets) => tabs?.setInsets(normalizeInsets(insets)));
  on('find:start', (text, forward, findNext) => {
    if (typeof text === 'string') tabs?.findInPage(text.slice(0, 500), forward !== false, findNext === true);
  });
  on('find:stop', () => tabs?.stopFind());
  on('zoom:set', (step) => (step === -1 || step === 0 || step === 1) && tabs?.zoom(step));

  // --- Tradução ---
  on('translate:start', () => {
    const id = tabs?.activeTabId;
    if (id != null) void translatePage(id);
  });
  on('translate:original', () => {
    const id = tabs?.activeTabId;
    if (id != null) void showOriginal(id);
  });

  // --- Favoritos, histórico, downloads ---
  on('bookmark:toggle', () => {
    const url = tabs?.activeUrl();
    if (url) bookmarks?.toggle(url, tabs?.activeTitle() ?? '');
  });
  on('bookmark:remove', (id) => isId(id) && bookmarks?.remove(id));
  on('bookmark:import-chrome', () => {
    const added = bookmarks?.importFromChrome();
    uiWindow?.webContents.send('bookmarks:imported', added === undefined ? null : added);
  });
  on('history:query', (text) => typeof text === 'string' && sendHistory(text.slice(0, 200)));
  on('history:remove', (id) => isId(id) && history?.remove(id));
  on('history:clear', (range) => {
    if (range === 'hour' || range === 'day' || range === 'week' || range === 'all') history?.clear(range as ClearRange);
  });
  on('home:query', () => sendHome());
  on('suggest:query', (text) => {
    if (typeof text !== 'string' || !history) return;
    const query = text.slice(0, 200);
    uiWindow?.webContents.send('suggest:results', { query, items: history.suggest(query, bookmarks?.all ?? []) });
  });
  on('download:open', (id) => isId(id) && downloads?.open(id));
  on('download:show', (id) => isId(id) && downloads?.showInFolder(id));
  on('download:pause', (id) => isId(id) && downloads?.pause(id));
  on('download:resume', (id) => isId(id) && downloads?.resume(id));
  on('download:cancel', (id) => isId(id) && downloads?.cancel(id));
  on('downloads:clear', () => downloads?.clearFinished());
  on('downloads:folder', () => downloads?.openFolder());

  // --- Memória, economia, escudo ---
  on('savings:copy', () => savings && clipboard.writeText(shareText(savings.current, new Date())));
  on('savings:reset', () => {
    savings?.reset();
    scheduleStats();
  });
  on('scam:leave', (id) => isId(id) && tabs?.leaveScam(id));
  on('scam:proceed', (id) => isId(id) && tabs?.openScamAnyway(id, (domain) => scamGuard.allow(domain)));
  on('scam:report', () => tabs?.create(SCAM_REPORT_URL));
  on('scam:report-site', () => reportScamSite());
  on('scam:send-report', (form) => void sendScamReport(form));
  on('settings:set', (changes) => {
    // normalizeSettings descarta qualquer valor que não seja uma das opções do painel.
    settings = normalizeSettings(changes, settings);
    saveSettings(settings);
    sendSettings();
    scheduleStats();
  });
  on('browser:set', (changes) => {
    browserSettings = normalizeBrowserSettings(changes, browserSettings);
    writeJson('browser-settings.json', browserSettings);
    if (tabs) tabs.searchUrl = searchUrlFor(browserSettings);
    sendSettings();
  });
  on('browser:make-default', () => makeDefaultBrowser());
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
  on('data:clear', (what) => void clearBrowsingData(what));
  on('diagnostics:save', () => saveDiagnostics());
}

// --- Menus do botão direito nas abas e nos grupos --------------------------

function showTabContextMenu(id: number): void {
  const state = tabs?.states().find((t) => t.id === id);
  if (!state || !tabs) return;
  const t = tabs;
  showTabMenu(state, t.groupList(), {
    reload: () => {
      t.activate(id);
      t.reload();
    },
    duplicate: () => t.duplicate(id),
    setPinned: (pinned) => t.setPinned(id, pinned),
    setMuted: (muted) => t.setMuted(id, muted),
    sleep: () => void sleepTab(id),
    addToGroup: (groupId) => {
      const created = t.addToGroup(id, groupId);
      // Grupo novo: a interface pede um nome.
      if (groupId === null && created !== null) uiWindow?.webContents.send('ui:command', { name: 'rename-group', id: created });
    },
    removeFromGroup: () => t.removeFromGroup(id),
    closeOthers: () => t.closeOthers(id),
    closeDuplicates: () => t.closeDuplicates(),
    close: () => t.close(id),
  });
}

function showGroupContextMenu(groupId: number): void {
  const group = tabs?.groupList().find((g) => g.id === groupId);
  if (!group || !tabs) return;
  const t = tabs;
  showGroupMenu(group, GROUP_COLORS, {
    toggle: () => {
      for (const tabId of t.updateGroup(groupId, { collapsed: !group.collapsed })) void sleepTab(tabId);
    },
    rename: () => uiWindow?.webContents.send('ui:command', { name: 'rename-group', id: groupId }),
    setColor: (color) => t.updateGroup(groupId, { color }),
    ungroup: () => t.ungroup(groupId),
    close: () => t.closeGroup(groupId),
  });
}

// --- Ícones dos sites ------------------------------------------------------

/** Ícones já baixados (endereço -> data:). Fica na memória só enquanto o Bizu está aberto. */
const favicons = new Map<string, string | null>();
const MAX_FAVICON_BYTES = 64 * 1024;

/**
 * Baixa o ícone do site pela sessão das páginas (com o escudo e o cache) e
 * devolve como imagem data:. Assim a interface nunca busca nada na internet
 * e a regra de segurança dela (só imagens do próprio app ou data:) continua.
 */
async function faviconAsDataUrl(url: string): Promise<string | null> {
  if (favicons.has(url)) return favicons.get(url) ?? null;
  let result: string | null = null;
  try {
    const response = await session.defaultSession.fetch(url, { signal: AbortSignal.timeout(10_000) });
    const type = response.headers.get('content-type')?.split(';')[0].trim() ?? '';
    const data = Buffer.from(await response.arrayBuffer());
    if (response.ok && /^image\/(png|x-icon|vnd\.microsoft\.icon|gif|jpeg|webp|svg\+xml)$/.test(type) && data.length <= MAX_FAVICON_BYTES) {
      result = `data:${type};base64,${data.toString('base64')}`;
    }
  } catch {
    // sem ícone: a aba mostra só o título
  }
  if (favicons.size > 500) favicons.clear();
  favicons.set(url, result);
  return result;
}

// --- Tradução --------------------------------------------------------------

/** Quantos blocos de texto vão para o tradutor de cada vez. */
const TRANSLATE_CHUNK = 24;
/** Cada nova tradução ganha um número; se a página mudar, a antiga para. */
const translationRuns = new Map<number, number>();

/** Depois que a página carrega, descobre o idioma (para oferecer a tradução). */
async function detectLanguage(tabId: number, contents: Electron.WebContents): Promise<void> {
  try {
    const result = (await contents.executeJavaScriptInIsolatedWorld(TRANSLATE_WORLD, [{ code: DETECT_SCRIPT }])) as {
      lang?: unknown;
      sample?: unknown;
    };
    const lang = pageLanguage(result?.lang, typeof result?.sample === 'string' ? result.sample : '');
    if (tabs?.contentsOf(tabId) === contents) tabs.setTranslation(tabId, { lang });
  } catch {
    // Página que não deixa rodar script (ex.: PDF): sem tradução.
  }
}

async function translatePage(tabId: number): Promise<void> {
  const wc = tabs?.contentsOf(tabId);
  const state = tabs?.translationOf(tabId);
  if (!wc || !state || state.status === 'downloading' || state.status === 'translating') return;
  const from = state.lang && isSupportedSource(state.lang) ? state.lang : 'en';
  const run = (translationRuns.get(tabId) ?? 0) + 1;
  translationRuns.set(tabId, run);
  const stillHere = () => translationRuns.get(tabId) === run && tabs?.contentsOf(tabId) === wc;
  const url = wc.getURL();
  const set = (change: Parameters<TabManager['setTranslation']>[1]) => stillHere() && tabs?.setTranslation(tabId, change);

  set({ status: 'translating', message: `Traduzindo do ${LANGUAGE_NAMES[from]}…` });
  diagnostics.add('tradução', `${from} -> pt ${url}`);
  try {
    const blocks = (await wc.executeJavaScriptInIsolatedWorld(TRANSLATE_WORLD, [{ code: COLLECT_SCRIPT }])) as string[];
    const total = Array.isArray(blocks) ? blocks.length : 0;
    const started = Date.now();
    for (let start = 0; start < total && stillHere() && wc.getURL() === url; start += TRANSLATE_CHUNK) {
      const chunk = blocks.slice(start, start + TRANSLATE_CHUNK).map((b) => String(b));
      const translated = await translator.translate(from, chunk, (status, message) =>
        set({ status, message: status === 'downloading' ? `${message} (${Math.round(downloadSize(from) / 1e6)} MB)` : message }),
      );
      if (!stillHere()) return;
      await wc.executeJavaScriptInIsolatedWorld(TRANSLATE_WORLD, [{ code: applyScript(start, translated) }]);
      set({ status: 'translating', message: `Traduzindo… ${Math.min(100, Math.round(((start + chunk.length) / total) * 100))}%` });
    }
    diagnostics.add('tradução pronta', `${total} blocos em ${Date.now() - started} ms`);
    set({ status: 'done', message: `Traduzido do ${LANGUAGE_NAMES[from]}` });
  } catch (error) {
    diagnostics.add('tradução falhou', String(error));
    set({
      status: 'error',
      message: /download|fetch|network|timeout/i.test(String(error))
        ? 'Não deu para baixar o tradutor. Confira a internet e tente de novo.'
        : 'Não foi possível traduzir esta página.',
    });
  }
}

async function showOriginal(tabId: number): Promise<void> {
  const wc = tabs?.contentsOf(tabId);
  if (!wc) return;
  translationRuns.set(tabId, (translationRuns.get(tabId) ?? 0) + 1); // para uma tradução em andamento
  try {
    await wc.executeJavaScriptInIsolatedWorld(TRANSLATE_WORLD, [{ code: RESTORE_SCRIPT }]);
  } catch {
    // a página mudou: nada a desfazer
  }
  tabs?.setTranslation(tabId, { status: 'idle', message: '' });
}

// --- Histórico, favoritos e downloads para a interface --------------------

function sendHistory(query: string): void {
  if (!history || !uiWindow) return;
  const now = Date.now();
  const items = history.search(query, 300).map((e) => ({ ...e, day: dayLabel(e.time, now) }));
  uiWindow.webContents.send('history:results', { query, items });
}

/** Dados da página de nova aba: sites mais visitados e a economia. */
function sendHome(): void {
  if (!history || !uiWindow) return;
  uiWindow.webContents.send('home:update', { topSites: history.top(8) });
}

function sendBookmarks(): void {
  if (!uiWindow || !bookmarks) return;
  uiWindow.webContents.send('bookmarks:update', bookmarks.all);
  if (tabs) sendTabs(tabs.states(), tabs.groupList());
}

function sendDownloads(): void {
  if (!uiWindow || !downloads) return;
  const list = downloads.all;
  uiWindow.webContents.send('downloads:update', {
    items: [...list].reverse().map((d) => ({ ...d, text: describeDownload(d) })),
    progress: overallProgress(list),
  });
  // Barra de progresso no ícone da barra de tarefas.
  const progress = overallProgress(list);
  uiWindow.setProgressBar(progress === null ? -1 : progress);
}

/** "Limpar dados de navegação". */
async function clearBrowsingData(what: unknown): Promise<void> {
  if (typeof what !== 'object' || what === null) return;
  const { history: h, cookies, cache } = what as Record<string, unknown>;
  if (h === true) history?.clear('all');
  if (cookies === true) await session.defaultSession.clearStorageData({ storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers', 'cachestorage'] });
  if (cache === true) await session.defaultSession.clearCache();
  uiWindow?.webContents.send('data:cleared');
}

/** "Tornar o Bizu o navegador padrão". */
function makeDefaultBrowser(): void {
  app.setAsDefaultProtocolClient('http');
  app.setAsDefaultProtocolClient('https');
  // No Windows 10 e 11 quem escolhe é a pessoa, na tela de Aplicativos padrão.
  if (process.platform === 'win32') void shell.openExternal('ms-settings:defaultapps');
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

/**
 * Atalhos de teclado. O menu fica escondido (aparece com Alt), mas os
 * atalhos funcionam mesmo com a página em foco.
 */
function registerShortcuts(): void {
  const ui = (name: string) => () => {
    uiWindow?.webContents.focus();
    uiWindow?.webContents.send('ui:command', { name });
  };
  const hidden = (accelerator: string, click: () => void): MenuItemConstructorOptions => ({ label: accelerator, accelerator, click, visible: false });
  const numbers: MenuItemConstructorOptions[] = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => hidden(`CmdOrCtrl+${n}`, () => tabs?.activateNumber(n)));

  const menu = Menu.buildFromTemplate([
    {
      label: 'Bizu',
      submenu: [
        { label: 'Nova aba', accelerator: 'CmdOrCtrl+T', click: () => tabs?.create() },
        { label: 'Reabrir aba fechada', accelerator: 'CmdOrCtrl+Shift+T', click: () => tabs?.reopenClosed() },
        { label: 'Fechar aba', accelerator: 'CmdOrCtrl+W', click: () => tabs?.closeActive() },
        hidden('CmdOrCtrl+F4', () => tabs?.closeActive()),
        { label: 'Próxima aba', accelerator: 'Ctrl+Tab', click: () => tabs?.cycle(1) },
        { label: 'Aba anterior', accelerator: 'Ctrl+Shift+Tab', click: () => tabs?.cycle(-1) },
        hidden('Ctrl+PageDown', () => tabs?.cycle(1)),
        hidden('Ctrl+PageUp', () => tabs?.cycle(-1)),
        ...numbers,
        { label: 'Buscar abas', accelerator: 'CmdOrCtrl+Shift+A', click: ui('tab-search') },
        { type: 'separator' },
        { label: 'Recarregar', accelerator: 'CmdOrCtrl+R', click: () => tabs?.reload() },
        hidden('F5', () => tabs?.reload()),
        { label: 'Recarregar sem cache', accelerator: 'CmdOrCtrl+Shift+R', click: () => tabs?.reload(true) },
        hidden('Shift+F5', () => tabs?.reload(true)),
        { label: 'Barra de endereço', accelerator: 'CmdOrCtrl+L', click: ui('focus-address') },
        hidden('Alt+D', ui('focus-address')),
        hidden('F6', ui('focus-address')),
        { label: 'Voltar', accelerator: 'Alt+Left', click: () => tabs?.back() },
        { label: 'Avançar', accelerator: 'Alt+Right', click: () => tabs?.forward() },
        hidden('Alt+Home', () => tabs?.navigate('about:blank')),
        { label: 'Localizar na página', accelerator: 'CmdOrCtrl+F', click: ui('find') },
        hidden('F3', ui('find-next')),
        hidden('Shift+F3', ui('find-previous')),
        { type: 'separator' },
        { label: 'Aumentar zoom', accelerator: 'CmdOrCtrl+=', click: () => tabs?.zoom(1) },
        hidden('CmdOrCtrl+Plus', () => tabs?.zoom(1)),
        hidden('CmdOrCtrl+numadd', () => tabs?.zoom(1)),
        { label: 'Diminuir zoom', accelerator: 'CmdOrCtrl+-', click: () => tabs?.zoom(-1) },
        hidden('CmdOrCtrl+numsub', () => tabs?.zoom(-1)),
        { label: 'Zoom normal', accelerator: 'CmdOrCtrl+0', click: () => tabs?.zoom(0) },
        { label: 'Tela cheia', accelerator: 'F11', click: () => uiWindow?.setFullScreen(!uiWindow.isFullScreen()) },
        { label: 'Imprimir', accelerator: 'CmdOrCtrl+P', click: () => tabs?.activeContents()?.print() },
        { type: 'separator' },
        { label: 'Favoritar esta página', accelerator: 'CmdOrCtrl+D', click: () => ipcFavorite() },
        { label: 'Favoritos', accelerator: 'CmdOrCtrl+Shift+O', click: ui('panel:bookmarks') },
        { label: 'Histórico', accelerator: 'CmdOrCtrl+H', click: ui('panel:history') },
        { label: 'Downloads', accelerator: 'CmdOrCtrl+J', click: ui('panel:downloads') },
        { label: 'Limpar dados de navegação', accelerator: 'CmdOrCtrl+Shift+Delete', click: ui('panel:settings') },
        { label: 'Traduzir página', accelerator: 'CmdOrCtrl+Shift+Y', click: () => tabs?.activeTabId != null && void translatePage(tabs.activeTabId) },
        { type: 'separator' },
        { label: 'Denunciar este site como golpe', click: () => reportScamSite() },
        { label: 'Salvar diagnóstico', click: () => saveDiagnostics() },
        { label: 'Ferramentas de desenvolvedor', accelerator: 'CmdOrCtrl+Shift+I', click: () => tabs?.activeContents()?.toggleDevTools() },
        hidden('F12', () => tabs?.activeContents()?.toggleDevTools()),
        { label: 'Ferramentas da interface', click: () => uiWindow?.webContents.toggleDevTools() },
        { role: 'quit', label: 'Sair' },
      ],
    },
    {
      // Copiar, colar etc. precisam estar num menu para funcionar no Windows e Linux.
      label: 'Editar',
      submenu: [
        { role: 'undo', label: 'Desfazer' },
        { role: 'redo', label: 'Refazer' },
        { type: 'separator' },
        { role: 'cut', label: 'Recortar' },
        { role: 'copy', label: 'Copiar' },
        { role: 'paste', label: 'Colar' },
        { role: 'selectAll', label: 'Selecionar tudo' },
      ],
    },
  ]);
  Menu.setApplicationMenu(menu);
}

function ipcFavorite(): void {
  const url = tabs?.activeUrl();
  if (url) bookmarks?.toggle(url, tabs?.activeTitle() ?? '');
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
let lastHiddenStats = 0;

function sendStats(): void {
  if (!uiWindow || uiWindow.isDestroyed() || !tabs) return;
  // Janela minimizada: ninguém está olhando o painel. Medimos só a cada 10 s,
  // o suficiente para as abas dormirem na hora certa, e poupamos CPU.
  const hidden = uiWindow.isMinimized() || !uiWindow.isVisible();
  const now = Date.now();
  if (hidden && now - lastHiddenStats < SLEEP_CHECK_MS) return;
  lastHiddenStats = now;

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
  if (hidden) return;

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
    browser: browserSettings,
    engines: Object.entries(SEARCH_ENGINES).map(([id, e]) => ({ id, name: e.name })),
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
    `Navegador: ${JSON.stringify(browserSettings)}`,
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
  history = new HistoryStore(() => uiWindow?.webContents.send('history:changed'));
  bookmarks = new BookmarkStore(() => sendBookmarks());
  downloads = new DownloadManager(
    () => sendDownloads(),
    () => browserSettings.askWhereToSave,
    () => uiWindow,
  );
  session.defaultSession.setUserAgent(CLEAN_USER_AGENT);
  // O cabeçalho das requisições para o login do Google leva o crachá original.
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: GOOGLE_SIGN_IN_HOSTS.map((host) => `https://${host}/*`) },
    (details, callback) => {
      const headers: Record<string, string> = { ...details.requestHeaders, 'User-Agent': signInUserAgent(details.url) };
      // O Firefox de verdade não manda as "dicas" do Chromium (Sec-CH-UA...).
      if (browserSettings.googleSignIn === 'firefox') {
        for (const name of Object.keys(headers)) if (/^sec-ch-ua/i.test(name)) delete headers[name];
      }
      callback({ requestHeaders: headers });
    },
  );
  downloads.attach(session.defaultSession);
  try {
    // Corretor ortográfico em português (o Windows usa o do próprio sistema).
    if (process.platform !== 'darwin') session.defaultSession.setSpellCheckerLanguages(['pt-BR']);
  } catch {
    // dicionário indisponível: segue sem corretor
  }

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

// Grava tudo o que está na memória antes de sair.
app.on('will-quit', () => {
  savings?.save();
  history?.flush();
  bookmarks?.flush();
  downloads?.flush();
  translator.stop();
});

// --- Registro de fechamentos e quedas ----------------------------------------
// Se o Bizu fechar sozinho, estas linhas no terminal (e o arquivo de
// diagnóstico) dizem quem fechou: a janela, um processo que caiu ou um erro.
crashReporter.start({ uploadToServer: false }); // guarda os relatórios só no PC
const note = (what: string, detail = '') => {
  console.log(`[bizu] ${what}${detail ? ': ' + detail : ''}`);
  diagnostics.add(what, detail);
};
process.on('uncaughtException', (error) => {
  note('erro não tratado', String(error?.stack ?? error));
});
app.on('render-process-gone', (_e, wc, d) => note('processo de página caiu', `${d.reason} (${d.exitCode}) ${wc.getURL().slice(0, 80)}`));
app.on('child-process-gone', (_e, d) => note('processo caiu', `${d.type} ${d.reason} (${d.exitCode}) ${d.name ?? ''}`));
app.on('before-quit', () => note('fechando o Bizu', `relatórios de queda em ${app.getPath('crashDumps')}`));

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
