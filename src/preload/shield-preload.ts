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
    for (const script of scripts) {
      if (typeof script !== 'string') continue;
      try {
        // executeInMainWorld roda a função no "mundo" da página, na hora.
        contextBridge.executeInMainWorld({ func: new Function(script) as () => void });
      } catch {
        // Um scriptlet com erro não pode impedir os outros nem a página.
      }
    }
  }
}
