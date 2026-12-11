/**
 * Lista brasileira contra golpes (repositório bizu-golpes-br).
 *
 * Lógica pura (sem Electron): lê o texto da lista e responde se um
 * endereço é de um site denunciado como golpe.
 *
 * A lista usa o formato do uBlock Origin / EasyList. Aqui só entendemos a
 * regra mais simples, "||dominio.com.br^", que é a única que a lista usa:
 * ela pega o domínio e todos os subdomínios dele.
 */

/** Endereço público da lista (o mesmo que as pessoas usam no uBlock Origin). */
export const SCAM_LIST_URL = 'https://raw.githubusercontent.com/marcaobigz/bizu-golpes-br/main/lista.txt';

/** Página para avisar que um site foi bloqueado por engano. */
export const SCAM_REPORT_URL = 'https://github.com/marcaobigz/bizu-golpes-br/issues/new?template=remover-site.yml';

/**
 * Sempre bloqueado, mesmo sem internet: serve para testar o aviso.
 * ".invalid" é reservado e nunca existe na internet (RFC 2606).
 */
export const SCAM_TEST_DOMAIN = 'golpe-teste.invalid';

/** Uma lista maior que isto é estranha (a de verdade tem poucos KB). */
export const SCAM_LIST_MAX_BYTES = 5 * 1024 * 1024;

const RULE = /^\|\|((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9-]{2,})\^$/;

/** Lê o texto da lista e devolve os domínios bloqueados. Linhas que não entende são ignoradas. */
export function parseScamList(text: string): Set<string> {
  const domains = new Set<string>([SCAM_TEST_DOMAIN]);
  for (const raw of text.split('\n')) {
    const match = RULE.exec(raw.trim().toLowerCase());
    if (match) domains.add(match[1]);
  }
  return domains;
}

/**
 * Se o endereço for de um site da lista, devolve o domínio que bateu
 * (ex.: "pix-falso.com.br" para "https://www.pix-falso.com.br/pagar").
 * Senão, null. Só olhamos http(s).
 */
export function scamDomainFor(url: string, domains: ReadonlySet<string>): string | null {
  let host: string;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return null;
  }
  // Confere o host e cada "pai" dele: a.b.pix-falso.com.br, b.pix-falso.com.br, pix-falso.com.br...
  for (let candidate = host; candidate.includes('.'); candidate = candidate.slice(candidate.indexOf('.') + 1)) {
    if (domains.has(candidate)) return candidate;
  }
  return null;
}
