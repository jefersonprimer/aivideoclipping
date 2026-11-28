# Smart Reframe — Tela Dividida 9:16 (Split Screen)

## Enquadramento adaptativo por falante

Quando a diarização Pyannote está habilitada, o renderizador usa os intervalos originais de fala para mudar o enquadramento ao longo do corte. Uma pessoa falando ocupa o quadro vertical inteiro; duas ou mais pessoas falando ao mesmo tempo são mostradas empilhadas. Isso evita tratar duas falas em sequência dentro do mesmo segmento de legenda como fala simultânea.

- Uma pessoa falando: recorte vertical em tela cheia para o rosto associado à voz.
- Duas ou mais pessoas falando: empilha em faixas verticais todos os rostos associados às vozes ativas, sem limite fixo de duas pessoas.
- Pausas sem fala: mantém um recorte vertical central.

A associação usa movimento relativo da região da boca entre quadros e aprende primeiro com trechos em que só uma pessoa fala. Em trechos sem movimento de boca suficiente, usa uma associação determinística por ordem de fala e posição dos rostos. Essa associação é uma estimativa e pode falhar em planos muito abertos, rostos pequenos, dublagem ou pessoas fora de quadro. Sem diarização ou rótulos de falante, o app mantém a tela dividida legada.

Para habilitar, configure `SPEAKER_DIARIZATION_ENABLED="true"`, instale `worker/requirements-diarization.txt`, configure `HF_TOKEN` e aceite os termos de `pyannote/speaker-diarization-community-1`. Transcripts existentes sem rótulos também são diarizados quando o corte é renderizado. A detecção visual usa OpenCV já instalado pelo worker. Os segmentos de transcrição preservam mais de um falante quando há sobreposição.

O módulo `server/smartReframe.ts` implementa o modo de enquadramento **Tela Dividida (2 pessoas)** para transformar vídeos horizontais com duas pessoas em cortes verticais `9:16` (`1080×1920`), mantendo a pessoa 1 na metade superior (`1080×960`) e a pessoa 2 na metade inferior (`1080×960`).

## Arquitetura Modular

A funcionalidade foi isolada em `server/smartReframe.ts` e integrada de forma condicional ao `renderClipVideo()` (`server/ffmpeg.ts`) e ao `runPipeline()`/`renderClipAsset()` (`server/jobs.ts`). Os modos existentes (**Centralizado** e **Posição Manual**) continuam utilizando o caminho original de recorte simples sem qualquer impacto.

## Etapas do Rastreamento Inteligente (`analyzeSplitScreenTracking`)

1. **Amostragem de quadros**: o FFmpeg extrai entre 4 e 12 quadros JPEG (`640px` de largura) distribuídos ao longo do intervalo `[startTime, endTime]` do corte.
2. **Detecção e identificação consistente**: o modelo multimodal (`gemini-4-hydrogen`, com retry exponencial e fallback para `gemini-3.1-flash-lite`) identifica `person1` (metade superior) e `person2` (metade inferior), retornando coordenadas normalizadas (`0..1`) de centro do rosto (`faceCenterX`, `faceCenterY`), topo da cabeça (`headTopY`) e altura da cabeça (`faceHeight`).
3. **Consistência de identidade e interpolação**:
   - Verifica a distância euclidiana quadro a quadro para evitar inversão acidental entre as duas pessoas quando há movimentação.
   - Quadros com detecção ausente são preenchidos por interpolação linear entre os quadros válidos vizinhos.
4. **Suavização bidirecional (Zero-Phase EMA)**: aplica filtro exponencial para frente e para trás (`alpha = 0.45`) para eliminar trepidações ou saltos bruscos de câmera.

## Cálculo de Recorte, Proteção de Cabeça e Ajuste Manual (`computeHalfCropSpec`)

- **Zoom automático + manual**: calcula um zoom suave baseado na altura média do rosto (`faceHeight`) multiplicado pelo controle manual `zoom` (`0.75x` a `2.5x`).
- **Centralização horizontal**: centraliza `faceCenterX + offsetX` dentro da janela `1080×960` (`1.125:1`), respeitando os limites do vídeo original.
- **Proteção contra corte de cabeça**: posiciona o centro do rosto em ~44% da altura da metade e impede que a borda superior do recorte invada `headTopY - 4%` quando o usuário não deslocou `offsetY` manualmente para baixo.
- **Ajustes manuais independentes**: `topAdjustment` (Pessoa Superior) e `bottomAdjustment` (Pessoa Inferior) oferecem sliders de `Posição X`, `Posição Y` e `Zoom` no editor, refletidos em tempo real na prévia ao vivo e aplicados na renderização.

## Composição no FFmpeg e Sincronização de Áudio

Quando `framingMode === 'split-screen'` e `aspectRatio === '9:16'`:
- O vídeo original é dividido via `-filter_complex` (`[0:v]split=2[vtop_in][vbot_in]`).
- Cada ramo aplica `crop` com expressões lineares por partes ao longo do tempo `t` (`if(lt(t,...),...)`) geradas por `buildPiecewiseExpr`, seguido de `scale=1080:960:flags=lanczos,setsar=1`.
- Os dois fluxos são empilhados verticalmente com `vstack=inputs=2`.
- Quando legendas estão habilitadas, o filtro `ass` é aplicado após o `vstack`, mantendo a posição `Centro` alinhada exatamente na linha divisória (`y = 960`) entre as duas pessoas para não cobrir os rostos.
- O áudio original (`0:a?`) é mapeado diretamente com `-ss` / `-t` e codificado em AAC, preservando a sincronização original.
