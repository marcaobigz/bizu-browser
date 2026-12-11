/**
 * "Crachá" que o navegador mostra aos sites (user agent).
 *
 * O Electron põe no crachá "Electron/45..." e o nome do app. O Google usa
 * isso para bloquear o login ("este navegador pode não ser seguro"), porque
 * trata navegadores embutidos como inseguros. O motor do Bizu é o mesmo do
 * Chrome, então mostramos o crachá do Chrome, sem as duas palavras a mais.
 *
 * Lógica pura (sem Electron), com teste em test/user-agent.test.ts.
 */
export function cleanUserAgent(userAgent: string, appName: string): string {
  const escaped = appName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return userAgent
    .replace(/\sElectron\/\S+/g, '')
    .replace(new RegExp(`\\s${escaped}\\/\\S+`, 'gi'), '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
