/**
 * Abas adormecidas: decide QUAIS abas devem dormir.
 *
 * "Dormir" é fechar o processo da aba e guardar só o endereço e o título.
 * A memória da aba cai a zero; ao clicar nela, a página é carregada de novo.
 *
 * Este arquivo só toma a decisão (lógica pura, sem Electron), por isso
 * dá para testar em test/sleep-policy.test.ts sem abrir o navegador.
 */

export interface SleepCandidate {
  id: number;
  /** A aba que a pessoa está vendo nunca dorme. */
  active: boolean;
  /** Já está dormindo? Então não há o que fazer. */
  sleeping: boolean;
  /** Tocando som (música, vídeo, chamada)? Dormir cortaria o som. */
  audible: boolean;
  /** Aba fixada (e-mail, música...) fica sempre acordada. */
  pinned?: boolean;
  /** Momento (em ms, como Date.now()) em que a aba foi usada pela última vez. */
  lastActiveAt: number;
  /** Memória atual da aba em MB, se já soubermos. */
  memoryMb?: number;
}

export interface SleepRules {
  /** Minutos sem uso até a aba dormir. null = nunca dorme por tempo. */
  sleepAfterMinutes: number | null;
  /** Limite de memória do navegador inteiro, em MB. null = sem limite. */
  ramLimitMb: number | null;
  /** Memória usada agora pelo navegador inteiro, em MB. */
  totalMb: number;
}

/**
 * Pelo limite de RAM, uma aba usada há menos que isto não dorme.
 * Sem esse respiro, quem alterna entre poucas abas pesadas veria cada aba
 * recarregar toda vez que voltasse a ela (parece lentidão e travamento).
 */
export const LIMIT_GRACE_MINUTES = 2;

/** Devolve os ids das abas que devem dormir agora. */
export function pickTabsToSleep(tabs: SleepCandidate[], rules: SleepRules, now: number): number[] {
  const canSleep = tabs.filter((t) => !t.active && !t.sleeping && !t.audible && !t.pinned);
  const chosen = new Set<number>();

  // 1) Por tempo: abas paradas há mais de X minutos.
  if (rules.sleepAfterMinutes !== null) {
    const idleMs = rules.sleepAfterMinutes * 60_000;
    for (const tab of canSleep) {
      if (now - tab.lastActiveAt >= idleMs) chosen.add(tab.id);
    }
  }

  // 2) Por limite de RAM: se passou do limite, adormece as abas usadas há
  //    mais tempo, uma por uma, até a conta ficar abaixo do limite.
  if (rules.ramLimitMb !== null) {
    let total = rules.totalMb;
    for (const tab of canSleep) if (chosen.has(tab.id)) total -= tab.memoryMb ?? 0;

    const graceMs = LIMIT_GRACE_MINUTES * 60_000;
    const oldestFirst = canSleep
      .filter((t) => !chosen.has(t.id) && now - t.lastActiveAt >= graceMs)
      .sort((a, b) => a.lastActiveAt - b.lastActiveAt);
    for (const tab of oldestFirst) {
      if (total <= rules.ramLimitMb) break;
      chosen.add(tab.id);
      total -= tab.memoryMb ?? 0;
    }
  }

  return tabs.filter((t) => chosen.has(t.id)).map((t) => t.id);
}
