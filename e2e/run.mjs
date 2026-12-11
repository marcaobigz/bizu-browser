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
import { mkdirSync, mkdtempSync, writeFileSync, appendFileSync } from 'node:fs';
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

async function launch() {
  const userData = mkdtempSync(path.join(os.tmpdir(), 'bizu-e2e-'));
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [ROOT, `--user-data-dir=${userData}`],
    cwd: ROOT,
    timeout: 60_000,
  });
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
  return { app, ui };
}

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

// --- Execução ----------------------------------------------------------------

const { app, ui } = await launch();
let crashed = null;
try {
  const ready = await waitShield(ui);
  record('Escudo carregou as listas', ready ? 'ok' : 'falha', {});
  for (const scenario of [scamWarning, youtube, newsSites, manyTabs, sleepingTabs]) {
    try {
      await withTimeout(scenario(app, ui), 180_000, scenario.name);
    } catch (error) {
      record(scenario.name, 'falha', { erro: String(error).slice(0, 500) });
    }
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
