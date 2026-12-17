// Interface do navegador, parte 3: telas que a interface desenha no lugar
// da página. Enquanto uma delas aparece, a página da aba fica escondida.
// - Nova aba: busca, sites mais visitados, economia e o "bizu do dia".
// - Página de erro: sem internet, site fora do ar, bloqueado pelo escudo...
// - Aviso de golpe: site da lista Bizu Golpes BR.
// Um site nunca consegue imitar nem clicar nestas telas: elas são da interface.

const newtabEl = $('newtab');
const newtabSearchEl = $<HTMLInputElement>('newtab-search');
const errorPageEl = $('error-page');
const scamWarningEl = $('scam-warning');

/** Dicas curtas que aparecem na nova aba: uma por dia. */
const TIPS = [
  'Ctrl+Shift+T reabre a última aba que você fechou.',
  'Clique com o botão direito numa aba para fixar, agrupar ou silenciar.',
  'Recolher um grupo de abas faz todas elas dormirem e liberarem memória.',
  'Banco nunca pede senha ou código por SMS ou WhatsApp. Na dúvida, ligue para o número do cartão.',
  'Ctrl+F procura uma palavra na página. Enter vai para a próxima.',
  'Ctrl+Shift+A busca entre as abas abertas.',
  'Boleto chegou por e-mail? Confira se o nome do beneficiário é mesmo da empresa antes de pagar.',
  'Desconfie de "Pix de teste" e de prêmio que pede taxa: é golpe.',
  'O Modo PC fraco aperta as regras de memória para computadores com 4 GB.',
  'Página em inglês? O Bizu traduz no seu computador, sem mandar nada para fora.',
  'Ctrl+D salva a página nos favoritos. Dá para importar os do Chrome nos Favoritos.',
  'Loja com preço bom demais e só Pix? Pesquise o nome da loja + "golpe" antes de comprar.',
];

function renderPages(): void {
  const tab = activeTab();
  const showScam = !!tab?.scam;
  const showError = !showScam && !!tab?.error;
  const showNewTab = !showScam && !showError && !!tab?.newTab;

  scamWarningEl.hidden = !showScam;
  if (tab?.scam) setText($('scam-domain'), tab.scam.domain);

  errorPageEl.hidden = !showError;
  if (showError && tab?.error) renderError(tab.error);

  const wasHidden = newtabEl.hidden;
  newtabEl.hidden = !showNewTab;
  if (showNewTab && wasHidden) {
    api.queryHome();
    renderNewTabSavings();
    setText($('newtab-tip'), `Bizu: ${TIPS[Math.floor(Date.now() / 86_400_000) % TIPS.length]}`);
    newtabSearchEl.value = '';
    // A aba acabou de abrir: o cursor já vai para a busca.
    window.setTimeout(() => newtabSearchEl.focus(), 0);
  }
}

// --- Nova aba ---------------------------------------------------------------

$('newtab-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (newtabSearchEl.value.trim()) api.go(newtabSearchEl.value);
});

api.onHome(({ topSites }) => {
  $('top-sites').replaceChildren(
    ...topSites.map((site) => {
      const link = el('button', 'top-site');
      const host = siteOf(site.url) ?? site.url;
      // Uma letra colorida no lugar do ícone: não precisa pedir nada ao site.
      const letter = el('span', 'top-site-letter', host.charAt(0).toUpperCase());
      letter.style.background = `hsl(${[...host].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)} 45% 40%)`;
      link.append(letter, el('span', 'top-site-name', host));
      link.title = site.title;
      link.addEventListener('click', () => api.go(site.url));
      return link;
    }),
  );
});

function renderNewTabSavings(): void {
  const report = lastStats?.savings;
  if (!report || newtabEl.hidden) return;
  const since = report.since.charAt(0).toUpperCase() + report.since.slice(1);
  setText($('newtab-savings'), `${since}: ${report.blocked} anúncios e rastreadores barrados, ${report.data} que você não precisou baixar.`);
}

// --- Página de erro ---------------------------------------------------------

/** Explicação em português para cada tipo de erro do Chromium. */
function explainError(code: number): { icon: string; title: string; text: string; shield?: boolean } {
  if (code === -106) return { icon: '📡', title: 'Sem internet', text: 'Confere o Wi-Fi ou o cabo que a gente tenta de novo.' };
  if (code === -105 || code === -137)
    return { icon: '🔎', title: 'Não achamos este site', text: 'Confira se o endereço está escrito certo. Se estiver, o site pode ter saído do ar.' };
  if (code === -102 || code === -7 || code === -118 || code === -101 || code === -100 || code === -109)
    return { icon: '⏳', title: 'O site não respondeu', text: 'Ele pode estar fora do ar ou muito lento agora. Tente de novo daqui a pouco.' };
  if (code === -20)
    return {
      icon: '🛡',
      title: 'O escudo bloqueou esta página',
      text: 'Ela está nas listas de anúncios ou rastreadores. Se você confia no site, desligue o escudo só nele.',
      shield: true,
    };
  if (code <= -200 && code > -300)
    return {
      icon: '🔒',
      title: 'Conexão não segura',
      text: 'O certificado do site tem um problema, então alguém poderia ver ou mudar o que você manda. Não digite senhas nem dados de cartão aqui.',
    };
  return { icon: '🔌', title: 'A página não abriu', text: 'Algo deu errado ao carregar. Tente de novo.' };
}

function renderError(error: { url: string; code: number; description: string }): void {
  const info = explainError(error.code);
  setText($('error-title'), info.title);
  setText($('error-text'), info.text);
  setText(errorPageEl.querySelector('.error-icon') as HTMLElement, info.icon);
  setText($('error-detail'), `${siteOf(error.url) ?? error.url} · ${error.description} (${error.code})`);
  $('error-shield').hidden = !info.shield;
  $<HTMLButtonElement>('error-back').disabled = !activeTab()?.canGoBack;
}

$('error-retry').addEventListener('click', () => api.reload());
$('error-back').addEventListener('click', () => api.back());
$('error-shield').addEventListener('click', () => {
  api.toggleShield();
});

// --- Aviso de golpe -----------------------------------------------------------

const activeTabId = () => activeTab()?.id;
$('scam-leave').addEventListener('click', () => {
  const id = activeTabId();
  if (id !== undefined) api.leaveScam(id);
});
$('scam-report').addEventListener('click', () => api.reportScamMistake());
$('scam-proceed').addEventListener('click', () => {
  const id = activeTabId();
  if (id !== undefined) api.openScamAnyway(id);
});
