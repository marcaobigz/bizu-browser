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

## Relatório de economia

- O painel de memória mostra quanto o Bizu poupou desde que foi instalado: anúncios e rastreadores bloqueados, dados que deixaram de ser baixados, tempo de download poupado e RAM liberada por abas dormindo.
- A cada bloqueio, o `Shield` avisa o tipo do arquivo (script, imagem, vídeo...). `savings/savings.ts` soma 1 bloqueio e um tamanho médio para aquele tipo. O tamanho real é impossível de saber (o arquivo nunca foi baixado), então é uma **estimativa conservadora**, e a interface diz isso.
- Tempo poupado = dados poupados ÷ 10 Mbit/s (uma conexão 4G comum).
- Quando uma aba dorme, somamos a memória que ela usava naquele momento.
- Os totais ficam em `savings.json`, na pasta de dados do app. Para não gravar no disco a cada anúncio, `savings/savings-store.ts` grava no máximo uma vez por minuto e ao fechar.
- "Copiar para compartilhar" põe um texto curto na área de transferência. Ele tem só os totais, **nunca** os sites visitados.

## Aviso de site de golpe

- A lista vem do repositório [bizu-golpes-br](https://github.com/marcaobigz/bizu-golpes-br), separado para qualquer pessoa poder denunciar sites sem mexer no navegador. O formato é o do uBlock Origin (`||site-falso.com.br^`), então a mesma lista serve para outros bloqueadores.
- `shield/scam-list.ts` (lógica pura, com teste) lê a lista e diz se um endereço é de um site denunciado, contando os subdomínios.
- `shield/scam-guard.ts` baixa a lista uma vez por dia e guarda em `golpes-br.txt` na pasta de dados. Sem internet, usa esse arquivo. `golpe-teste.invalid` está sempre bloqueado, para testar.
- Antes de cada página abrir, o `Shield` pergunta ao `ScamGuard`. Se for golpe, a página **nem é pedida** e o `TabManager` esconde a aba. A interface, que fica por baixo das páginas, mostra o aviso no lugar dela.
- O aviso é desenhado pela interface (não pela página), então um site não consegue imitar nem clicar nos botões dele. "Abrir mesmo assim" libera aquele site só até fechar o Bizu.
- **Denunciar golpe** (painel, seção Escudo): um formulário curto (tipo de golpe, onde chegou o link, texto opcional). O processo principal monta a denúncia com `buildScamReport()` (só o domínio da aba ativa, nunca o link inteiro) e manda para o receptor de denúncias anônimas do bizu-golpes-br (`SCAM_REPORT_ENDPOINT`, um Cloudflare Worker grátis). Ele abre a issue no lugar da pessoa, que **não precisa de conta no GitHub**. Quem tem conta pode usar o link "Denuncie por lá" (`scamReportUrl()`), que abre o formulário do GitHub já preenchido. Lá, um robô faz a triagem e uma pessoa decide se o site entra na lista.

## Arquivos principais

| Arquivo | O que faz |
| --- | --- |
| `src/main/main.ts` | Ponto de entrada: janela, atalhos, IPC e estatísticas |
| `src/main/tabs/tab-manager.ts` | Abas: criar, fechar, ativar, navegar |
| `src/main/tabs/url.ts` | Converte o que foi digitado em URL ou busca |
| `src/main/tabs/web-preferences.ts` | Configuração de segurança das páginas |
| `src/main/shield/shield.ts` | Escudo de anúncios e pausa por site |
| `src/main/shield/scam-list.ts` | Lê a lista de golpes e confere endereços |
| `src/main/shield/scam-guard.ts` | Baixa a lista de golpes e decide se mostra o aviso |
| `src/main/memory/memory.ts` | Memória por aba |
| `src/main/memory/sleep-policy.ts` | Decide quais abas dormem |
| `src/main/memory/settings.ts` | Preferências de memória e Modo PC fraco |
| `src/main/memory/settings-store.ts` | Lê e grava as preferências no disco |
| `src/main/savings/savings.ts` | Contas e textos do relatório de economia |
| `src/main/savings/savings-store.ts` | Lê e grava o relatório no disco |
| `src/preload/ui-preload.ts` | API `window.bizu` usada pela interface |
| `src/ui/` | HTML, CSS e TypeScript da interface |
