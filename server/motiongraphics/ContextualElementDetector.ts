import type {
  AspectRatio,
  MotionElementCategory,
  MotionGraphicsElement,
  MotionHighlightShape,
  MotionIconId,
  MotionTemplateId,
} from '../types.ts';
import type { MotionGraphicsAnalysisResult } from './MotionGraphicsAnalyzer.ts';
import { getMotionTemplate } from './MotionTemplateEngine.ts';
import { formatImpactCalloutText } from './AnimatedTextEngine.ts';

interface ContextualTriggerRule {
  topic: string;
  regex: RegExp;
  iconId: MotionIconId;
  reason: string;
  highlightShape?: MotionHighlightShape;
}

const CONTEXTUAL_TRIGGER_RULES: ContextualTriggerRule[] = [
  {
    topic: 'money',
    regex: /\b(dinheiro|reais|dólares|milhões|bilhões|investimento|lucro|receita|faturamento|custo|preço|caro|barato)\b/i,
    iconId: 'money',
    reason: 'Tema financeiro detectado na fala',
    highlightShape: 'highlight_box',
  },
  {
    topic: 'speed',
    regex: /\b(rápido|velocidade|km\/h|instantâneo|acelerou|segundos|voando|relâmpago)\b/i,
    iconId: 'speed',
    reason: 'Menção a velocidade ou agilidade',
    highlightShape: 'arrow',
  },
  {
    topic: 'growth',
    regex: /\b(cresceu|crescimento|subiu|dobrou|triplicou|aumentou|recorde|explodiu|escalou)\b/i,
    iconId: 'growth',
    reason: 'Narrativa de crescimento ou evolução positiva',
    highlightShape: 'arrow',
  },
  {
    topic: 'decline',
    regex: /\b(caiu|queda|despencou|reduziu|diminuiu|crise|perdeu|prejuízo)\b/i,
    iconId: 'decline',
    reason: 'Menção a queda ou redução relevante',
    highlightShape: 'arrow',
  },
  {
    topic: 'location',
    regex: /\b(brasil|são paulo|rio|eua|estados unidos|europa|cidade|país|mundo|lugar|região)\b/i,
    iconId: 'location',
    reason: 'Referência geográfica ou localização',
    highlightShape: 'marker',
  },
  {
    topic: 'time',
    regex: /\b(tempo|anos|meses|dias|horas|minutos|século|história|futuro|passado|prazo)\b/i,
    iconId: 'time',
    reason: 'Referência temporal ou marco cronológico',
  },
  {
    topic: 'ai',
    regex: /\b(ia|ai|inteligência artificial|algoritmo|neural|chatgpt|gemini|robô|automação)\b/i,
    iconId: 'ai',
    reason: 'Conceito de Inteligência Artificial identificado',
    highlightShape: 'glow',
  },
  {
    topic: 'tech',
    regex: /\b(tecnologia|chip|código|software|sistema|computador|processador|aplicativo)\b/i,
    iconId: 'tech',
    reason: 'Contexto tecnológico identificado',
    highlightShape: 'frame',
  },
  {
    topic: 'health',
    regex: /\b(saúde|cérebro|coração|sono|treino|médico|energia|corpo|mente)\b/i,
    iconId: 'health',
    reason: 'Assunto relacionado à saúde e bem-estar',
  },
  {
    topic: 'education',
    regex: /\b(aprender|educação|aula|estudo|método|ensino|escola|faculdade|conhecimento)\b/i,
    iconId: 'education',
    reason: 'Conteúdo educativo ou instrucional',
    highlightShape: 'underline',
  },
  {
    topic: 'security',
    regex: /\b(segurança|proteção|golpe|risco|fraude|privacidade|alerta|cuidado)\b/i,
    iconId: 'security',
    reason: 'Alerta de segurança ou risco detectado',
    highlightShape: 'highlight_box',
  },
  {
    topic: 'internet',
    regex: /\b(internet|online|redes sociais|algoritmo|viral|alcance|conexão|site)\b/i,
    iconId: 'internet',
    reason: 'Contexto digital e conectividade',
  },
  {
    topic: 'energy',
    regex: /\b(energia|potência|força|bateria|elétrico|impacto|explosão)\b/i,
    iconId: 'energy',
    reason: 'Conceito de energia ou alto impacto',
  },
  {
    topic: 'transport',
    regex: /\b(carro|veículo|avião|transporte|estrada|trânsito|motor)\b/i,
    iconId: 'transport',
    reason: 'Menção a transporte ou veículo',
  },
  {
    topic: 'question',
    regex: /\?|\b(por que|como funciona|você sabia|o que acontece)\b/i,
    iconId: 'question',
    reason: 'Pergunta de curiosidade ou gancho reflexivo',
    highlightShape: 'circle',
  },
  {
    topic: 'gaming',
    regex: /\b(kill|clutch|headshot|boss|vitória|campeão|troféu|recorde)\b/i,
    iconId: 'trophy',
    reason: 'Momento de destaque em gameplay',
    highlightShape: 'glow',
  },
];

let uidCounter = 1;
function nextMotionId(prefix: string): string {
  uidCounter += 1;
  return `mg_${prefix}_${Date.now().toString(36)}_${uidCounter}`;
}

export function buildCandidateElementsFromAnalysis(params: {
  analysis: MotionGraphicsAnalysisResult;
  templateId: MotionTemplateId;
  enabledCategories: Record<MotionElementCategory, boolean>;
  aspectRatio: AspectRatio;
}): MotionGraphicsElement[] {
  const { analysis, templateId, enabledCategories, aspectRatio } = params;
  const tpl = getMotionTemplate(templateId);
  const candidates: MotionGraphicsElement[] = [];

  const baseFontSize =
    aspectRatio === '9:16'
      ? 34
      : aspectRatio === '4:5'
        ? 32
        : aspectRatio === '1:1'
          ? 30
          : 28;
  const makeBaseStyle = () => ({
    templateId: tpl.id,
    primaryColor: tpl.primaryColor,
    accentColor: tpl.accentColor,
    bgColor: tpl.bgColor,
    bgOpacity: tpl.bgOpacity,
    borderRadius: tpl.borderRadius,
    fontSize: Math.round(baseFontSize * tpl.fontSizeScale),
  });
  const makeBaseAnim = () => ({
    entry: tpl.defaultEntry,
    exit: tpl.defaultExit,
    speed: tpl.defaultSpeed,
    intensity: 1,
    entryMs: tpl.defaultSpeed === 'fast' ? 240 : tpl.defaultSpeed === 'slow' ? 420 : 320,
    exitMs: 220,
  });

  // 1. Dynamic Numbers (strictly grounded spoken numbers)
  if (enabledCategories.dynamic_number) {
    for (const num of analysis.spokenNumbers) {
      candidates.push({
        id: nextMotionId('num'),
        category: 'dynamic_number',
        subType: num.kind,
        contextTopic: num.kind,
        reason: `Número detectado na fala: "${num.rawPhrase}"`,
        startSec: num.startSec,
        endSec: Math.max(num.startSec + 1.8, num.endSec),
        layer: 1,
        enabled: true,
        content: {
          text: num.formattedFinal,
          secondaryText: num.contextSentence.split(/\s+/).slice(0, 5).join(' '),
          numericStart: 0,
          numericTarget: num.value,
          numericPrefix: num.prefix,
          numericSuffix: num.suffix,
          numericUnit: num.unit,
          numericDecimals: num.decimals,
          progressPct: num.progressPct,
        },
        position: { x: 0.5, y: 0.22, widthPct: aspectRatio === '16:9' ? 36 : 62, scale: 1, anchor: 'center' },
        animation: { ...makeBaseAnim(), entry: 'scale_pop' },
        style: makeBaseStyle(),
      });
    }
  }

  // 2. Infographics (comparisons, percentage bars, timelines, lists)
  if (enabledCategories.infographic) {
    for (const info of analysis.infographics) {
      candidates.push({
        id: nextMotionId('info'),
        category: 'infographic',
        subType: info.infographicType,
        contextTopic: info.contextTopic,
        reason: info.reason,
        startSec: info.startSec,
        endSec: Math.max(info.startSec + 2.2, info.endSec),
        layer: 1,
        enabled: true,
        content: info.content,
        position: { x: 0.5, y: 0.25, widthPct: aspectRatio === '16:9' ? 42 : 76, scale: 1, anchor: 'center' },
        animation: makeBaseAnim(),
        style: makeBaseStyle(),
      });
    }
  }

  // 3. Contextual Animated Icons & Highlights from semantic segments
  for (const seg of analysis.clipSegments) {
    for (const rule of CONTEXTUAL_TRIGGER_RULES) {
      if (!rule.regex.test(seg.text)) continue;

      if (enabledCategories.animated_icon) {
        candidates.push({
          id: nextMotionId('icon'),
          category: 'animated_icon',
          subType: rule.iconId,
          contextTopic: rule.topic,
          reason: rule.reason,
          startSec: seg.start,
          endSec: Math.min(seg.end + 1.1, seg.start + 2.6),
          layer: 2,
          enabled: true,
          content: {
            text: rule.topic.toUpperCase(),
            iconId: rule.iconId,
          },
          position: { x: 0.8, y: 0.24, widthPct: 26, scale: 1, anchor: 'center' },
          animation: { ...makeBaseAnim(), entry: 'bounce' },
          style: makeBaseStyle(),
        });
      }

      if (enabledCategories.highlight && rule.highlightShape) {
        const snippet = formatImpactCalloutText(seg.text.split(/\s+/).slice(0, 3).join(' '), true);
        if (snippet) {
          candidates.push({
            id: nextMotionId('hl'),
            category: 'highlight',
            subType: rule.highlightShape,
            contextTopic: rule.topic,
            reason: `Destaque visual (${rule.highlightShape}) para reforçar: ${rule.reason}`,
            startSec: seg.start + 0.15,
            endSec: Math.min(seg.end + 0.8, seg.start + 2.4),
            layer: 2,
            enabled: true,
            content: {
              text: snippet,
              highlightShape: rule.highlightShape,
            },
            position: { x: 0.5, y: 0.21, widthPct: aspectRatio === '16:9' ? 38 : 66, scale: 1, anchor: 'center' },
            animation: makeBaseAnim(),
            style: makeBaseStyle(),
          });
        }
      }
      break; // At most one primary semantic rule per segment to avoid clutter
    }
  }

  // 4. Animated Text Impact Callouts
  if (enabledCategories.animated_text) {
    for (const phrase of analysis.impactPhrases) {
      const text = formatImpactCalloutText(phrase.shortCallout, tpl.uppercaseText);
      if (!text) continue;
      candidates.push({
        id: nextMotionId('txt'),
        category: 'animated_text',
        subType: phrase.kind,
        contextTopic: phrase.kind,
        reason:
          phrase.kind === 'question'
            ? 'Pergunta estratégica para retenção'
            : phrase.kind === 'surprise'
              ? 'Afirmação surpreendente identificada'
              : 'Frase de alto impacto semântico',
        startSec: phrase.startSec,
        endSec: Math.max(phrase.startSec + 1.6, phrase.endSec),
        layer: 1,
        enabled: true,
        content: {
          text,
        },
        position: { x: 0.5, y: 0.22, widthPct: aspectRatio === '16:9' ? 42 : 74, scale: 1, anchor: 'center' },
        animation: makeBaseAnim(),
        style: makeBaseStyle(),
      });
    }
  }

  // 5. Entities (location pins or topic badges)
  if (enabledCategories.animated_icon) {
    for (const ent of analysis.entities.slice(0, 3)) {
      candidates.push({
        id: nextMotionId('ent'),
        category: ent.kind === 'place' ? 'animated_icon' : 'highlight',
        subType: ent.kind === 'place' ? 'location' : 'marker',
        contextTopic: ent.kind,
        reason: `${ent.kind === 'place' ? 'Lugar' : 'Nome/entidade'} mencionado: ${ent.text}`,
        startSec: ent.startSec,
        endSec: Math.max(ent.startSec + 1.7, ent.endSec),
        layer: 2,
        enabled: true,
        content: {
          text: ent.text.toUpperCase(),
          iconId: ent.kind === 'place' ? 'location' : 'star',
          highlightShape: ent.kind === 'place' ? undefined : 'marker',
        },
        position: { x: 0.24, y: 0.24, widthPct: 32, scale: 0.95, anchor: 'center' },
        animation: makeBaseAnim(),
        style: makeBaseStyle(),
      });
    }
  }

  return candidates;
}
