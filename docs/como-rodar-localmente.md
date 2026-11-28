# Como rodar o projeto localmente

Para usar o AI Video Clipper localmente, inicie o app web e o worker Python em terminais separados.

## Pré-requisitos

- Node.js 22 ou superior
- Python 3.10 ou superior
- FFmpeg e FFprobe instalados e disponíveis no `PATH`

## Instalação

Na raiz do projeto, instale as dependências do app:

```bash
npm ci
```

Se ainda não existir um arquivo `.env`, crie-o usando o exemplo:

```bash
cp .env.example .env
```

## Iniciar o worker Python

No primeiro terminal, ainda na raiz do projeto, crie e ative um ambiente virtual e instale as dependências:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r worker/requirements.txt
```

Com o ambiente virtual ativo, inicie o worker:

```bash
uvicorn app:app --app-dir worker --host 127.0.0.1 --port 8001
```

Mantenha esse terminal aberto enquanto usar o app.

## Iniciar o app web

Abra um segundo terminal na raiz do projeto e execute:

```bash
npm run dev
```

Acesse [http://localhost:3000](http://localhost:3000). Mantenha os dois processos rodando durante o uso.

## Primeiro uso e recursos opcionais

O worker baixa o modelo Faster-Whisper na primeira transcrição, então essa etapa pode demorar. Por padrão, o processamento usa CPU e a análise de cortes usa regras locais; não é necessária uma chave de API.

Piper (voz), Ollama (análise semântica) e Pyannote (diarização de falantes) são opcionais e exigem configuração adicional. Consulte [Transcrição e cortes com IA](transcricao-e-cortes-ia.md) para detalhes.
