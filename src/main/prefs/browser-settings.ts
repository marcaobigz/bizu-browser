/**
 * Preferências gerais do navegador: buscador, abas ao abrir, aparência,
 * downloads e tradução.
 *
 * Lógica pura (sem Electron). Como nas outras preferências, tudo o que vem
 * do arquivo ou da interface passa por normalizeBrowserSettings().
 */

export interface SearchEngine {
  name: string;
  /** Endereço da busca; o texto digitado vai no final. */
  search: string;
}

export const SEARCH_ENGINES = {
  duckduckgo: { name: 'DuckDuckGo', search: 'https://duckduckgo.com/?q=' },
  google: { name: 'Google', search: 'https://www.google.com/search?q=' },
  bing: { name: 'Bing', search: 'https://www.bing.com/search?q=' },
  brave: { name: 'Brave Search', search: 'https://search.brave.com/search?q=' },
} as const satisfies Record<string, SearchEngine>;

export type SearchEngineId = keyof typeof SEARCH_ENGINES;

export interface BrowserSettings {
  searchEngine: SearchEngineId;
  /** Ao abrir o Bizu, trazer de volta as abas da última vez (dormindo). */
  restoreTabs: boolean;
  /** Abas numa coluna à esquerda em vez de em cima. */
  verticalTabs: boolean;
  /** Perguntar onde salvar cada download (senão, vai direto para Downloads). */
  askWhereToSave: boolean;
  /** Oferecer tradução quando a página está em outro idioma. */
  offerTranslation: boolean;
  /** Como o Bizu se apresenta na página de login do Google (veja tabs/user-agent.ts). */
  googleSignIn: GoogleSignInMode;
}

/** Crachá na página de login do Google. "electron" é o honesto e o padrão. */
export const GOOGLE_SIGN_IN_MODES = ['electron', 'firefox', 'chrome'] as const;
export type GoogleSignInMode = (typeof GOOGLE_SIGN_IN_MODES)[number];

export const DEFAULT_BROWSER_SETTINGS: BrowserSettings = {
  searchEngine: 'duckduckgo',
  restoreTabs: true,
  verticalTabs: false,
  askWhereToSave: false,
  offerTranslation: true,
  googleSignIn: 'electron',
};

export function isSearchEngineId(value: unknown): value is SearchEngineId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(SEARCH_ENGINES, value);
}

export function normalizeBrowserSettings(raw: unknown, base: BrowserSettings = DEFAULT_BROWSER_SETTINGS): BrowserSettings {
  const input = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const bool = (key: keyof BrowserSettings): boolean => (typeof input[key] === 'boolean' ? (input[key] as boolean) : (base[key] as boolean));
  return {
    searchEngine: isSearchEngineId(input.searchEngine) ? input.searchEngine : base.searchEngine,
    restoreTabs: bool('restoreTabs'),
    verticalTabs: bool('verticalTabs'),
    askWhereToSave: bool('askWhereToSave'),
    offerTranslation: bool('offerTranslation'),
    googleSignIn: GOOGLE_SIGN_IN_MODES.includes(input.googleSignIn as GoogleSignInMode)
      ? (input.googleSignIn as GoogleSignInMode)
      : base.googleSignIn,
  };
}

/** Endereço de busca do buscador escolhido. */
export function searchUrlFor(settings: BrowserSettings): string {
  return SEARCH_ENGINES[settings.searchEngine].search;
}
