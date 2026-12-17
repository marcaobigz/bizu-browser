# Roadmap

Cada fase só começa quando a anterior cumpre o seu "portão". Os prazos são estimativas para uma pessoa com 15 a 20 horas por semana.

## Fase 0: Fundação (dezembro de 2026) ← estamos aqui

- [x] Repositório público com licença, guia de contribuição e modelos de issue
- [x] Janela com abas, barra de endereço, voltar, avançar e recarregar
- [x] Escudo: bloqueio de anúncios e rastreadores com o motor do Ghostery
- [x] Desligar o escudo por site
- [x] Memória por aba na barra de abas
- [x] Testes automáticos e CI no Windows e no Linux
- [x] Issues para iniciantes abertas

**Portão:** o navegador abre e navega no Windows e no Linux, com o escudo ligado.

## Fase 1: Versão 0.1 (março de 2027)

- [x] Abas adormecidas depois de alguns minutos sem uso
- [x] Limite de RAM definido pelo usuário
- [x] Painel de memória com as abas que mais gastam
- [ ] Contador de anúncios bloqueados com total desde a instalação
- [ ] Favoritos, histórico e downloads básicos
- [ ] Interface em português e inglês
- [ ] Instalador para Windows e AppImage para Linux gerados pelo CI
- [ ] Atualização automática pelo GitHub Releases

**Portão:** abre os 50 sites mais acessados do Brasil sem quebrar, bloqueia anúncios no YouTube e nos grandes portais e, com 20 abas abertas, fica abaixo do limite de RAM escolhido.

## Fase 2: Beta (junho de 2027)

- [ ] Relatório de economia (anúncios, RAM e dados poupados) com cartão para compartilhar
- [ ] Lista brasileira contra golpes de Pix, boleto e lojas falsas (repositório próprio)
- [ ] Abas verticais, espaços e tela dividida
- [ ] Benchmark público de RAM e velocidade a cada versão

## Fase 3: Versão 1.0 (dezembro de 2027)

- [x] Modo PC fraco para computadores com 4 GB (primeira versão já entrou na 0.1)
- [ ] IA opcional, desligada por padrão, com provedor à escolha do usuário
- [ ] Assinatura de código no Windows

## Bizu próprio: fork do Chromium (em paralelo)

O Bizu vai ganhar uma versão própria sobre o [ungoogled-chromium](https://github.com/ungoogled-software/ungoogled-chromium). A versão Electron continua sendo a principal até o fork provar que é melhor e que conseguimos mantê-lo atualizado.

- [x] Protótipo sem compilar: painel de RAM, abas adormecidas, aviso de golpe e escudo como extensões
- [ ] Escudo sem perda de velocidade (no protótipo, as extensões custam 18% no Speedometer 3.1)
- [ ] Primeira compilação no Windows, sem mudar nada
- [ ] Nome, ícone, visual e recursos do Bizu
- [ ] Escudo nativo em Rust, com o [adblock-rust](https://github.com/brave/adblock-rust) do Brave
- [ ] Instalador, atualização automática e rotina para acompanhar as versões do Chromium

**Portão:** com os mesmos 8 sites, até 1.050 MB de RAM e pelo menos 21,5 no Speedometer 3.1, no mesmo PC em que o protótipo foi medido. Antes de lançar, duas atualizações seguidas do Chromium feitas em dia.

**Por que não reescrever tudo em Rust?** O peso está nas páginas e no motor do Chromium, que é C++. Rust entra onde ajuda, começando pelo escudo.

## Fora do escopo por enquanto

macOS, Android, sincronização entre dispositivos, gerenciador de senhas próprio, Netflix e Spotify (exigem licença de DRM) e suporte completo a extensões da Chrome Web Store.
