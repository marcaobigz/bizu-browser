import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventLog, MAX_TEXT } from '../src/main/diagnostics/event-log';

test('guarda os acontecimentos em ordem, com hora e tipo', () => {
  const log = new EventLog();
  log.add('bloqueado', 'https://ads.exemplo/x', Date.UTC(2026, 11, 11, 10, 0, 0));
  log.add('erro na página', 'TypeError:\n  algo', Date.UTC(2026, 11, 11, 10, 0, 1));
  assert.equal(
    log.format(['Bizu']),
    'Bizu\n\n2026-12-11T10:00:00.000Z  [bloqueado]  https://ads.exemplo/x\n2026-12-11T10:00:01.000Z  [erro na página]  TypeError: algo\n',
  );
});

test('esquece os mais antigos ao passar do limite', () => {
  const log = new EventLog(3);
  for (let i = 1; i <= 5; i++) log.add('x', String(i), i);
  assert.equal(log.size, 3);
  assert.match(log.format([]), /\[x\]  3\n.*\[x\]  4\n.*\[x\]  5\n$/s);
});

test('corta textos muito longos', () => {
  const log = new EventLog();
  log.add('x', 'a'.repeat(MAX_TEXT + 50), 0);
  assert.ok(log.format([]).includes('a'.repeat(MAX_TEXT) + '…'));
});
