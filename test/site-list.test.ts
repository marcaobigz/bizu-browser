import { test } from 'node:test';
import assert from 'node:assert/strict';
import { siteFromUrl } from '../src/main/shield/site-list';

test('extrai o site sem www', () => {
  assert.equal(siteFromUrl('https://www.Exemplo.com.br/pagina'), 'exemplo.com.br');
  assert.equal(siteFromUrl('http://sub.site.com'), 'sub.site.com');
});

test('ignora o que não é http(s)', () => {
  assert.equal(siteFromUrl('about:blank'), null);
  assert.equal(siteFromUrl('não é url'), null);
});
