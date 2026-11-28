# Arquitetura e Desenvolvimento Local

O projeto usa TypeScript, Express, React/Vite, FFmpeg e uma camada de providers locais. O backend Express mantém API REST, SSE, armazenamento e orquestração; um worker Python opcional hospeda Faster-Whisper e OpenCV. A seleção de cortes usa heurísticas locais no backend. Não há dependência obrigatória de chave de API.

```text
React + Vite → Express API/jobs → FFmpeg + provider contracts
                                     └→ Python worker: Faster-Whisper / OpenCV / Piper opcional
```

## Providers

`server/providers.ts` define `TranscriptionProvider`, `SpeakerProvider`, `ContentAnalysisProvider`, `VisionProvider` e `TextToSpeechProvider`. Hoje há adapters locais para transcrição, visão e TTS, e análise de conteúdo por regras. Isso permite trocar a implementação sem acoplar rotas e pipeline ao SDK de um fornecedor. A diarização Pyannote é um ponto de extensão ainda não conectado ao pipeline.

## Pré-requisitos

- Node.js 22+, FFmpeg e FFprobe.
- Para transcrição/detecção visual: Python 3.10+, pacotes de `worker/requirements.txt`, worker disponível em `AI_WORKER_URL`.
- `WHISPER_MODEL` (padrão `small`), `WHISPER_COMPUTE_TYPE` (padrão `int8`) e `AI_CPU_THREADS` (padrão `4`).
- Piper TTS é opcional: configure `PIPER_VOICE` e opcionalmente `PIPER_BIN`.

Consulte `docs/transcricao-e-cortes-ia.md` para iniciar o worker e entender limitações dos modelos locais.
