// Interface do navegador: barra de abas e barra de endereço.
// Roda isolada, sem Node; fala com o processo principal por window.bizu.

const api = window.bizu;
const tabsEl = document.getElementById('tabs') as HTMLDivElement;
const addressEl = document.getElementById('address') as HTMLInputElement;
const backEl = document.getElementById('back') as HTMLButtonElement;
const forwardEl = document.getElementById('forward') as HTMLButtonElement;
const shieldEl = document.getElementById('shield') as HTMLButtonElement;
const shieldCountEl = document.getElementById('shield-count') as HTMLSpanElement;
const memoryTotalEl = document.getElementById('memory-total') as HTMLButtonElement;
const panelEl = document.getElementById('panel') as HTMLElement;
const panelTotalEl = document.getElementById('panel-total') as HTMLDivElement;
const panelLimitTextEl = document.getElementById('panel-limit-text') as HTMLDivElement;
const panelBarEl = document.getElementById('panel-bar') as HTMLDivElement;
const panelBarFillEl = document.getElementById('panel-bar-fill') as HTMLDivElement;
const panelSavedEl = document.getElementById('panel-saved') as HTMLDivElement;
const panelTabsEl = document.getElementById('panel-tabs') as HTMLUListElement;
const setSleepEl = document.getElementById('set-sleep') as HTMLSelectElement;
const setLimitEl = document.getElementById('set-limit') as HTMLSelectElement;
const setLowEndEl = document.getElementById('set-lowend') as HTMLInputElement;
const lowEndHintEl = document.getElementById('lowend-hint') as HTMLParagraphElement;
const setAnnoyancesEl = document.getElementById('set-annoyances') as HTMLInputElement;
const savingsSinceEl = document.getElementById('savings-since') as HTMLParagraphElement;
const savingsBlockedEl = document.getElementById('savings-blocked') as HTMLElement;
const savingsDataEl = document.getElementById('savings-data') as HTMLElement;
const savingsTimeEl = document.getElementById('savings-time') as HTMLElement;
const savingsRamEl = document.getElementById('savings-ram') as HTMLElement;
const savingsTabsEl = document.getElementById('savings-tabs') as HTMLElement;
const savingsCopyEl = document.getElementById('savings-copy') as HTMLButtonElement;
const savingsResetEl = document.getElementById('savings-reset') as HTMLButtonElement;

const scamWarningEl = document.getElementById('scam-warning') as HTMLElement;
const scamDomainEl = document.getElementById('scam-domain') as HTMLParagraphElement;
const reportScamEl = document.getElementById('report-scam') as HTMLButtonElement;
const reportFormEl = document.getElementById('report-form') as HTMLFormElement;
const reportDomainEl = document.getElementById('report-domain') as HTMLElement;
const reportTypeEl = document.getElementById('report-type') as HTMLSelectElement;
const reportChannelEl = document.getElementById('report-channel') as HTMLSelectElement;
const reportTextEl = document.getElementById('report-text') as HTMLTextAreaElement;
const reportSendEl = document.getElementById('report-send') as HTMLButtonElement;
const reportStatusEl = document.getElementById('report-status') as HTMLParagraphElement;

/** Abas com mais memória que isto (em MB) aparecem em destaque. */
const HIGH_MEMORY_MB = 500;

let currentTabs: TabState[] = [];
let lastStats: Stats | null = null;
let lastSettings: SettingsInfo | null = null;
let panelOpen = false;

/** 812 -> "812 MB"; 1536 -> "1,5 GB". */
function formatMb(mb: number): string {
  if (mb < 1024) return `${mb} MB`;
  return `${(mb / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} GB`;
}

function renderTabs(): void {
  tabsEl.replaceChildren(
    ...currentTabs.map((tab) => {
      const el = document.createElement('div');
      el.className = 'tab' + (tab.active ? ' active' : '') + (tab.loading ? ' loading' : '') + (tab.sleeping ? ' sleeping' : '');
      el.setAttribute('role', 'tab');
      el.title = tab.sleeping ? `${tab.title} (dormindo: clique para acordar)` : tab.title;
      el.addEventListener('mousedown', (event) => {
        if (event.button === 1) api.closeTab(tab.id); // botão do meio fecha
        else if (event.button === 0) api.activateTab(tab.id);
      });

      const title = document.createElement('span');
      title.className = 'title';
      title.textContent = tab.title;

      const mem = document.createElement('span');
      mem.className = 'mem';
      const mb = lastStats?.memoryByTab[tab.id];
      if (tab.sleeping) {
        mem.textContent = '💤';
      } else if (mb !== undefined) {
        mem.textContent = `${mb} MB`;
        if (mb >= HIGH_MEMORY_MB) mem.classList.add('high');
      }

      const close = document.createElement('button');
      close.className = 'close';
      close.textContent = '×';
      close.title = 'Fechar aba (Ctrl+W)';
      close.addEventListener('mousedown', (event) => event.stopPropagation());
      close.addEventListener('click', () => api.closeTab(tab.id));

      el.append(title, mem, close);
      return el;
    }),
  );
}

function renderToolbar(): void {
  const active = currentTabs.find((t) => t.active);
  backEl.disabled = !active?.canGoBack;
  // Só dá para denunciar um site de verdade (não a página em branco).
  const site = siteOf(active?.url ?? '');
  reportScamEl.disabled = site === null;
  if (site === null) setReportFormOpen(false);
  else if (reportDomainEl.textContent !== site) {
    // Trocou de site com o formulário aberto: o domínio acompanha e o aviso antigo some.
    reportDomainEl.textContent = site;
    reportStatusEl.textContent = '';
  }
  forwardEl.disabled = !active?.canGoForward;
  if (active && document.activeElement !== addressEl) {
    addressEl.value = active.url === 'about:blank' ? '' : active.url;
  }
}

/** Mostra o aviso de golpe quando a aba ativa tentou abrir um site da lista. */
function renderScamWarning(): void {
  const scam = currentTabs.find((t) => t.active)?.scam ?? null;
  scamWarningEl.hidden = scam === null;
  if (scam) scamDomainEl.textContent = scam.domain;
}

function renderStats(): void {
  if (!lastStats) return;
  const { totalMb, ramLimitMb } = lastStats;
  memoryTotalEl.textContent = ramLimitMb === null ? `${formatMb(totalMb)} no total` : `${formatMb(totalMb)} de ${formatMb(ramLimitMb)}`;
  memoryTotalEl.classList.toggle('over', ramLimitMb !== null && totalMb > ramLimitMb);
  shieldEl.classList.toggle('loading', !lastStats.shieldReady);
  shieldEl.classList.toggle('paused', lastStats.sitePaused);
  shieldCountEl.textContent = String(lastStats.blockedActive);
  shieldEl.title = !lastStats.shieldReady
    ? 'Escudo carregando as listas…'
    : lastStats.sitePaused
      ? 'Escudo desligado neste site. Clique para ligar.'
      : `${lastStats.blockedActive} bloqueados nesta página, ${lastStats.blockedTotal} desde que abriu. Clique para desligar neste site.`;
}

// --- Painel de memória --------------------------------------------------

function setPanelOpen(open: boolean): void {
  panelOpen = open;
  panelEl.hidden = !open;
  document.body.classList.toggle('panel-open', open);
  memoryTotalEl.setAttribute('aria-expanded', String(open));
  // O processo principal encolhe as páginas para abrir espaço para o painel.
  api.setPanelOpen(open);
  renderPanel();
}

function renderPanel(): void {
  if (!panelOpen || !lastStats) return;
  const { totalMb, ramLimitMb, savedMb, memoryByTab } = lastStats;

  panelTotalEl.textContent = formatMb(totalMb);
  if (ramLimitMb === null) {
    panelLimitTextEl.textContent = 'usados pelo Bizu inteiro (sem limite definido)';
    panelBarEl.hidden = true;
  } else {
    const percent = Math.round((totalMb / ramLimitMb) * 100);
    panelLimitTextEl.textContent = `de ${formatMb(ramLimitMb)} do limite (${percent}%)`;
    panelBarEl.hidden = false;
    panelBarFillEl.style.width = `${Math.min(100, percent)}%`;
    panelBarFillEl.classList.toggle('over', totalMb > ramLimitMb);
  }
  const sleepingCount = currentTabs.filter((t) => t.sleeping).length;
  panelSavedEl.textContent =
    sleepingCount === 0
      ? 'Nenhuma aba dormindo agora.'
      : `${sleepingCount} ${sleepingCount === 1 ? 'aba dormindo poupa' : 'abas dormindo poupam'} cerca de ${formatMb(savedMb)}.`;

  renderSavings();

  // Abas acordadas primeiro, da que mais gasta para a que menos gasta.
  const sorted = [...currentTabs].sort((a, b) => {
    if (a.sleeping !== b.sleeping) return a.sleeping ? 1 : -1;
    return (memoryByTab[b.id] ?? 0) - (memoryByTab[a.id] ?? 0);
  });

  panelTabsEl.replaceChildren(
    ...sorted.map((tab) => {
      const li = document.createElement('li');
      li.className = (tab.active ? 'active' : '') + (tab.sleeping ? ' sleeping' : '');
      li.title = tab.url;
      li.addEventListener('click', () => api.activateTab(tab.id));

      if (tab.thumbnail) {
        const img = document.createElement('img');
        img.src = tab.thumbnail;
        img.alt = '';
        li.append(img);
      }

      const title = document.createElement('span');
      title.className = 'title';
      title.textContent = tab.title;

      const mem = document.createElement('span');
      mem.className = 'mem';
      const mb = memoryByTab[tab.id];
      mem.textContent = tab.sleeping ? 'dormindo' : mb === undefined ? '—' : formatMb(mb);
      if (!tab.sleeping && mb !== undefined && mb >= HIGH_MEMORY_MB) mem.classList.add('high');

      li.append(title, mem);

      if (!tab.sleeping && !tab.active) {
        const sleep = document.createElement('button');
        sleep.textContent = '💤';
        sleep.title = 'Adormecer esta aba agora';
        sleep.addEventListener('click', (event) => {
          event.stopPropagation();
          api.sleepTab(tab.id);
        });
        li.append(sleep);
      }
      return li;
    }),
  );
}

function renderSavings(): void {
  const report = lastStats?.savings;
  if (!report) return;
  savingsSinceEl.textContent = report.since;
  savingsBlockedEl.textContent = report.blocked;
  savingsDataEl.textContent = report.data;
  savingsTimeEl.textContent = report.time;
  savingsRamEl.textContent = report.ramFreed;
  savingsTabsEl.textContent = `${report.tabsSlept} ${report.tabsSlept === '1' ? 'aba' : 'abas'}`;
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

function renderSettings(): void {
  if (!lastSettings) return;
  const { settings, effective, machineMemoryGb, lowEndSuggested } = lastSettings;
  setSleepEl.value = settings.sleepAfterMinutes === null ? 'never' : String(settings.sleepAfterMinutes);
  setLimitEl.value = settings.ramLimitMb === null ? 'none' : String(settings.ramLimitMb);
  setLowEndEl.checked = settings.lowEndMode;
  setAnnoyancesEl.checked = lastSettings.shield.blockAnnoyances;

  const gb = machineMemoryGb.toLocaleString('pt-BR');
  if (settings.lowEndMode) {
    lowEndHintEl.textContent =
      `Ligado: abas dormem depois de ${effective.sleepAfterMinutes} minutos, o limite fica em ` +
      `${formatMb(effective.ramLimitMb ?? 0)} e não guardamos miniaturas. Seu computador tem ${gb} GB de RAM.`;
  } else if (lowEndSuggested) {
    lowEndHintEl.textContent = `Seu computador tem ${gb} GB de RAM. Recomendamos ligar o Modo PC fraco.`;
  } else {
    lowEndHintEl.textContent = 'Para computadores com 4 GB de RAM ou menos: regras de economia mais fortes.';
  }
}

api.onTabs((tabs) => {
  currentTabs = tabs;
  renderTabs();
  renderToolbar();
  renderScamWarning();
  renderPanel();
});

api.onStats((stats) => {
  lastStats = stats;
  renderStats();
  renderTabs();
  renderPanel();
});

api.onSettings((info) => {
  lastSettings = info;
  renderSettings();
});

memoryTotalEl.addEventListener('click', () => setPanelOpen(!panelOpen));
document.getElementById('panel-close')!.addEventListener('click', () => setPanelOpen(false));
setSleepEl.addEventListener('change', () => {
  api.setSettings({ sleepAfterMinutes: setSleepEl.value === 'never' ? null : Number(setSleepEl.value) });
});
setLimitEl.addEventListener('change', () => {
  api.setSettings({ ramLimitMb: setLimitEl.value === 'none' ? null : Number(setLimitEl.value) });
});
setLowEndEl.addEventListener('change', () => api.setSettings({ lowEndMode: setLowEndEl.checked }));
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
setAnnoyancesEl.addEventListener('change', () => api.setShieldSettings({ blockAnnoyances: setAnnoyancesEl.checked }));

api.onFocusAddress(() => {
  addressEl.focus();
  addressEl.select();
});

document.getElementById('address-form')!.addEventListener('submit', (event) => {
  event.preventDefault();
  api.go(addressEl.value);
  addressEl.blur();
});
addressEl.addEventListener('focus', () => addressEl.select());
document.getElementById('new-tab')!.addEventListener('click', () => api.newTab());
backEl.addEventListener('click', () => api.back());
forwardEl.addEventListener('click', () => api.forward());
document.getElementById('reload')!.addEventListener('click', () => api.reload());
shieldEl.addEventListener('click', () => api.toggleShield());

// Botões do aviso de golpe: valem para a aba ativa.
const activeTabId = () => currentTabs.find((t) => t.active)?.id;
document.getElementById('scam-leave')!.addEventListener('click', () => {
  const id = activeTabId();
  if (id !== undefined) api.leaveScam(id);
});
document.getElementById('scam-report')!.addEventListener('click', () => api.reportScamMistake());
// --- Denúncia de golpe (sem conta) --------------------------------------

/** Domínio da página (sem www.) ou null se não for um site. */
function siteOf(url: string): string | null {
  try {
    const parsed = new URL(url);
    return /^https?:$/.test(parsed.protocol) ? parsed.hostname.replace(/^www\./, '') : null;
  } catch {
    return null;
  }
}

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
  api.sendScamReport({ tipo: reportTypeEl.value, canal: reportChannelEl.value, descricao: reportTextEl.value });
});
api.onScamReportResult(({ ok, message }) => {
  reportSendEl.disabled = false;
  reportStatusEl.textContent = (ok ? '✅ ' : '⚠️ ') + message;
  if (ok) reportTextEl.value = '';
});
document.getElementById('report-github')!.addEventListener('click', (event) => {
  event.preventDefault();
  api.reportScamSite();
});
document.getElementById('scam-proceed')!.addEventListener('click', () => {
  const id = activeTabId();
  if (id !== undefined) api.openScamAnyway(id);
});
