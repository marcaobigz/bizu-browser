import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SHIELD_SETTINGS, cacheFileFor, listSetFor, normalizeShieldSettings } from '../src/main/shield/shield-settings';

test('avisos de cookies e irritações vêm bloqueados por padrão', () => {
  assert.equal(DEFAULT_SHIELD_SETTINGS.blockAnnoyances, true);
  assert.deepEqual(normalizeShieldSettings(undefined), DEFAULT_SHIELD_SETTINGS);
});

test('aceita só true ou false', () => {
  assert.equal(normalizeShieldSettings({ blockAnnoyances: false }).blockAnnoyances, false);
  assert.equal(normalizeShieldSettings({ blockAnnoyances: 'não' }).blockAnnoyances, true);
  assert.equal(normalizeShieldSettings({ blockAnnoyances: 1 }, { blockAnnoyances: false }).blockAnnoyances, false);
  assert.equal(normalizeShieldSettings(null).blockAnnoyances, true);
});

test('uma mensagem sem o campo mantém o valor atual', () => {
  assert.equal(normalizeShieldSettings({}, { blockAnnoyances: false }).blockAnnoyances, false);
});

test('escolhe as listas e o cache certos', () => {
  assert.equal(listSetFor({ blockAnnoyances: true }), 'full');
  assert.equal(listSetFor({ blockAnnoyances: false }), 'ads-and-tracking');
  // O cache antigo continua valendo para anúncios + rastreadores.
  assert.equal(cacheFileFor('ads-and-tracking'), 'shield-engine.bin');
  assert.notEqual(cacheFileFor('full'), cacheFileFor('ads-and-tracking'));
});
