/**
 * Onde as páginas ficam na janela. A interface (barras e painéis) avisa
 * quanto espaço ela ocupa em cima e à esquerda; a página fica no resto.
 *
 * Lógica pura (sem Electron).
 */
export interface Insets {
  top: number;
  left: number;
}

export const DEFAULT_INSETS: Insets = { top: 84, left: 44 };

/** Nenhuma barra passa disto; um valor maior é engano (ou mensagem estranha). */
const MAX_INSET = 1200;

/** Aceita só números inteiros entre 0 e MAX_INSET. O resto mantém o valor anterior. */
export function normalizeInsets(raw: unknown, base: Insets = DEFAULT_INSETS): Insets {
  const input = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const pick = (value: unknown, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= MAX_INSET ? Math.round(value) : fallback;
  return { top: pick(input.top, base.top), left: pick(input.left, base.left) };
}

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Retângulo da página dentro da janela. */
export function pageBounds(window: { width: number; height: number }, insets: Insets): Bounds {
  return {
    x: insets.left,
    y: insets.top,
    width: Math.max(0, window.width - insets.left),
    height: Math.max(0, window.height - insets.top),
  };
}
