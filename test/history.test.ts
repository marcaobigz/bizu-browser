import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addVisit, clearRange, dayLabel, fold, normalizeHistory, searchHistory, setTitle, topSites, MAX_AGE_DAYS } from '../src/main/history/history';

const H = 60 * 60 * 1000;
const NOW = new Date(2026, 11, 11, 15, 0).getTime();

test('anota visitas e junta recarregamentos seguidos', () => {
  let h = addVisit([], 'https://a.com', 'A', NOW - 40 * 60 * 1000, 1);
  h = addVisit(h, 'https://a.com', '', NOW - 20 * 60 * 1000, 2);
  assert.equal(h.length, 1);
  assert.equal(h[0].time, NOW - 20 * 60 * 1000);
  assert.equal(h[0].title, 'A');
  h = addVisit(h, 'https://b.com', 'B', NOW, 3);
  assert.equal(h.length, 2);
  assert.equal(addVisit(h, 'about:blank', '', NOW, 4).length, 2);
  assert.equal(addVisit(h, 'file:///c:/x', '', NOW, 4).length, 2);
});

test('título chega depois', () => {
  const h = setTitle([{ id: 1, url: 'https://a.com', title: '', time: 1 }], 'https://a.com', 'Agora sim');
  assert.equal(h[0].title, 'Agora sim');
});

test('busca sem acento, da mais nova para a mais antiga', () => {
  const h = [
    { id: 1, url: 'https://receitas.com/acai', title: 'Açaí na tigela', time: 1 },
    { id: 2, url: 'https://news.com', title: 'Notícias', time: 2 },
    { id: 3, url: 'https://receitas.com/bolo', title: 'Bolo', time: 3 },
  ];
  assert.deepEqual(searchHistory(h, 'acai').map((e) => e.id), [1]);
  assert.deepEqual(searchHistory(h, 'receitas').map((e) => e.id), [3, 1]);
  assert.deepEqual(searchHistory(h, '').map((e) => e.id), [3, 2, 1]);
  assert.equal(fold('ÁÉÇ'), 'aec');
});

test('apagar por período e esquecer o que é velho', () => {
  const h = [
    { id: 1, url: 'https://a.com', title: '', time: NOW - 3 * 24 * H },
    { id: 2, url: 'https://b.com', title: '', time: NOW - 2 * H },
    { id: 3, url: 'https://c.com', title: '', time: NOW - 10 * 60 * 1000 },
  ];
  assert.deepEqual(clearRange(h, 'hour', NOW).map((e) => e.id), [1, 2]);
  assert.deepEqual(clearRange(h, 'day', NOW).map((e) => e.id), [1]);
  assert.deepEqual(clearRange(h, 'all', NOW), []);
  const old = { id: 9, url: 'https://velho.com', title: '', time: NOW - (MAX_AGE_DAYS + 1) * 24 * H };
  assert.deepEqual(normalizeHistory([old, ...h, { url: 'javascript:alert(1)', id: 5, time: NOW }], NOW).map((e) => e.id), [1, 2, 3]);
});

test('sites mais visitados e rótulo do dia', () => {
  const h = [
    { id: 1, url: 'https://www.a.com/x', title: 'A1', time: 1 },
    { id: 2, url: 'https://a.com/y', title: 'A2', time: 2 },
    { id: 3, url: 'https://b.com', title: 'B', time: 3 },
  ];
  assert.deepEqual(topSites(h).map((s) => [s.url, s.visits]), [
    ['https://a.com', 2],
    ['https://b.com', 1],
  ]);
  assert.equal(dayLabel(NOW - H, NOW), 'Hoje');
  assert.equal(dayLabel(NOW - 24 * H, NOW), 'Ontem');
});
