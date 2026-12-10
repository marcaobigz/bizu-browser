/**
 * Painel de memória: descobre quantos MB cada aba está usando.
 *
 * O Electron informa a memória de cada processo (app.getAppMetrics()).
 * Cada aba roda no seu próprio processo, então ligamos aba -> pid -> memória.
 */

export interface ProcessMetric {
  pid: number;
  /** Memória em uso, em kilobytes (como o Electron informa). */
  workingSetSizeKb: number;
}

export interface TabProcess {
  tabId: number;
  pid: number;
}

/** Devolve um mapa { idDaAba: MB usados }, arredondado para inteiro. */
export function memoryByTab(tabs: TabProcess[], metrics: ProcessMetric[]): Record<number, number> {
  const kbByPid = new Map<number, number>();
  for (const m of metrics) kbByPid.set(m.pid, m.workingSetSizeKb);

  const result: Record<number, number> = {};
  for (const { tabId, pid } of tabs) {
    const kb = kbByPid.get(pid);
    if (kb !== undefined) result[tabId] = Math.round(kb / 1024);
  }
  return result;
}

/** Soma de toda a memória do navegador, em MB. */
export function totalMemoryMb(metrics: ProcessMetric[]): number {
  return Math.round(metrics.reduce((sum, m) => sum + m.workingSetSizeKb, 0) / 1024);
}
