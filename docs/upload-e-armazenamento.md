# Upload e Armazenamento Local

## Upload em Blocos (*Chunked Upload*)

Para suportar vídeos longos (até **500 MB**) mesmo atrás de proxies reversos que limitam requisições HTTP individuais (como o limite de 32 MB do Cloud Run), o envio padrão utiliza três etapas:

1. **Inicialização (`POST /upload/init`)**:
   - Valida extensão (`.mp4`, `.mov`, `.webm`, `.mkv`, `.m4v`), tipo MIME (`video/*`) e tamanho (`1 B` até `500 MB`).
   - Cria os diretórios do projeto e reserva o arquivo destino em `storage/originals/<projectId>/`.
2. **Transferência de Blocos (`POST /upload/chunk`)**:
   - O frontend (`src/lib/api.ts`) fatia o arquivo com `file.slice()` em blocos de **4 MB** e envia cada parte como `application/octet-stream`.
   - O servidor controla `writtenBytes` por sessão para garantir que o total nunca ultrapasse 500 MB.
3. **Finalização e Análise (`POST /upload/complete`)**:
   - Executa `probeVideo()` com `ffprobe` para extrair `durationSec`, `width`, `height`, `fps`, `videoCodec`, `audioCodec` e `hasAudio`.
   - Extrai uma miniatura inicial com `ffmpeg` em `storage/thumbnails/<projectId>/`.
   - Registra a entidade `MediaFile` no projeto.

## Importação por Link de Vídeo (`POST /import-url`)

O usuário também pode colar a URL de um vídeo diretamente no Dashboard ou dentro de um projeto (`VideoSourceDropzone.tsx`):
- **Links diretos**: arquivos `.mp4`, `.mov`, `.webm`, `.mkv` via HTTP/HTTPS, além de links públicos do Google Drive e Dropbox normalizados automaticamente.
- **Links de plataformas sociais (YouTube, Vimeo, TikTok, Instagram, Twitch, X)**: utilizam `yt-dlp` automaticamente caso o binário esteja disponível no `PATH` do servidor (`server/urlImporter.ts`).
- **Proteção contra SSRF (`server/urlImporter.ts`)**: valida protocolo (`http:` / `https:`), bloqueia IPs literais, `localhost` e domínios internos, resolve DNS bloqueando faixas privadas/loopback/link-local em todos os saltos de redirecionamento e limita o download a `500 MB`.

### Por que links do YouTube/TikTok/Instagram não funcionam no preview em nuvem?

1. **Dependência do `yt-dlp`**: páginas web retornam HTML em vez de um stream de vídeo direto, exigindo o extrator `yt-dlp` para resolver o vídeo e o áudio e mesclá-los em MP4 (`--merge-output-format mp4 --max-filesize 500M`). O container de preview em nuvem não inclui o `yt-dlp`.
2. **Bloqueio de IP de datacenter (antibot)**: plataformas como o YouTube bloqueiam requisições de download originadas de IPs de servidores em nuvem (como Google Cloud Run) exigindo verificação de login (*"Sign in to confirm you're not a bot"*).

### Como usar no ambiente local (Ubuntu)

Ao executar o projeto localmente no seu computador (IP residencial), instale o `yt-dlp`:

```bash
pipx install yt-dlp
# ou
sudo apt install yt-dlp
```

Com o `yt-dlp` no `PATH`, o backend o detecta automaticamente ao receber links dessas plataformas. Enquanto estiver no preview em nuvem, utilize **links diretos** (`.mp4`, `.mov`, `.webm`), **Google Drive/Dropbox público**, **upload de arquivo local** (até 500 MB) ou o botão **Gerar Vídeo de Demonstração**.

## Estrutura do Diretório `./storage`

Todos os ativos ficam organizados por tipo e por `projectId`:

```
storage/
├── db.json                        # Persistência atômica (gravada via .tmp + rename)
├── originals/<projectId>/         # Vídeo original preservado sem alterações
├── audio/<projectId>/             # Faixa de áudio extraída (MP3 16 kHz mono / WAV demo)
├── transcripts/<projectId>/       # transcript.json com segmentos e palavras
├── subtitles/<projectId>/         # Arquivos .ass gerados por corte
├── clips/<projectId>/             # Vídeos finais renderizados (.mp4)
└── thumbnails/<projectId>/        # Miniaturas (.jpg) do vídeo original e dos cortes
```

## Camada `StorageDriver` e Segurança de Caminhos

Em `server/storage.ts`, a classe `LocalStorageDriver` centraliza todas as operações de disco:
- `ensureProjectDirs(projectId)`
- `resolveSafePath(relativePath)`
- `saveBuffer(relativePath, buffer)`
- `getFilePath(relativePath)`
- `fileExists(relativePath)`
- `deleteFile(relativePath)`
- `deleteProjectFiles(projectId)`

### Proteções Aplicadas
- **Confinamento de caminho**: todo caminho relativo é normalizado com `path.resolve` e validado para garantir que permaneça estritamente dentro de `rootDir + path.sep`, bloqueando *path traversal*.
- **Preservação do original**: edições, cortes e renderizações nunca sobrescrevem o arquivo em `originals/`.
- **Streaming eficiente**: a entrega de vídeo (`/stream` e `/download`) lê cabeçalhos `Range` e responde com `206 Partial Content`, permitindo avançar ou retroceder na linha do tempo sem baixar o arquivo inteiro primeiro.
