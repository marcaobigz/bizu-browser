import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SETTINGS,
  LOW_END_RAM_LIMIT_MB,
  LOW_END_SLEEP_MINUTES,
  effectiveRules,
  isLowEndMachine,
  normalizeSettings,
} from '../src/main/memory/settings';

const GB = 1024 ** 3;

test('aceita só os valores que existem no painel', () => {
  assert.deepEqual(normalizeSettings({ sleepAfterMinutes: 15, ramLimitMb: 2048, lowEndMode: true }), {
    sleepAfterMinutes: 15,
    ramLimitMb: 2048,
    lowEndMode: true,
  });
  assert.deepEqual(normalizeSettings({ sleepAfterMinutes: null, ramLimitMb: null }).sleepAfterMinutes, null);
});

test('valor estranho volta para o anterior', () => {
  const base = { sleepAfterMinutes: 15, ramLimitMb: 2048, lowEndMode: true };
  assert.deepEqual(normalizeSettings({ sleepAfterMinutes: -1, ramLimitMb: '9999', lowEndMode: 'sim' }, base), base);
  assert.deepEqual(normalizeSettings('lixo'), DEFAULT_SETTINGS);
  assert.deepEqual(normalizeSettings(null), DEFAULT_SETTINGS);
});

test('mudar uma preferência mantém as outras', () => {
  const base = { sleepAfterMinutes: 60, ramLimitMb: 3072, lowEndMode: false };
  assert.deepEqual(normalizeSettings({ lowEndMode: true }, base), { ...base, lowEndMode: true });
});

test('sem Modo PC fraco, as regras são as escolhidas', () => {
  assert.deepEqual(effectiveRules({ sleepAfterMinutes: 60, ramLimitMb: null, lowEndMode: false }), {
    sleepAfterMinutes: 60,
    ramLimitMb: null,
    thumbnails: true,
  });
});

test('Modo PC fraco aperta as regras, mas respeita escolhas ainda mais econômicas', () => {
  assert.deepEqual(effectiveRules({ sleepAfterMinutes: 60, ramLimitMb: null, lowEndMode: true }), {
    sleepAfterMinutes: LOW_END_SLEEP_MINUTES,
    ramLimitMb: LOW_END_RAM_LIMIT_MB,
    thumbnails: false,
  });
  const stricter = effectiveRules({ sleepAfterMinutes: null, ramLimitMb: 1024, lowEndMode: true });
  assert.equal(stricter.sleepAfterMinutes, LOW_END_SLEEP_MINUTES);
  assert.equal(stricter.ramLimitMb, 1024);
});

test('reconhece computadores de 4 GB como PC fraco', () => {
  assert.equal(isLowEndMachine(3.8 * GB), true);
  assert.equal(isLowEndMachine(4 * GB), true);
  assert.equal(isLowEndMachine(8 * GB), false);
  assert.equal(isLowEndMachine(0), false);
});
