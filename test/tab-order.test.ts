import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cycleTab,
  duplicateTabIds,
  nextGroupColor,
  normalizeGroupChange,
  orderTabs,
  rememberClosed,
  tabByNumber,
  MAX_CLOSED_TABS,
} from '../src/main/tabs/tab-order';
import { normalizeSession } from '../src/main/tabs/session';

const t = (id: number, pinned = false, groupId: number | null = null) => ({ id, pinned, groupId });

test('fixadas primeiro e abas do mesmo grupo juntas', () => {
  const order = orderTabs([t(1), t(2, false, 7), t(3), t(4, true), t(5, false, 7)]).map((x) => x.id);
  assert.deepEqual(order, [4, 1, 2, 5, 3]);
});

test('aba fixada sai do grupo', () => {
  assert.equal(orderTabs([t(1, true, 3)])[0].groupId, null);
});

test('duplicadas: mantém a primeira e a ativa', () => {
  const tabs = [
    { id: 1, url: 'https://a.com/', active: false },
    { id: 2, url: 'https://a.com', active: true },
    { id: 3, url: 'https://a.com/#x', active: false },
    { id: 4, url: 'https://b.com', active: false },
    { id: 5, url: 'about:blank', active: false },
    { id: 6, url: 'about:blank', active: false },
  ];
  assert.deepEqual(duplicateTabIds(tabs), [1, 3]);
});

test('Ctrl+Tab dá a volta e Ctrl+9 vai para a última', () => {
  assert.equal(cycleTab([1, 2, 3], 3, 1), 1);
  assert.equal(cycleTab([1, 2, 3], 1, -1), 3);
  assert.equal(cycleTab([], 1, 1), null);
  assert.equal(tabByNumber([5, 6, 7], 2), 6);
  assert.equal(tabByNumber([5, 6, 7], 9), 7);
  assert.equal(tabByNumber([5, 6, 7], 5), null);
});

test('abas fechadas: guarda só sites e no máximo o limite', () => {
  let stack = rememberClosed([], { url: 'about:blank', title: '' });
  assert.equal(stack.length, 0);
  for (let i = 0; i < MAX_CLOSED_TABS + 5; i++) stack = rememberClosed(stack, { url: `https://s${i}.com`, title: '' });
  assert.equal(stack.length, MAX_CLOSED_TABS);
  assert.equal(stack[stack.length - 1].url, `https://s${MAX_CLOSED_TABS + 4}.com`);
});

test('mudança de grupo: só campos válidos', () => {
  assert.deepEqual(normalizeGroupChange({ name: '  Faculdade  ', color: 'azul', x: 1 }), { name: 'Faculdade', color: 'azul' });
  assert.equal(normalizeGroupChange({ color: 'preto' }), null);
  assert.equal(normalizeGroupChange('x'), null);
  assert.equal(nextGroupColor([{ id: 1, name: '', color: 'caramelo', collapsed: false }]), 'verde');
});

test('sessão salva: só http(s), grupos que existem e aba ativa certa', () => {
  const session = normalizeSession({
    tabs: [
      { url: 'file:///etc/passwd', title: 'x' },
      { url: 'https://a.com', title: 'A', groupId: 1 },
      { url: 'https://b.com', title: 'B', pinned: true, groupId: 1 },
      { url: 'https://c.com', title: 'C', groupId: 99 },
    ],
    groups: [
      { id: 1, name: 'Trabalho', color: 'verde' },
      { id: 2, name: 'Vazio', color: 'azul' },
    ],
    activeIndex: 2,
  });
  assert.deepEqual(
    session.tabs.map((x) => [x.url, x.groupId, x.pinned]),
    [
      ['https://a.com', 1, false],
      ['https://b.com', null, true],
      ['https://c.com', null, false],
    ],
  );
  assert.deepEqual(session.groups.map((g) => g.id), [1]);
  assert.equal(session.activeIndex, 1);
  assert.deepEqual(normalizeSession('lixo').tabs, []);
});
