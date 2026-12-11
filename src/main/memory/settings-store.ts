import { app } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_SETTINGS, isLowEndMachine, normalizeSettings, type MemorySettings } from './settings';

/**
 * Lê e grava as preferências de memória em memory-settings.json,
 * na pasta de dados do Bizu (app.getPath('userData')).
 */
function filePath(): string {
  return path.join(app.getPath('userData'), 'memory-settings.json');
}

export function loadSettings(): MemorySettings {
  try {
    return normalizeSettings(JSON.parse(fs.readFileSync(filePath(), 'utf8')));
  } catch {
    // Primeira vez (ou arquivo estragado): em PC com até 4 GB já começa no Modo PC fraco.
    return { ...DEFAULT_SETTINGS, lowEndMode: isLowEndMachine(os.totalmem()) };
  }
}

export function saveSettings(settings: MemorySettings): void {
  try {
    fs.writeFileSync(filePath(), JSON.stringify(settings, null, 2));
  } catch (error) {
    console.error('[memória] não foi possível salvar as preferências:', error);
  }
}
