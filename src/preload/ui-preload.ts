import { contextBridge, ipcRenderer } from 'electron';

/**
 * Ponte segura entre a interface (HTML) e o processo principal.
 * A interface só enxerga estas funções, nunca o ipcRenderer inteiro.
 * Este preload é carregado SOMENTE na interface, nunca nos sites.
 */
const send =
  (channel: string) =>
  (...args: unknown[]) =>
    ipcRenderer.send(channel, ...args);
const listen = (channel: string) => (callback: (value: unknown) => void) => ipcRenderer.on(channel, (_e, value) => callback(value));

contextBridge.exposeInMainWorld('bizu', {
  // Abas
  newTab: send('tab:new'),
  closeTab: send('tab:close'),
  activateTab: send('tab:activate'),
  sleepTab: send('tab:sleep'),
  tabMenu: send('tab:menu'),
  reopenTab: send('tab:reopen'),
  closeDuplicates: send('tabs:close-duplicates'),
  groupMenu: send('group:menu'),
  setGroup: send('group:set'),
  // Navegação
  go: send('nav:go'),
  back: send('nav:back'),
  forward: send('nav:forward'),
  reload: send('nav:reload'),
  stop: send('nav:stop'),
  setLayout: send('layout:set'),
  find: send('find:start'),
  stopFind: send('find:stop'),
  zoom: send('zoom:set'),
  translate: send('translate:start'),
  showOriginal: send('translate:original'),
  // Favoritos, histórico, downloads
  toggleBookmark: send('bookmark:toggle'),
  removeBookmark: send('bookmark:remove'),
  importChromeBookmarks: send('bookmark:import-chrome'),
  queryHistory: send('history:query'),
  removeHistory: send('history:remove'),
  clearHistory: send('history:clear'),
  queryHome: send('home:query'),
  querySuggestions: send('suggest:query'),
  openDownload: send('download:open'),
  showDownload: send('download:show'),
  pauseDownload: send('download:pause'),
  resumeDownload: send('download:resume'),
  cancelDownload: send('download:cancel'),
  clearDownloads: send('downloads:clear'),
  openDownloadsFolder: send('downloads:folder'),
  // Escudo, golpes, memória, ajustes
  toggleShield: send('shield:toggle'),
  leaveScam: send('scam:leave'),
  openScamAnyway: send('scam:proceed'),
  reportScamMistake: send('scam:report'),
  reportScamSite: send('scam:report-site'),
  sendScamReport: send('scam:send-report'),
  copySavings: send('savings:copy'),
  resetSavings: send('savings:reset'),
  setSettings: send('settings:set'),
  setShieldSettings: send('shield:set'),
  setBrowserSettings: send('browser:set'),
  makeDefaultBrowser: send('browser:make-default'),
  clearData: send('data:clear'),
  saveDiagnostics: send('diagnostics:save'),
  // Avisos do processo principal
  onTabs: listen('tabs:update'),
  onStats: listen('stats:update'),
  onSettings: listen('settings:update'),
  onCommand: listen('ui:command'),
  onFindResult: listen('find:result'),
  onHistory: listen('history:results'),
  onHistoryChanged: listen('history:changed'),
  onHome: listen('home:update'),
  onSuggestions: listen('suggest:results'),
  onBookmarks: listen('bookmarks:update'),
  onBookmarksImported: listen('bookmarks:imported'),
  onDownloads: listen('downloads:update'),
  onDataCleared: listen('data:cleared'),
  onScamReportResult: listen('scam:report-result'),
});
