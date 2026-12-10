# Como contribuir com o Bizu

Obrigado pelo interesse! 💡 Este guia é pensado para quem nunca contribuiu com um projeto open source. Se travar em qualquer passo, pergunte na própria issue: não existe pergunta boba aqui.

*English speakers: issues and pull requests in English are welcome too.*

## 1. Escolha uma tarefa

1. Veja as issues com o rótulo [`good first issue`](https://github.com/marcaobigz/bizu-browser/labels/good%20first%20issue).
2. Comente na issue algo como "Quero fazer esta". Assim ninguém faz a mesma coisa ao mesmo tempo.
3. Se a ideia for sua e ainda não tiver issue, abra uma antes de programar, para combinarmos o caminho.

## 2. Prepare o ambiente

Você precisa do [Node.js](https://nodejs.org/) 22+ e do [Git](https://git-scm.com/).

```bash
# 1. Faça um fork pelo botão "Fork" no GitHub e clone o SEU fork
git clone https://github.com/SEU-USUARIO/bizu-browser.git
cd bizu-browser
npm install

# 2. Crie uma branch para a sua mudança
git checkout -b corrige-botao-voltar

# 3. Rode o navegador e os testes
npm start
npm test
```

## 3. Faça a mudança

- Mantenha o PR **pequeno e focado** em uma coisa só. PRs pequenos são revisados mais rápido.
- Siga o estilo do código ao redor (2 espaços, TypeScript estrito).
- Se mudou uma regra de negócio, **adicione ou atualize um teste** em `test/`.
- Comentários e textos da interface em português. Nomes de variáveis e funções em inglês.

### Regras de segurança (não negociáveis)

Leia [docs/SEGURANCA.md](docs/SEGURANCA.md). Resumindo: sites visitados **nunca** podem ter acesso ao Node.js. Se o teste `test/web-preferences.test.ts` falhar, a mudança não entra.

## 4. Abra o pull request

```bash
git add .
git commit -m "Corrige o botão voltar quando a aba é nova"
git push origin corrige-botao-voltar
```

Depois abra o PR no GitHub. O modelo de PR vai pedir:

- o que mudou e por quê;
- o número da issue (`Closes #12`);
- como você testou.

O CI roda os testes no Windows e no Linux. Se algo falhar, dá para ver o motivo clicando em "Details".

## 5. Revisão

Respondo PRs e issues em até 48 horas. Posso pedir ajustes: isso é normal e faz parte do processo. Quando o PR entra, seu nome aparece nas notas da próxima versão. 🎉

## Pode usar IA?

Pode. Este projeto também é feito com ajuda de IA. A regra é a mesma para todo mundo: **você precisa entender e saber explicar o código que envia**, e ele precisa ter testes quando fizer sentido.

## Outras formas de ajudar

- **Testar sites:** use o Bizu nos sites que você visita e abra uma issue de [site quebrado](https://github.com/marcaobigz/bizu-browser/issues/new?template=site-quebrado.yml) se algo não funcionar.
- **Traduções:** issues com o rótulo [`tradução`](https://github.com/marcaobigz/bizu-browser/labels/tradu%C3%A7%C3%A3o).
- **Documentação:** issues com o rótulo [`documentação`](https://github.com/marcaobigz/bizu-browser/labels/documenta%C3%A7%C3%A3o).
- **Ideias:** abra uma issue de [ideia](https://github.com/marcaobigz/bizu-browser/issues/new?template=ideia.yml).

## Código de conduta

Ao participar, você concorda com o nosso [Código de Conduta](CODE_OF_CONDUCT.md).
