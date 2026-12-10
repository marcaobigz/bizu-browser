/**
 * Transforma o que a pessoa digitou na barra de endereço em uma URL.
 *
 * - "exemplo.com.br"        -> "https://exemplo.com.br"
 * - "https://site.com/a?b"  -> mantém como está
 * - "receita de pão"        -> busca no buscador padrão
 */
export const DEFAULT_SEARCH_URL = 'https://duckduckgo.com/?q=';

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);

export function normalizeInput(input: string, searchUrl = DEFAULT_SEARCH_URL): string {
  const text = input.trim();
  if (text === '') return 'about:blank';

  // Já é uma URL completa com protocolo permitido?
  if (/^[a-z][a-z0-9+.-]*:/i.test(text)) {
    try {
      const url = new URL(text);
      if (ALLOWED_PROTOCOLS.has(url.protocol)) return url.toString();
      if (url.protocol === 'about:' && text === 'about:blank') return text;
    } catch {
      // não é URL válida: cai na busca abaixo
    }
    // Protocolos como "localhost:3000" caem aqui e são tratados como endereço.
    if (!/^localhost:\d+/i.test(text)) return searchUrl + encodeURIComponent(text);
  }

  // Parece um endereço? (sem espaços e com ponto, ou localhost)
  const looksLikeHost = !/\s/.test(text) && (/^[^/]+\.[a-z]{2,}(?::\d+)?(\/|$)/i.test(text) || /^localhost(:\d+)?(\/|$)/i.test(text));
  if (looksLikeHost) {
    const protocol = /^localhost/i.test(text) ? 'http://' : 'https://';
    try {
      return new URL(protocol + text).toString();
    } catch {
      // segue para a busca
    }
  }

  return searchUrl + encodeURIComponent(text);
}

/** Só deixamos as abas abrirem estes protocolos. */
export function isAllowedTabUrl(url: string): boolean {
  if (url === 'about:blank') return true;
  try {
    return ALLOWED_PROTOCOLS.has(new URL(url).protocol);
  } catch {
    return false;
  }
}
