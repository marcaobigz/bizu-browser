import { test } from 'node:test';
import assert from 'node:assert/strict';
import { downloadSize, guessLanguage, isSupportedSource, matchesHash, modelsFor, MODELS, normalizeLang, pageLanguage } from '../src/main/translate/languages';

test('idiomas e modelos', () => {
  assert.deepEqual(modelsFor('en'), ['enpt']);
  assert.deepEqual(modelsFor('es'), ['esen', 'enpt']);
  assert.deepEqual(modelsFor('pt'), []);
  assert.deepEqual(modelsFor('zz'), []);
  assert.equal(isSupportedSource('fr'), true);
  assert.equal(isSupportedSource('pt'), false);
  for (const key of ['enpt', 'esen', 'fren', 'deen', 'iten']) {
    for (const file of Object.values(MODELS[key])) {
      assert.match(file.url, /^https:\/\/bergamot\.s3\.amazonaws\.com\/models\//);
      assert.match(file.sha256, /^[0-9a-f]{64}$/);
    }
  }
  // inglês: ~22 MB; espanhol precisa de dois modelos.
  assert.ok(downloadSize('en') > 15e6 && downloadSize('en') < 30e6);
  assert.ok(downloadSize('es') > downloadSize('en'));
});

test('idioma declarado e palpite pelo texto', () => {
  assert.equal(normalizeLang('en-US'), 'en');
  assert.equal(normalizeLang('pt_BR'), 'pt');
  assert.equal(normalizeLang(''), null);
  assert.equal(normalizeLang(42), null);
  const en = 'The quick brown fox jumps over the lazy dog and this is what you can see from the window of the house that was built by the river in the old town';
  const pt = 'O rato roeu a roupa do rei de Roma e isso não é para você que mora na casa com uma janela que dá para o rio mas também gosta de muito sol';
  assert.equal(guessLanguage(en), 'en');
  assert.equal(guessLanguage(pt), 'pt');
  assert.equal(guessLanguage('curto demais'), null);
  assert.equal(pageLanguage('', en), 'en');
  assert.equal(pageLanguage('es', pt), 'es');
});

test('confere a impressão digital do arquivo', () => {
  const data = new TextEncoder().encode('abc');
  assert.equal(matchesHash(data, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'), true);
  assert.equal(matchesHash(data, '00'.repeat(32)), false);
});
