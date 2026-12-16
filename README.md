<div align="center">

# 💡 Bizu

<sub>by <b>BigZ Studio</b></sub>

**O navegador sem anúncios que mostra quanta memória cada aba está usando.**

[![CI](https://github.com/marcaobigz/bizu-browser/actions/workflows/ci.yml/badge.svg)](https://github.com/marcaobigz/bizu-browser/actions/workflows/ci.yml)
[![Licença: MPL-2.0](https://img.shields.io/badge/licen%C3%A7a-MPL--2.0-brightgreen.svg)](LICENSE)
[![Good first issues](https://img.shields.io/github/issues/marcaobigz/bizu-browser/good%20first%20issue?label=good%20first%20issues&color=7057ff)](https://github.com/marcaobigz/bizu-browser/labels/good%20first%20issue)

[Português](#o-que-é) · [English](#in-english)

</div>

> ⚠️ **Fase inicial (0.0.x).** O Bizu ainda é um protótipo. Dá para navegar, mas ainda não é um navegador para o dia a dia. A primeira versão pública (0.1) está no [roadmap](ROADMAP.md).

## O que é

*Bizu*, na gíria brasileira, é aquela dica esperta que resolve o problema. O Bizu é um navegador leve e de código aberto, feito com [Electron](https://www.electronjs.org/) e TypeScript. Ele usa o mesmo motor do Chrome, então os sites funcionam igual, mas:

- 🛡️ **Bloqueia anúncios e rastreadores de forma nativa**, sem extensão e sem depender do Manifest V3. O bloqueio usa o motor do [Ghostery](https://github.com/ghostery/adblocker), compatível com as listas do EasyList e do uBlock Origin.
- 📊 **Mostra a memória (RAM) de cada aba** direto na barra de abas, além do total do navegador.
- 💤 **Adormece abas paradas**, tem limite de RAM e um **Modo PC fraco** para computadores com 4 GB.
- 📈 **Relatório de economia**: quantos anúncios bloqueou, quantos MB você deixou de baixar e quanta RAM foi liberada, com um botão para copiar e compartilhar.
- 🚨 **Avisa antes de abrir site de golpe**: usa a [Bizu Golpes BR](https://github.com/marcaobigz/bizu-golpes-br), uma lista aberta de sites falsos de Pix, boleto, banco e loja feita pela comunidade.
- 🧹 **Não tem cripto, não tem IA empurrada e não coleta seus dados.**

## Recursos

| Recurso | Situação |
| --- | --- |
| Abas, barra de endereço, voltar/avançar/recarregar | ✅ Funciona |
| Escudo: bloqueio de anúncios e rastreadores | ✅ Funciona |
| Desligar o escudo em um site | ✅ Funciona |
| Bloquear avisos de cookies e irritações (liga e desliga no painel) | ✅ Funciona |
| Memória por aba e total | ✅ Funciona |
| Abas adormecidas e limite de RAM | ✅ Funciona |
| Modo PC fraco | ✅ Funciona |
| Relatório de economia (com botão de compartilhar) | ✅ Funciona |
| Aviso de site de golpe (lista Bizu Golpes BR) | ✅ Funciona |
| Botão para denunciar um site como golpe | ✅ Funciona |
| Favoritos (com importação do Chrome/Edge), histórico e downloads | ✅ Funciona |
| Grupos de abas, abas fixadas, abas verticais, buscar nas abas | ✅ Funciona |
| Restaurar abas ao abrir e reabrir aba fechada | ✅ Funciona |
| Tradução de páginas offline (inglês, espanhol, francês, alemão, italiano → português) | ✅ Funciona |
| Escolher o buscador (DuckDuckGo, Google, Bing, Brave) | ✅ Funciona |
| Sugestões do histórico e dos favoritos na barra de endereço | ✅ Funciona |
| Login nos sites do Google | 🧪 Em teste |

## Como rodar

Você precisa do [Node.js](https://nodejs.org/) 22 ou mais novo.

```bash
git clone https://github.com/marcaobigz/bizu-browser.git
cd bizu-browser
npm install
npm start
```

> **Windows:** se o PowerShell mostrar um erro dizendo que a execução de scripts foi desabilitada, use `npm.cmd install` e `npm.cmd start`, ou rode uma vez `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` e abra o terminal de novo. Isso libera scripts como o do npm só para o seu usuário.

Outros comandos:

```bash
npm test          # roda os testes
npm run dist:win  # gera o instalador para Windows (pasta release/)
```

Na primeira vez que abre, o escudo baixa as listas de bloqueio. Depois elas ficam guardadas no computador.

### Atalhos

| Atalho | Ação |
| --- | --- |
| `Ctrl+T` | Nova aba |
| `Ctrl+Shift+T` | Reabrir a última aba fechada |
| `Ctrl+W` | Fechar aba |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Próxima / anterior aba |
| `Ctrl+1` a `Ctrl+9` | Ir para a aba 1 a 8 (9 = última) |
| `Ctrl+Shift+A` | Buscar nas abas |
| `Ctrl+L` | Ir para a barra de endereço |
| `Ctrl+R` ou `F5` | Recarregar |
| `Alt+←` / `Alt+→` | Voltar / avançar |
| `Ctrl+F` | Procurar na página |
| `Ctrl+D` | Favoritar |
| `Ctrl+H` / `Ctrl+J` | Histórico / downloads |
| `Ctrl+Shift+Y` | Traduzir a página |
| `Ctrl` `+` / `-` / `0` | Zoom |
| Botão do meio do mouse na aba | Fechar aba |

## Quer ajudar?

Contribuições são muito bem-vindas, inclusive de quem está começando! 💛

- Procure as issues com o rótulo [**good first issue**](https://github.com/marcaobigz/bizu-browser/labels/good%20first%20issue). Cada uma explica o contexto, os arquivos envolvidos e quando está pronta.
- Leia o [guia de contribuição](CONTRIBUTING.md).
- Achou um site que quebrou ou um anúncio que passou? Abra uma issue de [site quebrado](https://github.com/marcaobigz/bizu-browser/issues/new?template=site-quebrado.yml).

Também dá para ajudar sem programar: traduções, testes em sites brasileiros, documentação e denunciando sites de golpe na [Bizu Golpes BR](https://github.com/marcaobigz/bizu-golpes-br).

## Como o código é organizado

```
src/
  main/            processo principal (Node.js)
    tabs/          abas, barra de endereço e segurança das páginas
    shield/        escudo (bloqueio de anúncios)
    memory/        painel de memória, abas adormecidas e Modo PC fraco
    savings/       relatório de economia
    history/ bookmarks/ downloads/   histórico, favoritos e downloads
    translate/     tradução offline (Bergamot)
    menus/ prefs/ storage/           menus, ajustes e gravação de arquivos
  preload/         ponte segura entre a interface e o processo principal
  ui/              interface do navegador (HTML, CSS e TypeScript)
test/              testes automatizados
docs/              arquitetura e segurança
```

Mais detalhes em [docs/ARQUITETURA.md](docs/ARQUITETURA.md) e [docs/SEGURANCA.md](docs/SEGURANCA.md).

## Sobre o uso de IA

Este projeto é desenvolvido com ajuda de IA (Claude Code). Todo código passa por revisão humana e por testes automáticos antes de entrar.

## Licença

[Mozilla Public License 2.0](LICENSE). Você pode usar, estudar, modificar e distribuir o Bizu. Se alterar arquivos do projeto e distribuir, publique essas alterações.

---

## In English

**Bizu** (Brazilian slang for *a smart tip*, by BigZ Studio) is a lightweight, open source desktop browser built with Electron and TypeScript. It blocks ads and trackers natively (Ghostery's adblocker engine, compatible with EasyList and uBlock Origin lists), shows the RAM used by each tab right in the tab strip, and ships with no crypto, no forced AI and no telemetry.

It is at an early prototype stage. Windows and Linux come first. Contributions are welcome: check the [good first issues](https://github.com/marcaobigz/bizu-browser/labels/good%20first%20issue) and the [contributing guide](CONTRIBUTING.md). Issues and PRs in English are fine.
