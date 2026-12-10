# Arquitetura

O Bizu é um app [Electron](https://www.electronjs.org/). O Electron junta o Chromium (o motor do Chrome) com o Node.js. Isso dá dois tipos de processo:

```
┌──────────────────────────── Processo principal (Node.js) ────────────────────────────┐
│  main.ts          liga tudo e recebe os comandos da interface                         │
│  tabs/            TabManager: cria, fecha e posiciona as abas                         │
│  shield/          Shield: bloqueio de anúncios na sessão de rede                      │
│  memory/          calcula os MB de cada aba a partir de app.getAppMetrics()           │
└───────────────┬───────────────────────────────────────────────┬───────────────────────┘
                │ IPC (mensagens)                               │ cria e controla
┌───────────────▼──────────────┐              ┌─────────────────▼─────────────────┐
│ Interface (ui/)              │              │ Abas (uma WebContentsView cada)   │
│ barra de abas e de endereço  │              │ os sites que você visita          │
│ fala só via window.bizu  │              │ sandbox, sem Node, sem preload    │
└──────────────────────────────┘              └───────────────────────────────────┘
```

## Como as peças conversam

1. Você digita na barra de endereço. A interface chama `window.bizu.go(texto)`.
2. O preload (`src/preload/ui-preload.ts`) manda a mensagem `nav:go` para o processo principal.
3. O `main.ts` confere se a mensagem veio mesmo da interface e chama `TabManager.navigate()`.
4. `normalizeInput()` transforma o texto em URL (ou em busca) e a aba carrega a página.
5. Cada requisição da página passa pelo `Shield`, que bloqueia anúncios antes de saírem do computador.
6. A cada 2 segundos o processo principal envia `stats:update` com a memória de cada aba e o número de bloqueios.

## Por que cada aba é uma WebContentsView

Cada aba roda no seu próprio processo do Chromium. Isso deixa medir a memória de cada uma e, no futuro, "adormecer" uma aba fechando o processo dela sem afetar as outras.

## Arquivos principais

| Arquivo | O que faz |
| --- | --- |
| `src/main/main.ts` | Ponto de entrada: janela, atalhos, IPC e estatísticas |
| `src/main/tabs/tab-manager.ts` | Abas: criar, fechar, ativar, navegar |
| `src/main/tabs/url.ts` | Converte o que foi digitado em URL ou busca |
| `src/main/tabs/web-preferences.ts` | Configuração de segurança das páginas |
| `src/main/shield/shield.ts` | Escudo de anúncios e pausa por site |
| `src/main/memory/memory.ts` | Memória por aba |
| `src/preload/ui-preload.ts` | API `window.bizu` usada pela interface |
| `src/ui/` | HTML, CSS e TypeScript da interface |
