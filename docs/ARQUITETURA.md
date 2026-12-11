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

Cada aba roda no seu próprio processo do Chromium. Isso deixa medir a memória de cada uma e "adormecer" uma aba fechando o processo dela sem afetar as outras.

## Abas adormecidas, limite de RAM e Modo PC fraco

- A cada 10 segundos o `main.ts` pergunta a `pickTabsToSleep()` (em `memory/sleep-policy.ts`) quais abas devem dormir.
- Uma aba dorme quando fica parada mais que o tempo escolhido, ou quando o navegador passou do limite de RAM. Nesse caso dormem primeiro as abas usadas há mais tempo.
- A aba ativa e abas tocando som nunca dormem.
- Dormir = guardar endereço, título e uma miniatura e fechar o processo (`TabManager.sleep()`). Clicar na aba cria um processo novo e recarrega o endereço. O histórico de voltar/avançar daquela aba se perde.
- As preferências ficam em `memory-settings.json`, na pasta de dados do app. `memory/settings.ts` confere os valores e calcula as regras do Modo PC fraco (dormir em 5 minutos, limite de 1,5 GB, sem miniaturas). Em computadores com até 4 GB o modo já começa ligado.
- O painel de memória é parte da interface. Quando ele abre, o `TabManager` encolhe as páginas (`setSidePanelWidth`) para o painel caber à direita, porque a página fica por cima da interface.

## Arquivos principais

| Arquivo | O que faz |
| --- | --- |
| `src/main/main.ts` | Ponto de entrada: janela, atalhos, IPC e estatísticas |
| `src/main/tabs/tab-manager.ts` | Abas: criar, fechar, ativar, navegar |
| `src/main/tabs/url.ts` | Converte o que foi digitado em URL ou busca |
| `src/main/tabs/web-preferences.ts` | Configuração de segurança das páginas |
| `src/main/shield/shield.ts` | Escudo de anúncios e pausa por site |
| `src/main/memory/memory.ts` | Memória por aba |
| `src/main/memory/sleep-policy.ts` | Decide quais abas dormem |
| `src/main/memory/settings.ts` | Preferências de memória e Modo PC fraco |
| `src/main/memory/settings-store.ts` | Lê e grava as preferências no disco |
| `src/preload/ui-preload.ts` | API `window.bizu` usada pela interface |
| `src/ui/` | HTML, CSS e TypeScript da interface |
