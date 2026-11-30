# Smart Layout — webcam e conteúdo

O modo Smart Layout transforma um vídeo horizontal em `9:16`, empilhando a webcam na faixa superior e o conteúdo na inferior. Em trechos nos quais há fala transcrita e pouca mudança visual fora da região da webcam, a timeline sugere ampliar o criador para tela cheia.

## Fluxo

- O processamento inicial usa uma região de webcam padrão no canto inferior direito. No editor, ajuste posição e tamanho para combinar com a fonte.
- A análise amostra o vídeo a 1 quadro por segundo, reduz os quadros para `160×90`, ignora a região da webcam ao medir mudanças e cruza essa atividade com a transcrição.
- Um segundo isolado não basta para criar uma troca. A sugestão exige pelo menos dois segundos próximos com fala e baixa atividade visual.
- A timeline gerada é relativa ao início do corte. No editor, cada intervalo pode ser trocado entre `Webcam + conteúdo` e `Criador em tela cheia`. Também é possível marcar tela cheia do playhead até o fim.
- FFmpeg recorta a região da webcam, compõe a timeline e mantém o áudio original sincronizado. A prévia ao vivo usa a mesma região e acompanha a reprodução.

## Limites

A análise é uma heurística: uma gameplay parada durante a fala pode ser classificada como comentário direto; cenas escuras ou mudanças rápidas podem ocultar a atividade real. A transcrição precisa existir para sugerir tela cheia. A posição da webcam é ajustada manualmente e a região pode precisar ser revista em vídeos nos quais ela muda de lugar. As sugestões devem ser revisadas no editor antes da exportação.
