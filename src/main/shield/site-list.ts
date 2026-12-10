/**
 * Lista de sites em que a pessoa desligou o escudo.
 * Fica separada do Electron para ser fácil de testar.
 */

/** Extrai o host de uma URL, sem "www.". Devolve null se não for http(s). */
export function siteFromUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return null;
  }
}
