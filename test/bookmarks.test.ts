import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeImported, normalizeBookmarks, parseChromeBookmarks, toggleBookmark } from '../src/main/bookmarks/bookmarks';

test('estrela salva e tira', () => {
  let list = toggleBookmark([], 'https://a.com', 'A', 1, 1);
  assert.equal(list.length, 1);
  list = toggleBookmark(list, 'https://a.com', 'A', 2, 2);
  assert.equal(list.length, 0);
  assert.equal(toggleBookmark([], 'javascript:alert(1)', 'x', 1, 1).length, 0);
});

test('lê os favoritos do Chrome com as pastas', () => {
  const chrome = {
    roots: {
      bookmark_bar: {
        type: 'folder',
        name: 'Barra de favoritos',
        children: [
          { type: 'url', name: 'G1', url: 'https://g1.globo.com/' },
          { type: 'folder', name: 'Faculdade', children: [{ type: 'url', name: 'Moodle', url: 'https://moodle.edu/' }] },
          { type: 'url', name: 'mau', url: 'javascript:void(0)' },
        ],
      },
      other: { type: 'folder', name: 'Outros', children: [] },
    },
  };
  const parsed = parseChromeBookmarks(chrome);
  assert.deepEqual(parsed, [
    { url: 'https://g1.globo.com/', title: 'G1', folder: 'Barra de favoritos (Chrome)' },
    { url: 'https://moodle.edu/', title: 'Moodle', folder: 'Barra de favoritos (Chrome) / Faculdade' },
  ]);
  const merged = mergeImported([{ id: 1, url: 'https://g1.globo.com/', title: 'G1', folder: '', added: 0 }], parsed, 5, 10);
  assert.equal(merged.added, 1);
  assert.equal(merged.list[1].id, 10);
  assert.deepEqual(parseChromeBookmarks(null), []);
});

test('arquivo estragado vira lista vazia ou limpa', () => {
  assert.deepEqual(normalizeBookmarks('x'), []);
  assert.equal(normalizeBookmarks([{ id: 1, url: 'https://a.com' }, { id: 1, url: 'https://b.com' }, { id: 2, url: 'ftp://x' }]).length, 1);
});
