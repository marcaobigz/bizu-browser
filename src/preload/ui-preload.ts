import { contextBridge, ipcRenderer } from 'electron';

/**
 * Ponte segura entre a interface (HTML) e o processo principal.
 * A interface só enxerga estas funções, nunca o ipcRenderer inteiro.
 * Este preload é carregado SOMENTE na interface, nunca nos sites.
 */
contextBridge.exposeInMainWorld('bizu', {
  newTab: () => ipcRenderer.send('tab:new'),
  closeTab: (id: number) => ipcRenderer.send('tab:close', id),
  activateTab: (id: number) => ipcRenderer.send('tab:activate', id),
  go: (text: string) => ipcRenderer.send('nav:go', text),
  back: () => ipcRenderer.send('nav:back'),
  forward: () => ipcRenderer.send('nav:forward'),
  reload: () => ipcRenderer.send('nav:reload'),
  toggleShield: () => ipcRenderer.send('shield:toggle'),
  sleepTab: (id: number) => ipcRenderer.send('tab:sleep', id),
  leaveScam: (id: number) => ipcRenderer.send('scam:leave', id),
  openScamAnyway: (id: number) => ipcRenderer.send('scam:proceed', id),
  reportScamMistake: () => ipcRenderer.send('scam:report'),
  reportScamSite: () => ipcRenderer.send('scam:report-site'),
  sendScamReport: (form: unknown) => ipcRenderer.send('scam:send-report', form),
  onScamReportResult: (callback: (result: unknown) => void) => ipcRenderer.on('scam:report-result', (_e, result) => callback(result)),
  setPanelOpen: (open: boolean) => ipcRenderer.send('panel:set-open', open),
  copySavings: () => ipcRenderer.send('savings:copy'),
  resetSavings: () => ipcRenderer.send('savings:reset'),
  setSettings: (changes: unknown) => ipcRenderer.send('settings:set', changes),
  setShieldSettings: (changes: unknown) => ipcRenderer.send('shield:set', changes),
  onTabs: (callback: (tabs: unknown) => void) => ipcRenderer.on('tabs:update', (_e, tabs) => callback(tabs)),
  onStats: (callback: (stats: unknown) => void) => ipcRenderer.on('stats:update', (_e, stats) => callback(stats)),
  onSettings: (callback: (info: unknown) => void) => ipcRenderer.on('settings:update', (_e, info) => callback(info)),
  onFocusAddress: (callback: () => void) => ipcRenderer.on('ui:focus-address', () => callback()),
});
