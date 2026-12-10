import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tabWebPreferences } from '../src/main/tabs/web-preferences';

// Se este teste falhar, alguém afrouxou a segurança das páginas visitadas.
// Não "conserte" o teste: desfaça a mudança e leia docs/SEGURANCA.md.
test('páginas visitadas rodam isoladas e sem Node', () => {
  const prefs = tabWebPreferences();
  assert.equal(prefs.sandbox, true);
  assert.equal(prefs.contextIsolation, true);
  assert.equal(prefs.nodeIntegration, false);
  assert.equal(prefs.nodeIntegrationInSubFrames, false);
  assert.equal(prefs.nodeIntegrationInWorker, false);
  assert.equal(prefs.webviewTag, false);
  assert.equal(prefs.webSecurity, true);
  assert.equal(prefs.allowRunningInsecureContent, false);
  assert.equal(prefs.preload, undefined, 'sites não podem receber o preload da interface');
});
