import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_BROWSER_SETTINGS, normalizeBrowserSettings, searchUrlFor } from '../src/main/prefs/browser-settings';
import { cleanUserAgent, firefoxUserAgent, firefoxVersion, isGoogleSignIn, userAgentFor } from '../src/main/tabs/user-agent';
import { normalizeInsets, pageBounds } from '../src/main/tabs/layout';

test('preferências: aceita buscador conhecido e ignora o resto', () => {
  const s = normalizeBrowserSettings({ searchEngine: 'google', verticalTabs: true, restoreTabs: 'sim' });
  assert.equal(s.searchEngine, 'google');
  assert.equal(s.googleSignIn, 'electron');
  assert.equal(normalizeBrowserSettings({ googleSignIn: 'firefox' }).googleSignIn, 'firefox');
  assert.equal(normalizeBrowserSettings({ googleSignIn: 'opera' }).googleSignIn, 'electron');
  assert.equal(s.verticalTabs, true);
  assert.equal(s.restoreTabs, DEFAULT_BROWSER_SETTINGS.restoreTabs);
  assert.equal(normalizeBrowserSettings({ searchEngine: 'toString' }).searchEngine, 'duckduckgo');
  assert.deepEqual(normalizeBrowserSettings(null), DEFAULT_BROWSER_SETTINGS);
  assert.equal(searchUrlFor(s), 'https://www.google.com/search?q=');
});

test('crachá: tira Electron e o nome do app, mantém o do Chrome', () => {
  const ua =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) bizu-browser/0.0.1 Chrome/140.0.7339.133 Electron/45.7.0 Safari/537.36';
  assert.equal(
    cleanUserAgent(ua, 'bizu-browser'),
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.7339.133 Safari/537.36',
  );
  assert.equal(cleanUserAgent(ua, 'Bizu'), ua.replace(' Electron/45.7.0', ''));
});

test('layout: só aceita números razoáveis e calcula a área da página', () => {
  assert.deepEqual(normalizeInsets({ top: 120.4, left: 364 }), { top: 120, left: 364 });
  assert.deepEqual(normalizeInsets({ top: -5, left: 'x' }, { top: 84, left: 44 }), { top: 84, left: 44 });
  assert.deepEqual(normalizeInsets({ top: 99999 }, { top: 84, left: 44 }).top, 84);
  assert.deepEqual(pageBounds({ width: 1000, height: 700 }, { top: 84, left: 44 }), { x: 44, y: 84, width: 956, height: 616 });
  assert.deepEqual(pageBounds({ width: 30, height: 50 }, { top: 84, left: 44 }), { x: 44, y: 84, width: 0, height: 0 });
});

test('login do Google recebe o crachá original; o resto, o limpo', () => {
  assert.equal(isGoogleSignIn('https://accounts.google.com/v3/signin/identifier?x=1'), true);
  assert.equal(isGoogleSignIn('https://accounts.youtube.com/accounts/SetSID'), true);
  assert.equal(isGoogleSignIn('http://accounts.google.com/'), false);
  assert.equal(isGoogleSignIn('https://accounts.google.com.golpe.com/'), false);
  assert.equal(isGoogleSignIn('https://mail.google.com/'), false);
  assert.equal(isGoogleSignIn('não é endereço'), false);
  const agents = { clean: 'limpo', original: 'original', firefox: 'firefox' };
  assert.equal(userAgentFor('https://accounts.google.com/', agents), 'original');
  assert.equal(userAgentFor('https://accounts.google.com/', agents, 'firefox'), 'firefox');
  assert.equal(userAgentFor('https://accounts.google.com/', agents, 'chrome'), 'limpo');
  assert.equal(userAgentFor('https://www.youtube.com/', agents, 'firefox'), 'limpo');
});

test('crachá de Firefox acompanha a data e o sistema', () => {
  assert.equal(firefoxVersion(Date.UTC(2025, 5, 24)), 140);
  assert.equal(firefoxVersion(Date.UTC(2026, 11, 17)), 159);
  assert.equal(
    firefoxUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36', Date.UTC(2026, 11, 17)),
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:159.0) Gecko/20100101 Firefox/159.0',
  );
  assert.match(firefoxUserAgent('Mozilla/5.0 (X11; Linux x86_64)', 0), /X11; Linux x86_64; rv:140\.0/);
});
