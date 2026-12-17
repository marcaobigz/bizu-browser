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

/**
 * Versão atual do Firefox, calculada pela data: sai uma versão a cada 4
 * semanas (a 140 saiu em 24/06/2025). Um Firefox "velho" também é recusado.
 */
export function firefoxVersion(now: number): number {
  const FIREFOX_140 = Date.UTC(2025, 5, 24);
  return 140 + Math.max(0, Math.floor((now - FIREFOX_140) / (28 * 24 * 60 * 60 * 1000)));
}

/** Crachá de Firefox no mesmo sistema do crachá original. */
export function firefoxUserAgent(original: string, now: number): string {
  const v = firefoxVersion(now);
  const system = /Windows/.test(original)
    ? 'Windows NT 10.0; Win64; x64'
    : /Mac OS X/.test(original)
      ? 'Macintosh; Intel Mac OS X 10.15'
      : 'X11; Linux x86_64';
  return `Mozilla/5.0 (${system}; rv:${v}.0) Gecko/20100101 Firefox/${v}.0`;
}

export interface UserAgents {
  /** O de sempre, sem "Electron" (parece Chrome). */
  clean: string;
  /** O original do Electron. */
  original: string;
  /** Imitando o Firefox (plano B para o login do Google). */
  firefox: string;
}

/** Qual crachá usar para abrir este endereço, conforme o modo escolhido nos Ajustes. */
export function userAgentFor(url: string, agents: UserAgents, mode: 'electron' | 'firefox' | 'chrome' = 'electron'): string {
  if (!isGoogleSignIn(url)) return agents.clean;
  return mode === 'firefox' ? agents.firefox : mode === 'chrome' ? agents.clean : agents.original;
}
