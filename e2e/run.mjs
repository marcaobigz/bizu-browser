// Teste de ponta a ponta: abre o Bizu de verdade e navega em sites reais.
//
// Uso: npm run e2e   (o navegador precisa estar compilado: npm run build)
//
// Diferente de `npm test`, aqui usamos a internet de verdade, então um site
// fora do ar ou uma tela de "confirme que você não é um robô" pode atrapalhar.
// Por isso cada cenário termina como "ok", "aviso" ou "falha", e só as
// falhas do próprio navegador fazem o teste dar erro.
//
// Resultados (números, capturas de tela) ficam em e2e-results/.

import { _electron as electron } from 'playwright-core';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'e2e-results');
mkdirSync(OUT, { recursive: true });

const YOUTUBE_VIDEO = 'https://www.youtube.com/watch?v=jNQXAC9IVRw'; // "Me at the zoo", o primeiro vídeo do YouTube
// Poucos sites de propósito: o teste fica rápido e gasta pouco.
const NEWS_SITES = ['https://g1.globo.com/', 'https://www.pichau.com.br/'];

const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Desiste de esperar depois de `ms`: uma página travada não pode travar o teste inteiro. */
function withTimeout(promise, ms, what) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`tempo esgotado (${ms / 1000} s): ${what}`)), ms); }),
  ]).finally(() => clearTimeout(timer));
}

function record(name, status, details) {
  results.push({ name, status, ...details });
  const line = `${name}: ${status} ${JSON.stringify(details)}`;
  console.log(line);
  // No GitHub Actions, vira uma anotação visível na página do PR.
  if (process.env.GITHUB_ACTIONS) {
    const level = status === 'falha' ? 'error' : status === 'aviso' ? 'warning' : 'notice';
    console.log(`::${level} title=e2e ${os.platform()} ${name}::${status} ${JSON.stringify(details).replace(/\n/g, ' ')}`);
  }
}

// --- Funções de apoio ----------------------------------------------------

async function launch(userData = mkdtempSync(path.join(os.tmpdir(), 'bizu-e2e-'))) {
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [ROOT, `--user-data-dir=${userData}`],
    cwd: ROOT,
    timeout: 60_000,
  });
  // Guarda o que o navegador escreve no terminal (erros do tradutor, por exemplo).
  const logFile = path.join(OUT, `${os.platform()}-app-log.txt`);
  for (const stream of [app.process().stdout, app.process().stderr]) stream?.on('data', (d) => appendFileSync(logFile, d));
  const ui = await app.firstWindow();
  await ui.waitForSelector('.tab', { timeout: 30_000 });

  // Mede o "engasgo" do processo principal: um relógio que deveria bater a
  // cada 50 ms. Se ele atrasa, a janela inteira fica travada nesse tempo.
  await app.evaluate(() => {
    const lag = { samples: [], last: Date.now() };
    globalThis.__bizuLag = lag;
    setInterval(() => {
      const now = Date.now();
      lag.samples.push(Math.max(0, now - lag.last - 50));
      lag.last = now;
    }, 50);
  });
  // Anota quando uma aba trava ("não está respondendo") ou o processo dela morre.
  await app.evaluate(({ app }) => {
    globalThis.__bizuEvents = [];
    const note = (what, wc, extra) => globalThis.__bizuEvents.push({ what, url: wc.getURL().slice(0, 80), at: Date.now(), ...extra });
    app.on('web-contents-created', (_e, wc) => {
      wc.on('unresponsive', () => note('pagina travou', wc));
      wc.on('responsive', () => note('pagina voltou', wc));
      wc.on('render-process-gone', (_e2, d) => note('processo da pagina morreu', wc, { reason: d.reason }));
    });
    app.on('child-process-gone', (_e, d) => globalThis.__bizuEvents.push({ what: 'processo morreu', type: d.type, reason: d.reason }));
  });
  // Mede travadas da interface (tarefas longas na barra de abas).
  await ui.evaluate(() => {
    window.__bizuLongTasks = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) window.__bizuLongTasks.push(Math.round(e.duration));
    }).observe({ type: 'longtask', buffered: true });
  });
  // Menus nativos (botão direito) não aparecem no teste: guardamos o menu
  // que seria aberto para clicar nos itens dele pelo nome.
  await app.evaluate(({ Menu }) => { Menu.prototype.popup = function () { globalThis.__lastMenu = this; }; });
  return { app, ui, userData };
}

/** Clica num item do último menu de botão direito, seguindo os nomes (submenus). */
const clickMenu = (app, ...labels) => app.evaluate((_, labels) => {
  let menu = globalThis.__lastMenu;
  let item;
  for (const label of labels) {
    item = menu?.items.find((i) => i.label === label);
    if (!item) return false;
    menu = item.submenu;
  }
  item.click();
  return true;
}, labels);

/** Clica num item do menu principal (o mesmo que o atalho de teclado chama). */
const shortcut = (app, label) => app.evaluate(({ Menu }, label) => {
  const item = Menu.getApplicationMenu().items[0].submenu.items.find((i) => i.label === label);
  if (!item) return false;
  item.click();
  return true;
}, label);

/** Estado das abas como a interface recebeu. */
const tabState = (ui) => ui.evaluate(() => ({
  tabs: currentTabs.map((t) => ({ id: t.id, url: t.url, active: t.active, sleeping: t.sleeping, pinned: t.pinned, group: t.groupId, tr: t.translation, bookmarked: t.bookmarked, zoom: t.zoom })),
  groups: currentGroups.map((g) => ({ id: g.id, name: g.name, color: g.color, collapsed: g.collapsed })),
}));
const activeTab = async (ui) => (await tabState(ui)).tabs.find((t) => t.active);

/** Espera o escudo carregar as listas (até 60 s). */
async function waitShield(ui) {
  for (let i = 0; i < 120; i++) {
    if (!(await ui.$('#shield.loading'))) return true;
    await sleep(500);
  }
  return false;
}

/** Zera e depois lê as medidas de engasgo do processo principal e da interface. */
async function resetLag(app, ui) {
  await app.evaluate(() => { globalThis.__bizuLag.samples = []; });
  await ui.evaluate(() => { window.__bizuLongTasks = []; });
}
async function readLag(app, ui) {
  const main = await app.evaluate(() => {
    const s = [...globalThis.__bizuLag.samples].sort((a, b) => a - b);
    const p = (q) => (s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0);
    return { p95Ms: p(0.95), maxMs: s.at(-1) ?? 0, over100ms: s.filter((x) => x > 100).length };
  });
  const longTasks = await ui.evaluate(() => window.__bizuLongTasks);
  return { mainLag: main, uiLongTasks: longTasks.length, uiLongestMs: Math.max(0, ...longTasks) };
}

async function cpuMs(app) {
  const u = await app.evaluate(() => process.cpuUsage());
  return Math.round((u.user + u.system) / 1000);
}

/** Abre um endereço na aba ativa e espera terminar de carregar (até 45 s). */
async function go(app, ui, url) {
  const started = Date.now();
  await ui.fill('#address', url);
  await ui.press('#address', 'Enter');
  await sleep(500);
  let loaded = false;
  for (let i = 0; i < 90; i++) {
    if (!(await ui.$('.tab.active.loading'))) { loaded = true; break; }
    await sleep(500);
  }
  return { loadMs: Date.now() - started, loaded };
}

/** Executa JavaScript na página da aba ativa (não na interface). */
async function inActiveTab(app, code) {
  return withTimeout(app.evaluate(async ({ BrowserWindow, webContents }, code) => {
    const uiWc = BrowserWindow.getAllWindows()[0].webContents;
    const tabs = webContents.getAllWebContents().filter((w) => w !== uiWc && w.getType() !== 'remote' && !w.getURL().startsWith('devtools:'));
    const wc = tabs.find((w) => w.isFocused()) ?? tabs.at(-1);
    return wc ? wc.executeJavaScript(code, true) : null;
  }, code), 20_000, 'JavaScript na aba');
}

/** Executa JavaScript na aba cujo endereço contém `part`. */
async function inTabWith(app, part, code) {
  return withTimeout(app.evaluate(async ({ BrowserWindow, webContents }, { part, code }) => {
    const uiWc = BrowserWindow.getAllWindows()[0].webContents;
    const wc = webContents.getAllWebContents().find((w) => w !== uiWc && w.getURL().includes(part));
    return wc ? wc.executeJavaScript(code, true) : { erro: 'aba não encontrada' };
  }, { part, code }), 20_000, 'JavaScript na aba');
}

/** Captura de tela da janela inteira, com a página (o Playwright sozinho só vê a interface). */
async function screenshot(app, name) {
  const b64 = await withTimeout(app.evaluate(async ({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    return (await win.webContents.capturePage()).toPNG().toString('base64');
  }), 10_000, 'captura').catch(() => null);
  // A página fica numa "view" separada; capturamos também ela.
  const page64 = await withTimeout(app.evaluate(async ({ BrowserWindow, webContents }) => {
    const uiWc = BrowserWindow.getAllWindows()[0].webContents;
    const wc = webContents.getAllWebContents().find((w) => w !== uiWc && w.isFocused()) ??
      webContents.getAllWebContents().filter((w) => w !== uiWc).at(-1);
    return wc ? (await wc.capturePage()).toPNG().toString('base64') : null;
  }), 10_000, 'captura').catch(() => null);
  if (b64) writeFileSync(path.join(OUT, `${os.platform()}-${name}-interface.png`), Buffer.from(b64, 'base64'));
  if (page64) writeFileSync(path.join(OUT, `${os.platform()}-${name}-pagina.png`), Buffer.from(page64, 'base64'));
}

async function memory(app) {
  return app.evaluate(({ app }) => {
    const m = app.getAppMetrics();
    const mb = (kb) => Math.round(kb / 1024);
    return {
      totalMb: mb(m.reduce((s, p) => s + p.memory.workingSetSize, 0)),
      byType: Object.fromEntries(
        [...new Set(m.map((p) => p.type))].map((t) => [t, mb(m.filter((p) => p.type === t).reduce((s, p) => s + p.memory.workingSetSize, 0))]),
      ),
    };
  });
}

const blockedOnPage = async (ui) => Number(await ui.textContent('#shield-count'));
/** Relatório de economia como a interface recebeu (só informação). */
const savingsReport = (ui) => ui.evaluate(() => lastStats?.savings ?? null).catch(() => null);

// --- Cenários ----------------------------------------------------------------

/** Procura um aviso de cookies visível (OneTrust, LGPD, "consent"...). Devolve o seletor ou null. */
const COOKIE_BANNER_CHECK = `(() => {
  for (const el of document.querySelectorAll('[id*="cookie" i], [class*="cookie" i], [id*="consent" i], [class*="consent" i], [id*="lgpd" i], [class*="lgpd" i], #onetrust-banner-sdk')) {
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    if (r.width > 200 && r.height > 40 && st.display !== 'none' && st.visibility !== 'hidden' && st.opacity !== '0') {
      return el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\\s+/)[0] : '');
    }
  }
  return null;
})()`;

async function youtube(app, ui) {
  const check = `(async () => {
    const text = document.body ? document.body.innerText : '';
    const v = document.querySelector('video');
    if (v) { v.muted = true; v.play().catch(() => {}); } // sem await: play() pode nunca terminar
    const t0 = v ? v.currentTime : 0;
    await new Promise((r) => setTimeout(r, 4000));
    return {
      url: location.href,
      botCheck: /not a bot|não é um robô|Sign in to confirm/i.test(text),
      consent: location.hostname.startsWith('consent.'),
      hasVideo: !!v,
      videoWidth: v ? v.videoWidth : 0,
      playing: v ? v.currentTime > t0 : false,
      adShowing: !!document.querySelector('.ad-showing, .ytp-ad-player-overlay, .ytp-ad-module *'),
      adPlacementsInPage: typeof window.ytInitialPlayerResponse === 'object' && window.ytInitialPlayerResponse !== null
        ? Array.isArray(window.ytInitialPlayerResponse.adPlacements) : null,
    };
  })()`;

  for (const round of ['primeira carga', 'recarregar']) {
    const name = `YouTube (${round})`;
    let load;
    if (round === 'primeira carga') load = await go(app, ui, YOUTUBE_VIDEO);
    else {
      const started = Date.now();
      await ui.click('#reload');
      await sleep(1500);
      load = { loadMs: Date.now() - started, loaded: true };
    }
    await sleep(8000); // o player do YouTube monta depois da página
    const info = await inActiveTab(app, check).catch((e) => ({ erro: String(e) }));
    await screenshot(app, round === 'primeira carga' ? 'youtube-1' : 'youtube-2');
    const details = { ...load, ...info, bloqueados: await blockedOnPage(ui) };
    if (info?.botCheck || info?.consent) record(name, 'aviso', { ...details, motivo: 'o YouTube pediu verificação/consentimento ao servidor do teste' });
    else if (!info?.hasVideo || !info?.videoWidth) record(name, 'falha', { ...details, motivo: 'o vídeo não apareceu' });
    else if (info.adShowing || info.adPlacementsInPage) record(name, 'falha', { ...details, motivo: 'anúncio no player' });
    else record(name, 'ok', details);
  }
}

async function newsSites(app, ui) {
  for (const url of NEWS_SITES) {
    const name = `Site ${new URL(url).hostname}`;
    await resetLag(app, ui);
    const cpu0 = await cpuMs(app);
    await ui.click('#new-tab'); // aba nova: se a anterior travou, não atrapalha esta
    await sleep(500);
    const load = await go(app, ui, url);
    await sleep(3000);
    // Rola a página como uma pessoa lendo, para pegar engasgos ao rolar.
    await inActiveTab(app, `(async () => { for (let i = 0; i < 10; i++) { window.scrollBy(0, 600); await new Promise(r => setTimeout(r, 300)); } })()`).catch(() => {});
    const lag = await readLag(app, ui);
    // Só informação (não reprova): sobrou algum aviso de cookies visível na tela?
    const cookieBanner = await inActiveTab(app, COOKIE_BANNER_CHECK).catch(() => null);
    const details = { ...load, ...lag, avisoDeCookies: cookieBanner, cpuPrincipalMs: (await cpuMs(app)) - cpu0, bloqueados: await blockedOnPage(ui), relatorio: await savingsReport(ui), memoria: await memory(app) };
    await screenshot(app, new URL(url).hostname);
    if (!load.loaded) record(name, 'aviso', { ...details, motivo: 'não terminou de carregar em 45 s' });
    else if (lag.mainLag.maxMs > 500) record(name, 'falha', { ...details, motivo: 'processo principal travou mais de 0,5 s' });
    else record(name, 'ok', details);
  }
}

async function manyTabs(app, ui) {
  const name = 'Várias abas (4)';
  await resetLag(app, ui);
  const cpu0 = await cpuMs(app);
  const started = Date.now();
  const urls = [...NEWS_SITES, ...NEWS_SITES];
  for (const url of urls) {
    await ui.click('#new-tab');
    await sleep(300);
    await ui.fill('#address', url);
    await ui.press('#address', 'Enter');
    await sleep(1500); // abre a próxima sem esperar a anterior terminar, como uma pessoa faria
  }
  // Troca de aba algumas vezes e mede quanto a interface demora a responder.
  const switches = [];
  for (let i = 0; i < 4; i++) {
    const tabs = await ui.$$('.tab');
    const t0 = Date.now();
    await tabs[i % tabs.length].dispatchEvent('mousedown', { button: 0 });
    await ui.waitForSelector(`.tab:nth-child(${(i % tabs.length) + 1}).active`, { timeout: 5000 }).catch(() => {});
    switches.push(Date.now() - t0);
    await sleep(800);
  }
  await sleep(5000);
  const lag = await readLag(app, ui);
  const details = {
    tempoTotalMs: Date.now() - started,
    trocaDeAbaMs: switches,
    ...lag,
    cpuPrincipalMs: (await cpuMs(app)) - cpu0,
    memoria: await memory(app),
    abas: (await ui.$$('.tab')).length,
  };
  await screenshot(app, 'varias-abas');
  if (lag.mainLag.maxMs > 1000 || Math.max(...switches) > 2000) record(name, 'falha', { ...details, motivo: 'travamento perceptível' });
  else record(name, 'ok', details);
}

async function sleepingTabs(app, ui) {
  const name = 'Abas adormecidas';
  await ui.click('#memory-total'); // abre o painel de memória
  await sleep(2500);
  const before = await memory(app);
  const buttons = await ui.$$('#memory-tabs button');
  if (buttons.length === 0) return record(name, 'falha', { motivo: 'nenhum botão 💤 no painel' });
  const n = Math.min(3, buttons.length);
  for (let i = 0; i < n; i++) {
    // O painel se redesenha a cada 2 s; o locator procura o botão de novo
    // na hora do clique, em vez de segurar um elemento que pode ter sumido.
    await ui.locator('#memory-tabs button').first().click({ timeout: 10_000 });
    await sleep(1500);
  }
  await sleep(4000);
  const after = await memory(app);
  const sleeping = (await ui.$$('.tab.sleeping')).length;
  await screenshot(app, 'painel-adormecidas');

  // Acorda uma aba e confere se ela voltou ao mesmo endereço.
  const sleepingTab = await ui.$('.tab.sleeping');
  const title = sleepingTab ? await sleepingTab.getAttribute('title') : null;
  if (sleepingTab) await sleepingTab.dispatchEvent('mousedown', { button: 0 });
  await sleep(4000);
  const woke = await inActiveTab(app, 'location.href').catch(() => null);
  const details = { adormecidas: sleeping, memoriaAntesMb: before.totalMb, memoriaDepoisMb: after.totalMb, abaAcordadaTitulo: title, abaAcordadaUrl: woke };
  if (sleeping < n || after.totalMb >= before.totalMb || !woke?.startsWith('http')) record(name, 'falha', details);
  else record(name, 'ok', details);
  await ui.click('#panel-close');
}

/**
 * Aviso de golpe: "golpe-teste.invalid" está sempre na lista (é o endereço de
 * teste da Bizu Golpes BR). Não usa a internet: a página nem chega a ser pedida.
 */
async function scamWarning(app, ui) {
  const visible = () => ui.isVisible('#scam-warning');
  await go(app, ui, 'golpe-teste.invalid');
  await ui.waitForSelector('#scam-warning:not([hidden])', { timeout: 10_000 }).catch(() => {});
  const shown = await visible();
  const domain = (await ui.textContent('#scam-domain'))?.trim();
  await screenshot(app, 'aviso-golpe');
  await ui.click('#scam-leave');
  await sleep(1000);
  const leftOk = !(await visible());
  const ok = shown && domain === 'golpe-teste.invalid' && leftOk;
  record('Aviso de golpe', ok ? 'ok' : 'falha', { apareceu: shown, dominio: domain, voltar: leftOk });
}

// --- Cenários da versão nova (PR 24) -------------------------------------------

const TRANSLATE_PAGE = 'https://simple.wikipedia.org/wiki/Lion';

/** Tradução offline: baixa o modelo inglês→português na primeira vez e traduz uma página. */
async function translation(app, ui) {
  const name = 'Tradução offline (inglês → português)';
  await ui.click('#new-tab');
  await sleep(500);
  const load = await go(app, ui, TRANSLATE_PAGE);
  await sleep(2000);
  const before = await activeTab(ui);
  const barShown = await ui.isVisible('#translatebar');
  const started = Date.now();
  if (barShown) await ui.click('#translate-go');
  else await shortcut(app, 'Traduzir página');
  let tr = null;
  for (let i = 0; i < 240; i++) {
    await sleep(1000);
    tr = (await activeTab(ui)).tr;
    if (tr.status === 'done' || tr.status === 'error') break;
  }
  const ms = Date.now() - started;
  const sample = await inTabWith(app, 'wikipedia.org', `(document.querySelector('#mw-content-text p:not(.mw-empty-elt)') || document.body).innerText.slice(0, 300)`).catch(() => null);
  await screenshot(app, 'traducao');
  await ui.click('#translate-original').catch(() => {});
  await sleep(1000);
  const original = await inTabWith(app, 'wikipedia.org', `(document.querySelector('#mw-content-text p:not(.mw-empty-elt)') || document.body).innerText.slice(0, 120)`).catch(() => null);
  const log = (() => { try { return readFileSync(path.join(OUT, `${os.platform()}-app-log.txt`), 'utf8').split('\n').filter((l) => /tradu|translat|worker|wasm|bergamot/i.test(l)).slice(-10); } catch { return []; } })();
  const details = { ...load, idiomaDetectado: before.tr.lang, barraApareceu: barShown, tempoMs: ms, estado: tr, trecho: sample, original, log };
  if (tr?.status === 'done' && /[ãçõé]|\b(é|são|não|uma|para)\b/i.test(sample ?? '')) record(name, 'ok', details);
  else record(name, 'falha', details);
}

/** Login do Google: a página abre sem o aviso "este navegador pode não ser seguro"? */
async function googleLogin(app, ui) {
  const name = 'Página de login do Google';
  await ui.click('#new-tab');
  await sleep(500);
  const load = await go(app, ui, 'https://accounts.google.com/signin');
  await sleep(6000);
  const info = await inTabWith(app, 'accounts.google.com', `(() => {
    const text = document.body ? document.body.innerText : '';
    return {
      url: location.href.slice(0, 80),
      campoEmail: !!document.querySelector('input[type=email], input#identifierId, input[name=identifier]'),
      texto: text.replace(/\s+/g, ' ').slice(0, 300),
      bloqueio: /not be secure|não seja seguro|pode não ser seguro|Couldn.t sign you in|Não foi possível fazer login|browser or app may not/i.test(text),
      userAgent: navigator.userAgent,
      marcas: navigator.userAgentData ? navigator.userAgentData.brands.map((b) => b.brand) : null,
    };
  })()`).catch((e) => ({ erro: String(e) }));
  await screenshot(app, 'google-login');
  // Passo do e-mail: é aqui que o Google recusa navegadores "suspeitos"
  // (vai para /signin/rejected). Usamos um endereço que não existe: o certo
  // é o Google responder "não foi possível encontrar sua Conta".
  await app.evaluate(async ({ BrowserWindow, webContents }) => {
    const uiWc = BrowserWindow.getAllWindows()[0].webContents;
    const wc = webContents.getAllWebContents().find((w) => w !== uiWc && w.getURL().includes('accounts.google.com'));
    if (!wc) return;
    await wc.executeJavaScript(`document.querySelector('input[type=email], input#identifierId')?.focus()`);
    wc.focus();
    await wc.insertText('bizu.teste.automatico.inexistente.4821@gmail.com'); // digitação "de verdade", não por script
    await new Promise((r) => setTimeout(r, 500));
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
    wc.sendInputEvent({ type: 'char', keyCode: '\r' });
    wc.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
  }).catch(() => {});
  await sleep(7000);
  const after = await inTabWith(app, 'accounts.google.com', `({
    url: location.href.slice(0, 80),
    texto: (document.body ? document.body.innerText : '').replace(/\\s+/g, ' ').slice(0, 200),
    userAgent: navigator.userAgent,
  })`).catch((e) => ({ erro: String(e) }));
  await screenshot(app, 'google-login-email');
  info.depoisDoEmail = after;
  if (/rejected/.test(after?.url ?? '') || /não ser seguro|may not be secure/i.test(after?.texto ?? '')) info.bloqueio = true;
  const details = { ...load, ...info };
  // Na página de login do Google o crachá original (com "Electron") é o certo.
  if (info?.bloqueio) record(name, 'falha', details);
  else if (!info?.campoEmail) record(name, 'aviso', { ...details, motivo: 'o campo de e-mail não apareceu' });
  else record(name, 'ok', details);
}

/** Barra lateral: cada ícone abre só o seu painel. */
async function sidebar(app, ui) {
  const panels = ['tabs', 'bookmarks', 'history', 'downloads', 'memory', 'savings', 'shield', 'settings'];
  const wrong = [];
  for (const p of panels) {
    await ui.click(`#rail button[data-panel="${p}"]`);
    await sleep(500);
    const visible = await ui.evaluate(() => [...document.querySelectorAll('#panel section[data-panel]')].filter((s) => s.offsetParent !== null).map((s) => s.dataset.panel));
    if (visible.length !== 1 || visible[0] !== p) wrong.push({ p, visible });
    if (p === 'settings' || p === 'tabs') await screenshot(app, `painel-${p}`);
  }
  await ui.click('#panel-close');
  record('Barra lateral (um painel por ícone)', wrong.length ? 'falha' : 'ok', { errados: wrong });
}

/** Grupos de abas, fixar, atalhos, histórico, favoritos e downloads. */
async function tabTools(app, ui) {
  // Grupo: abre 2 abas e põe as duas num grupo pelo menu do botão direito.
  await ui.evaluate(() => window.bizu.newTab('https://example.com/'));
  await sleep(2500);
  await ui.evaluate(() => window.bizu.newTab('https://www.iana.org/help/example-domains'));
  await sleep(2500);
  let st = await tabState(ui);
  const [a, b] = st.tabs.slice(-2);
  await ui.evaluate((id) => window.bizu.tabMenu(id), a.id);
  await sleep(300);
  const newGroup = await clickMenu(app, 'Adicionar a um grupo', 'Grupo novo');
  await sleep(500);
  await ui.keyboard.type('Faculdade');
  await ui.keyboard.press('Enter');
  await sleep(300);
  await ui.evaluate((id) => window.bizu.tabMenu(id), b.id);
  await sleep(300);
  const existing = await clickMenu(app, 'Adicionar a um grupo', 'Faculdade');
  await sleep(500);
  st = await tabState(ui);
  const group = st.groups.find((g) => g.name === 'Faculdade');
  const inGroup = st.tabs.filter((t) => group && t.group === group.id).length;
  await screenshot(app, 'grupo');
  // Recolher o grupo põe as abas dele para dormir.
  const other = st.tabs.find((t) => !t.group);
  if (other) await ui.evaluate((id) => window.bizu.activateTab(id), other.id);
  await sleep(500);
  if (group) await ui.evaluate((g) => window.bizu.setGroup(g, { collapsed: true }), group.id);
  await sleep(2500);
  st = await tabState(ui);
  const asleep = st.tabs.filter((t) => group && t.group === group.id && t.sleeping).length;
  await screenshot(app, 'grupo-recolhido');
  if (group) await ui.evaluate((g) => window.bizu.setGroup(g, { collapsed: false }), group.id);
  await sleep(500);
  record('Grupos de abas', newGroup && existing && inGroup === 2 && asleep === 2 ? 'ok' : 'falha', { grupo: group, abasNoGrupo: inGroup, dormindoAoRecolher: asleep });

  // Fixar aba.
  await ui.evaluate((id) => window.bizu.tabMenu(id), a.id);
  await sleep(300);
  await clickMenu(app, 'Fixar aba');
  await sleep(500);
  st = await tabState(ui);
  const pinnedFirst = st.tabs[0]?.id === a.id && st.tabs[0]?.pinned;
  record('Fixar aba', pinnedFirst ? 'ok' : 'falha', { primeira: st.tabs[0] });

  // Atalhos (pelo menu: o teste não consegue apertar teclas no menu do Windows).
  const results = {};
  let before = await activeTab(ui);
  await shortcut(app, 'Próxima aba'); await sleep(400);
  results.proximaAba = (await activeTab(ui)).id !== before.id;
  const count = (await tabState(ui)).tabs.length;
  await shortcut(app, 'Nova aba'); await sleep(500);
  results.novaAba = (await tabState(ui)).tabs.length === count + 1;
  await shortcut(app, 'Fechar aba'); await sleep(500);
  await ui.evaluate((id) => window.bizu.closeTab(id), b.id); await sleep(500);
  await shortcut(app, 'Reabrir aba fechada'); await sleep(2000);
  results.reabrir = (await tabState(ui)).tabs.some((t) => t.url.includes('iana.org'));
  await ui.evaluate((id) => window.bizu.activateTab(id), a.id); await sleep(800);
  await shortcut(app, 'Aumentar zoom'); await sleep(400);
  results.zoom = (await activeTab(ui)).zoom === 110;
  await shortcut(app, 'Zoom normal'); await sleep(300);
  await shortcut(app, 'Localizar na página'); await sleep(400);
  await ui.fill('#find-input', 'domain'); await sleep(1000);
  results.localizar = (await ui.textContent('#find-count'))?.trim();
  await ui.press('#find-input', 'Escape');
  await shortcut(app, 'Favoritar esta página'); await sleep(600);
  results.favoritar = (await activeTab(ui)).bookmarked === true;
  const ok = results.proximaAba && results.novaAba && results.reabrir && results.zoom && /^[1-9]\d* de/.test(results.localizar ?? '') && results.favoritar;
  record('Atalhos de teclado (pelo menu)', ok ? 'ok' : 'falha', results);

  // Histórico e favoritos nos painéis.
  await ui.click('#rail button[data-panel="history"]'); await sleep(800);
  const historyItems = await ui.evaluate(() => document.querySelectorAll('#history-list li').length);
  await screenshot(app, 'painel-historico');
  await ui.click('#rail button[data-panel="bookmarks"]'); await sleep(600);
  const bookmarkText = await ui.evaluate(() => document.querySelector('#panel section[data-panel="bookmarks"]').innerText);
  await screenshot(app, 'painel-favoritos');
  record('Histórico', historyItems >= 3 ? 'ok' : 'falha', { itens: historyItems });

  // Sugestões da barra de endereço (vêm do histórico e dos favoritos).
  await ui.click('#panel-close').catch(() => {});
  await ui.click('#address');
  await ui.keyboard.type('exam');
  await sleep(1000);
  const suggestions = await ui.evaluate(() => [...document.querySelectorAll('#suggestions li')].map((li) => li.textContent));
  await screenshot(app, 'sugestoes');
  await ui.keyboard.press('Escape');
  await ui.keyboard.press('Escape');
  record('Sugestões da barra de endereço', suggestions.some((t) => /example\.com/.test(t)) ? 'ok' : 'falha', { suggestions });
  record('Favoritos', /example/i.test(bookmarkText) ? 'ok' : 'falha', { texto: bookmarkText.slice(0, 200) });

  // Download de um arquivo pequeno (a licença do projeto, ~16 KB).
  await app.evaluate(({ webContents, BrowserWindow }) => {
    const uiWc = BrowserWindow.getAllWindows()[0].webContents;
    const wc = webContents.getAllWebContents().find((w) => w !== uiWc && w.getURL().startsWith('http'));
    wc.downloadURL('https://raw.githubusercontent.com/marcaobigz/bizu-browser/main/LICENSE');
  });
  let downloads = [];
  for (let i = 0; i < 30; i++) {
    await sleep(1000);
    downloads = await ui.evaluate(() => downloadItems.map((d) => ({ nome: d.fileName, estado: d.state, texto: d.text })));
    if (downloads.some((d) => d.estado !== 'progressing')) break;
  }
  await screenshot(app, 'painel-downloads');
  await ui.click('#panel-close').catch(() => {});
  record('Download', downloads.some((d) => d.estado === 'completed') ? 'ok' : 'falha', { downloads });
}

/** Fecha e abre de novo: as abas e o grupo voltam (dormindo, só a ativa carrega). */
async function restoreSession(appUi) {
  const before = await tabState(appUi.ui);
  await withTimeout(appUi.app.close(), 15_000, 'fechar');
  const again = await launch(appUi.userData);
  await sleep(3000);
  const after = await tabState(again.ui);
  await screenshot(again.app, 'sessao-restaurada');
  const urls = (s) => s.tabs.map((t) => t.url).filter(Boolean).sort().join(' ');
  const ok = urls(after) === urls(before) && after.groups.length === before.groups.length && after.tabs.filter((t) => t.pinned).length === before.tabs.filter((t) => t.pinned).length && after.tabs.filter((t) => !t.active).every((t) => t.sleeping);
  record('Restaurar abas ao abrir', ok ? 'ok' : 'falha', { antes: urls(before), depois: urls(after), grupos: after.groups.length, fixadas: after.tabs.filter((t) => t.pinned).length });
  return again;
}

/**
 * EXPERIMENTO (só informação, não reprova): qual crachá o Google aceita no
 * login? Abre uma janela separada, sem o TabManager, uma vez para cada crachá.
 */
async function googleProbe(app) {
  const result = await app.evaluate(async ({ BrowserWindow, session }) => {
    const base = session.defaultSession.getUserAgent();
    const electron = base.replace(' Safari/', ' Electron/45.7.0 Safari/');
    const variants = {
      chromeLimpo: base,
      electronOriginal: electron.replace('Chrome/', 'bizu-browser/0.0.1 Chrome/'),
      electronSemNome: electron,
      firefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0',
    };
    const out = {};
    for (const [name, ua] of Object.entries(variants)) {
      const ses = session.fromPartition(`probe-${name}-${Date.now()}`);
      ses.setUserAgent(ua);
      const win = new BrowserWindow({ show: false, width: 1000, height: 800, webPreferences: { session: ses, sandbox: true, contextIsolation: true } });
      const wc = win.webContents;
      try {
        await wc.loadURL('https://accounts.google.com/signin', { userAgent: ua });
        await new Promise((r) => setTimeout(r, 4000));
        await wc.executeJavaScript(`document.querySelector('input[type=email], input#identifierId')?.focus()`);
        await wc.insertText('bizu.teste.automatico.inexistente.4821@gmail.com');
        await new Promise((r) => setTimeout(r, 500));
        wc.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
        wc.sendInputEvent({ type: 'char', keyCode: '\r' });
        wc.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
        await new Promise((r) => setTimeout(r, 7000));
        const text = await wc.executeJavaScript(`(document.body ? document.body.innerText : '').replace(/\\s+/g, ' ').slice(0, 120)`);
        out[name] = { url: wc.getURL().slice(0, 70), text, navigatorUA: await wc.executeJavaScript('navigator.userAgent') };
      } catch (e) {
        out[name] = { erro: String(e).slice(0, 200) };
      }
      win.destroy();
    }
    return out;
  });
  const verdict = Object.fromEntries(Object.entries(result).map(([k, v]) => [k, /rejected/.test(v.url ?? '') ? 'BLOQUEADO' : v.url ? 'passou' : 'erro']));
  record('Experimento: crachá no login do Google', 'aviso', { veredito: verdict, detalhes: result });
}

// --- Execução ----------------------------------------------------------------

let { app, ui, userData } = await launch();
let crashed = null;
try {
  const ready = await waitShield(ui);
  record('Escudo carregou as listas', ready ? 'ok' : 'falha', {});
  for (const scenario of [scamWarning, sidebar, translation, googleLogin, googleProbe, tabTools, youtube, newsSites, manyTabs, sleepingTabs]) {
    try {
      // A tradução baixa o modelo (~22 MB) na primeira vez: ganha mais tempo.
      await withTimeout(scenario(app, ui), scenario === translation ? 300_000 : 180_000, scenario.name);
    } catch (error) {
      record(scenario.name, 'falha', { erro: String(error).slice(0, 500) });
    }
  }
  try {
    ({ app, ui } = await restoreSession({ app, ui, userData }));
  } catch (error) {
    record('Restaurar abas ao abrir', 'falha', { erro: String(error).slice(0, 500) });
  }
} catch (error) {
  crashed = error;
} finally {
  const events = await withTimeout(app.evaluate(() => globalThis.__bizuEvents), 5000, 'eventos').catch(() => null);
  record('Travamentos e quedas', events && events.length === 0 ? 'ok' : events ? 'falha' : 'aviso', { eventos: events ?? 'o navegador não respondeu' });
  await withTimeout(app.close(), 15_000, 'fechar').catch(() => app.process().kill());
}

writeFileSync(path.join(OUT, `${os.platform()}-resultados.json`), JSON.stringify(results, null, 2));
const icon = { ok: '✅', aviso: '⚠️', falha: '❌' };
const summary = [`## Teste de ponta a ponta (${os.platform()})`, '', '| Cenário | Resultado |', '| --- | --- |',
  ...results.map((r) => `| ${r.name} | ${icon[r.status]} ${r.status}${r.motivo ? `: ${r.motivo}` : ''} |`), ''].join('\n');
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
console.log(summary);

if (crashed) throw crashed;
process.exitCode = results.some((r) => r.status === 'falha') ? 1 : 0;
