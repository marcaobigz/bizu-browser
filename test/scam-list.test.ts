import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseScamList, scamDomainFor, SCAM_TEST_DOMAIN } from '../src/main/shield/scam-list';

const LIST = [
  '! Title: Bizu Golpes BR',
  '! [pix] fonte: https://exemplo.org | 2026-12-01',
  '||pix-falso.com.br^',
  '||Loja-Falsa.vercel.app^\r', // maiúsculas e CRLF não atrapalham
  'isto não é regra',
  '||com-caminho.com/pagar^',
  '@@||excecao.com^',
  '',
].join('\n');

test('lê só as regras ||dominio^', () => {
  const domains = parseScamList(LIST);
  assert.deepEqual([...domains].sort(), [SCAM_TEST_DOMAIN, 'loja-falsa.vercel.app', 'pix-falso.com.br']);
});

test('o domínio de teste funciona mesmo com a lista vazia', () => {
  assert.equal(scamDomainFor('https://golpe-teste.invalid/', parseScamList('')), SCAM_TEST_DOMAIN);
});

test('bloqueia o domínio e os subdomínios', () => {
  const domains = parseScamList(LIST);
  assert.equal(scamDomainFor('https://pix-falso.com.br/', domains), 'pix-falso.com.br');
  assert.equal(scamDomainFor('http://www.PIX-FALSO.com.br./pagar?x=1', domains), 'pix-falso.com.br');
  assert.equal(scamDomainFor('https://a.b.loja-falsa.vercel.app', domains), 'loja-falsa.vercel.app');
});

test('não bloqueia parecidos nem a plataforma inteira', () => {
  const domains = parseScamList(LIST);
  assert.equal(scamDomainFor('https://pix-falso.com.br.example.org/', domains), null);
  assert.equal(scamDomainFor('https://meupix-falso.com.br/', domains), null);
  assert.equal(scamDomainFor('https://vercel.app/', domains), null);
  assert.equal(scamDomainFor('https://outra-loja.vercel.app/', domains), null);
});

test('ignora o que não é http(s)', () => {
  const domains = parseScamList(LIST);
  assert.equal(scamDomainFor('about:blank', domains), null);
  assert.equal(scamDomainFor('file:///pix-falso.com.br', domains), null);
  assert.equal(scamDomainFor('não é url', domains), null);
});
