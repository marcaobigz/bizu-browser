/**
 * Downloads: nomes de arquivo, lista guardada e textos do painel.
 *
 * Lógica pura (sem Electron), com teste em test/downloads.test.ts.
 * Quem conversa com o Electron é download-manager.ts.
 */

export type DownloadState = 'progressing' | 'paused' | 'completed' | 'cancelled' | 'interrupted';

export interface DownloadInfo {
  id: number;
  url: string;
  fileName: string;
  /** Caminho completo do arquivo no computador. */
  path: string;
  receivedBytes: number;
  /** 0 quando o site não diz o tamanho. */
  totalBytes: number;
  state: DownloadState;
  startTime: number;
  /** Bytes por segundo (só enquanto baixa). */
  speed: number;
}

/** Quantos downloads antigos o painel lembra. */
export const MAX_REMEMBERED = 200;

/**
 * Deixa o nome do arquivo seguro para Windows e Linux: tira caracteres
 * proibidos e nomes reservados (CON, NUL...), e nunca deixa vazio.
 */
export function safeFileName(name: string): string {
  let clean = name
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, '_')
    .replace(/[. ]+$/g, '')
    .trim();
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(clean)) clean = '_' + clean;
  if (clean === '' || clean === '.' || clean === '..') clean = 'download';
  return clean.slice(0, 200);
}

/** "foto.jpg" já existe -> "foto (1).jpg", "foto (2).jpg"... */
export function uniqueFileName(name: string, exists: (candidate: string) => boolean): string {
  if (!exists(name)) return name;
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  for (let i = 1; i < 10_000; i++) {
    const candidate = `${base} (${i})${ext}`;
    if (!exists(candidate)) return candidate;
  }
  return `${base} (${Date.now()})${ext}`;
}

/** 1536 -> "1,5 KB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toLocaleString('pt-BR', { maximumFractionDigits: value < 10 ? 1 : 0 })} ${units[unit]}`;
}

/** Texto de cada download no painel: "3,2 MB de 10 MB, 1 min restante". */
export function describeDownload(d: DownloadInfo): string {
  switch (d.state) {
    case 'completed':
      return `${formatBytes(d.totalBytes || d.receivedBytes)} · concluído`;
    case 'cancelled':
      return 'Cancelado';
    case 'interrupted':
      return 'Falhou. Tente de novo.';
    case 'paused':
      return `Pausado · ${formatBytes(d.receivedBytes)}${d.totalBytes ? ` de ${formatBytes(d.totalBytes)}` : ''}`;
    default: {
      const done = formatBytes(d.receivedBytes);
      if (!d.totalBytes) return `${done} baixados`;
      const left = d.speed > 0 ? Math.round((d.totalBytes - d.receivedBytes) / d.speed) : null;
      return `${done} de ${formatBytes(d.totalBytes)}${left === null ? '' : `, ${formatSeconds(left)} restante${left >= 120 ? 's' : ''}`}`;
    }
  }
}

function formatSeconds(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  return `${Math.round(seconds / 3600)} h`;
}

/** Progresso geral (0 a 1) dos downloads em andamento, para o ícone. null = nenhum baixando. */
export function overallProgress(list: readonly DownloadInfo[]): number | null {
  const active = list.filter((d) => d.state === 'progressing' || d.state === 'paused');
  if (active.length === 0) return null;
  const total = active.reduce((sum, d) => sum + d.totalBytes, 0);
  if (total === 0) return 0;
  return Math.min(1, active.reduce((sum, d) => sum + d.receivedBytes, 0) / total);
}

/**
 * Confere a lista salva. Um download que estava em andamento quando o Bizu
 * fechou não continua sozinho: vira "interrompido".
 */
export function normalizeDownloads(raw: unknown): DownloadInfo[] {
  if (!Array.isArray(raw)) return [];
  const result: DownloadInfo[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const d = item as Record<string, unknown>;
    if (typeof d.id !== 'number' || typeof d.url !== 'string' || typeof d.fileName !== 'string' || typeof d.path !== 'string') continue;
    const state = d.state === 'completed' || d.state === 'cancelled' ? d.state : 'interrupted';
    result.push({
      id: d.id,
      url: d.url.slice(0, 4096),
      fileName: d.fileName.slice(0, 200),
      path: d.path,
      receivedBytes: typeof d.receivedBytes === 'number' ? d.receivedBytes : 0,
      totalBytes: typeof d.totalBytes === 'number' ? d.totalBytes : 0,
      state,
      startTime: typeof d.startTime === 'number' ? d.startTime : 0,
      speed: 0,
    });
  }
  return result.slice(-MAX_REMEMBERED);
}
