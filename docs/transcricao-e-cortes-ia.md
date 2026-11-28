# Providers locais de IA

O backend depende de contratos de providers em `server/providers.ts`, mantendo as regras de negócio separadas da tecnologia que executa cada tarefa. Nenhuma chave de API é necessária para iniciar o app.

## Transcrição

`localTranscriptionProvider` envia o caminho do áudio ao worker configurado por `AI_WORKER_URL`. O worker usa Faster-Whisper com CPU/INT8 por padrão (`WHISPER_MODEL`, `WHISPER_COMPUTE_TYPE`, `AI_CPU_THREADS`) e retorna segmentos e timestamps por palavra. A transcrição permanece salva e reutilizável no armazenamento atual.

## Seleção de cortes

`rulesContentAnalysisProvider` pontua segmentos por tamanho, pontuação e expressões de impacto, combina segmentos adjacentes até atingir a duração solicitada e remove sobreposições. Funciona sem rede, sem Ollama e sem credenciais. É uma heurística revisável, não uma avaliação semântica de um LLM.

## Visão

`localVisionProvider` envia os frames amostrados ao worker. OpenCV Haar cascades localiza até dois rostos; a lógica atual converte as caixas em tracks suavizados para Smart Reframe/Split Screen. A detecção pode ser menos precisa que modelos modernos, especialmente com rostos pequenos, de perfil ou parcialmente ocultos.

## Falantes e voz

Pyannote é uma opção de diarização ativada por `SPEAKER_DIARIZATION_ENABLED=true`. Instale `worker/requirements-diarization.txt`, aceite os termos de `pyannote/speaker-diarization-community-1` no Hugging Face e configure `HF_TOKEN` e `PYANNOTE_MODEL`. Se a dependência ou o modelo não estiver disponível, o processamento segue sem rótulos de falante. Os rótulos são gravados nos segmentos e alimentam o enquadramento adaptativo por falante.

O TTS Piper é opcional. Configure `PIPER_VOICE` com um modelo de voz pt-BR e `PIPER_BIN` se o executável não for `piper`. A rota de vídeo de demonstração retorna uma mensagem clara se o serviço/voz não estiver instalado. Verifique as licenças do código, dos modelos e das vozes antes do uso comercial.

## Ollama

Para análise semântica local, configure `CONTENT_ANALYSIS_PROVIDER=ollama`, `OLLAMA_URL` e `OLLAMA_MODEL` depois de instalar um modelo compatível no Ollama. Se o serviço falhar ou retornar JSON inválido, o provider volta automaticamente à análise por regras.

## Instalação do worker

```bash
python -m pip install -r worker/requirements.txt
uvicorn app:app --app-dir worker --host 127.0.0.1 --port 8001
```

Defina `AI_WORKER_URL=http://127.0.0.1:8001` no backend. O primeiro uso baixa o modelo Faster-Whisper escolhido do Hugging Face; dimensione o modelo e `AI_CPU_THREADS` conforme CPU/RAM da VPS. O worker mantém o modelo carregado em cache e limita por padrão a um job de modelo (`AI_MAX_MODEL_JOBS=1`). Para expô-lo fora do loopback, proteja a rede e restrinja os caminhos de arquivos acessíveis.
