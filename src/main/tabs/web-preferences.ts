import type { WebPreferences } from 'electron';

/**
 * Configuração de segurança das páginas visitadas.
 *
 * ATENÇÃO: este é o ponto de segurança mais importante do projeto.
 * Um site aberto numa aba NUNCA pode ter acesso ao Node.js nem ao
 * processo principal. O teste em test/web-preferences.test.ts falha
 * se alguém mudar estes valores.
 */
export function tabWebPreferences(): WebPreferences {
  return {
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    nodeIntegrationInSubFrames: false,
    nodeIntegrationInWorker: false,
    webviewTag: false,
    webSecurity: true,
    allowRunningInsecureContent: false,
    experimentalFeatures: false,
  };
}
