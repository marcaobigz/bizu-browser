import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickTabsToSleep, type SleepCandidate } from '../src/main/memory/sleep-policy';

const MIN = 60_000;
const NOW = 100 * MIN;

function tab(id: number, minutesIdle: number, extra: Partial<SleepCandidate> = {}): SleepCandidate {
  return { id, active: false, sleeping: false, audible: false, lastActiveAt: NOW - minutesIdle * MIN, ...extra };
}

test('adormece abas paradas há mais tempo que o combinado', () => {
  const tabs = [tab(1, 40), tab(2, 10), tab(3, 30)];
  assert.deepEqual(pickTabsToSleep(tabs, { sleepAfterMinutes: 30, ramLimitMb: null, totalMb: 0 }, NOW), [1, 3]);
});

test('nunca adormece a aba ativa, abas com som nem as que já dormem', () => {
  const tabs = [tab(1, 90, { active: true }), tab(2, 90, { audible: true }), tab(3, 90, { sleeping: true })];
  assert.deepEqual(pickTabsToSleep(tabs, { sleepAfterMinutes: 5, ramLimitMb: 100, totalMb: 5000 }, NOW), []);
});

test('sem tempo nem limite definidos, ninguém dorme', () => {
  assert.deepEqual(pickTabsToSleep([tab(1, 999)], { sleepAfterMinutes: null, ramLimitMb: null, totalMb: 9999 }, NOW), []);
});

test('acima do limite, adormece as abas usadas há mais tempo até caber', () => {
  const tabs = [
    tab(1, 3, { memoryMb: 300 }),
    tab(2, 9, { memoryMb: 200 }), // a mais antiga: dorme primeiro
    tab(3, 6, { memoryMb: 250 }), // a segunda mais antiga
    tab(4, 0, { active: true, memoryMb: 400 }),
  ];
  // 1500 - 200 = 1300 (ainda acima de 1100); - 250 = 1050 (cabe). A aba 1 fica acordada.
  assert.deepEqual(pickTabsToSleep(tabs, { sleepAfterMinutes: null, ramLimitMb: 1100, totalMb: 1500 }, NOW), [2, 3]);
});

test('abaixo do limite, o limite não adormece ninguém', () => {
  const tabs = [tab(1, 3, { memoryMb: 300 })];
  assert.deepEqual(pickTabsToSleep(tabs, { sleepAfterMinutes: null, ramLimitMb: 2048, totalMb: 900 }, NOW), []);
});

test('as abas que já vão dormir por tempo contam na conta do limite', () => {
  const tabs = [tab(1, 60, { memoryMb: 500 }), tab(2, 1, { memoryMb: 300 })];
  // A aba 1 dorme por tempo: 1200 - 500 = 700, abaixo de 800. A aba 2 não precisa dormir.
  assert.deepEqual(pickTabsToSleep(tabs, { sleepAfterMinutes: 30, ramLimitMb: 800, totalMb: 1200 }, NOW), [1]);
});

test('pelo limite, abas usadas há pouco (menos de 2 minutos) continuam acordadas', () => {
  const tabs = [tab(1, 1, { memoryMb: 600 }), tab(2, 0.5, { memoryMb: 600 }), tab(3, 10, { memoryMb: 100 })];
  // Mesmo bem acima do limite, só a aba 3 (parada há 10 minutos) pode dormir.
  assert.deepEqual(pickTabsToSleep(tabs, { sleepAfterMinutes: null, ramLimitMb: 1024, totalMb: 2500 }, NOW), [3]);
});

test('aba fixada nunca dorme', () => {
  const now = 10 * 60 * 60_000;
  const ids = pickTabsToSleep(
    [
      { id: 1, active: false, sleeping: false, audible: false, pinned: true, lastActiveAt: 0, memoryMb: 900 },
      { id: 2, active: false, sleeping: false, audible: false, lastActiveAt: 0, memoryMb: 100 },
    ],
    { sleepAfterMinutes: 5, ramLimitMb: 100, totalMb: 2000 },
    now,
  );
  assert.deepEqual(ids, [2]);
});
