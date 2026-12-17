import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bareUrl, suggest } from '../src/main/history/suggestions';
import type { HistoryEntry } from '../src/main/history/history';

let id = 1;
const visit = (url: string, title: string, time: number): HistoryEntry => ({ id: id++, url, title, time });

const history = [
  visit('https://www.youtube.com/watch?v=1', 'Vídeo de gato - YouTube', 1),
  visit('https://www.youtube.com/', 'YouTube', 2),
  visit('https://www.youtube.com/', 'YouTube', 3),
  visit('https://g1.globo.com/', 'g1 - Notícias', 4),
  visit('https://pt.wikipedia.org/wiki/Le%C3%A3o', 'Leão – Wikipédia', 5),
];

test('bareUrl tira o protocolo e o www', () => {
  assert.equal(bareUrl('https://www.g1.globo.com/x'), 'g1.globo.com/x');
  assert.equal(bareUrl('http://example.com'), 'example.com');
});

test('o começo do endereço vem primeiro, sem repetir páginas', () => {
  const s = suggest('you', history, []);
  assert.deepEqual(s.map((x) => x.url), ['https://www.youtube.com/', 'https://www.youtube.com/watch?v=1']);
});

test('procura no título, sem acento e com várias palavras', () => {
  assert.equal(suggest('leao wiki', history, [])[0]?.url, 'https://pt.wikipedia.org/wiki/Le%C3%A3o');
  assert.equal(suggest('noticias', history, [])[0]?.url, 'https://g1.globo.com/');
});

test('favoritos aparecem e ganham prioridade', () => {
  const s = suggest('g', history, [{ url: 'https://github.com/', title: 'GitHub' }]);
  assert.equal(s[0].url, 'https://github.com/');
  assert.equal(s[0].kind, 'bookmark');
});

test('favorito já visitado vira um item só, marcado como favorito', () => {
  const s = suggest('g1', history, [{ url: 'https://g1.globo.com/', title: 'G1' }]);
  assert.equal(s.length, 1);
  assert.deepEqual(s[0], { url: 'https://g1.globo.com/', title: 'G1', kind: 'bookmark' });
});

test('texto vazio ou nada parecido não sugere nada', () => {
  assert.deepEqual(suggest('   ', history, []), []);
  assert.deepEqual(suggest('xyzxyz', history, []), []);
});

test('respeita o limite', () => {
  const many = Array.from({ length: 30 }, (_, i) => visit(`https://site${i}.com/`, `Site ${i}`, i));
  assert.equal(suggest('site', many, []).length, 6);
});
