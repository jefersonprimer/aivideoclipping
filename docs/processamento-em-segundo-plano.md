# Processamento em Segundo Plano

O módulo `server/jobs.ts` garante que requisições HTTP nunca fiquem bloqueadas durante extrações de áudio, chamadas de IA ou renderizações FFmpeg.

## Máquina de Estados dos Jobs

Todo processamento segue os estados padronizados em `JobStatus`:

| Status | Percentual típico | Descrição |
| --- | --- | --- |
| `pending` | 0% | Trabalho criado e aguardando início. |
| `validating` | ~8% | Revalidação do arquivo no disco via `ffprobe`. |
| `transcribing` | 22% – 45% | Extração do áudio MP3 e transcrição com timestamps (ou reutilização). |
| `analyzing` | 45% – 56% | Seleção de momentos com IA (ou cortes visuais se vídeo sem áudio). |
| `generating` | ~68% | Limpeza do lote anterior e criação dos registros de `Clip`. |
| `rendering` | 70% – 96% | Geração de arquivos `.ass`, renderização MP4 e extração de miniaturas por corte. |
| `completed` | 100% | Todos os cortes prontos para edição e download. |
| `failed` | — | Falha registrada com mensagem detalhada em `job.error`. |
| `cancelled` | — | Interrompido pelo usuário via cancelamento cooperativo. |

## Comunicação em Tempo Real (SSE)

- Ao iniciar o processamento (`POST /api/v1/projects/:id/process`), o backend retorna `202 Accepted` imediatamente com o `job.id`.
- O frontend abre um `EventSource` em `GET /api/v1/jobs/:id/events`.
- Cada atualização de estado dispara `jobEmitter.emit("job:<id>", ...)` e envia um evento SSE ao navegador, mantendo a barra de progresso e as etapas atualizadas em tempo real.
- A conexão é encerrada automaticamente quando o job atinge `completed`, `failed` ou `cancelled`.

## Idempotência, Concorrência e Recuperação

- **Bloqueio de duplicidade**: se já existir um job ativo (não finalizado) para o mesmo `projectId`, `startProcessingJob()` retorna o job em andamento em vez de disparar um pipeline duplicado.
- **Cancelamento cooperativo**: `POST /api/v1/jobs/:id/cancel` adiciona o `jobId` a `cancelledJobIds`. Entre cada etapa do pipeline (e entre cada corte renderizado), `checkCancelled()` interrompe a execução de forma segura.
- **Recuperação após reinício**: ao carregar `storage/db.json` na inicialização, qualquer job que tenha ficado em estado intermediário por desligamento abrupto do servidor é marcado automaticamente como `failed` com aviso claro, evitando jobs presos em processamento eterno.
