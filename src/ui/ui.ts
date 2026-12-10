// Interface do navegador: barra de abas e barra de endereço.
// Roda isolada, sem Node; fala com o processo principal por window.bizu.

const api = window.bizu;
const tabsEl = document.getElementById('tabs') as HTMLDivElement;
const addressEl = document.getElementById('address') as HTMLInputElement;
const backEl = document.getElementById('back') as HTMLButtonElement;
const forwardEl = document.getElementById('forward') as HTMLButtonElement;
const shieldEl = document.getElementById('shield') as HTMLButtonElement;
const shieldCountEl = document.getElementById('shield-count') as HTMLSpanElement;
const memoryTotalEl = document.getElementById('memory-total') as HTMLDivElement;

/** Abas com mais memória que isto (em MB) aparecem em destaque. */
const HIGH_MEMORY_MB = 500;

let currentTabs: TabState[] = [];
let lastStats: Stats | null = null;

function renderTabs(): void {
  tabsEl.replaceChildren(
    ...currentTabs.map((tab) => {
      const el = document.createElement('div');
      el.className = 'tab' + (tab.active ? ' active' : '') + (tab.loading ? ' loading' : '');
      el.setAttribute('role', 'tab');
      el.title = tab.title;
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
      if (mb !== undefined) {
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
  forwardEl.disabled = !active?.canGoForward;
  if (active && document.activeElement !== addressEl) {
    addressEl.value = active.url === 'about:blank' ? '' : active.url;
  }
}

function renderStats(): void {
  if (!lastStats) return;
  memoryTotalEl.textContent = `${lastStats.totalMb} MB no total`;
  shieldEl.classList.toggle('loading', !lastStats.shieldReady);
  shieldEl.classList.toggle('paused', lastStats.sitePaused);
  shieldCountEl.textContent = String(lastStats.blockedActive);
  shieldEl.title = !lastStats.shieldReady
    ? 'Escudo carregando as listas…'
    : lastStats.sitePaused
      ? 'Escudo desligado neste site. Clique para ligar.'
      : `${lastStats.blockedActive} bloqueados nesta página, ${lastStats.blockedTotal} desde que abriu. Clique para desligar neste site.`;
}

api.onTabs((tabs) => {
  currentTabs = tabs;
  renderTabs();
  renderToolbar();
});

api.onStats((stats) => {
  lastStats = stats;
  renderStats();
  renderTabs();
});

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
