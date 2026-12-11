/**
 * Scripts que leem e trocam o texto da página para traduzir.
 *
 * SEGURANÇA (regra 1 do projeto): eles rodam num "mundo isolado" da página
 * (executeJavaScriptInIsolatedWorld), como o escudo. O site não enxerga
 * estes scripts nem ganha função nenhuma. O texto traduzido volta só como
 * texto (textContent): nunca viramos HTML de volta na página, então uma
 * tradução estranha não consegue criar elementos ou rodar código.
 */

/** Número do mundo isolado do tradutor (o 999 é usado pelo Electron para outras coisas). */
export const TRANSLATE_WORLD = 1201;

/** Idioma declarado e um pedaço do texto, para descobrir o idioma. */
export const DETECT_SCRIPT = `({
  lang: document.documentElement.lang || '',
  sample: (document.body ? document.body.innerText : '').slice(0, 4000),
})`;

/**
 * Junta os textos da página em blocos (um parágrafo, um item de lista...)
 * e devolve cada bloco como HTML simples: <span data-n="3">texto</span>...
 * Os blocos que aparecem na tela vêm primeiro, para a pessoa ver logo.
 */
export const COLLECT_SCRIPT = `(() => {
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'CODE', 'PRE', 'KBD', 'SAMP', 'SVG', 'MATH', 'TEMPLATE', 'IFRAME', 'INPUT', 'SELECT']);
  const BLOCK = new Set(['P', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TD', 'TH', 'DT', 'DD', 'BLOCKQUOTE', 'FIGCAPTION', 'CAPTION', 'LABEL', 'BUTTON', 'DIV', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'NAV', 'MAIN', 'ASIDE', 'FORM', 'SUMMARY', 'OPTION', 'LEGEND', 'BODY', 'TR', 'UL', 'OL', 'TABLE', 'DETAILS', 'FIGURE']);
  const MAX_BLOCKS = 4000;
  const escape = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const skipped = (el) => {
    for (let e = el; e; e = e.parentElement) {
      if (SKIP.has(e.tagName.toUpperCase()) || e.isContentEditable || e.getAttribute('translate') === 'no' || e.classList.contains('notranslate')) return true;
    }
    return false;
  };
  const blockOf = (el) => {
    for (let e = el; e; e = e.parentElement) if (BLOCK.has(e.tagName.toUpperCase())) return e;
    return document.body;
  };
  const groups = new Map();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!/\\p{L}/u.test(node.nodeValue) || !node.parentElement || skipped(node.parentElement)) continue;
    const block = blockOf(node.parentElement);
    if (!groups.has(block)) {
      if (groups.size >= MAX_BLOCKS) break;
      groups.set(block, []);
    }
    groups.get(block).push(node);
  }
  const viewport = window.innerHeight;
  const list = [...groups.entries()].map(([block, nodes], order) => {
    const r = block.getBoundingClientRect();
    return { nodes, order, visible: r.bottom > 0 && r.top < viewport };
  });
  list.sort((a, b) => (a.visible === b.visible ? a.order - b.order : a.visible ? -1 : 1));
  const state = { blocks: list.map((g) => g.nodes), originals: new Map() };
  window.__bizuTranslation = state;
  return state.blocks.map((nodes) => nodes.map((n, i) => '<span data-n="' + i + '">' + escape(n.nodeValue.trim()) + '</span>').join(' '));
})()`;

/**
 * Põe a tradução na página. Recebe a posição do primeiro bloco e a lista de
 * blocos traduzidos (em HTML). O HTML é lido num documento separado e
 * inerte (DOMParser) e só o texto vai para a página.
 */
export function applyScript(start: number, translated: string[]): string {
  return `((start, translated) => {
  const state = window.__bizuTranslation;
  if (!state) return false;
  const parser = new DOMParser();
  const join = (a, b) => (a.trim() && b.trim() ? a.replace(/\\s+$/, '') + ' ' + b.replace(/^\\s+/, '') : a + b);
  translated.forEach((html, k) => {
    const nodes = state.blocks[start + k];
    if (!nodes) return;
    const doc = parser.parseFromString('<body>' + html + '</body>', 'text/html');
    const texts = nodes.map(() => '');
    let last = 0;
    for (const child of doc.body.childNodes) {
      const n = child.nodeType === 1 ? Number(child.getAttribute('data-n')) : NaN;
      const text = child.textContent || '';
      // O tradutor pode mudar a ordem das palavras e devolver o mesmo pedaço
      // mais de uma vez (ex.: "família" antes e "(gato)" depois de "Felidae").
      // Juntamos as partes com espaço para não grudar palavras.
      if (Number.isInteger(n) && n >= 0 && n < nodes.length) {
        texts[n] = join(texts[n], text);
        last = n;
      } else if (text.trim()) {
        texts[last] = join(texts[last], text);
      }
    }
    nodes.forEach((node, i) => {
      if (!node.isConnected) return;
      if (!state.originals.has(node)) state.originals.set(node, node.nodeValue);
      const original = state.originals.get(node);
      const lead = /^\\s/.test(original) ? ' ' : '';
      const tail = /\\s$/.test(original) ? ' ' : '';
      // Se o tradutor "engoliu" este pedaço, fica o original.
      // Às vezes o tradutor gruda o fim de uma frase no começo da outra
      // ("famíliaAlguns"). Se o original não tinha isso, separamos.
      let text = texts[i].trim();
      if (!/\\p{Ll}\\p{Lu}/u.test(original)) text = text.replace(/(\\p{Ll})(\\p{Lu})/gu, '$1 $2');
      if (text) node.nodeValue = lead + text + tail;
    });
  });
  return true;
})(${start}, ${JSON.stringify(translated)})`;
}

/** Volta o texto original da página. */
export const RESTORE_SCRIPT = `(() => {
  const state = window.__bizuTranslation;
  if (!state) return false;
  for (const [node, text] of state.originals) if (node.isConnected) node.nodeValue = text;
  state.originals.clear();
  window.__bizuTranslation = null;
  return true;
})()`;
