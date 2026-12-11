import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { addBlocked, addSleep, emptyTotals, normalizeTotals, type SavingsTotals } from './savings';

/**
 * Guarda os totais do relatório de economia em savings.json,
 * na pasta de dados do Bizu (app.getPath('userData')).
 *
 * Gravar no disco a cada anúncio bloqueado seria lento (são centenas por
 * página). Então os números ficam na memória e vão para o disco no máximo
 * uma vez por minuto, e mais uma vez ao fechar o navegador.
 */
const SAVE_EVERY_MS = 60_000;

function filePath(): string {
  return path.join(app.getPath('userData'), 'savings.json');
}

export class SavingsTracker {
  private totals: SavingsTotals;
  private dirty = false;
  private timer: NodeJS.Timeout | null = null;

  constructor() {
    try {
      this.totals = normalizeTotals(JSON.parse(fs.readFileSync(filePath(), 'utf8')), new Date());
    } catch {
      // Primeira vez (ou arquivo estragado): começa do zero, a partir de agora.
      this.totals = emptyTotals(new Date());
    }
  }

  get current(): SavingsTotals {
    return this.totals;
  }

  blocked(requestType: string): void {
    this.totals = addBlocked(this.totals, requestType);
    this.markDirty();
  }

  slept(memoryMb: number): void {
    this.totals = addSleep(this.totals, memoryMb);
    this.markDirty();
  }

  /** Zera o relatório (botão "Zerar" do painel). */
  reset(): void {
    this.totals = emptyTotals(new Date());
    this.dirty = true;
    this.save();
  }

  /** Grava agora, se algo mudou. */
  save(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.dirty) return;
    this.dirty = false;
    try {
      fs.writeFileSync(filePath(), JSON.stringify(this.totals, null, 2));
    } catch (error) {
      console.error('[economia] não foi possível salvar o relatório:', error);
    }
  }

  private markDirty(): void {
    this.dirty = true;
    if (!this.timer) this.timer = setTimeout(() => this.save(), SAVE_EVERY_MS);
  }
}
