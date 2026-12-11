import { contextBridge, ipcRenderer } from 'electron';

/**
 * Preload do escudo: roda em cada página que você visita, ANTES dos scripts
 * do site, mas num "mundo isolado" (o site não enxerga este código).
 *
 * Ele só faz uma coisa: pede ao processo principal os scriptlets daquele
 * endereço e os executa na hora. Não expõe nenhuma função para o site
 * e não tem acesso ao Node.
 */
if (window === window.top && /^https?:/.test(location.href)) {
  // Síncrono de propósito: a página espera alguns milissegundos, mas os
  // scriptlets ficam prontos antes do primeiro script do site.
  const scripts: unknown = ipcRenderer.sendSync('bizu-shield:scriptlets', location.href);
  if (Array.isArray(scripts)) {
    const valid = scripts.filter((script): script is string => typeof script === 'string' && compiles(script));
    // Todos os scriptlets rodam JUNTOS, numa função só, como no uBlock Origin.
    // Assim eles dividem o objeto `scriptletGlobals`, onde o primeiro guarda as
    // versões originais de JSON.parse, fetch etc. (safeSelf). Rodando cada um
    // numa função separada, cada um tinha o seu, e os últimos guardavam
    // versões já modificadas pelos primeiros: no YouTube, isso fazia o vídeo
    // travar ao trocar de vídeo sem recarregar a página.
    // Cada scriptlet fica no seu bloco try {}: um erro não derruba os outros,
    // e nomes repetidos entre eles (como a classe JSONPath) não colidem.
    const body = valid.map((script) => `try {\n${script}\n} catch (e) {}`).join('\n');
    try {
      contextBridge.executeInMainWorld({ func: new Function(body) as () => void });
    } catch {
      // Um erro aqui não pode quebrar a página.
    }
  }
}

/** Confere se o texto é JavaScript válido (um scriptlet com erro de sintaxe derrubaria todos). */
function compiles(script: string): boolean {
  try {
    new Function(script);
    return true;
  } catch {
    return false;
  }
}
