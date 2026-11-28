# API REST e Eventos SSE

Todos os endpoints da aplicação estão expostos sob o prefixo `/api/v1` em `server.ts`.

## Saúde do Sistema

- `GET /api/v1/health`
  - Retorna `{ status: "ok", storageDriver: "local", aiWorkerConfigured: boolean, timestamp }`.

## Projetos

- `GET /api/v1/projects`
  - Lista projetos ordenados do mais recente ao mais antigo, enriquecidos com `media`, `clipsCount` e `latestJob`.
- `POST /api/v1/projects`
  - Corpo: `{ name, description?, language? }`. Cria diretórios do projeto em `./storage` e retorna `201 { project }`.
- `GET /api/v1/projects/:id`
  - Retorna `{ project, media, transcript, clips, jobs }`.
- `PATCH /api/v1/projects/:id`
  - Atualiza `name`, `description` ou `language`.
- `DELETE /api/v1/projects/:id`
  - Remove o projeto do banco local e apaga todos os arquivos associados em `./storage`.

## Upload e Mídia

- `POST /api/v1/projects/:id/upload`
  - Upload multipart direto (`campo: video`, até 500 MB) via Multer.
- `POST /api/v1/projects/:id/upload/init`
  - Inicia sessão de upload em blocos. Corpo: `{ filename, mimeType, sizeBytes }`. Retorna `201 { uploadId }`.
- `POST /api/v1/projects/:id/upload/chunk?uploadId=...`
  - Recebe bloco binário (`Content-Type: application/octet-stream`, até 10 MB por requisição; o frontend envia 4 MB por vez).
- `POST /api/v1/projects/:id/upload/complete`
  - Corpo: `{ uploadId }`. Finaliza o arquivo, executa FFprobe, extrai miniatura e retorna `201 { media }`.
- `POST /api/v1/projects/:id/import-url`
  - Corpo: `{ url }`. Valida a URL contra SSRF (apenas domínios públicos HTTP/HTTPS, bloqueando IPs privados/loopback), baixa o vídeo direto (ou via `yt-dlp` quando instalado localmente), executa FFprobe e retorna `201 { media }`.
- `POST /api/v1/projects/:id/demo-video`
  - Gera um vídeo MP4 de demonstração com fala sintetizada em português e forma de onda visual via FFmpeg.
- `GET /api/v1/media/:id`
  - Retorna metadados do arquivo de mídia.
- `GET /api/v1/media/:id/stream`
  - Faz streaming do vídeo original com suporte a cabeçalhos `Range` (`206 Partial Content`) para navegação instantânea no player.
- `DELETE /api/v1/media/:id`
  - Remove o arquivo de mídia original e seus derivados do disco.
- `GET /api/v1/thumbnails/:projectId/:filename`
  - Serve miniaturas `.jpg` com validação estrita de parâmetros e confinamento de caminho.

## Processamento e Progresso em Tempo Real

- `POST /api/v1/projects/:id/process`
  - Corpo: `{ targetClips, minDurationSec, maxDurationSec, aspectRatio, framingMode, subtitleStyle }`.
  - Cria um `ProcessingJob` e inicia o pipeline em segundo plano, retornando `202 { job }`.
- `GET /api/v1/jobs/:id`
  - Consulta o estado atual do job.
- `POST /api/v1/jobs/:id/cancel`
  - Solicita cancelamento cooperativo do job em execução.
- `GET /api/v1/jobs/:id/events`
  - Stream **Server-Sent Events (`text/event-stream`)** enviando atualizações JSON sempre que `status`, `progress` ou `message` mudam, com ping de keep-alive a cada 15 segundos.

## Transcrição

- `GET /api/v1/projects/:id/transcript`
  - Retorna a transcrição salva do projeto (`segments` com `start`, `end`, `text` e `words`).
- `PATCH /api/v1/projects/:id/transcript`
  - Corpo: `{ segments }`. Salva edições manuais de texto no banco e atualiza `storage/transcripts/<projectId>/transcript.json`, recalculando timestamps das palavras quando o número de palavras do segmento muda.

## Cortes e Renderização

- `GET /api/v1/projects/:id/clips` — Lista cortes do projeto.
- `GET /api/v1/clips/:id` — Retorna `{ clip, media, transcript }` para o editor.
- `PATCH /api/v1/clips/:id` — Atualiza `title`, `startTime`, `endTime`, `aspectRatio`, `framingMode` (`center` | `manual` | `split_screen`), `cropOffsetX`, `splitScreen` (offsets X/Y, zoom e inversão por pessoa) e `subtitleStyle` sem re-renderizar o vídeo.
- `POST /api/v1/clips/:id/detect-split-screen` — Extrai frames do intervalo do corte, detecta e rastreia as duas pessoas com IA, calcula keyframes suavizados e salva em `clip.splitScreen` definindo `framingMode = "split_screen"` e `aspectRatio = "9:16"`.
- `DELETE /api/v1/clips/:id` — Exclui o corte e seus arquivos renderizados/ASS/miniatura.
- `POST /api/v1/clips/:id/render` — Gera novo arquivo `.ass` a partir da transcrição/estilo atuais e renderiza o `.mp4` final via FFmpeg a partir do vídeo original intacto (incluindo composição `1080×1920` dinâmica no modo `split_screen`).
- `GET /api/v1/clips/:id/stream` — Streaming com suporte a `Range` do corte renderizado.
- `GET /api/v1/clips/:id/download` — Download do `.mp4` renderizado com cabeçalho `Content-Disposition: attachment`.

## Configurações

- `GET /api/v1/settings` — Retorna configurações padrão globais.
- `PATCH /api/v1/settings` — Atualiza `defaultLanguage`, `defaultAspectRatio`, `defaultFramingMode` e `defaultSubtitleStyle`.
