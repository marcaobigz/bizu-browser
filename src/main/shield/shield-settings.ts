/**
 * Preferências do escudo.
 *
 * Lógica pura (sem Electron). O arquivo é salvo pelo shield-settings-store.ts;
 * aqui só conferimos se o conteúdo faz sentido e escolhemos as listas.
 */

export interface ShieldSettings {
  /**
   * Bloquear avisos de cookies e outras irritações (janelas de "aceite os
   * cookies", convites para newsletter, faixas "baixe nosso app").
   * Usa as listas de irritações do EasyList e do uBlock Origin.
   */
  blockAnnoyances: boolean;
}

/** Ligado por padrão: é o que a maioria das pessoas quer. */
export const DEFAULT_SHIELD_SETTINGS: ShieldSettings = {
  blockAnnoyances: true,
};

/**
 * Recebe qualquer coisa (o arquivo salvo ou uma mensagem da interface) e
 * devolve preferências válidas. O que estiver errado volta para `base`.
 */
export function normalizeShieldSettings(raw: unknown, base: ShieldSettings = DEFAULT_SHIELD_SETTINGS): ShieldSettings {
  const input = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    blockAnnoyances: typeof input.blockAnnoyances === 'boolean' ? input.blockAnnoyances : base.blockAnnoyances,
  };
}

/**
 * Qual conjunto de listas prontas do Ghostery usar:
 * - 'ads-and-tracking': anúncios + rastreadores;
 * - 'full': o mesmo + avisos de cookies e irritações.
 */
export type ListSet = 'ads-and-tracking' | 'full';

export function listSetFor(settings: ShieldSettings): ListSet {
  return settings.blockAnnoyances ? 'full' : 'ads-and-tracking';
}

/**
 * Cada conjunto tem o seu arquivo de cache no disco. Assim, ligar e desligar
 * não baixa as listas de novo. O nome antigo continua para quem já tem cache.
 */
export function cacheFileFor(set: ListSet): string {
  return set === 'full' ? 'shield-engine-full.bin' : 'shield-engine.bin';
}
