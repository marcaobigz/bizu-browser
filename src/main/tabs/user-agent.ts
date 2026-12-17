/**
 * "Crachá" que o navegador mostra aos sites (user agent).
 *
 * O Electron põe no crachá "Electron/45..." e o nome do app. Alguns sites
 * tratam isso como "app embutido" e funcionam pior, então, no geral,
 * mostramos o crachá do Chrome, sem as duas palavras a mais.
 *
 * A EXCEÇÃO é a página de login do Google. Lá o crachá "de Chrome" é
 * justamente o que dá bloqueio ("Esse navegador ou app pode não ser
 * seguro"): o Google confere outros sinais do navegador, vê que não batem
 * com um Chrome de verdade e recusa. Com o crachá original do Electron, que
 * é honesto, o login passa. (Testado por outros navegadores Electron, como
 * Orca e Freedom, e confirmado no teste do Bizu no Windows.)
 *
 * Lógica pura (sem Electron), com teste em test/browser-settings.test.ts.
 */
export function cleanUserAgent(userAgent: string, appName: string): string {
  const escaped = appName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return userAgent
    .replace(/\sElectron\/\S+/g, '')
    .replace(new RegExp(`\\s${escaped}\\/\\S+`, 'gi'), '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Páginas de login do Google, que recebem o crachá original. */
export const GOOGLE_SIGN_IN_HOSTS = ['accounts.google.com', 'accounts.youtube.com'];

export function isGoogleSignIn(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && GOOGLE_SIGN_IN_HOSTS.includes(u.hostname);
  } catch {
    return false;
  }
}

/** Qual crachá usar para abrir este endereço. */
export function userAgentFor(url: string, clean: string, original: string): string {
  return isGoogleSignIn(url) ? original : clean;
}
