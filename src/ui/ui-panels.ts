// Interface do navegador, parte 2: a faixa de ícones da esquerda e os painéis.
// Cada ícone abre só o seu painel: Abas, Favoritos, Histórico, Downloads,
// Memória, Economia, Escudo e Ajustes.

const panelEl = $('panel');
const panelTitleEl = $('panel-title');
const railButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('#rail button[data-panel]'));
const panelSections = Array.from(document.querySelectorAll<HTMLElement>('#panel section[data-panel]'));

const PANEL_TITLES: Record<string, string> = {
  tabs: 'Abas',
  bookmarks: 'Favoritos',
  history: 'Histórico',
  downloads: 'Downloads',
  memory: 'Memória',
  savings: 'Sua economia',
  shield: 'Escudo e golpes',
  settings: 'Ajustes',
};

function showPanel(name: string): void {
  if (!(name in PANEL_TITLES)) return;
  openPanel = name;
  panelEl.hidden = false;
  panelTitleEl.textContent = PANEL_TITLES[name];
  for (const section of panelSections) section.hidden = section.dataset.panel !== name;
  for (const button of railButtons) button.classList.toggle('on', button.dataset.panel === name);
  memoryTotalEl.setAttribute('aria-expanded', String(name === 'memory'));
  if (name === 'history') api.queryHistory($<HTMLInputElement>('history-search').value);
  updateLayout();
  renderPanel();
}

function closePanel(): void {
  openPanel = null;
  panelEl.hidden = true;
  for (const button of railButtons) button.classList.remove('on');
  memoryTotalEl.setAttribute('aria-expanded', 'false');
  updateLayout();
}

function togglePanel(name: string): void {
  if (openPanel === name) closePanel();
  else showPanel(name);
}

for (const button of railButtons) button.addEventListener('click', () => togglePanel(button.dataset.panel ?? ''));
$('panel-close').addEventListener('click', () => closePanel());
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && openPanel && !findOpen && document.activeElement?.tagName !== 'INPUT') closePanel();
});

/** Redesenha só o painel que está aberto. */
function renderPanel(): void {
  switch (openPanel) {
    case 'tabs':
      return renderTabsPanel();
    case 'bookmarks':
      return renderBookmarks();
    case 'downloads':
      return renderDownloads();
    case 'memory':
      return renderMemory();
    case 'savings':
      return renderSavings();
    case 'shield':
      return renderShieldPanel();
  }
}

/** Botão pequeno para as listas dos painéis. */
function smallButton(text: string, title: string, onClick: () => void): HTMLButtonElement {
  const button = el('button', 'small', text);
  button.title = title;
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    onClick();
  });
  return button;
}

/** Linha de lista: título, detalhe embaixo e botões à direita. */
function listItem(title: string, detail: string, onClick: (() => void) | null, buttons: HTMLElement[] = [], image?: string | null): HTMLLIElement {
  const li = el('li');
  if (image) {
    const img = el('img', 'thumb');
    img.src = image;
    img.alt = '';
    li.append(img);
  }
  const text = el('div', 'text');
  text.append(el('span', 'title', title), el('span', 'detail', detail));
  li.append(text, ...buttons);
  if (onClick) {
    li.classList.add('clickable');
    li.addEventListener('click', onClick);
  }
  return li;
}

// --- Abas ---------------------------------------------------------------

const tabSearchEl = $<HTMLInputElement>('tab-search');
tabSearchEl.addEventListener('input', () => renderTabsPanel());
tabSearchEl.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  // Enter abre a primeira aba encontrada.
  const first = filteredTabs()[0];
  if (first) api.activateTab(first.id);
});
$('tabs-reopen').addEventListener('click', () => api.reopenTab());
$('tabs-duplicates').addEventListener('click', () => api.closeDuplicates());

function fold(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function filteredTabs(): TabState[] {
  const words = fold(tabSearchEl.value).split(/\s+/).filter(Boolean);
  return currentTabs.filter((t) => words.every((w) => fold(`${t.title} ${t.url}`).includes(w)));
}

function renderTabsPanel(): void {
  const list = $('panel-tabs');
  const memory = lastStats?.memoryByTab ?? {};
  list.replaceChildren(
    ...filteredTabs().map((tab) => {
      const group = currentGroups.find((g) => g.id === tab.groupId);
      const mb = memory[tab.id];
      const detail = [
        group ? `Grupo ${group.name || group.color}` : '',
        tab.pinned ? 'fixada' : '',
        tab.sleeping ? 'dormindo' : mb !== undefined ? formatMb(mb) : '',
        siteOf(tab.url) ?? '',
      ]
        .filter(Boolean)
        .join(' · ');
      const buttons: HTMLElement[] = [];
      if (!tab.sleeping && !tab.active) buttons.push(smallButton('💤', 'Adormecer esta aba agora', () => api.sleepTab(tab.id)));
      buttons.push(smallButton('×', 'Fechar', () => api.closeTab(tab.id)));
      const li = listItem(tab.title, detail, () => api.activateTab(tab.id), buttons, tab.thumbnail);
      li.classList.toggle('active', tab.active);
      li.classList.toggle('sleeping', tab.sleeping);
      if (group) li.style.borderLeft = `3px solid ${GROUP_COLOR_CSS[group.color]}`;
      li.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        api.tabMenu(tab.id);
      });
      return li;
    }),
  );
}

// --- Favoritos -------------------------------------------------------------

let bookmarks: Bookmark[] = [];
const bookmarkSearchEl = $<HTMLInputElement>('bookmark-search');
bookmarkSearchEl.addEventListener('input', () => renderBookmarks());
api.onBookmarks((list) => {
  bookmarks = list;
  renderBookmarks();
});
$('bookmark-import').addEventListener('click', () => {
  $('bookmark-import-status').textContent = 'Procurando os favoritos do Chrome e do Edge…';
  api.importChromeBookmarks();
});
api.onBookmarksImported((added) => {
  $('bookmark-import-status').textContent =
    added === null ? 'Não achamos o Chrome nem o Edge neste computador.' : added === 0 ? 'Nada novo: você já tem todos.' : `Pronto! ${added} favoritos importados.`;
});

function renderBookmarks(): void {
  if (openPanel !== 'bookmarks') return;
  const words = fold(bookmarkSearchEl.value).split(/\s+/).filter(Boolean);
  const matches = bookmarks.filter((b) => words.every((w) => fold(`${b.title} ${b.url} ${b.folder}`).includes(w)));
  const list = $('bookmark-list');
  const items: HTMLElement[] = [];
  let lastFolder: string | null = null;
  // Agrupa por pasta (sem pasta primeiro).
  const sorted = [...matches].sort((a, b) => a.folder.localeCompare(b.folder, 'pt-BR') || b.added - a.added);
  for (const b of sorted) {
    if (b.folder !== lastFolder) {
      lastFolder = b.folder;
      if (b.folder) items.push(el('li', 'list-heading', b.folder));
    }
    items.push(
      listItem(b.title, siteOf(b.url) ?? b.url, () => api.go(b.url), [
        smallButton('↗', 'Abrir em nova aba', () => api.newTab(b.url)),
        smallButton('×', 'Tirar dos favoritos', () => api.removeBookmark(b.id)),
      ]),
    );
  }
  list.replaceChildren(...items);
  $('bookmark-empty').hidden = bookmarks.length > 0;
}

// --- Histórico ----------------------------------------------------------

const historySearchEl = $<HTMLInputElement>('history-search');
let historyTimer = 0;
historySearchEl.addEventListener('input', () => {
  window.clearTimeout(historyTimer);
  historyTimer = window.setTimeout(() => api.queryHistory(historySearchEl.value), 150);
});
api.onHistoryChanged(() => {
  if (openPanel !== 'history') return;
  window.clearTimeout(historyTimer);
  historyTimer = window.setTimeout(() => api.queryHistory(historySearchEl.value), 500);
});
api.onHistory(({ query, items }) => {
  if (query !== historySearchEl.value) return; // resposta de uma busca antiga
  const container = $('history-list');
  const blocks: HTMLElement[] = [];
  let day = '';
  let ul: HTMLUListElement | null = null;
  for (const item of items) {
    if (item.day !== day || !ul) {
      day = item.day;
      blocks.push(el('h3', '', day));
      ul = el('ul', 'list');
      blocks.push(ul);
    }
    const time = new Date(item.time).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    ul.append(
      listItem(item.title || item.url, `${time} · ${siteOf(item.url) ?? item.url}`, () => api.go(item.url), [
        smallButton('×', 'Apagar do histórico', () => api.removeHistory(item.id)),
      ]),
    );
  }
  container.replaceChildren(...blocks);
  $('history-empty').hidden = items.length > 0;
});
$('history-clear').addEventListener('click', () => {
  const button = $<HTMLButtonElement>('history-clear');
  // Pede um segundo clique, para ninguém apagar sem querer.
  if (!button.dataset.confirm) {
    button.dataset.confirm = '1';
    button.textContent = 'Clique de novo para apagar';
    window.setTimeout(() => {
      delete button.dataset.confirm;
      button.textContent = 'Apagar';
    }, 3000);
    return;
  }
  delete button.dataset.confirm;
  button.textContent = 'Apagar';
  api.clearHistory($<HTMLSelectElement>('history-clear-range').value as 'hour' | 'day' | 'week' | 'all');
});

// --- Downloads ------------------------------------------------------------

let downloadItems: DownloadItemInfo[] = [];
const downloadBadgeEl = $('download-badge');
let downloadsSeen = 0;

api.onDownloads(({ items, progress }) => {
  // Download novo: abre o painel para a pessoa ver que começou.
  if (items.length > downloadsSeen && items[0]?.state === 'progressing' && openPanel !== 'downloads') showPanel('downloads');
  downloadsSeen = items.length;
  downloadItems = items;
  downloadBadgeEl.hidden = progress === null;
  if (progress !== null) downloadBadgeEl.textContent = `${Math.round(progress * 100)}%`;
  renderDownloads();
});
$('downloads-folder').addEventListener('click', () => api.openDownloadsFolder());
$('downloads-clear').addEventListener('click', () => api.clearDownloads());

function renderDownloads(): void {
  if (openPanel !== 'downloads') return;
  $('download-list').replaceChildren(
    ...downloadItems.map((d) => {
      const buttons: HTMLElement[] = [];
      if (d.state === 'progressing') buttons.push(smallButton('⏸', 'Pausar', () => api.pauseDownload(d.id)));
      if (d.state === 'paused') buttons.push(smallButton('▶', 'Continuar', () => api.resumeDownload(d.id)));
      if (d.state === 'progressing' || d.state === 'paused') buttons.push(smallButton('×', 'Cancelar', () => api.cancelDownload(d.id)));
      if (d.state === 'completed') buttons.push(smallButton('📁', 'Mostrar na pasta', () => api.showDownload(d.id)));
      if (d.state === 'interrupted') buttons.push(smallButton('↻', 'Baixar de novo', () => api.newTab(d.url)));
      const li = listItem(d.fileName, d.text, d.state === 'completed' ? () => api.openDownload(d.id) : null, buttons);
      li.classList.add(`download-${d.state}`);
      if ((d.state === 'progressing' || d.state === 'paused') && d.totalBytes > 0) {
        const bar = el('div', 'progress');
        const fill = el('div', 'progress-fill');
        fill.style.width = `${Math.round((d.receivedBytes / d.totalBytes) * 100)}%`;
        bar.append(fill);
        li.querySelector('.text')?.append(bar);
      }
      return li;
    }),
  );
  $('download-empty').hidden = downloadItems.length > 0;
}

// --- Memória --------------------------------------------------------------

const panelBarEl = $('panel-bar');
const panelBarFillEl = $('panel-bar-fill');
const setSleepEl = $<HTMLSelectElement>('set-sleep');
const setLimitEl = $<HTMLSelectElement>('set-limit');
const setLowEndEl = $<HTMLInputElement>('set-lowend');

function renderMemory(): void {
  if (!lastStats) return;
  const { totalMb, ramLimitMb, savedMb, memoryByTab } = lastStats;
  setText($('panel-total'), formatMb(totalMb));
  if (ramLimitMb === null) {
    setText($('panel-limit-text'), 'usados pelo Bizu inteiro (sem limite definido)');
    panelBarEl.hidden = true;
  } else {
    const percent = Math.round((totalMb / ramLimitMb) * 100);
    setText($('panel-limit-text'), `de ${formatMb(ramLimitMb)} do limite (${percent}%)`);
    panelBarEl.hidden = false;
    panelBarFillEl.style.width = `${Math.min(100, percent)}%`;
    panelBarFillEl.classList.toggle('over', totalMb > ramLimitMb);
  }
  const sleepingCount = currentTabs.filter((t) => t.sleeping).length;
  setText(
    $('panel-saved'),
    sleepingCount === 0
      ? 'Nenhuma aba dormindo agora.'
      : `${sleepingCount} ${sleepingCount === 1 ? 'aba dormindo poupa' : 'abas dormindo poupam'} cerca de ${formatMb(savedMb)}.`,
  );

  // As 8 abas acordadas que mais gastam.
  const awake = currentTabs
    .filter((t) => !t.sleeping)
    .sort((a, b) => (memoryByTab[b.id] ?? 0) - (memoryByTab[a.id] ?? 0))
    .slice(0, 8);
  $('memory-tabs').replaceChildren(
    ...awake.map((tab) => {
      const mb = memoryByTab[tab.id];
      const buttons = tab.active ? [] : [smallButton('💤', 'Adormecer esta aba agora', () => api.sleepTab(tab.id))];
      const li = listItem(tab.title, mb === undefined ? '—' : formatMb(mb), () => api.activateTab(tab.id), buttons);
      if (mb !== undefined && mb >= HIGH_MEMORY_MB) li.classList.add('high');
      return li;
    }),
  );
}

setSleepEl.addEventListener('change', () => {
  api.setSettings({ sleepAfterMinutes: setSleepEl.value === 'never' ? null : Number(setSleepEl.value) });
});
setLimitEl.addEventListener('change', () => {
  api.setSettings({ ramLimitMb: setLimitEl.value === 'none' ? null : Number(setLimitEl.value) });
});
setLowEndEl.addEventListener('change', () => api.setSettings({ lowEndMode: setLowEndEl.checked }));

// --- Economia ---------------------------------------------------------------

function renderSavings(): void {
  const report = lastStats?.savings;
  if (!report) return;
  setText($('savings-since'), report.since);
  setText($('savings-blocked'), report.blocked);
  setText($('savings-data'), report.data);
  setText($('savings-time'), report.time);
  setText($('savings-ram'), report.ramFreed);
  setText($('savings-tabs'), `${report.tabsSlept} ${report.tabsSlept === '1' ? 'aba' : 'abas'}`);
}

/** Mostra um texto no botão por alguns segundos e depois volta ao original. */
function flashButton(button: HTMLButtonElement, text: string): void {
  const original = button.dataset.original ?? button.textContent ?? '';
  button.dataset.original = original;
  button.textContent = text;
  window.setTimeout(() => {
    button.textContent = original;
    delete button.dataset.confirm;
  }, 3000);
}

const savingsCopyEl = $<HTMLButtonElement>('savings-copy');
const savingsResetEl = $<HTMLButtonElement>('savings-reset');
savingsCopyEl.addEventListener('click', () => {
  api.copySavings();
  flashButton(savingsCopyEl, 'Copiado! Cole onde quiser');
});
// Zerar pede um segundo clique, para ninguém perder o relatório sem querer.
savingsResetEl.addEventListener('click', () => {
  if (savingsResetEl.dataset.confirm) {
    delete savingsResetEl.dataset.confirm;
    api.resetSavings();
    flashButton(savingsResetEl, 'Zerado');
    return;
  }
  savingsResetEl.dataset.confirm = '1';
  flashButton(savingsResetEl, 'Clique de novo para zerar');
});

// --- Escudo e denúncia de golpe -------------------------------------------

const reportScamEl = $<HTMLButtonElement>('report-scam');
const reportFormEl = $<HTMLFormElement>('report-form');
const reportDomainEl = $('report-domain');
const reportStatusEl = $('report-status');
const reportSendEl = $<HTMLButtonElement>('report-send');
const reportTextEl = $<HTMLTextAreaElement>('report-text');
const shieldToggleEl = $<HTMLButtonElement>('shield-site-toggle');

function renderShieldPanel(): void {
  const site = siteOf(activeTab()?.url ?? '');
  setText($('shield-site-name'), site ?? 'Nenhum site aberto');
  const paused = lastStats?.sitePaused ?? false;
  setText(
    $('shield-site-status'),
    site === null
      ? ''
      : !lastStats?.shieldReady
        ? 'Carregando as listas…'
        : paused
          ? 'Escudo desligado neste site.'
          : `${lastStats.blockedActive} anúncios e rastreadores bloqueados nesta página.`,
  );
  shieldToggleEl.hidden = site === null;
  setText(shieldToggleEl, paused ? 'Ligar neste site' : 'Desligar neste site');
  shieldToggleEl.classList.toggle('danger', !paused);

  // Só dá para denunciar um site de verdade (não a página em branco).
  reportScamEl.disabled = site === null;
  if (site === null) setReportFormOpen(false);
  else if (reportDomainEl.textContent !== site) {
    // Trocou de site com o formulário aberto: o domínio acompanha e o aviso antigo some.
    reportDomainEl.textContent = site;
    reportStatusEl.textContent = '';
  }
}

shieldToggleEl.addEventListener('click', () => api.toggleShield());
$<HTMLInputElement>('set-annoyances').addEventListener('change', (event) =>
  api.setShieldSettings({ blockAnnoyances: (event.target as HTMLInputElement).checked }),
);

function setReportFormOpen(open: boolean): void {
  reportFormEl.hidden = !open;
  reportScamEl.setAttribute('aria-expanded', String(open));
  if (open) reportStatusEl.textContent = '';
}

reportScamEl.addEventListener('click', () => setReportFormOpen(reportFormEl.hidden));
reportFormEl.addEventListener('submit', (event) => {
  event.preventDefault();
  reportSendEl.disabled = true;
  reportStatusEl.textContent = 'Enviando…';
  api.sendScamReport({
    tipo: $<HTMLSelectElement>('report-type').value,
    canal: $<HTMLSelectElement>('report-channel').value,
    descricao: reportTextEl.value,
  });
});
api.onScamReportResult(({ ok, message }) => {
  reportSendEl.disabled = false;
  reportStatusEl.textContent = (ok ? '✅ ' : '⚠️ ') + message;
  if (ok) reportTextEl.value = '';
});
$('report-github').addEventListener('click', (event) => {
  event.preventDefault();
  api.reportScamSite();
});

// --- Ajustes ----------------------------------------------------------------

const engineEl = $<HTMLSelectElement>('set-engine');

function renderSettings(): void {
  if (!lastSettings) return;
  const { settings, effective, machineMemoryGb, lowEndSuggested, browser } = lastSettings;
  setSleepEl.value = settings.sleepAfterMinutes === null ? 'never' : String(settings.sleepAfterMinutes);
  setLimitEl.value = settings.ramLimitMb === null ? 'none' : String(settings.ramLimitMb);
  setLowEndEl.checked = settings.lowEndMode;
  $<HTMLInputElement>('set-annoyances').checked = lastSettings.shield.blockAnnoyances;

  if (engineEl.options.length !== lastSettings.engines.length) {
    engineEl.replaceChildren(...lastSettings.engines.map((e) => new Option(e.name, e.id)));
  }
  engineEl.value = browser.searchEngine;
  $<HTMLInputElement>('set-restore').checked = browser.restoreTabs;
  $<HTMLInputElement>('set-vertical').checked = browser.verticalTabs;
  $<HTMLInputElement>('set-ask-save').checked = browser.askWhereToSave;
  $<HTMLInputElement>('set-translate').checked = browser.offerTranslation;
  $<HTMLSelectElement>('set-google-signin').value = browser.googleSignIn;

  const gb = machineMemoryGb.toLocaleString('pt-BR');
  const hint = $('lowend-hint');
  if (settings.lowEndMode) {
    hint.textContent =
      `Ligado: abas dormem depois de ${effective.sleepAfterMinutes} minutos, o limite fica em ` +
      `${formatMb(effective.ramLimitMb ?? 0)} e não guardamos miniaturas. Seu computador tem ${gb} GB de RAM.`;
  } else if (lowEndSuggested) {
    hint.textContent = `Seu computador tem ${gb} GB de RAM. Recomendamos ligar o Modo PC fraco.`;
  } else {
    hint.textContent = 'Para computadores com 4 GB de RAM ou menos: regras de economia mais fortes.';
  }
}

engineEl.addEventListener('change', () => api.setBrowserSettings({ searchEngine: engineEl.value }));
const checkbox = (id: string, key: 'restoreTabs' | 'verticalTabs' | 'askWhereToSave' | 'offerTranslation') =>
  $<HTMLInputElement>(id).addEventListener('change', (event) => api.setBrowserSettings({ [key]: (event.target as HTMLInputElement).checked }));
checkbox('set-restore', 'restoreTabs');
checkbox('set-vertical', 'verticalTabs');
checkbox('set-ask-save', 'askWhereToSave');
checkbox('set-translate', 'offerTranslation');
$<HTMLSelectElement>('set-google-signin').addEventListener('change', (event) =>
  api.setBrowserSettings({ googleSignIn: (event.target as HTMLSelectElement).value as BrowserSettings['googleSignIn'] }),
);

$('clear-data').addEventListener('click', () => {
  const what = {
    history: $<HTMLInputElement>('clear-history').checked,
    cookies: $<HTMLInputElement>('clear-cookies').checked,
    cache: $<HTMLInputElement>('clear-cache').checked,
  };
  if (!what.history && !what.cookies && !what.cache) return;
  $('clear-status').textContent = 'Limpando…';
  api.clearData(what);
});
api.onDataCleared(() => ($('clear-status').textContent = 'Pronto, dados apagados.'));
$('make-default').addEventListener('click', () => api.makeDefaultBrowser());
$('save-diagnostics').addEventListener('click', () => api.saveDiagnostics());
