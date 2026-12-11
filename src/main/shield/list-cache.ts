/**
 * As listas de bloqueio mudam todo dia (o YouTube muda os anúncios toda
 * semana, e as listas correm atrás). O cache no disco serve para o escudo
 * abrir rápido, mas não pode ficar velho para sempre.
 */
export const LIST_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 1 dia

/** O cache precisa ser baixado de novo? `mtimeMs` = null quando não existe. */
export function isCacheStale(mtimeMs: number | null, now: number, maxAgeMs = LIST_MAX_AGE_MS): boolean {
  return mtimeMs === null || now - mtimeMs > maxAgeMs;
}
