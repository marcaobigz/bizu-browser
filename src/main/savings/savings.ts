/**
 * Relatório de economia: quanto o Bizu poupou desde que foi instalado.
 *
 * Tudo aqui é lógica pura (sem Electron), para dar para testar.
 * Os números de dados e tempo são ESTIMATIVAS: não dá para saber o tamanho
 * de um anúncio que nunca foi baixado. Usamos médias conservadoras por tipo
 * de arquivo e deixamos isso claro na interface.
 */

export interface SavingsTotals {
  /** Quando a contagem começou (ISO 8601). */
  since: string;
  /** Anúncios e rastreadores bloqueados pelo escudo. */
  blocked: number;
  /** Dados que deixaram de ser baixados (estimativa, em bytes). */
  bytesSaved: number;
  /** Quantas vezes uma aba foi adormecida. */
  tabsSlept: number;
  /** Soma da memória que as abas usavam quando dormiram (MB). */
  ramFreedMb: number;
}

/**
 * Tamanho médio (em KB) de um arquivo bloqueado, por tipo de requisição.
 * Valores conservadores (abaixo das médias do HTTP Archive), para o
 * relatório não exagerar.
 */
const AVERAGE_KB: Record<string, number> = {
  script: 20,
  subFrame: 30, // um iframe de anúncio carrega a própria página
  image: 8,
  media: 150,
  stylesheet: 5,
  font: 15,
  xhr: 1,
  ping: 0.5,
  other: 1,
};

/**
 * Velocidade de internet usada para converter dados em tempo:
 * 10 Mbit/s = 1,25 MB por segundo (uma conexão móvel 4G comum no Brasil).
 */
export const ASSUMED_BYTES_PER_SECOND = 1.25 * 1024 * 1024;

export function emptyTotals(now: Date): SavingsTotals {
  return { since: now.toISOString(), blocked: 0, bytesSaved: 0, tabsSlept: 0, ramFreedMb: 0 };
}

/** Estimativa de bytes poupados por uma requisição bloqueada. */
export function estimateBytes(requestType: string): number {
  return Math.round((AVERAGE_KB[requestType] ?? AVERAGE_KB.other) * 1024);
}

/** Conta uma requisição bloqueada. Devolve um objeto novo. */
export function addBlocked(totals: SavingsTotals, requestType: string): SavingsTotals {
  return { ...totals, blocked: totals.blocked + 1, bytesSaved: totals.bytesSaved + estimateBytes(requestType) };
}

/** Conta uma aba que dormiu. memoryMb = quanto ela usava (0 se não sabemos). */
export function addSleep(totals: SavingsTotals, memoryMb: number): SavingsTotals {
  const mb = Number.isFinite(memoryMb) && memoryMb > 0 ? Math.round(memoryMb) : 0;
  return { ...totals, tabsSlept: totals.tabsSlept + 1, ramFreedMb: totals.ramFreedMb + mb };
}

/** Segundos de download poupados, a partir dos bytes. */
export function estimateSecondsSaved(bytes: number): number {
  return Math.round(bytes / ASSUMED_BYTES_PER_SECOND);
}

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/**
 * Confere o que veio do disco. Número estranho vira zero; data estranha
 * vira "agora". Assim um arquivo estragado nunca quebra o navegador.
 */
export function normalizeTotals(raw: unknown, now: Date): SavingsTotals {
  const base = emptyTotals(now);
  if (typeof raw !== 'object' || raw === null) return base;
  const r = raw as Record<string, unknown>;
  const since = typeof r.since === 'string' && !Number.isNaN(Date.parse(r.since)) ? new Date(r.since).toISOString() : base.since;
  return {
    since,
    blocked: isCount(r.blocked) ? Math.floor(r.blocked) : 0,
    bytesSaved: isCount(r.bytesSaved) ? Math.floor(r.bytesSaved) : 0,
    tabsSlept: isCount(r.tabsSlept) ? Math.floor(r.tabsSlept) : 0,
    ramFreedMb: isCount(r.ramFreedMb) ? Math.floor(r.ramFreedMb) : 0,
  };
}

// --- Textos em português ----------------------------------------------------

/** 1234567 -> "1.234.567". */
export function formatCount(n: number): string {
  return Math.round(n).toLocaleString('pt-BR');
}

/** Bytes -> "820 KB", "12,5 MB", "1,2 GB". */
export function formatBytes(bytes: number): string {
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;
  return `${(mb / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} GB`;
}

/** MB -> "812 MB" ou "1,5 GB". */
export function formatMb(mb: number): string {
  return formatBytes(mb * 1024 * 1024);
}

/** Segundos -> "45 s", "12 min", "2 h 5 min". */
export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** Quantos dias inteiros desde `since` (no mínimo 1, para ler "em 1 dia"). */
export function daysSince(since: string, now: Date): number {
  const ms = now.getTime() - Date.parse(since);
  return Math.max(1, Math.floor(ms / 86_400_000) + 1);
}

/**
 * Texto curto para a pessoa copiar e compartilhar.
 * Não leva nenhum endereço visitado: só os totais.
 */
export function shareText(totals: SavingsTotals, now: Date): string {
  const days = daysSince(totals.since, now);
  const lines = [
    `Em ${days} ${days === 1 ? 'dia' : 'dias'} usando o Bizu, eu:`,
    `🛡 bloqueei ${formatCount(totals.blocked)} anúncios e rastreadores`,
    `📉 deixei de baixar uns ${formatBytes(totals.bytesSaved)} de lixo (≈ ${formatDuration(estimateSecondsSaved(totals.bytesSaved))} de download)`,
  ];
  if (totals.tabsSlept > 0) {
    lines.push(`💤 adormeci ${formatCount(totals.tabsSlept)} ${totals.tabsSlept === 1 ? 'aba' : 'abas'} e liberei ${formatMb(totals.ramFreedMb)} de RAM`);
  }
  lines.push('Bizu, o navegador leve e sem anúncios: https://github.com/marcaobigz/bizu-browser');
  return lines.join('\n');
}

/** O relatório já em texto, pronto para a interface mostrar. */
export interface SavingsReport {
  /** "desde 11/12/2026" */
  since: string;
  blocked: string;
  data: string;
  time: string;
  tabsSlept: string;
  ramFreed: string;
}

export function savingsReport(totals: SavingsTotals, now: Date): SavingsReport {
  const days = daysSince(totals.since, now);
  const date = new Date(totals.since).toLocaleDateString('pt-BR');
  return {
    since: `desde ${date} (${days} ${days === 1 ? 'dia' : 'dias'})`,
    blocked: formatCount(totals.blocked),
    data: formatBytes(totals.bytesSaved),
    time: formatDuration(estimateSecondsSaved(totals.bytesSaved)),
    tabsSlept: formatCount(totals.tabsSlept),
    ramFreed: formatMb(totals.ramFreedMb),
  };
}
