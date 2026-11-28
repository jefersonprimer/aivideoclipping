<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# AI Video Clipper

This contains everything you need to run your app locally.

## Run Locally

**Pré-requisitos:** Node.js 22+, FFmpeg/FFprobe e Python 3.10+.


1. Instale FFmpeg/FFprobe e Node.js 22+.
2. Crie o arquivo de configuração: `cp .env.example .env`.
3. Instale o app: `npm install`.
4. Instale o worker em ambiente Python isolado: `python3 -m venv .venv && . .venv/bin/activate && pip install -r worker/requirements.txt`.
5. Em um terminal, ative o mesmo ambiente e inicie o worker: `uvicorn app:app --app-dir worker --host 127.0.0.1 --port 8001`.
6. Em outro terminal, inicie o app: `npm run dev`.
7. Abra `http://localhost:3000`.

O worker usa Faster-Whisper em CPU/INT8 e OpenCV para rostos. Os cortes têm análise por regras locais. Piper e diarização Pyannote são opcionais; veja `docs/transcricao-e-cortes-ia.md` para instalá-los. A diarização habilita o foco inteligente por falante no modo 9:16, incluindo qualquer número de pessoas falando ao mesmo tempo; veja `docs/smart-reframe-split-screen.md`.
