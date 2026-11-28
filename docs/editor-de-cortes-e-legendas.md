# Editor de Cortes e Legendas ASS

O `ClipEditorView` (`src/features/editor/ClipEditorView.tsx`) é um estúdio independente focado em edição não destrutiva: todas as alterações são salvas como metadados (`Clip` e `Transcript`) e o arquivo MP4 final é renderizado novamente a partir do vídeo original sem perdas por recompressão sucessiva.

## Recursos do Editor

### 1. Pré-visualização ao Vivo vs. MP4 Renderizado
- **Prévia ao Vivo**: reproduz diretamente o vídeo original (`/api/v1/media/:id/stream`) confinado à janela `[startTime, endTime]`, aplicando em tempo real:
  - Corte visual na proporção selecionada (`9:16`, `1:1` ou `16:9`).
  - Deslocamento horizontal (`object-position`) para enquadramento manual.
  - Composição dupla sincronizada no modo **Tela Dividida** (pessoa superior e pessoa inferior acompanhando os keyframes suavizados de movimento e ajustes manuais de X, Y e zoom).
  - Sobreposição de legendas sincronizadas por palavra refletindo instantaneamente mudanças de fonte, cor, destaque, caixa de fundo, maiúsculas e posição.
- **MP4 Renderizado**: alterna o player para o arquivo já exportado pelo FFmpeg (`/api/v1/clips/:id/stream`).

### 2. Timeline Interativa
- Exibe a duração completa do vídeo original e destaca a janela ativa do corte.
- Permite clicar em qualquer ponto para mover a agulha (*playhead*) e arrastar diretamente as alças de **Início** e **Fim** (ou ajustar numericamente em segundos no inspetor).

### 3. Enquadramento e Proporções
Em `server/ffmpeg.ts` (`renderClipVideo`), o filtro de recorte adapta automaticamente o vídeo de origem às dimensões de saída:
- `9:16` → `1080×1920` (Shorts, Reels, TikTok)
- `1:1` → `1080×1080` (Feed quadrado)
- `16:9` → `1920×1080` (Horizontal)

Modos de enquadramento:
- **Centralizado (`center`)**: `cropOffsetX = 0.5`.
- **Posição Manual (`manual`)**: `cropOffsetX` ajustável de `0%` (esquerda) a `100%` (direita), útil para centralizar o apresentador em vídeos horizontais convertidos para vertical.
- **Tela Dividida (`split_screen`)**: módulo dedicado em `server/splitScreen.ts` para vídeos horizontais com duas pessoas:
  1. Amostra frames ao longo do intervalo `[startTime, endTime]` e detecta os dois rostos/cabeças com IA (`gemini-4-hydrogen` com fallback `gemini-3.1-flash-lite`).
  2. Mantém a identidade contínua de cada pessoa entre frames via distância euclidiana de centróides, interpola eventuais oclusões e aplica *deadzone* + suavização exponencial bidirecional (EMA sem atraso) para evitar saltos bruscos.
  3. Protege a margem superior da cabeça (*headroom*) e calcula recortes dinâmicos individuais em proporção `9:8`, compondo ambos via FFmpeg `filter_complex` (`split`, `crop`, `scale=1080:960`, `vstack=inputs=2`) em `1080×1920` com áudio original sincronizado (`-shortest`).
  4. Permite inverter superior/inferior e ajustar manualmente **Posição X**, **Posição Y** e **Zoom** para cada pessoa antes de renderizar.

### 4. Sistema de Legendas ASS (`libass`)
A função `generateAssContent()` em `server/ffmpeg.ts` gera arquivos `.ass` (SubStation Alpha v4+) compatíveis com o filtro `ass` do FFmpeg:
- **Presets incluídos (`SUBTITLE_PRESETS`)**:
  - *Destaque Virais*: caixa alta, branco com destaque amarelo palavra por palavra.
  - *Minimalista*: texto limpo com destaque índigo.
  - *Caixa Escura*: fundo sólido semitransparente para alto contraste.
  - *Clássico Amarelo*: bloco contínuo sem destaque por palavra.
- **Sincronização por palavra**: agrupa falas em blocos curtos (3 palavras em `9:16`, 6 palavras em `16:9`) e emite eventos `Dialogue` com tags `{\c&H...&\fscx108\fscy108}` destacando exatamente a palavra falada no instante correspondente.
- **Correção manual da transcrição**: a aba **Transcrição** do inspetor permite corrigir erros de reconhecimento diretamente nos segmentos; ao clicar em **Renderizar MP4**, a transcrição atualizada é gravada no `.ass` e queimada no vídeo exportado.
