# Plano: `remotty mcp` não trava atrás de um `wait_agent`

Estado: **implementado em `e9b051c`** (2026-11-30), como decidido abaixo. A
reprodução, que antes devolvia o `ping` só aos 4,1 s junto com o `wait_agent`,
agora devolve o `ping` aos 0,3 s, e o `cancelled` encerra a espera sem
resposta. Além dos testes do item 4, entrou `TestWaitsEndingTogetherAnswerWhole`:
os testes 1 e 2 não acusavam a remoção do mutex sob `-race`, porque nunca
escrevem duas respostas ao mesmo tempo, e este escreve oito de uma vez.
Data do plano: 2026-11-30.

## Sintoma

Um orquestrador chamou `wait_agent(@14, until=…, timeout_seconds=600)`. As
chamadas seguintes da mesma sessão (`read_screen`, `send_text`, `create_agent`)
ficaram minutos na fila. A mensagem urgente e a janela nova só saíram porque
alguém foi direto pelo tmux.

## Causa, medida

- `features/mcp/server.go:36-55`: `Serve` lê uma linha, roda `handleLine` até o
  fim e só então lê a próxima. Por isso um `wait_agent` segura o processo
  inteiro por até `maxWait` (600 s). O próprio código já avisa disso em
  `tools.go:106`.
- `server.go:62-63`: toda notificação é descartada, inclusive
  `notifications/cancelled`. Cancelar do lado do cliente não libera o servidor.
- Reproduzido no binário instalado, em tmux privado: mandei
  `wait_agent(timeout 4 s)`, depois um `ping`, depois `cancelled(requestId 1)`.
  O `ping` só voltou junto com o `wait_agent`, depois dos 4 s inteiros, e o
  cancelamento não adiantou nada.

## Decisão

### 1. Só o `wait_agent` sai do laço

Não vou despachar todo request numa goroutine. Fica assim:

- **`wait_agent` roda numa goroutine**: é a única ferramenta que bloqueia. Ela
  só lê a tela (`capture-pane`) e não muda nada.
- **As outras continuam em linha, na ordem de chegada**, como hoje. Todas
  levam milissegundos, e a mais lenta é o `send_text`, com uns 300 ms de
  `EnterDelay`.

Por que não paralelizar tudo:

| risco se tudo for paralelo | onde |
|---|---|
| `send_text` e depois `send_keys` na mesma janela trocam de ordem (o Enter cai antes da colagem) | o cliente pode mandar os dois na mesma rodada |
| dois `send_text` na mesma janela disputam o buffer `remotty-<id>` (`keys.go:57`): um `load-buffer` sobrescreve o outro antes do `paste-buffer` | `paste` |
| `create_folder`, `AddFolder` e `saveFolders` fazem leitura-modificação-escrita de `@remotty-folders`, e duas em paralelo perdem uma pasta | `folders.go:97` |

Corrigir isso pede uma fila por janela, um lock para as pastas e uma garantia
de ordem, que o `sync.Mutex` não dá. Tirar só o `wait_agent` do laço resolve o
incidente sem nada disso.

Ordem entre o `wait_agent` e um `send_text` que vem logo depois: a goroutine
fotografa a tela inicial (`before`) e o `send_text` pode chegar antes. Isso
não muda o resultado, porque uma linha que já estava na tela (o eco do prompt)
não conta, como hoje.

**Saída:** um `sync.Mutex` em volta do `enc.Encode`. As respostas podem sair
fora de ordem, o que o JSON-RPC permite: o cliente casa cada resposta pelo
`id`, e o SDK do MCP guarda um handler por `id`.

**EOF no stdin:** o `Serve` espera as goroutines em andamento
(`sync.WaitGroup`) e depois retorna. Essa espera mantém o
`TestWaitAgentReturnsTheAnswer`, que fecha o stdin logo depois de pedir, e é o
mesmo comportamento de hoje. Cliente morto com espera pendente deixa o
processo vivo até o timeout daquela espera, no máximo 600 s, e depois ele sai.

### 2. Atender a `notifications/cancelled`

- Guardar um mapa `id → cancel` (protegido por mutex), preenchido só para o
  `wait_agent`. A chave é o `id` em JSON compactado, porque o `requestId` pode
  ser número ou string.
- Ao receber `notifications/cancelled{requestId}`, chamar o `cancel` e apagar a
  entrada. A spec manda não responder a um request cancelado, então a
  goroutine descarta o resultado se o `ctx.Err() != nil`.
- `sessions.Tmux.Wait` ganha o `ctx` como primeiro parâmetro, e o
  `time.Sleep(WaitPoll)` vira um `select` entre `ctx.Done()` e
  `time.After(WaitPoll)`. Quem chama: `tools.go:110` e os 5 testes de
  `keys_test.go`, que passam a usar `context.Background()`.
- O `ctx` chega à ferramenta por um campo `ctx context.Context` com
  `json:"-"` em `args`. Com isso, as 14 entradas de `tools` não mudam de
  assinatura.

**Ainda não medido:** se o `TaskStop` do Claude Code e o envio da chamada para
background mandam mesmo a `notifications/cancelled`. O SDK manda quando o
`AbortSignal` da chamada aborta. Para medir: numa sessão de teste, registrar o
MCP como `sh -c 'tee -a /tmp/mcp-in.XXXX | remotty mcp'`, dar `TaskStop` num
`wait_agent` e procurar `"notifications/cancelled"` no arquivo. Se a
notificação não vier, o item 1 já basta: a goroutine esquecida faz um
`capture-pane` a cada 250 ms até o timeout e não bloqueia ninguém.

### 3. Teto curto no `wait_agent`: não

Com o item 1, um `wait_agent` longo não segura mais nenhuma outra chamada. Um
teto de 110 s só trocaria uma espera por várias chamadas seguidas, e o
servidor não ganharia nada com isso. Ficam o `maxWait = 600 s` e o default de
120 s. Na mesma mudança, sai o comentário de `tools.go:106` ("blocks every
other tool call"), que deixa de ser verdade.

Não medi o limite em que o Claude Code joga uma chamada para background. Se
esse limite incomodar o orquestrador, é ajuste do default dele, não do
servidor.

### 4. Testes (cada um visto vermelho antes)

Em `features/mcp/server_test.go`, com `io.Pipe` na entrada e na saída para ler
as respostas na hora em que saem:

1. **`TestReadScreenAnswersWhileWaitAgentWaits`**: manda
   `wait_agent(id 1, until "nunca-<rand>", timeout 30)` e depois
   `read_screen(id 2)`. A primeira resposta tem de ser a do `id 2` e chegar em
   menos de 1 s. No código atual ela leva 30 s, então o teste falha pelo prazo.
2. **`TestCancelledEndsWaitAgent`**, continuação do anterior: manda
   `notifications/cancelled{requestId:1}` e depois `ping(id 3)`. A próxima
   resposta tem de ser a do `id 3`, a do `id 1` nunca pode chegar, e depois de
   fechar o stdin o `Serve` retorna em menos de 1 s. O retorno rápido é a
   âncora positiva: prova que a goroutine morreu, e não só que ficou calada.
   Mutante para ver o vermelho: ignorar o `cancel`. O `Serve` então espera os
   30 s.
3. **`TestWaitStopsWhenCancelled`** em `features/sessions/keys_test.go`: `Wait`
   com o ctx já cancelado devolve `ctx.Err()` em menos de 1 s, com controle
   positivo: o mesmo `Wait` com `context.Background()` e `until` vindo da tela
   devolve `ready`.
4. Uma vez, à mão: `go test -race ./features/mcp/`. O `check.sh` não roda com
   `-race`, e a escrita concorrente no stdout é exatamente o que o race
   detector pega.

Gate: `./scripts/check.sh` termina em `== all green`.

### 5. Os ~30 processos `remotty mcp`: não é vazamento

Medido em 2026-11-30:

- 31 processos. **Todos** têm como pai um `claude` vivo, e todo `claude` dos
  mais antigos roda num pane do tmux (conferi 5 de 5). São as sessões
  abertas, uma por chat, e as de 329 000 s (3,8 dias) são as que estão
  abertas desde o boot.
- O stdin de cada um é um socket do `claude` pai. Sai certo em EOF:
  `printf ping | remotty mcp` responde e termina com exit 0. O `Serve` retorna
  `nil` em `io.EOF` (`server.go:48`).
- Juntos ocupam ~112 MB de RSS (~3,6 MB cada). 27 deles têm 0 s de CPU.
- **Não disputam nada**: não há lock de arquivo nem estado comum fora do
  servidor tmux, e cada chamada é um `exec tmux` curto. O único ponto
  compartilhado é a leitura-modificação-escrita de `@remotty-folders`, que já
  pode correr entre processos (e com o `serve`). Esse risco é anterior e não
  muda com o plano.

Nada a fazer aqui. Quem quiser menos processos fecha os chats antigos.

## Escopo do diff

`features/mcp/server.go` (laço, mutex do encoder, mapa de cancelamento,
WaitGroup), `features/mcp/tools.go` (o `ctx` em `args`, o comentário),
`features/sessions/keys.go` (`Wait` com `ctx`), testes. São uns 60 a 80 linhas,
sem dependência nova. Não precisa de README: o uso não muda.

ADR: não. A mudança é interna a um pacote, não muda contrato e volta com um
`git revert`.
