import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addBlocked,
  addSleep,
  daysSince,
  emptyTotals,
  estimateBytes,
  estimateSecondsSaved,
  formatBytes,
  formatDuration,
  normalizeTotals,
  savingsReport,
  shareText,
} from '../src/main/savings/savings';

const START = new Date('2026-12-01T12:00:00Z');

test('começa tudo em zero', () => {
  assert.deepEqual(emptyTotals(START), { since: START.toISOString(), blocked: 0, bytesSaved: 0, tabsSlept: 0, ramFreedMb: 0 });
});

test('cada bloqueio soma 1 e uma estimativa de bytes pelo tipo', () => {
  let t = emptyTotals(START);
  t = addBlocked(t, 'script');
  t = addBlocked(t, 'image');
  assert.equal(t.blocked, 2);
  assert.equal(t.bytesSaved, estimateBytes('script') + estimateBytes('image'));
  assert.ok(estimateBytes('media') > estimateBytes('script'));
  // Tipo desconhecido usa o valor de "other", nunca NaN.
  assert.equal(estimateBytes('tipo-novo'), estimateBytes('other'));
});

test('aba dormindo soma a memória que usava; valor estranho conta como 0 MB', () => {
  let t = addSleep(emptyTotals(START), 300.4);
  t = addSleep(t, Number.NaN);
  t = addSleep(t, -5);
  assert.equal(t.tabsSlept, 3);
  assert.equal(t.ramFreedMb, 300);
});

test('arquivo estragado não quebra: números ruins viram zero', () => {
  assert.deepEqual(normalizeTotals('lixo', START), emptyTotals(START));
  assert.deepEqual(normalizeTotals(null, START), emptyTotals(START));
  const t = normalizeTotals({ since: 'ontem', blocked: -3, bytesSaved: '10', tabsSlept: 2.7, ramFreedMb: Infinity }, START);
  assert.deepEqual(t, { since: START.toISOString(), blocked: 0, bytesSaved: 0, tabsSlept: 2, ramFreedMb: 0 });
  assert.equal(normalizeTotals({ since: '2026-11-01T00:00:00.000Z', blocked: 10 }, START).blocked, 10);
});

test('formata bytes e tempo em português', () => {
  assert.equal(formatBytes(500 * 1024), '500 KB');
  assert.equal(formatBytes(12.5 * 1024 * 1024), '12,5 MB');
  assert.equal(formatBytes(1.2 * 1024 ** 3), '1,2 GB');
  assert.equal(formatDuration(45), '45 s');
  assert.equal(formatDuration(12 * 60), '12 min');
  assert.equal(formatDuration(2 * 3600 + 5 * 60), '2 h 5 min');
  assert.equal(formatDuration(3600), '1 h');
});

test('tempo poupado: 1,25 MB = 1 segundo a 10 Mbit/s', () => {
  assert.equal(estimateSecondsSaved(1.25 * 1024 * 1024 * 60), 60);
});

test('conta os dias a partir do primeiro (mínimo 1)', () => {
  assert.equal(daysSince(START.toISOString(), START), 1);
  assert.equal(daysSince(START.toISOString(), new Date('2026-12-11T12:00:00Z')), 11);
});

test('texto para compartilhar tem os totais e nenhum site visitado', () => {
  let t = emptyTotals(START);
  for (let i = 0; i < 1234; i++) t = addBlocked(t, 'script');
  const text = shareText(addSleep(t, 512), new Date('2026-12-07T12:00:00Z'));
  assert.match(text, /Em 7 dias usando o Bizu/);
  assert.match(text, /1\.234 anúncios e rastreadores/);
  assert.match(text, /1 aba e liberei 512 MB/);
  assert.match(text, /github\.com\/marcaobigz\/bizu-browser/);
  // Sem abas dormidas, a linha de RAM some.
  assert.doesNotMatch(shareText(t, START), /adormeci/);
  assert.match(shareText(t, START), /Em 1 dia/);
});

test('relatório para a interface já vem em texto', () => {
  const r = savingsReport(addSleep(addBlocked(emptyTotals(START), 'media'), 2048), new Date('2026-12-02T12:00:00Z'));
  assert.equal(r.blocked, '1');
  assert.equal(r.data, '150 KB');
  assert.equal(r.tabsSlept, '1');
  assert.equal(r.ramFreed, '2 GB');
  assert.match(r.since, /^desde \d{2}\/12\/2026 \(2 dias\)$/);
});
