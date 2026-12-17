/**
 * Scripts que leem e trocam o texto da página para traduzir.
 *
 * SEGURANÇA (regra 1 do projeto): eles rodam num "mundo isolado" da página
 * (executeJavaScriptInIsolatedWorld), como o escudo. O site não enxerga
 * estes scripts nem ganha função nenhuma. O texto traduzido volta só como
 * texto (textContent): nunca viramos HTML de volta na página, então uma
 * tradução estranha não consegue criar elementos ou rodar código. Na hora de
 * pôr as palavras na ordem nova, só mudamos de lugar os nós que já eram da
 * página (texto, links, negrito) e criamos nós de texto.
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
    // Pontuação solta ("(", ".") também vai, para ficar no lugar certo na frase.
    if (!/\\S/.test(node.nodeValue) || !node.parentElement || skipped(node.parentElement)) continue;
    const block = blockOf(node.parentElement);
    if (!groups.has(block)) {
      if (groups.size >= MAX_BLOCKS) break;
      groups.set(block, { nodes: [], letters: false });
    }
    const group = groups.get(block);
    group.nodes.push(node);
    if (/\\p{L}/u.test(node.nodeValue)) group.letters = true;
  }
  const viewport = window.innerHeight;
  const list = [...groups.entries()].filter(([, g]) => g.letters).map(([block, g], order) => {
    const r = block.getBoundingClientRect();
    return { block, nodes: g.nodes, order, visible: r.bottom > 0 && r.top < viewport };
  });
  list.sort((a, b) => (a.visible === b.visible ? a.order - b.order : a.visible ? -1 : 1));
  const state = { blocks: list.map((g) => g.nodes), roots: list.map((g) => g.block), originals: new Map(), rebuilt: new Map() };
  window.__bizuTranslation = state;
  return state.blocks.map((nodes) => nodes.map((n, i) => '<span data-n="' + i + '">' + escape(n.nodeValue.trim()) + '</span>').join(' '));
})()`;

/** Um pedaço do bloco traduzido: o texto e de qual nó original ele veio (null = de nenhum). */
export interface Segment {
  n: number | null;
  text: string;
}

/** O que sabemos de cada nó de texto original de um bloco. */
export interface NodeInfo {
  /** Tinha espaço antes / depois no original. */
  lead: boolean;
  tail: boolean;
  /** Posição do "filho de cima" do bloco que contém o nó (o próprio texto ou um <a>, <b>...). */
  top: number;
}

/** Como montar o bloco traduzido, item por item, na ordem nova. */
export type ArrangeItem =
  | { kind: 'node'; n: number; text: string } // o nó original n, com o texto novo
  | { kind: 'text'; text: string } // texto novo solto (espaço ou pedaço repetido)
  | { kind: 'top'; top: number }; // um filho sem texto (imagem, <br>) que acompanha o anterior

/**
 * O tradutor muda a ordem das palavras ("the Felidae family" vira "a família
 * Felidae"). Esta função decide a ordem nova dos pedaços do bloco, para o
 * link "Felidae" ir para depois de "família" em vez de as palavras ficarem
 * fora do lugar. Devolve null se não der para montar com segurança (aí a
 * tradução usa o jeito simples: cada nó recebe o seu texto, sem mudar a ordem).
 *
 * Lógica pura, com teste em test/translate.test.ts. Atenção: ela é copiada
 * como texto para dentro da página, então não pode usar nada de fora dela.
 */
export function arrangeBlock(segments: Segment[], nodes: NodeInfo[], topCount: number): ArrangeItem[] | null {
  // Junta pedaços seguidos do mesmo nó.
  const merged: Segment[] = [];
  for (const seg of segments) {
    if (!seg.text.trim()) continue;
    const prev = merged[merged.length - 1];
    if (prev && seg.n !== null && prev.n === seg.n) prev.text = prev.text.trimEnd() + ' ' + seg.text.trimStart();
    else merged.push({ n: seg.n, text: seg.text });
  }
  const used = new Set<number>();
  for (const seg of merged) if (seg.n !== null) used.add(seg.n);
  if (used.size !== nodes.length) return null; // o tradutor "engoliu" algum pedaço

  // Filhos sem texto acompanham o filho com texto que vinha antes deles.
  const owner = new Map<number, number>();
  nodes.forEach((info, n) => owner.set(info.top, n));
  const followers: number[][] = nodes.map(() => []);
  const leading: number[] = [];
  let current = -1;
  for (let top = 0; top < topCount; top++) {
    const n = owner.get(top);
    if (n !== undefined) current = n;
    else if (current < 0) leading.push(top);
    else followers[current].push(top);
  }

  const out: ArrangeItem[] = leading.map((top) => ({ kind: 'top', top }) as ArrangeItem);
  const placed = new Set<number>();
  let prevTail = false;
  let prevN: number | null = null;
  let prevText = '';
  for (const seg of merged) {
    const info = seg.n !== null ? nodes[seg.n] : null;
    const text = seg.text.trim();
    if (prevText) {
      // Pedaços que eram vizinhos no original: o espaço do original manda.
      // Pedaços que mudaram de lugar: espaço, menos colado em pontuação.
      const neighbors = info && prevN !== null && seg.n === prevN + 1;
      const space = neighbors
        ? prevTail || info.lead
        : !/^[.,;:!?)\]}»”]/.test(text) && !/[(\[{«“]$/.test(prevText);
      if (space) out.push({ kind: 'text', text: ' ' });
    }
    if (seg.n !== null && info && !placed.has(seg.n)) {
      placed.add(seg.n);
      out.push({ kind: 'node', n: seg.n, text });
      for (const top of followers[seg.n]) out.push({ kind: 'top', top });
    } else {
      out.push({ kind: 'text', text });
    }
    prevTail = info ? info.tail : /\s$/.test(seg.text);
    prevN = seg.n;
    prevText = text;
  }
  return out;
}

/** Filhos que podem mudar de lugar dentro de um parágrafo. */
const INLINE_TAGS = ['A', 'B', 'I', 'EM', 'STRONG', 'SPAN', 'SMALL', 'ABBR', 'U', 'MARK', 'CITE', 'Q', 'SUP', 'SUB', 'S', 'DFN', 'TIME'];
const EMPTY_TAGS = ['BR', 'IMG', 'WBR', 'STYLE', 'LINK', 'META'];

/**
 * Roda dentro da página (mundo isolado). Lê o HTML traduzido num documento
 * separado e inerte (DOMParser) e só leva texto para a página.
 */
function applyInPage(start: number, translated: string[], arrange: typeof arrangeBlock, inlineTags: string[], emptyTags: string[]): boolean {
  const state = (window as any).__bizuTranslation;
  if (!state) return false;
  const parser = new DOMParser();
  const inline = new Set(inlineTags);
  const empty = new Set(emptyTags);
  const join = (a: string, b: string) => (a.trim() && b.trim() ? a.replace(/\s+$/, '') + ' ' + b.replace(/^\s+/, '') : a + b);
  const remember = (node: Text) => {
    if (!state.originals.has(node)) state.originals.set(node, node.nodeValue);
    return state.originals.get(node) as string;
  };

  translated.forEach((html, k) => {
    const nodes: Text[] | undefined = state.blocks[start + k];
    const root: Element | undefined = state.roots[start + k];
    if (!nodes || !root || !nodes.every((node) => node.isConnected)) return;
    const doc = parser.parseFromString('<body>' + html + '</body>', 'text/html');
    const segments: Array<{ n: number | null; text: string }> = [];
    for (const child of Array.from(doc.body.childNodes)) {
      const n = child.nodeType === 1 ? Number((child as Element).getAttribute('data-n')) : NaN;
      segments.push({ n: Number.isInteger(n) && n >= 0 && n < nodes.length ? n : null, text: child.textContent || '' });
    }

    // Jeito 1: montar o parágrafo na ordem nova (só em parágrafos simples:
    // texto, links, negrito... cada um com um texto só dentro).
    const tops = Array.from(root.childNodes);
    const topOf = (node: Node) => {
      let t: Node = node;
      while (t.parentNode && t.parentNode !== root) t = t.parentNode;
      return t.parentNode === root ? tops.indexOf(t as ChildNode) : -1;
    };
    const letters = /\p{L}/u;
    // Filhos sem letras (notas como "[3]", que a Wikipédia quebra em vários
    // pedaços) não mudam de lugar: acompanham o texto que vinha antes.
    const active: number[] = [];
    nodes.forEach((node, n) => {
      const top = tops[topOf(node)];
      if (!top || top === node || letters.test(top.textContent || '')) active.push(n);
    });
    const newIndex = new Map(active.map((n, i) => [n, i]));
    const infos = active.map((n) => {
      const original = remember(nodes[n]);
      return { lead: /^\s/.test(original), tail: /\s$/.test(original), top: topOf(nodes[n]) };
    });
    const activeTops = new Set(infos.map((i) => i.top));
    const simple =
      infos.every((info, i) => {
        const top = tops[info.top];
        const node = nodes[active[i]];
        return info.top >= 0 && (top === node || (top.nodeType === 1 && inline.has((top as Element).tagName) && top.textContent === node.nodeValue));
      }) &&
      activeTops.size === infos.length &&
      tops.every(
        (t, i) =>
          activeTops.has(i) ||
          t.nodeType === 3 ||
          t.nodeType === 8 || // comentário
          (t.nodeType === 1 && empty.has((t as Element).tagName)) || // <br>, <img>, <style>...
          (t.nodeType === 1 && inline.has((t as Element).tagName) && !letters.test(t.textContent || '')),
      );
    const activeSegments = segments
      .filter((seg) => seg.n === null || newIndex.has(seg.n))
      .map((seg) => ({ n: seg.n === null ? null : (newIndex.get(seg.n) as number), text: seg.text }));
    const plan = simple ? arrange(activeSegments, infos, tops.length) : null;
    if (plan) {
      if (!state.rebuilt.has(root)) state.rebuilt.set(root, tops);
      const children: Node[] = [];
      for (const item of plan) {
        if (item.kind === 'node') {
          nodes[active[item.n]].nodeValue = item.text;
          children.push(tops[infos[item.n].top]);
        } else if (item.kind === 'text') {
          children.push(document.createTextNode(item.text));
        } else if (!(tops[item.top].nodeType === 3 && !tops[item.top].nodeValue?.trim())) {
          children.push(tops[item.top]); // espaços soltos do original não voltam: o espaço novo vem do plano
        }
      }
      root.replaceChildren(...children);
      return;
    }

    // Jeito 2 (reserva): cada nó recebe o seu texto, sem mudar a ordem.
    const texts = nodes.map(() => '');
    let last = 0;
    for (const seg of segments) {
      if (seg.n !== null) {
        texts[seg.n] = join(texts[seg.n], seg.text);
        last = seg.n;
      } else if (seg.text.trim()) {
        texts[last] = join(texts[last], seg.text);
      }
    }
    nodes.forEach((node, i) => {
      const original = remember(node);
      const lead = /^\s/.test(original) ? ' ' : '';
      const tail = /\s$/.test(original) ? ' ' : '';
      // Se o tradutor "engoliu" este pedaço, fica o original.
      if (texts[i].trim()) node.nodeValue = lead + texts[i].trim() + tail;
    });
  });
  return true;
}

/** Script que põe na página os blocos traduzidos a partir da posição `start`. */
export function applyScript(start: number, translated: string[]): string {
  return `(${applyInPage.toString()})(${start}, ${JSON.stringify(translated)}, ${arrangeBlock.toString()}, ${JSON.stringify(INLINE_TAGS)}, ${JSON.stringify(EMPTY_TAGS)})`;
}

/** Volta o texto original da página. */
export const RESTORE_SCRIPT = `(() => {
  const state = window.__bizuTranslation;
  if (!state) return false;
  // Primeiro os parágrafos montados na ordem nova voltam à ordem original.
  for (const [root, children] of state.rebuilt) root.replaceChildren(...children);
  for (const [node, text] of state.originals) node.nodeValue = text;
  state.originals.clear();
  window.__bizuTranslation = null;
  return true;
})()`;
