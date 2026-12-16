// Interface do navegador, parte 1: estado, abas, barra de endereço e faixas.
// Roda isolada, sem Node; fala com o processo principal por window.bizu.
// Os outros pedaços da interface estão em ui-panels.ts (painéis da lateral)
// e ui-pages.ts (nova aba, página de erro, aviso de golpe).

const api = window.bizu;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const tabsEl = $<HTMLDivElement>('tabs');
const vtabsEl = $('vtabs');
const vtabsListEl = $<HTMLDivElement>('vtabs-list');
const addressEl = $<HTMLInputElement>('address');
const backEl = $<HTMLButtonElement>('back');
const forwardEl = $<HTMLButtonElement>('forward');
const reloadEl = $<HTMLButtonElement>('reload');
const starEl = $<HTMLButtonElement>('star');
const zoomBadgeEl = $<HTMLButtonElement>('zoom-badge');
const translateButtonEl = $<HTMLButtonElement>('translate-button');
const shieldEl = $<HTMLButtonElement>('shield');
const shieldCountEl = $<HTMLSpanElement>('shield-count');
const memoryTotalEl = $<HTMLButtonElement>('memory-total');
const findbarEl = $('findbar');
const findInputEl = $<HTMLInputElement>('find-input');
const findCountEl = $('find-count');
const translatebarEl = $('translatebar');
const translateTextEl = $('translate-text');
const translateGoEl = $<HTMLButtonElement>('translate-go');
const translateOriginalEl = $<HTMLButtonElement>('translate-original');
const translateNoteEl = $('translate-note');

/** Abas com mais memória que isto (em MB) aparecem em destaque. */
const HIGH_MEMORY_MB = 500;
/** Tamanhos (px) das partes fixas da interface. Iguais ao ui.css. */
const SIZES = { tabstrip: 40, toolbar: 44, infobar: 36, rail: 44, vtabs: 240, panel: 340 };

const LANGUAGE_NAMES: Record<string, string> = { en: 'inglês', es: 'espanhol', fr: 'francês', de: 'alemão', it: 'italiano' };

let currentTabs: TabState[] = [];
let currentGroups: TabGroup[] = [];
let lastStats: Stats | null = null;
let lastSettings: SettingsInfo | null = null;
/** Painel aberto na lateral (null = nenhum). Controlado por ui-panels.ts. */
let openPanel: string | null = null;
let findOpen = false;
const suggestionsEl = $<HTMLUListElement>('suggestions');
let suggestions: Suggestion[] = [];
let selectedSuggestion = -1;
let typed = '';
/** Abas (id:endereço) em que a pessoa fechou a faixa de tradução. */
const translateDismissed = new Set<string>();

const activeTab = (): TabState | undefined => currentTabs.find((t) => t.active);

/** 812 -> "812 MB"; 1536 -> "1,5 GB". */
function formatMb(mb: number): string {
  if (mb < 1024) return `${mb} MB`;
  return `${(mb / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} GB`;
}

/** Domínio da página (sem www.) ou null se não for um site. */
function siteOf(url: string): string | null {
  try {
    const parsed = new URL(url);
    return /^https?:$/.test(parsed.protocol) ? parsed.hostname.replace(/^www\./, '') : null;
  } catch {
    return null;
  }
}

/** Cria um elemento com classe e texto, sem usar innerHTML. */
function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

// --- Layout: avisa o processo principal onde a página fica -----------------

let lastLayout = '';

function updateLayout(): void {
  const vertical = lastSettings?.browser.verticalTabs ?? false;
  const top =
    (vertical ? 0 : SIZES.tabstrip) + SIZES.toolbar + (findOpen ? SIZES.infobar : 0) + (translatebarEl.hidden ? 0 : SIZES.infobar);
  const left = SIZES.rail + (vertical ? SIZES.vtabs : 0) + (openPanel ? SIZES.panel : 0);
  document.body.classList.toggle('vertical-tabs', vertical);
  vtabsEl.hidden = !vertical;
  // As telas desenhadas pela interface (nova aba, erro, golpe) ocupam o lugar da página.
  document.documentElement.style.setProperty('--page-top', `${top}px`);
  document.documentElement.style.setProperty('--page-left', `${left}px`);
  document.documentElement.style.setProperty('--bars-top', `${(vertical ? 0 : SIZES.tabstrip) + SIZES.toolbar}px`);
  document.documentElement.style.setProperty('--side-left', `${SIZES.rail + (vertical ? SIZES.vtabs : 0)}px`);
  // A lista de sugestões só empurra a página (o resto da interface fica no lugar).
  const pageTop = top + suggestionsHeight();
  const key = `${pageTop}:${left}`;
  if (key !== lastLayout) {
    lastLayout = key;
    api.setLayout({ top: pageTop, left });
  }
}

// --- Abas -------------------------------------------------------------------
// Para não piscar nem gastar CPU, cada aba tem um elemento que é reaproveitado:
// só o que mudou (título, MB, classes) é atualizado.

const GROUP_COLOR_CSS: Record<GroupColor, string> = {
  caramelo: '#c98a4b',
  verde: '#57b36a',
  azul: '#4f8fd9',
  roxo: '#9a6fd6',
  rosa: '#d66fa8',
  vermelho: '#d9624f',
  amarelo: '#d9b441',
  cinza: '#8a8c93',
};

interface TabNodes {
  root: HTMLDivElement;
  icon: HTMLImageElement;
  title: HTMLSpanElement;
  sound: HTMLSpanElement;
  mem: HTMLSpanElement;
  close: HTMLButtonElement;
}

const tabNodes = { strip: new Map<number, TabNodes>(), vertical: new Map<number, TabNodes>() };
const groupNodes = { strip: new Map<number, HTMLElement>(), vertical: new Map<number, HTMLElement>() };
let renamingGroup: number | null = null;

function createTabNodes(id: number): TabNodes {
  const root = el('div', 'tab');
  root.setAttribute('role', 'tab');
  root.addEventListener('mousedown', (event) => {
    if (event.button === 1) api.closeTab(id); // botão do meio fecha
    else if (event.button === 0) api.activateTab(id);
  });
  root.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    api.tabMenu(id);
  });
  const icon = el('img', 'favicon');
  icon.alt = '';
  icon.addEventListener('error', () => (icon.hidden = true));
  const title = el('span', 'title');
  const sound = el('span', 'sound');
  const mem = el('span', 'mem');
  const close = el('button', 'close', '×');
  close.title = 'Fechar aba (Ctrl+W)';
  close.addEventListener('mousedown', (event) => event.stopPropagation());
  close.addEventListener('click', () => api.closeTab(id));
  root.append(icon, title, sound, mem, close);
  return { root, icon, title, sound, mem, close };
}

function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

function updateTabNodes(nodes: TabNodes, tab: TabState): void {
  const group = tab.groupId === null ? undefined : currentGroups.find((g) => g.id === tab.groupId);
  nodes.root.className =
    'tab' +
    (tab.active ? ' active' : '') +
    (tab.loading ? ' loading' : '') +
    (tab.sleeping ? ' sleeping' : '') +
    (tab.pinned ? ' pinned' : '') +
    (group ? ' grouped' : '');
  nodes.root.style.setProperty('--group-color', group ? GROUP_COLOR_CSS[group.color] : 'transparent');
  nodes.root.setAttribute('aria-selected', String(tab.active));
  nodes.root.title = tab.sleeping ? `${tab.title} (dormindo: clique para acordar)` : tab.title;
  const favicon = tab.favicon ?? '';
  if (nodes.icon.dataset.src !== favicon) {
    nodes.icon.dataset.src = favicon;
    nodes.icon.hidden = favicon === '';
    if (favicon) nodes.icon.src = favicon;
    else nodes.icon.removeAttribute('src');
  }
  setText(nodes.title, tab.title);
  setText(nodes.sound, tab.muted ? '🔇' : tab.audible ? '🔊' : '');
  const mb = lastStats?.memoryByTab[tab.id];
  setText(nodes.mem, tab.sleeping ? '💤' : mb !== undefined ? `${mb} MB` : '');
  nodes.mem.classList.toggle('high', !tab.sleeping && mb !== undefined && mb >= HIGH_MEMORY_MB);
}

function groupChip(kind: 'strip' | 'vertical', group: TabGroup): HTMLElement {
  let chip = groupNodes[kind].get(group.id);
  if (!chip) {
    chip = el('div', 'group-chip');
    chip.addEventListener('click', () => {
      if (renamingGroup === group.id) return;
      const g = currentGroups.find((x) => x.id === group.id);
      if (g) api.setGroup(g.id, { collapsed: !g.collapsed });
    });
    chip.addEventListener('dblclick', () => startRenameGroup(group.id));
    chip.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      api.groupMenu(group.id);
    });
    groupNodes[kind].set(group.id, chip);
  }
  if (renamingGroup !== group.id) {
    const count = currentTabs.filter((t) => t.groupId === group.id).length;
    setText(chip, `${group.collapsed ? '▸' : '▾'} ${group.name || 'Grupo'}${group.collapsed ? ` (${count})` : ''}`);
  }
  chip.style.setProperty('--group-color', GROUP_COLOR_CSS[group.color]);
  chip.title = group.collapsed ? 'Grupo recolhido: clique para abrir' : 'Clique para recolher (as abas dormem). Duplo clique renomeia.';
  return chip;
}

/** Troca o nome do grupo ali mesmo, num campo de texto. */
function startRenameGroup(groupId: number): void {
  const group = currentGroups.find((g) => g.id === groupId);
  if (!group) return;
  renamingGroup = groupId;
  const vertical = lastSettings?.browser.verticalTabs ?? false;
  const chip = groupNodes[vertical ? 'vertical' : 'strip'].get(groupId);
  if (!chip) return;
  const input = el('input', 'group-name');
  input.value = group.name;
  input.maxLength = 40;
  input.placeholder = 'Nome do grupo';
  chip.replaceChildren(input);
  input.focus();
  const finish = (save: boolean) => {
    if (renamingGroup !== groupId) return;
    renamingGroup = null;
    if (save) api.setGroup(groupId, { name: input.value });
    chip.textContent = '';
    renderTabs();
  };
  input.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Enter') finish(true);
    if (event.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('click', (event) => event.stopPropagation());
}

/** Desenha as abas na faixa de cima ou na coluna vertical. */
function renderTabsInto(kind: 'strip' | 'vertical', container: HTMLElement): void {
  const nodes = tabNodes[kind];
  const ordered: HTMLElement[] = [];
  const seenGroups = new Set<number>();
  for (const tab of currentTabs) {
    const group = tab.groupId === null ? undefined : currentGroups.find((g) => g.id === tab.groupId);
    if (group && !seenGroups.has(group.id)) {
      seenGroups.add(group.id);
      ordered.push(groupChip(kind, group));
    }
    if (group?.collapsed && !tab.active) continue;
    let n = nodes.get(tab.id);
    if (!n) {
      n = createTabNodes(tab.id);
      nodes.set(tab.id, n);
    }
    updateTabNodes(n, tab);
    ordered.push(n.root);
  }
  // Esquece abas e grupos que não existem mais.
  for (const id of [...nodes.keys()]) if (!currentTabs.some((t) => t.id === id)) nodes.delete(id);
  for (const id of [...groupNodes[kind].keys()]) if (!currentGroups.some((g) => g.id === id)) groupNodes[kind].delete(id);
  // Só mexe na ordem se ela mudou (mexer no DOM é o que custa caro).
  const current = Array.from(container.children);
  if (current.length !== ordered.length || current.some((node, i) => node !== ordered[i])) container.replaceChildren(...ordered);
}

function renderTabs(): void {
  if (lastSettings?.browser.verticalTabs) renderTabsInto('vertical', vtabsListEl);
  else renderTabsInto('strip', tabsEl);
}

// --- Barra de endereço e botões ----------------------------------------------

function renderToolbar(): void {
  const active = activeTab();
  backEl.disabled = !active?.canGoBack;
  forwardEl.disabled = !active?.canGoForward;
  setText(reloadEl, active?.loading ? '×' : '⟳');
  reloadEl.title = active?.loading ? 'Parar' : 'Recarregar (Ctrl+R)';
  const site = siteOf(active?.url ?? '');
  starEl.disabled = site === null;
  setText(starEl, active?.bookmarked ? '★' : '☆');
  starEl.classList.toggle('on', !!active?.bookmarked);
  starEl.setAttribute('aria-pressed', String(!!active?.bookmarked));
  starEl.title = active?.bookmarked ? 'Tirar dos favoritos (Ctrl+D)' : 'Favoritar esta página (Ctrl+D)';
  zoomBadgeEl.hidden = !active || active.zoom === 100;
  if (active) setText(zoomBadgeEl, `${active.zoom}%`);
  if (active && document.activeElement !== addressEl) {
    addressEl.value = active.url;
  }
  renderTranslate();
}

function renderStats(): void {
  if (!lastStats) return;
  const { totalMb, ramLimitMb } = lastStats;
  setText(memoryTotalEl, ramLimitMb === null ? formatMb(totalMb) : `${formatMb(totalMb)} de ${formatMb(ramLimitMb)}`);
  memoryTotalEl.classList.toggle('over', ramLimitMb !== null && totalMb > ramLimitMb);
  shieldEl.classList.toggle('loading', !lastStats.shieldReady);
  shieldEl.classList.toggle('paused', lastStats.sitePaused);
  setText(shieldCountEl, String(lastStats.blockedActive));
  shieldEl.title = !lastStats.shieldReady
    ? 'Escudo carregando as listas…'
    : lastStats.sitePaused
      ? 'Escudo desligado neste site'
      : `${lastStats.blockedActive} bloqueados nesta página, ${lastStats.blockedTotal} desde que abriu`;
}

// --- Localizar na página (Ctrl+F) -----------------------------------------

function setFindOpen(open: boolean): void {
  findOpen = open;
  findbarEl.hidden = !open;
  if (open) {
    findInputEl.focus();
    findInputEl.select();
    if (findInputEl.value) api.find(findInputEl.value, true, false);
  } else {
    api.stopFind();
    findCountEl.textContent = '';
  }
  updateLayout();
}

function findNext(forward: boolean): void {
  if (!findOpen) return setFindOpen(true);
  if (findInputEl.value) api.find(findInputEl.value, forward, true);
}

findInputEl.addEventListener('input', () => api.find(findInputEl.value, true, false));
findInputEl.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') findNext(!event.shiftKey);
  if (event.key === 'Escape') setFindOpen(false);
});
$('find-next').addEventListener('click', () => findNext(true));
$('find-prev').addEventListener('click', () => findNext(false));
$('find-close').addEventListener('click', () => setFindOpen(false));
api.onFindResult(({ active, total }) => {
  findCountEl.textContent = findInputEl.value === '' ? '' : total === 0 ? 'Nada encontrado' : `${active} de ${total}`;
});

// --- Tradução ---------------------------------------------------------------

function renderTranslate(): void {
  const tab = activeTab();
  const t = tab?.translation;
  const supported = !!t?.lang && t.lang in LANGUAGE_NAMES;
  const key = tab ? `${tab.id}:${tab.url}` : '';
  const busy = t?.status === 'downloading' || t?.status === 'translating';
  const show =
    !!tab &&
    !!t &&
    !tab.newTab &&
    !tab.error &&
    !tab.scam &&
    (busy || t.status === 'error' || t.status === 'done' || (supported && (lastSettings?.browser.offerTranslation ?? true))) &&
    !translateDismissed.has(key);

  translateButtonEl.hidden = !tab || tab.newTab || !supported;
  translateButtonEl.classList.toggle('on', t?.status === 'done');
  translateButtonEl.title = t?.status === 'done' ? 'Mostrar o original' : 'Traduzir esta página (Ctrl+Shift+Y)';

  const wasHidden = translatebarEl.hidden;
  translatebarEl.hidden = !show;
  if (show && t) {
    const name = LANGUAGE_NAMES[t.lang ?? 'en'] ?? 'outro idioma';
    setText(translateTextEl, t.status === 'idle' ? `Esta página está em ${name}.` : t.message);
    translatebarEl.classList.toggle('busy', busy);
    translateGoEl.hidden = !(t.status === 'idle' || t.status === 'error');
    setText(translateGoEl, t.status === 'error' ? 'Tentar de novo' : 'Traduzir para o português');
    translateOriginalEl.hidden = !(t.status === 'done' || busy);
    translateNoteEl.hidden = t.status !== 'idle';
  }
  if (wasHidden !== translatebarEl.hidden) updateLayout();
}

translateGoEl.addEventListener('click', () => api.translate());
translateOriginalEl.addEventListener('click', () => api.showOriginal());
translateButtonEl.addEventListener('click', () => {
  const tab = activeTab();
  if (!tab) return;
  translateDismissed.delete(`${tab.id}:${tab.url}`);
  if (tab.translation.status === 'done') api.showOriginal();
  else api.translate();
});
$('translate-close').addEventListener('click', () => {
  const tab = activeTab();
  if (tab) translateDismissed.add(`${tab.id}:${tab.url}`);
  renderTranslate();
});

// --- Eventos do processo principal ----------------------------------------

api.onTabs(({ tabs, groups }) => {
  currentTabs = tabs;
  currentGroups = groups;
  renderTabs();
  renderToolbar();
  renderPages();
  renderPanel();
});

api.onStats((stats) => {
  lastStats = stats;
  renderStats();
  renderTabs();
  renderPanel();
  renderNewTabSavings();
});

api.onSettings((info) => {
  const verticalChanged = lastSettings?.browser.verticalTabs !== info.browser.verticalTabs;
  lastSettings = info;
  renderSettings();
  if (verticalChanged) {
    tabsEl.replaceChildren();
    vtabsListEl.replaceChildren();
    tabNodes.strip.clear();
    tabNodes.vertical.clear();
    groupNodes.strip.clear();
    groupNodes.vertical.clear();
    renderTabs();
  }
  renderTranslate();
  updateLayout();
});

/** Comandos vindos dos atalhos de teclado (menu do processo principal). */
api.onCommand((command) => {
  switch (command.name) {
    case 'focus-address':
      focusAddress();
      break;
    case 'find':
      setFindOpen(true);
      break;
    case 'find-next':
      findNext(true);
      break;
    case 'find-previous':
      findNext(false);
      break;
    case 'tab-search':
      showPanel('tabs');
      $<HTMLInputElement>('tab-search').focus();
      break;
    case 'rename-group':
      if (typeof command.id === 'number') {
        const id = command.id;
        // Espera a faixa desenhar o grupo novo.
        window.setTimeout(() => startRenameGroup(id), 50);
      }
      break;
    default:
      if (command.name.startsWith('panel:')) showPanel(command.name.slice('panel:'.length));
  }
});

function focusAddress(): void {
  const tab = activeTab();
  if (tab?.newTab) {
    $<HTMLInputElement>('newtab-search').focus();
    return;
  }
  addressEl.focus();
  addressEl.select();
}

// --- Botões da barra ---------------------------------------------------------

// --- Sugestões da barra de endereço --------------------------------------------
// A página fica por cima da interface; por isso, enquanto a lista está aberta,
// a página desce (updateLayout soma a altura da lista) em vez de cobri-la.


function suggestionsHeight(): number {
  return suggestionsEl.hidden ? 0 : suggestions.length * 30 + 12;
}

function renderSuggestions(): void {
  const open = suggestions.length > 0 && document.activeElement === addressEl;
  suggestionsEl.replaceChildren(
    ...suggestions.map((s, i) => {
      const li = document.createElement('li');
      li.setAttribute('role', 'option');
      li.classList.toggle('selected', i === selectedSuggestion);
      const kind = document.createElement('span');
      kind.className = `kind ${s.kind}`;
      kind.textContent = s.kind === 'bookmark' ? '★' : '🕘';
      const title = document.createElement('span');
      title.className = 's-title';
      title.textContent = s.title || s.url;
      const url = document.createElement('span');
      url.className = 's-url';
      url.textContent = s.url.replace(/^https?:\/\/(www\.)?/, '');
      li.append(kind, title, url);
      // mousedown (e não click): o clique tiraria o foco da barra antes.
      li.addEventListener('mousedown', (event) => {
        event.preventDefault();
        goTo(s.url);
      });
      return li;
    }),
  );
  suggestionsEl.hidden = !open;
  updateLayout();
}

function closeSuggestions(): void {
  suggestions = [];
  selectedSuggestion = -1;
  renderSuggestions();
}

function goTo(text: string): void {
  closeSuggestions();
  api.go(text);
  addressEl.blur();
}

api.onSuggestions(({ query, items }) => {
  if (query !== addressEl.value || document.activeElement !== addressEl) return; // resposta atrasada
  suggestions = items;
  selectedSuggestion = -1;
  renderSuggestions();
});

$('address-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (addressEl.value.trim() === '') return;
  goTo(addressEl.value);
});
addressEl.addEventListener('focus', () => addressEl.select());
addressEl.addEventListener('blur', () => closeSuggestions());
addressEl.addEventListener('input', () => {
  typed = addressEl.value;
  if (typed.trim()) api.querySuggestions(typed);
  else closeSuggestions();
});
addressEl.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (suggestions.length) {
      addressEl.value = typed;
      closeSuggestions();
      return;
    }
    addressEl.value = activeTab()?.url ?? '';
    addressEl.blur();
  }
  if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && suggestions.length) {
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    // -1 = o que a pessoa digitou.
    selectedSuggestion = ((selectedSuggestion + 1 + step + suggestions.length + 1) % (suggestions.length + 1)) - 1;
    addressEl.value = selectedSuggestion >= 0 ? suggestions[selectedSuggestion].url : typed;
    renderSuggestions();
  }
});
$('new-tab').addEventListener('click', () => api.newTab());
$('vtabs-new').addEventListener('click', () => api.newTab());
backEl.addEventListener('click', () => api.back());
forwardEl.addEventListener('click', () => api.forward());
reloadEl.addEventListener('click', () => (activeTab()?.loading ? api.stop() : api.reload()));
starEl.addEventListener('click', () => api.toggleBookmark());
zoomBadgeEl.addEventListener('click', () => api.zoom(0));
shieldEl.addEventListener('click', () => togglePanel('shield'));
memoryTotalEl.addEventListener('click', () => togglePanel('memory'));
// Duplo clique no espaço vazio da faixa abre uma aba nova (como no Chrome).
tabsEl.addEventListener('dblclick', (event) => {
  if (event.target === tabsEl) api.newTab();
});
