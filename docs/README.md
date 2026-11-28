# Documentação — AI Video Clipper

Bem-vindo à documentação técnica do **AI Video Clipper**, uma plataforma web para transformar vídeos longos em cortes verticais e horizontais com transcrição automática, seleção inteligente de momentos, legendas dinâmicas e exportação em MP4.

## Índice

### Visão Geral e Infraestrutura
- [Arquitetura e Desenvolvimento Local](./arquitetura-e-desenvolvimento.md) — Stack atual, estrutura de diretórios, pré-requisitos e plano de evolução.
- [API REST e Eventos SSE](./api-rest-e-sse.md) — Contratos de endpoints `/api/v1/*`, formatos de requisição/resposta e streaming de progresso.

### Documentação por Funcionalidade
- [Upload e Armazenamento Local](./upload-e-armazenamento.md) — Envio em blocos de 4 MB, validação com FFprobe, streaming com suporte a `Range` e abstração `StorageDriver`.
- [Transcrição e Seleção de Cortes com IA](./transcricao-e-cortes-ia.md) — Extração de áudio, timestamps por palavra, heurística de ganchos/conclusão, retries e suporte a vídeos sem áudio.
- [Processamento em Segundo Plano](./processamento-em-segundo-plano.md) — Pipeline assíncrono, máquina de estados dos jobs, SSE e cancelamento cooperativo.
- [Editor de Cortes e Legendas ASS](./editor-de-cortes-e-legendas.md) — Edição não destrutiva, timeline interativa, prévia em tempo real, enquadramento (`9:16`, `1:1`, `16:9`) e renderização com `libass`.
- [Smart Reframe — Tela Dividida 9:16](./smart-reframe-split-screen.md) — Detecção e rastreamento de duas pessoas, suavização de movimentos, ajustes manuais e composição empilhada no FFmpeg.
