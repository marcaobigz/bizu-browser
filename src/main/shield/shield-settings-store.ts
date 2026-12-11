import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_SHIELD_SETTINGS, normalizeShieldSettings, type ShieldSettings } from './shield-settings';

/**
 * Lê e grava as preferências do escudo em shield-settings.json,
 * na pasta de dados do Bizu (app.getPath('userData')).
 */
function filePath(): string {
  return path.join(app.getPath('userData'), 'shield-settings.json');
}

export function loadShieldSettings(): ShieldSettings {
  try {
    return normalizeShieldSettings(JSON.parse(fs.readFileSync(filePath(), 'utf8')));
  } catch {
    // Primeira vez (ou arquivo estragado): usa o padrão.
    return { ...DEFAULT_SHIELD_SETTINGS };
  }
}

export function saveShieldSettings(settings: ShieldSettings): void {
  try {
    fs.writeFileSync(filePath(), JSON.stringify(settings, null, 2));
  } catch (error) {
    console.error('[escudo] não foi possível salvar as preferências:', error);
  }
}
