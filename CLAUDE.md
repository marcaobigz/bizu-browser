# CLAUDE.md

Regras do projeto para assistentes de IA (e para humanos também).

## Projeto

Bizu: navegador desktop leve, feito com Electron + TypeScript. Foco em pouca RAM, velocidade e bloqueio nativo de anúncios (@ghostery/adblocker-electron). Licença MPL-2.0. Plataformas: Windows e Linux primeiro.

## Comandos

- `npm start`: compila e abre o navegador
- `npm test`: compila e roda os testes (node:test)
- `npm run typecheck`: só checa tipos

## Regras

1. **Segurança primeiro.** Nunca mude `src/main/tabs/web-preferences.ts` para afrouxar a segurança. Sites nunca recebem Node, nem a API `window.bizu`. A única exceção são os preloads do escudo (o do Ghostery e `src/preload/shield-preload.ts`), que rodam num mundo isolado e não dão nenhuma função ao site. Leia `docs/SEGURANCA.md`.
2. Todo IPC novo: registrar com o helper `on()` em `main.ts` (que confere a origem) e validar o tipo dos argumentos.
3. Lógica pura (sem Electron) vai em arquivo próprio e ganha teste em `test/`. Exemplos: `url.ts`, `memory.ts`, `site-list.ts`.
4. Um assunto por pasta: `tabs/`, `shield/`, `memory/`, `history/`, `bookmarks/`, `downloads/`, `translate/`, `ui/`.
5. Textos da interface e comentários em português; identificadores em inglês.
6. A interface (`src/ui/ui.ts`, `ui-panels.ts`, `ui-pages.ts`) são scripts de navegador sem import/export, carregados em ordem pelo `index.html`; tipos ficam em `src/ui/global.d.ts`.
7. PRs pequenos, com testes, explicando o "porquê". O mantenedor está aprendendo: explique decisões em linguagem simples.
8. Não adicionar dependências pesadas (frameworks de UI, etc.) sem discutir numa issue.
