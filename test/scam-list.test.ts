import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildScamReport, parseScamList, scamDomainFor, scamReportUrl, SCAM_TEST_DOMAIN } from '../src/main/shield/scam-list';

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

test('denúncia leva só o domínio, sem caminho nem parâmetros', () => {
  const url = scamReportUrl('https://www.Pix-Falso.com.br/pagar?cpf=12345678900&email=a@b.com#x');
  assert.ok(url);
  const parsed = new URL(url);
  assert.equal(parsed.origin + parsed.pathname, 'https://github.com/marcaobigz/bizu-golpes-br/issues/new');
  assert.equal(parsed.searchParams.get('template'), 'denunciar-golpe.yml');
  assert.equal(parsed.searchParams.get('endereco'), 'pix-falso[.]com[.]br');
  assert.equal(parsed.searchParams.get('title'), '[golpe] pix-falso[.]com[.]br');
  assert.doesNotMatch(url, /cpf|email|pagar|12345/);
});

test('não denuncia páginas que não são sites', () => {
  assert.equal(scamReportUrl('about:blank'), null);
  assert.equal(scamReportUrl('file:///C:/x.html'), null);
  assert.equal(scamReportUrl('http://localhost:3000/'), null);
  assert.equal(scamReportUrl('não é url'), null);
});

test('denúncia anônima leva só o domínio e os campos do formulário', () => {
  const form = { tipo: 'Pix falso', canal: 'SMS', descricao: '  pediu Pix  ' };
  assert.deepEqual(buildScamReport('https://www.Pix-Falso.com.br/pagar?cpf=123', form), {
    endereco: 'pix-falso.com.br',
    tipo: 'Pix falso',
    canal: 'SMS',
    descricao: 'pediu Pix',
  });
  assert.equal(buildScamReport('https://pix-falso.com.br/', { ...form, descricao: 'x'.repeat(5000) })?.descricao.length, 1000);
});

test('denúncia anônima recusa página que não é site e campos estranhos', () => {
  const form = { tipo: 'Pix falso', canal: 'SMS', descricao: '' };
  assert.equal(buildScamReport('about:blank', form), null);
  assert.equal(buildScamReport('https://a.com/', null), null);
  assert.equal(buildScamReport('https://a.com/', { ...form, tipo: 42 }), null);
});
