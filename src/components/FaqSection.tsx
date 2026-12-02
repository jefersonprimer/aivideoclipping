import React, { useState } from 'react';
import { Minus, Plus } from 'lucide-react';

interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

const FAQ_ITEMS: FaqItem[] = [
  {
    id: 'how-it-works',
    question: 'Como o AI Video Clipper transforma vídeos longos em cortes?',
    answer:
      'Após enviar um arquivo ou colar um link, o sistema extrai o áudio, gera a transcrição com timestamps por locutor, identifica os momentos com maior gancho e aplica enquadramento automático para formatos verticais, quadrados ou horizontais. Depois você pode ajustar cada detalhe na timeline antes de exportar.',
  },
  {
    id: 'voice-dubbing',
    question: 'Como funciona o Voice Dubbing e a clonagem de voz?',
    answer:
      'O Voice Dubbing traduz as falas para 10 idiomas iniciais (com suporte a tags BCP-47 personalizadas), separa diferentes locutores, sincroniza a duração sem acelerar demais a fala e preserva a música de fundo com ducking automático. A clonagem da voz original exige autorização explícita do proprietário antes do processamento.',
  },
  {
    id: 'caption-translation',
    question: 'Posso traduzir apenas as legendas mantendo o áudio original?',
    answer:
      'Sim. A ferramenta de Caption Translation funciona de forma independente da dublagem: ela mantém o áudio original intacto, preserva os timestamps, nomes próprios e estilo visual das legendas, permite edição lado a lado ou visualização bilíngue e exporta em SRT, VTT ou MP4.',
  },
  {
    id: 'local-processing',
    question: 'Preciso de APIs pagas para usar os recursos de corte, legenda e dublagem?',
    answer:
      'Não. Toda a base de corte, renderização via FFmpeg, tradução e síntese vocal funciona localmente com provedores intercambiáveis sem exigir chaves pagas obrigatórias, permitindo conectar trabalhadores locais ou provedores externos apenas quando desejar.',
  },
  {
    id: 'formats-ratios',
    question: 'Quais formatos de arquivo e proporções de vídeo são suportados?',
    answer:
      'Você pode enviar vídeos em MP4, MOV, WebM ou MKV (ou importar links diretos) e exportar clipes nas proporções 9:16 (Reels, Shorts e TikTok), 1:1 (feed) e 16:9 (widescreen), incluindo enquadramento dinâmico de rosto e tela dividida.',
  },
  {
    id: 'multi-language',
    question: 'É possível salvar várias versões de idioma no mesmo clipe?',
    answer:
      'Sim. Você pode gerar e salvar versões independentes para cada idioma — combinando dublagem e legendas traduzidas ou apenas legendas — e alternar entre elas diretamente no editor sem reprocessar o vídeo original.',
  },
];

export function FaqSection() {
  const [openId, setOpenId] = useState<string | null>(FAQ_ITEMS[0].id);

  const toggleItem = (id: string) => {
    setOpenId((prev) => (prev === id ? null : id));
  };

  return (
    <section
      id="faq"
      aria-labelledby="faq-heading"
      className="border-t border-white/[0.06] bg-[#050507] px-6 py-20 sm:py-24"
    >
      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-12 lg:grid-cols-12">
        {/* Left Editorial Column */}
        <div className="space-y-3 lg:col-span-4">
          <h2
            id="faq-heading"
            className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white [text-wrap:balance]"
          >
            Perguntas frequentes
          </h2>
          <p className="text-sm sm:text-base leading-relaxed text-zinc-400">
            Respostas diretas sobre cortes automáticos, dublagem com autorização, tradução de legendas e processamento local.
          </p>
        </div>

        {/* Right Accordion List */}
        <div className="divide-y divide-white/[0.08] border-y border-white/[0.08] lg:col-span-8">
          {FAQ_ITEMS.map((item) => {
            const isOpen = openId === item.id;
            return (
              <div key={item.id}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={`faq-panel-${item.id}`}
                  onClick={() => toggleItem(item.id)}
                  className="flex min-h-[56px] w-full items-center justify-between gap-6 py-5 text-left transition-colors hover:text-white cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded"
                >
                  <span className="font-display text-base font-medium text-zinc-100">
                    {item.question}
                  </span>
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.1] bg-[#0B0B0E] text-zinc-300">
                    {isOpen ? (
                      <Minus className="h-3.5 w-3.5" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" />
                    )}
                  </span>
                </button>

                {isOpen && (
                  <div
                    id={`faq-panel-${item.id}`}
                    className="pb-6 pr-10 text-sm leading-relaxed text-zinc-400"
                  >
                    {item.answer}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
