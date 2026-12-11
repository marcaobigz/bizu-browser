/**
 * Preferências de memória: tempo para a aba dormir, limite de RAM e Modo PC fraco.
 *
 * Lógica pura (sem Electron). O arquivo é salvo pelo main.ts; aqui só
 * conferimos se o conteúdo faz sentido e calculamos as regras finais.
 */

export interface MemorySettings {
  /** Minutos sem uso até a aba dormir. null = nunca. */
  sleepAfterMinutes: number | null;
  /** Limite de RAM do navegador, em MB. null = sem limite. */
  ramLimitMb: number | null;
  /** Modo PC fraco: regras mais apertadas para computadores com pouca memória. */
  lowEndMode: boolean;
}

/** Opções que aparecem no painel. Só aceitamos estes valores. */
export const SLEEP_OPTIONS_MINUTES = [5, 15, 30, 60] as const;
export const RAM_LIMIT_OPTIONS_MB = [1024, 1536, 2048, 3072, 4096] as const;

/** No Modo PC fraco, nenhuma aba fica parada mais que isto acordada... */
export const LOW_END_SLEEP_MINUTES = 5;
/** ...e o navegador tenta ficar abaixo deste limite. */
export const LOW_END_RAM_LIMIT_MB = 1536;

export const DEFAULT_SETTINGS: MemorySettings = {
  sleepAfterMinutes: 30,
  ramLimitMb: null,
  lowEndMode: false,
};

function pick<T>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

/**
 * Recebe qualquer coisa (o arquivo salvo ou uma mensagem da interface) e
 * devolve preferências válidas. O que estiver errado volta para `base`.
 */
export function normalizeSettings(raw: unknown, base: MemorySettings = DEFAULT_SETTINGS): MemorySettings {
  const input = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    sleepAfterMinutes:
      'sleepAfterMinutes' in input
        ? pick<number | null>(input.sleepAfterMinutes, [null, ...SLEEP_OPTIONS_MINUTES], base.sleepAfterMinutes)
        : base.sleepAfterMinutes,
    ramLimitMb:
      'ramLimitMb' in input
        ? pick<number | null>(input.ramLimitMb, [null, ...RAM_LIMIT_OPTIONS_MB], base.ramLimitMb)
        : base.ramLimitMb,
    lowEndMode: typeof input.lowEndMode === 'boolean' ? input.lowEndMode : base.lowEndMode,
  };
}

export interface EffectiveRules {
  sleepAfterMinutes: number | null;
  ramLimitMb: number | null;
  /** Tirar miniatura da aba antes de dormir (gasta um pouco de memória). */
  thumbnails: boolean;
}

/** O Modo PC fraco aperta as regras: usa o menor valor entre o escolhido e o do modo. */
export function effectiveRules(settings: MemorySettings): EffectiveRules {
  if (!settings.lowEndMode) {
    return { sleepAfterMinutes: settings.sleepAfterMinutes, ramLimitMb: settings.ramLimitMb, thumbnails: true };
  }
  return {
    sleepAfterMinutes: Math.min(settings.sleepAfterMinutes ?? Infinity, LOW_END_SLEEP_MINUTES),
    ramLimitMb: Math.min(settings.ramLimitMb ?? Infinity, LOW_END_RAM_LIMIT_MB),
    thumbnails: false,
  };
}

/**
 * Computadores de "4 GB" mostram um pouco menos (parte vai para o vídeo).
 * Por isso a margem: até 4,5 GB contamos como PC fraco.
 */
export function isLowEndMachine(totalMemoryBytes: number): boolean {
  return totalMemoryBytes > 0 && totalMemoryBytes <= 4.5 * 1024 ** 3;
}
