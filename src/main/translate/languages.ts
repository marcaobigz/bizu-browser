/**
 * Tradução de páginas sem internet: idiomas, modelos e detecção do idioma.
 *
 * Lógica pura (sem Electron), com teste em test/translate.test.ts.
 *
 * Os modelos são os do projeto Bergamot (o mesmo tradutor do Firefox),
 * licença do motor MPL-2.0. Cada idioma tem um modelo "idioma -> inglês";
 * para chegar ao português, o texto passa pelo inglês (pivô) e depois pelo
 * modelo "inglês -> português". Tudo roda no computador da pessoa.
 *
 * Os endereços e as "impressões digitais" (sha256) ficam fixos aqui: o Bizu
 * só aceita um arquivo de modelo se ele for exatamente o esperado.
 */
import { createHash } from 'node:crypto';

export const TARGET_LANGUAGE = 'pt';

/** Idiomas que o Bizu sabe traduzir para português. */
export const LANGUAGE_NAMES: Record<string, string> = {
  en: 'inglês',
  es: 'espanhol',
  fr: 'francês',
  de: 'alemão',
  it: 'italiano',
};

export interface ModelFile {
  url: string;
  size: number;
  sha256: string;
}

export type ModelParts = Record<string, ModelFile>;

/** Modelos fixos (copiados do registro do Bergamot em 11/12/2026). */
export const MODELS: Record<string, ModelParts> = {
  enpt: {
    vocab: { url: 'https://bergamot.s3.amazonaws.com/models/enpt/vocab.enpt.spm', size: 812781, sha256: '633a3d782c79f7d5e4b94ab96848f47c2fdf8ba82dd99efd1742b8a696bbd0cc' },
    lex: { url: 'https://bergamot.s3.amazonaws.com/models/enpt/lex.50.50.enpt.s2t.bin', size: 4472528, sha256: '1e96599123d275afa37353dfe84677a4070f013494fbdc9c52a28445cc9bc38d' },
    model: { url: 'https://bergamot.s3.amazonaws.com/models/enpt/model.enpt.intgemm.alphas.bin', size: 17140836, sha256: 'd968735704c75e33c2e183b9241f14c0b2a560d01d88a2728e5c0119a4d7fb22' },
  },
  esen: {
    vocab: { url: 'https://bergamot.s3.amazonaws.com/models/esen/vocab.esen.spm', size: 825463, sha256: '909b1eea1face0d7f90a474fe29a8c0fef8d104b6e41e65616f864c964ba8845' },
    lex: { url: 'https://bergamot.s3.amazonaws.com/models/esen/lex.50.50.esen.s2t.bin', size: 3860888, sha256: 'f11a2c23ef85ab1fee1c412b908d69bc20d66fd59faa8f7da5a5f0347eddf969' },
    model: { url: 'https://bergamot.s3.amazonaws.com/models/esen/model.esen.intgemm.alphas.bin', size: 17140755, sha256: '4b6b7f451094aaa447d012658af158ffc708fc8842dde2f871a58404f5457fe0' },
  },
  fren: {
    vocab: { url: 'https://bergamot.s3.amazonaws.com/models/fren/vocab.fren.spm', size: 831382, sha256: '4c84b95b62c930f0791466d73eb996841eef474c96d0c2f0e6c6d80640f2005a' },
    lex: { url: 'https://bergamot.s3.amazonaws.com/models/fren/lex.s2t.bin', size: 8818768, sha256: '3148abf21ea98a4d69d0e4504e0d68a6c060204a9b9a39b76855aee1d5b2c8ea' },
    model: { url: 'https://bergamot.s3.amazonaws.com/models/fren/model.intgemm.alphas.bin', size: 17140961, sha256: '185f76d24c2d400fe4ea0cb2487df77722641b97a3ef10633872e8a7fdf40e09' },
  },
  deen: {
    vocab: { url: 'https://bergamot.s3.amazonaws.com/models/deen/vocab.deen.spm', size: 784269, sha256: '417668f2ed297970febafb5b079a9d5ebc4ed0b3550ac8386d67a90473a09bd7' },
    lex: { url: 'https://bergamot.s3.amazonaws.com/models/deen/lex.50.50.deen.s2t.bin', size: 5047568, sha256: '2f7c0f7bbce97ae5b52454074a892ba7b7610fb98e3c5d341e4ca79f0850c4de' },
    model: { url: 'https://bergamot.s3.amazonaws.com/models/deen/model.deen.intgemm.alphas.bin', size: 17140837, sha256: '1980225d00dc5645491777accff5b3c9d20b92eff67a25135f1cf8fe2ed8fb8f' },
  },
  iten: {
    vocab: { url: 'https://bergamot.s3.amazonaws.com/models/iten/vocab.iten.spm', size: 814151, sha256: '22d5ce6973be5360a921103acbe984a9bfca952a1f6c55c9cb5ef7de4fd58266' },
    lex: { url: 'https://bergamot.s3.amazonaws.com/models/iten/lex.50.50.iten.s2t.bin', size: 5238420, sha256: '357d362373022b029ee9965975a133e6f36fdb0fed749202ff578365cf0111f8' },
    model: { url: 'https://bergamot.s3.amazonaws.com/models/iten/model.iten.intgemm.alphas.bin', size: 17140836, sha256: '1fae546faeb9046f80b1b7e940b37b660974ce72902778181d6cd1c30b717f35' },
  },
};

export function isSupportedSource(lang: string | null): lang is string {
  return lang !== null && lang !== TARGET_LANGUAGE && Object.prototype.hasOwnProperty.call(LANGUAGE_NAMES, lang);
}

/** Modelos necessários para ir de `from` para o português, em ordem. */
export function modelsFor(from: string): string[] {
  if (!isSupportedSource(from)) return [];
  return from === 'en' ? ['enpt'] : [`${from}en`, 'enpt'];
}

/** Tamanho total (em bytes) do que precisa baixar para traduzir de `from`. */
export function downloadSize(from: string): number {
  return modelsFor(from).reduce((sum, key) => sum + Object.values(MODELS[key]).reduce((s, f) => s + f.size, 0), 0);
}

/** "en-US" -> "en"; "pt_BR" -> "pt"; lixo -> null. */
export function normalizeLang(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const match = /^([a-z]{2,3})(?:[-_].*)?$/i.exec(raw.trim());
  return match ? match[1].toLowerCase() : null;
}

/** Palavras muito comuns de cada idioma, para adivinhar quando o site não diz. */
const COMMON_WORDS: Record<string, string[]> = {
  pt: ['de', 'que', 'não', 'para', 'com', 'uma', 'os', 'no', 'se', 'na', 'por', 'mais', 'as', 'dos', 'como', 'mas', 'você', 'ao', 'ele', 'das', 'são', 'também', 'isso', 'pelo', 'muito'],
  en: ['the', 'and', 'of', 'to', 'is', 'in', 'that', 'it', 'for', 'you', 'with', 'on', 'this', 'are', 'was', 'be', 'have', 'from', 'or', 'by', 'not', 'what', 'all', 'your', 'can'],
  es: ['de', 'que', 'el', 'la', 'los', 'en', 'del', 'las', 'por', 'con', 'una', 'para', 'es', 'su', 'al', 'lo', 'como', 'más', 'pero', 'sus', 'le', 'ya', 'muy', 'también', 'y'],
  fr: ['le', 'la', 'les', 'de', 'des', 'et', 'est', 'un', 'une', 'du', 'que', 'pour', 'dans', 'pas', 'qui', 'sur', 'au', 'avec', 'ce', 'il', 'vous', 'nous', 'plus', 'mais', 'sont'],
  de: ['der', 'die', 'und', 'das', 'ist', 'nicht', 'mit', 'den', 'ein', 'eine', 'zu', 'auf', 'für', 'sich', 'von', 'dem', 'des', 'auch', 'es', 'ich', 'wir', 'sie', 'oder', 'wie', 'aus'],
  it: ['il', 'di', 'che', 'la', 'per', 'non', 'un', 'una', 'del', 'della', 'sono', 'gli', 'le', 'con', 'si', 'anche', 'come', 'più', 'questo', 'ma', 'nel', 'alla', 'dei', 'ha', 'è'],
};

/**
 * Adivinha o idioma de um trecho de texto contando palavras comuns.
 * Devolve null se o texto for curto demais ou ninguém ganhar com folga.
 */
export function guessLanguage(text: string): string | null {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  if (words.length < 20) return null;
  const scores = Object.entries(COMMON_WORDS).map(([lang, list]) => {
    const set = new Set(list);
    return { lang, score: words.reduce((n, w) => n + (set.has(w) ? 1 : 0), 0) };
  });
  scores.sort((a, b) => b.score - a.score);
  const [best, second] = scores;
  if (best.score < words.length * 0.08 || best.score < second.score * 1.3) return null;
  return best.lang;
}

/**
 * Idioma da página: o que o site declara (<html lang>) e, se não declarar,
 * o palpite pelo texto.
 */
export function pageLanguage(declared: unknown, sample: string): string | null {
  return normalizeLang(declared) ?? guessLanguage(sample);
}

/** Confere se um arquivo baixado é exatamente o modelo esperado. */
export function matchesHash(data: Uint8Array, sha256: string): boolean {
  return createHash('sha256').update(data).digest('hex') === sha256.toLowerCase();
}
