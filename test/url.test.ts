import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedTabUrl, normalizeInput, DEFAULT_SEARCH_URL } from '../src/main/tabs/url';

test('endereço sem protocolo ganha https', () => {
  assert.equal(normalizeInput('exemplo.com.br'), 'https://exemplo.com.br/');
  assert.equal(normalizeInput('  g1.globo.com/economia  '), 'https://g1.globo.com/economia');
});

test('URL completa é mantida', () => {
  assert.equal(normalizeInput('https://site.com/a?b=1'), 'https://site.com/a?b=1');
  assert.equal(normalizeInput('http://site.com'), 'http://site.com/');
});

test('localhost usa http', () => {
  assert.equal(normalizeInput('localhost:3000'), 'http://localhost:3000/');
});

test('texto comum vira busca', () => {
  assert.equal(normalizeInput('receita de pão'), DEFAULT_SEARCH_URL + encodeURIComponent('receita de pão'));
  assert.equal(normalizeInput('bizu'), DEFAULT_SEARCH_URL + 'bizu');
});

test('protocolos perigosos viram busca, nunca são abertos', () => {
  assert.ok(normalizeInput('javascript:alert(1)').startsWith(DEFAULT_SEARCH_URL));
  assert.ok(normalizeInput('file:///etc/passwd').startsWith(DEFAULT_SEARCH_URL));
});

test('abas só abrem http, https e about:blank', () => {
  assert.equal(isAllowedTabUrl('https://a.com'), true);
  assert.equal(isAllowedTabUrl('about:blank'), true);
  assert.equal(isAllowedTabUrl('file:///C:/Windows'), false);
  assert.equal(isAllowedTabUrl('javascript:alert(1)'), false);
});
