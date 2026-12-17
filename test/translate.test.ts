import { test } from 'node:test';
import assert from 'node:assert/strict';
import { downloadSize, guessLanguage, isSupportedSource, matchesHash, modelsFor, MODELS, normalizeLang, pageLanguage } from '../src/main/translate/languages';
import { arrangeBlock, type ArrangeItem, type Segment } from '../src/main/translate/page-translate';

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

// --- Ordem nova das palavras (arrangeBlock) ---------------------------------

/** Monta o texto final de um plano, como a página ficaria. */
function render(plan: ArrangeItem[] | null, tops: string[]): string | null {
  if (!plan) return null;
  return plan.map((item) => (item.kind === 'top' ? tops[item.top] : item.text)).join('');
}

test('arrangeBlock põe o link no lugar certo quando a ordem das palavras muda', () => {
  // "The <b>lion</b> (<i>Panthera leo</i>) is a large <a>mammal</a> of the <a>Felidae</a> (cat) family."
  const originals = ['The ', 'lion', ' (', 'Panthera leo', ') is a large ', 'mammal', ' of the ', 'Felidae', ' (cat) family.'];
  const nodes = originals.map((t, i) => ({ lead: /^\s/.test(t), tail: /\s$/.test(t), top: i }));
  const segments = [
    [0, 'O'], [1, 'leão'], [2, '('], [3, 'Panthera leo'], [4, ') é um grande'], [5, 'mamífero'],
    [6, 'da'], [8, 'família'], [7, 'Felidae'], [8, '(gato).'],
  ].flatMap(([n, text], i): Segment[] => [...(i ? [{ n: null, text: ' ' }] : []), { n: n as number, text: text as string }]);
  const plan = arrangeBlock(segments, nodes, originals.length);
  assert.equal(render(plan, []), 'O leão (Panthera leo) é um grande mamífero da família Felidae (gato).');
  // O link "Felidae" (nó 7) aparece uma vez só, depois de "família".
  const order = plan!.filter((i) => i.kind === 'node').map((i) => (i as { n: number }).n);
  assert.deepEqual(order, [0, 1, 2, 3, 4, 5, 6, 8, 7]);
});

test('arrangeBlock mantém imagens e quebras junto do texto que vinha antes', () => {
  const nodes = [
    { lead: false, tail: true, top: 1 },
    { lead: false, tail: false, top: 3 },
  ];
  const plan = arrangeBlock([{ n: 1, text: 'segundo' }, { n: null, text: ' ' }, { n: 0, text: 'primeiro' }], nodes, 5);
  assert.equal(render(plan, ['[início]', '', '[br]', '', '[img]']), '[início]segundo[img] primeiro[br]');
});

test('arrangeBlock desiste se o tradutor engoliu um pedaço', () => {
  const nodes = [
    { lead: false, tail: true, top: 0 },
    { lead: false, tail: false, top: 1 },
  ];
  assert.equal(arrangeBlock([{ n: 0, text: 'só um' }], nodes, 2), null);
});

test('arrangeBlock não gruda palavras de frases diferentes', () => {
  const nodes = [
    { lead: false, tail: false, top: 0 }, // "family."
    { lead: true, tail: false, top: 1 }, // " Some large males"
  ];
  const plan = arrangeBlock([{ n: 0, text: 'família.' }, { n: 1, text: 'Alguns machos' }], nodes, 2);
  assert.equal(render(plan, []), 'família. Alguns machos');
});
