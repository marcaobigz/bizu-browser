import { clipboard, Menu, type MenuItemConstructorOptions } from 'electron';
import { isAllowedTabUrl } from '../tabs/url';
import type { TabGroup } from '../tabs/tab-order';

/** O que o menu da página pode pedir para o main.ts fazer. */
export interface MenuActions {
  openTab: (url: string, background: boolean) => void;
  search: (text: string) => void;
  translatePage: () => void;
  canTranslate: () => boolean;
}

/**
 * Menu do botão direito na página: abrir link em nova aba, copiar, colar,
 * salvar imagem, pesquisar o texto selecionado, traduzir e inspecionar.
 */
export function showPageMenu(contents: Electron.WebContents, params: Electron.ContextMenuParams, actions: MenuActions): void {
  const items: MenuItemConstructorOptions[] = [];
  const add = (...more: MenuItemConstructorOptions[]) => {
    if (items.length > 0 && more.length > 0) items.push({ type: 'separator' });
    items.push(...more);
  };

  // Correção ortográfica: sugestões primeiro.
  if (params.misspelledWord) {
    add(
      ...params.dictionarySuggestions.slice(0, 5).map((word) => ({ label: word, click: () => contents.replaceMisspelling(word) })),
      { label: 'Adicionar ao dicionário', click: () => contents.session.addWordToSpellCheckerDictionary(params.misspelledWord) },
    );
  }

  if (params.linkURL && isAllowedTabUrl(params.linkURL)) {
    add(
      { label: 'Abrir link em nova aba', click: () => actions.openTab(params.linkURL, true) },
      { label: 'Copiar endereço do link', click: () => clipboard.writeText(params.linkURL) },
    );
  }

  if (params.mediaType === 'image' && params.srcURL) {
    add(
      { label: 'Abrir imagem em nova aba', visible: isAllowedTabUrl(params.srcURL), click: () => actions.openTab(params.srcURL, true) },
      { label: 'Salvar imagem como…', click: () => contents.downloadURL(params.srcURL) },
      { label: 'Copiar imagem', click: () => contents.copyImageAt(params.x, params.y) },
      { label: 'Copiar endereço da imagem', click: () => clipboard.writeText(params.srcURL) },
    );
  }

  if (params.isEditable) {
    add(
      { label: 'Desfazer', role: 'undo', enabled: params.editFlags.canUndo },
      { label: 'Refazer', role: 'redo', enabled: params.editFlags.canRedo },
      { type: 'separator' },
      { label: 'Recortar', role: 'cut', enabled: params.editFlags.canCut },
      { label: 'Copiar', role: 'copy', enabled: params.editFlags.canCopy },
      { label: 'Colar', role: 'paste', enabled: params.editFlags.canPaste },
      { label: 'Selecionar tudo', role: 'selectAll' },
    );
  } else if (params.selectionText.trim()) {
    const text = params.selectionText.trim().replace(/\s+/g, ' ');
    const short = text.length > 30 ? text.slice(0, 30) + '…' : text;
    add({ label: 'Copiar', role: 'copy' }, { label: `Pesquisar "${short}"`, click: () => actions.search(text) });
  }

  if (!params.linkURL && params.mediaType === 'none' && !params.isEditable && !params.selectionText.trim()) {
    add(
      { label: 'Voltar', enabled: contents.navigationHistory.canGoBack(), click: () => contents.navigationHistory.goBack() },
      { label: 'Avançar', enabled: contents.navigationHistory.canGoForward(), click: () => contents.navigationHistory.goForward() },
      { label: 'Recarregar', click: () => contents.reload() },
      { type: 'separator' },
      { label: 'Traduzir para o português', visible: actions.canTranslate(), click: () => actions.translatePage() },
      { label: 'Imprimir…', click: () => contents.print() },
    );
  }

  add({ label: 'Inspecionar', click: () => contents.inspectElement(params.x, params.y) });
  Menu.buildFromTemplate(items).popup();
}

export interface TabMenuState {
  id: number;
  pinned: boolean;
  muted: boolean;
  sleeping: boolean;
  groupId: number | null;
}

export interface TabMenuActions {
  reload: () => void;
  duplicate: () => void;
  setPinned: (pinned: boolean) => void;
  setMuted: (muted: boolean) => void;
  sleep: () => void;
  addToGroup: (groupId: number | null) => void;
  removeFromGroup: () => void;
  closeOthers: () => void;
  closeDuplicates: () => void;
  close: () => void;
}

/** Menu do botão direito numa aba. */
export function showTabMenu(tab: TabMenuState, groups: TabGroup[], actions: TabMenuActions): void {
  const groupItems: MenuItemConstructorOptions[] = [
    { label: 'Grupo novo', click: () => actions.addToGroup(null) },
    ...groups
      .filter((g) => g.id !== tab.groupId)
      .map((g) => ({ label: g.name || `Grupo ${g.color}`, click: () => actions.addToGroup(g.id) })),
  ];
  Menu.buildFromTemplate([
    { label: 'Recarregar', click: actions.reload },
    { label: 'Duplicar', click: actions.duplicate },
    { label: tab.pinned ? 'Desafixar' : 'Fixar aba', click: () => actions.setPinned(!tab.pinned) },
    { label: tab.muted ? 'Ligar o som da aba' : 'Silenciar aba', click: () => actions.setMuted(!tab.muted) },
    { label: 'Adormecer agora', enabled: !tab.sleeping, click: actions.sleep },
    { type: 'separator' },
    { label: 'Adicionar a um grupo', submenu: groupItems },
    { label: 'Tirar do grupo', visible: tab.groupId !== null, click: actions.removeFromGroup },
    { type: 'separator' },
    { label: 'Fechar abas repetidas', click: actions.closeDuplicates },
    { label: 'Fechar as outras abas', click: actions.closeOthers },
    { label: 'Fechar', click: actions.close },
  ]).popup();
}

export interface GroupMenuActions {
  toggle: () => void;
  rename: () => void;
  setColor: (color: TabGroup['color']) => void;
  ungroup: () => void;
  close: () => void;
}

/** Menu do botão direito no nome de um grupo. */
export function showGroupMenu(group: TabGroup, colors: readonly TabGroup['color'][], actions: GroupMenuActions): void {
  Menu.buildFromTemplate([
    { label: group.collapsed ? 'Abrir grupo' : 'Recolher grupo (as abas dormem)', click: actions.toggle },
    { label: 'Renomear…', click: actions.rename },
    { label: 'Cor', submenu: colors.map((c) => ({ label: c, type: 'radio' as const, checked: c === group.color, click: () => actions.setColor(c) })) },
    { type: 'separator' },
    { label: 'Desagrupar', click: actions.ungroup },
    { label: 'Fechar o grupo', click: actions.close },
  ]).popup();
}
