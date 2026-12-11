# Segurança

Um navegador abre páginas que ninguém controla. A regra mais importante do projeto é: **um site nunca pode alcançar o computador da pessoa**.

## Regras para as abas (páginas visitadas)

Definidas em `src/main/tabs/web-preferences.ts` e verificadas pelo teste `test/web-preferences.test.ts`:

| Opção | Valor | Por quê |
| --- | --- | --- |
| `sandbox` | `true` | O processo da página fica preso na sandbox do Chromium |
| `contextIsolation` | `true` | O JavaScript da página não enxerga o do Electron |
| `nodeIntegration` | `false` | A página não tem acesso ao Node.js (arquivos, comandos) |
| `webviewTag` | `false` | A página não pode criar `<webview>` |
| `webSecurity` | `true` | Mantém a política de mesma origem |
| `preload` | só os do escudo | A API `window.bizu` existe só na interface (veja abaixo) |

### Os preloads do escudo

As páginas recebem dois preloads pequenos, registrados na sessão pelo escudo, e nada além deles:

- o do Ghostery (`@ghostery/adblocker-electron-preload`), que pede o CSS que esconde anúncios;
- o nosso, `src/preload/shield-preload.ts`, que pede os scriptlets e os roda antes dos scripts do site. Sem isso o YouTube lê os anúncios antes de o bloqueio chegar.

Os dois rodam num mundo isolado, dentro da sandbox, sem Node e sem `contextBridge.exposeInMainWorld`: o site não ganha nenhuma função nova. Cada um usa só o seu canal de IPC, que devolve regras das listas públicas de bloqueio e confere o tipo dos argumentos (o nosso também confere se quem pediu é a página principal da aba).

Além disso:

- `app.enableSandbox()` liga a sandbox para todos os processos.
- O processo principal só aceita mensagens IPC vindas da interface (`fromUi()` em `main.ts`) e confere o tipo de cada argumento.
- As abas só abrem `http:`, `https:` e `about:blank`. `file:` e `javascript:` digitados viram busca.
- `window.open` e links com `target=_blank` viram uma aba nova controlada pelo `TabManager`.
- A interface tem uma Content Security Policy que só permite scripts do próprio app.

## Se você precisa mudar alguma dessas regras

Abra uma issue explicando o motivo **antes** de programar. PRs que afrouxam estas regras sem discussão não entram.

Referência: [checklist de segurança do Electron](https://www.electronjs.org/docs/latest/tutorial/security).
