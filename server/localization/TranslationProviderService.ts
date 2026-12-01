import net from 'net';
import { URL } from 'url';
import { Agent, fetch as undiciFetch } from 'undici';
import type { TranscriptSegment } from '../types.ts';
import {
  detectTextLanguage,
  getLanguageDisplayName,
  normalizeLanguageCode,
} from './LanguageCatalog.ts';

export type TranslationStyleUnified = 'natural' | 'conversational' | 'casual' | 'professional';

export interface TranslationProviderInfo {
  id: 'auto' | 'local_worker' | 'ollama' | 'external_http' | 'offline';
  label: string;
  available: boolean;
  localOnly: boolean;
}

const httpAgent = new Agent({
  connectTimeout: 4000,
  headersTimeout: 120_000,
  bodyTimeout: 120_000,
});

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (lower === 'localhost' || lower === '127.0.0.1' || lower === '::1' || lower === '0.0.0.0') {
    return true;
  }
  if (lower.endsWith('.local') || lower.endsWith('.internal')) return true;
  const ipType = net.isIP(lower);
  if (ipType === 4) {
    const parts = lower.split('.').map(Number);
    if (parts[0] === 10 || parts[0] === 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
  }
  return false;
}

function validateSafeProviderEnvUrl(rawUrl: string | undefined): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    // Allow explicit trusted env endpoints unless metadata link-local IP
    if (parsed.hostname === '169.254.169.254') return null;
    return parsed.toString().replace(/\/$/, '');
  } catch {
    return null;
  }
}

export function validateExternalEndpointUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Somente URLs HTTP ou HTTPS são permitidas para provedores externos.');
  }
  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    throw new Error('Endereços locais ou privados não são permitidos em URLs externas.');
  }
  return parsed.toString().replace(/\/$/, '');
}

export function listAvailableTranslationProviders(): TranslationProviderInfo[] {
  const workerUrl = validateSafeProviderEnvUrl(process.env.AI_WORKER_URL);
  const ollamaUrl = validateSafeProviderEnvUrl(process.env.OLLAMA_URL);
  const extUrl = validateSafeProviderEnvUrl(process.env.TRANSLATION_PROVIDER_URL);
  return [
    {
      id: 'auto',
      label: 'Automático (Melhor provedor local disponível)',
      available: true,
      localOnly: !extUrl,
    },
    {
      id: 'local_worker',
      label: 'Worker Local (NLLB / Argos / Whisper)',
      available: Boolean(workerUrl),
      localOnly: true,
    },
    {
      id: 'ollama',
      label: 'LLM Local (Ollama)',
      available: Boolean(ollamaUrl),
      localOnly: true,
    },
    {
      id: 'external_http',
      label: 'Provedor HTTP Configurado',
      available: Boolean(extUrl),
      localOnly: false,
    },
    {
      id: 'offline',
      label: 'Tradutor Contextual Integrado (100% Offline)',
      available: true,
      localOnly: true,
    },
  ];
}

// Idiomatic & contextual phrase table (checked before word mapping so slang & idioms sound natural)
const IDIOM_RULES: Record<string, Array<{ pattern: RegExp; natural: string; professional?: string; casual?: string }>> = {
  'en-US': [
    { pattern: /\bmaior erro\b/gi, natural: 'biggest mistake', professional: 'most common mistake', casual: 'biggest fail' },
    { pattern: /\bgancho forte\b/gi, natural: 'strong hook', professional: 'compelling opening hook' },
    { pattern: /\bsem perder horas\b/gi, natural: 'without wasting hours', professional: 'without spending hours' },
    { pattern: /\bno final das contas\b/gi, natural: 'at the end of the day', professional: 'ultimately', casual: 'when it comes down to it' },
    { pattern: /\bna real\b/gi, natural: 'honestly', professional: 'in reality', casual: 'for real' },
    { pattern: /\bmuito bom\b/gi, natural: 'really good', professional: 'highly effective', casual: 'super good' },
    { pattern: /\bpode crer\b/gi, natural: 'you bet', professional: 'certainly', casual: 'for sure' },
    { pattern: /\be aí\b/gi, natural: 'hey there', professional: 'hello', casual: "what's up" },
    { pattern: /\bsabe qual é\b/gi, natural: 'do you know what', professional: 'consider what' },
    { pattern: /\bvídeos curtos\b/gi, natural: 'short videos', professional: 'short-form videos' },
    { pattern: /\ba melhor parte\b/gi, natural: 'the best part', professional: 'the key advantage' },
    { pattern: /\bcom começo, meio e fim\b/gi, natural: 'with a clear beginning, middle, and end' },
    { pattern: /\bpasso a passo\b/gi, natural: 'step by step' },
    { pattern: /\bfazer sentido\b/gi, natural: 'make sense' },
  ],
  'es-ES': [
    { pattern: /\bmaior erro\b/gi, natural: 'mayor error', professional: 'error más frecuente' },
    { pattern: /\bgancho forte\b/gi, natural: 'gancho potente', professional: 'gancho de apertura sólido' },
    { pattern: /\bno final das contas\b/gi, natural: 'al fin y al cabo', professional: 'en última instancia' },
    { pattern: /\bna real\b/gi, natural: 'la verdad', professional: 'en realidad', casual: 'en serio' },
    { pattern: /\bvídeos curtos\b/gi, natural: 'videos cortos' },
    { pattern: /\ba melhor parte\b/gi, natural: 'lo mejor de todo', professional: 'la ventaja principal' },
    { pattern: /\bpasso a passo\b/gi, natural: 'paso a paso' },
  ],
  'fr-FR': [
    { pattern: /\bmaior erro\b|\bbiggest mistake\b/gi, natural: 'la plus grande erreur' },
    { pattern: /\bgancho forte\b|\bstrong hook\b/gi, natural: "une accroche percutante" },
    { pattern: /\bvídeos curtos\b|\bshort videos\b/gi, natural: 'vidéos courtes' },
    { pattern: /\ba melhor parte\b|\bthe best part\b/gi, natural: 'le meilleur dans tout ça', professional: "l'avantage majeur" },
    { pattern: /\bpasso a passo\b|\bstep by step\b/gi, natural: 'étape par étape' },
  ],
  'de-DE': [
    { pattern: /\bmaior erro\b|\bbiggest mistake\b/gi, natural: 'der größte Fehler' },
    { pattern: /\bgancho forte\b|\bstrong hook\b/gi, natural: 'ein starker Einstieg' },
    { pattern: /\bvídeos curtos\b|\bshort videos\b/gi, natural: 'Kurzvideos' },
    { pattern: /\bpasso a passo\b|\bstep by step\b/gi, natural: 'Schritt für Schritt' },
  ],
  'it-IT': [
    { pattern: /\bmaior erro\b|\bbiggest mistake\b/gi, natural: 'il più grande errore' },
    { pattern: /\bgancho forte\b|\bstrong hook\b/gi, natural: 'un gancio efficace' },
    { pattern: /\bvídeos curtos\b|\bshort videos\b/gi, natural: 'video brevi' },
    { pattern: /\bpasso a passo\b|\bstep by step\b/gi, natural: 'passo dopo passo' },
  ],
  'pt-BR': [
    { pattern: /\bbiggest mistake\b/gi, natural: 'maior erro', professional: 'erro mais comum' },
    { pattern: /\bstrong hook\b/gi, natural: 'gancho forte' },
    { pattern: /\bat the end of the day\b/gi, natural: 'no final das contas', professional: 'em última análise' },
    { pattern: /\bshort videos\b|\bshort-form videos\b/gi, natural: 'vídeos curtos' },
    { pattern: /\bstep by step\b/gi, natural: 'passo a passo' },
    { pattern: /\bfor real\b/gi, natural: 'na real', professional: 'de fato' },
  ],
  'ja-JP': [
    { pattern: /\bmaior erro\b|\bbiggest mistake\b/gi, natural: '最大の間違い' },
    { pattern: /\bgancho forte\b|\bstrong hook\b/gi, natural: '強力なフック' },
    { pattern: /\bvídeos curtos\b|\bshort videos\b/gi, natural: 'ショート動画' },
  ],
  'ko-KR': [
    { pattern: /\bmaior erro\b|\bbiggest mistake\b/gi, natural: '가장 큰 실수' },
    { pattern: /\bgancho forte\b|\bstrong hook\b/gi, natural: '강력한 후크' },
    { pattern: /\bvídeos curtos\b|\bshort videos\b/gi, natural: '쇼츠 영상' },
  ],
  'zh-CN': [
    { pattern: /\bmaior erro\b|\bbiggest mistake\b/gi, natural: '最大的错误' },
    { pattern: /\bgancho forte\b|\bstrong hook\b/gi, natural: '强力开场钩子' },
    { pattern: /\bvídeos curtos\b|\bshort videos\b/gi, natural: '短视频' },
  ],
  'hi-IN': [
    { pattern: /\bmaior erro\b|\bbiggest mistake\b/gi, natural: 'सबसे बड़ी गलती' },
    { pattern: /\bgancho forte\b|\bstrong hook\b/gi, natural: 'मज़बूत हुक' },
    { pattern: /\bvídeos curtos\b|\bshort videos\b/gi, natural: 'शॉर्ट वीडियो' },
  ],
};

const LEXICON: Record<string, Record<string, string>> = {
  'en-US': {
    o: 'the', a: 'the', os: 'the', as: 'the', um: 'a', uma: 'a', e: 'and', ou: 'or',
    de: 'of', do: 'of the', da: 'of the', em: 'in', no: 'in the', na: 'in the',
    para: 'for', por: 'by', com: 'with', sem: 'without', que: 'that', quem: 'who',
    como: 'how', quando: 'when', onde: 'where', porque: 'because', mas: 'but', se: 'if',
    não: 'not', sim: 'yes', mais: 'more', muito: 'very', todo: 'all', tudo: 'everything',
    você: 'you', eu: 'I', nós: 'we', eles: 'they', isso: 'this', aqui: 'here',
    agora: 'now', hoje: 'today', sempre: 'always', nunca: 'never', melhor: 'best',
    pior: 'worst', grande: 'great', novo: 'new', tempo: 'time', vídeo: 'video', videos: 'videos',
    cortes: 'clips', corte: 'clip', gancho: 'hook', áudio: 'audio', história: 'story', segredo: 'secret',
    erro: 'mistake', resultado: 'result', incrível: 'amazing', importante: 'important',
    criador: 'creator', podcast: 'podcast', legenda: 'caption', legendas: 'captions',
    público: 'audience', controle: 'control', pessoas: 'people', minutos: 'minutes',
    segundos: 'seconds', foco: 'focus', câmera: 'camera', conteúdo: 'content', atenção: 'attention',
    hola: 'hello', gracias: 'thanks', pero: 'but', siempre: 'always',
  },
  'es-ES': {
    o: 'el', a: 'la', os: 'los', as: 'las', um: 'un', uma: 'una', e: 'y', ou: 'o',
    de: 'de', do: 'del', da: 'de la', em: 'en', para: 'para', com: 'con', sem: 'sin',
    que: 'que', como: 'cómo', quando: 'cuando', porque: 'porque', mas: 'pero',
    não: 'no', sim: 'sí', mais: 'más', muito: 'muy', você: 'tú', eu: 'yo', nós: 'nosotros',
    agora: 'ahora', hoje: 'hoy', sempre: 'siempre', nunca: 'nunca', melhor: 'mejor',
    tempo: 'tiempo', vídeo: 'video', cortes: 'clips', gancho: 'gancho', áudio: 'audio',
    história: 'historia', segredo: 'secreto', erro: 'error', resultado: 'resultado',
    incrível: 'increíble', importante: 'importante', criador: 'creador', legendas: 'subtítulos',
    the: 'el', and: 'y', with: 'con', you: 'tú', video: 'video', story: 'historia',
    secret: 'secreto', mistake: 'error', amazing: 'increíble', captions: 'subtítulos',
  },
  'fr-FR': {
    o: 'le', a: 'la', os: 'les', as: 'les', um: 'un', uma: 'une', e: 'et', ou: 'ou',
    de: 'de', do: 'du', em: 'dans', para: 'pour', com: 'avec', sem: 'sans',
    que: 'que', como: 'comment', quando: 'quand', porque: 'parce que', mas: 'mais',
    não: 'ne', sim: 'oui', mais: 'plus', muito: 'très', você: 'vous', nós: 'nous',
    agora: 'maintenant', hoje: "aujourd'hui", sempre: 'toujours', nunca: 'jamais',
    melhor: 'meilleur', tempo: 'temps', vídeo: 'vidéo', áudio: 'audio', história: 'histoire',
    segredo: 'secret', erro: 'erreur', resultado: 'résultat', incrível: 'incroyable',
    the: 'le', and: 'et', with: 'avec', video: 'vidéo', story: 'histoire', captions: 'sous-titres',
  },
  'de-DE': {
    o: 'der', a: 'die', um: 'ein', uma: 'eine', e: 'und', ou: 'oder',
    de: 'von', em: 'in', para: 'für', com: 'mit', sem: 'ohne',
    como: 'wie', quando: 'wann', porque: 'weil', mas: 'aber',
    não: 'nicht', sim: 'ja', mais: 'mehr', muito: 'sehr', você: 'du', nós: 'wir',
    agora: 'jetzt', hoje: 'heute', sempre: 'immer', nunca: 'nie', melhor: 'beste',
    tempo: 'Zeit', vídeo: 'Video', áudio: 'Audio', história: 'Geschichte',
    segredo: 'Geheimnis', erro: 'Fehler', resultado: 'Ergebnis', incrível: 'unglaublich',
    the: 'der', and: 'und', with: 'mit', video: 'Video', story: 'Geschichte', captions: 'Untertitel',
  },
  'it-IT': {
    o: 'il', a: 'la', os: 'i', as: 'le', um: 'un', uma: 'una', e: 'e', ou: 'o',
    de: 'di', em: 'in', para: 'per', com: 'con', sem: 'senza',
    que: 'che', como: 'come', quando: 'quando', porque: 'perché', mas: 'ma',
    não: 'non', sim: 'sì', mais: 'più', muito: 'molto', você: 'tu', nós: 'noi',
    agora: 'ora', hoje: 'oggi', sempre: 'sempre', nunca: 'mai', melhor: 'migliore',
    tempo: 'tempo', vídeo: 'video', áudio: 'audio', história: 'storia',
    segredo: 'segreto', erro: 'errore', resultado: 'risultato', incrível: 'incredibile',
    the: 'il', and: 'e', with: 'con', video: 'video', story: 'storia', captions: 'sottotitoli',
  },
  'pt-BR': {
    the: 'o', a: 'um', an: 'um', and: 'e', or: 'ou', of: 'de', in: 'em', for: 'para',
    with: 'com', without: 'sem', that: 'que', how: 'como', when: 'quando', why: 'por que',
    but: 'mas', not: 'não', yes: 'sim', more: 'mais', very: 'muito', you: 'você',
    we: 'nós', they: 'eles', this: 'isso', now: 'agora', today: 'hoje', always: 'sempre',
    never: 'nunca', best: 'melhor', time: 'tempo', video: 'vídeo', story: 'história',
    secret: 'segredo', mistake: 'erro', result: 'resultado', amazing: 'incrível',
    audio: 'áudio', captions: 'legendas', creator: 'criador', hook: 'gancho',
  },
  'ja-JP': {
    vídeo: '動画', video: '動画', áudio: 'オーディオ', audio: '音声',
    história: 'ストーリー', story: 'ストーリー', segredo: '秘密', secret: '秘密',
    erro: 'ミス', mistake: 'ミス', resultado: '結果', result: '結果',
    incrível: 'すごい', amazing: 'すごい', agora: '今', now: '今',
    hoje: '今日', today: '今日', sempre: 'いつも', always: 'いつも',
    você: 'あなた', you: 'あなた', nós: '私たち', we: '私たち',
    cortes: 'クリップ', clips: 'クリップ', legendas: '字幕', captions: '字幕',
    e: 'と', and: 'と', com: 'と一緒に', with: 'と', não: 'ない', not: 'ない',
  },
  'ko-KR': {
    vídeo: '영상', video: '영상', áudio: '오디오', audio: '오디오',
    história: '이야기', story: '이야기', segredo: '비밀', secret: '비밀',
    erro: '실수', mistake: '실수', resultado: '결과', result: '결과',
    incrível: '놀라운', amazing: '놀라운', agora: '지금', now: '지금',
    hoje: '오늘', today: '오늘', sempre: '항상', always: '항상',
    você: '당신', you: '당신', nós: '우리', we: '우리',
    cortes: '클립', clips: '클립', legendas: '자막', captions: '자막',
  },
  'zh-CN': {
    vídeo: '视频', video: '视频', áudio: '音频', audio: '音频',
    história: '故事', story: '故事', segredo: '秘密', secret: '秘密',
    erro: '错误', mistake: '错误', resultado: '结果', result: '结果',
    incrível: '惊人', amazing: '太棒了', agora: '现在', now: '现在',
    hoje: '今天', today: '今天', sempre: '总是', always: '总是',
    você: '你', you: '你', nós: '我们', we: '我们',
    cortes: '剪辑', clips: '剪辑', legendas: '字幕', captions: '字幕',
  },
  'hi-IN': {
    vídeo: 'वीडियो', video: 'वीडियो', áudio: 'ऑडियो', audio: 'ऑडियो',
    história: 'कहानी', story: 'कहानी', segredo: 'राज़', secret: 'राज़',
    erro: 'गलती', mistake: 'गलती', resultado: 'परिणाम', result: 'परिणाम',
    incrível: 'अद्भुत', amazing: 'अद्भुत', agora: 'अब', now: 'अब',
    hoje: 'आज', today: 'आज', sempre: 'हमेशा', always: 'हमेशा',
    você: 'आप', you: 'आप', nós: 'हम', we: 'हम',
    cortes: 'क्लिप्स', clips: 'क्लिप्स', legendas: 'सबटाइटल्स', captions: 'सबटाइटल्स',
  },
};

function detectProperNouns(text: string): Set<string> {
  const proper = new Set<string>();
  const words = text.split(/\s+/);
  words.forEach((raw, idx) => {
    const cleaned = raw.replace(/^[^a-zA-ZÀ-ÿ0-9]+|[^a-zA-ZÀ-ÿ0-9]+$/g, '');
    if (!cleaned || cleaned.length < 2) return;
    const isAllCapsBrand = /^[A-Z]{2,6}$/.test(cleaned) && !['OK', 'EU'].includes(cleaned);
    const prevEndedSentence = idx === 0 || /[.!?]\s*$/.test(words[idx - 1] ?? '');
    const isTitleCase = /^[A-ZÁÉÍÓÚÂÊÔÃÕÇ][a-záéíóúâêôãõç]+$/.test(cleaned);
    if (isAllCapsBrand || (!prevEndedSentence && isTitleCase)) {
      proper.add(cleaned);
    }
  });
  return proper;
}

function finalizeGrammarAndPunctuation(text: string, targetLanguage: string): string {
  let out = text.replace(/\s+([,.;!?])/g, '$1').replace(/\s{2,}/g, ' ').trim();
  if (!out) return out;
  if (/^[a-zà-öø-ÿ]/.test(out)) {
    out = out.charAt(0).toUpperCase() + out.slice(1);
  }
  if (targetLanguage === 'ja-JP' || targetLanguage === 'zh-CN') {
    out = out.replace(/\.$/, '。').replace(/\?$/, '？').replace(/!$/, '！');
  } else if (targetLanguage === 'hi-IN') {
    out = out.replace(/\.$/, '।');
  }
  return out;
}

export function offlineContextualTranslateLine(params: {
  text: string;
  prevText?: string;
  nextText?: string;
  sourceLanguage: string;
  targetLanguage: string;
  style: TranslationStyleUnified;
}): string {
  const { text, sourceLanguage, targetLanguage, style } = params;
  const clean = text.trim();
  if (!clean) return clean;
  if (normalizeLanguageCode(sourceLanguage) === normalizeLanguageCode(targetLanguage)) {
    return finalizeGrammarAndPunctuation(clean, targetLanguage);
  }

  const properNouns = detectProperNouns(clean);
  const tokens: Array<{ token: string; value: string }> = [];
  let working = clean;

  // Protect proper nouns & numbers with placeholders before idiom/lexicon pass
  properNouns.forEach((noun) => {
    const idx = tokens.length;
    const placeholder = `__PN${idx}__`;
    const escaped = noun.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`\\b${escaped}\\b`, 'g');
    if (re.test(working)) {
      working = working.replace(re, placeholder);
      tokens.push({ token: placeholder, value: noun });
    }
  });

  const idiomList = IDIOM_RULES[targetLanguage] ?? [];
  for (const rule of idiomList) {
    const replacement =
      style === 'professional'
        ? rule.professional ?? rule.natural
        : style === 'casual' || style === 'conversational'
          ? rule.casual ?? rule.natural
          : rule.natural;
    working = working.replace(rule.pattern, replacement);
  }

  const dict = LEXICON[targetLanguage];
  if (dict) {
    working = working.replace(/\b[\p{L}\p{N}_-]+\b/gu, (word) => {
      if (word.startsWith('__PN') && word.endsWith('__')) return word;
      const mapped = dict[word.toLowerCase()];
      if (!mapped) return word;
      if (
        word[0] &&
        word[0] === word[0].toUpperCase() &&
        word[0] !== word[0].toLowerCase() &&
        /^[a-zà-öø-ÿ]/i.test(mapped)
      ) {
        return mapped.charAt(0).toUpperCase() + mapped.slice(1);
      }
      return mapped;
    });
  }

  // Restore protected proper nouns
  for (const item of tokens) {
    working = working.replaceAll(item.token, item.value);
  }

  return finalizeGrammarAndPunctuation(working, targetLanguage);
}

export async function translateSegmentsContextually(params: {
  segments: TranscriptSegment[];
  sourceLanguage?: string;
  targetLanguage: string;
  style?: TranslationStyleUnified;
  providerId?: string;
  signal?: AbortSignal;
  onProgress?: (pct: number, message: string) => void;
}): Promise<{
  detectedSourceLanguage: string;
  resolvedProvider: string;
  translatedTexts: string[];
}> {
  const {
    segments,
    sourceLanguage = 'auto',
    targetLanguage,
    style = 'natural',
    providerId = 'auto',
    signal,
    onProgress,
  } = params;

  const detectedSourceLanguage =
    !sourceLanguage || sourceLanguage === 'auto'
      ? detectTextLanguage(
          segments.map((s) => s.text),
          'pt-BR'
        )
      : normalizeLanguageCode(sourceLanguage, 'pt-BR');

  const normalizedTarget = normalizeLanguageCode(targetLanguage, targetLanguage);
  if (!segments.length) {
    return {
      detectedSourceLanguage,
      resolvedProvider: 'offline',
      translatedTexts: [],
    };
  }

  if (signal?.aborted) {
    throw new Error('__TASK_CANCELLED__');
  }

  const targetLabel = getLanguageDisplayName(normalizedTarget);
  const styleLabel =
    style === 'professional'
      ? 'professional, grammatically polished, natural spoken tone'
      : style === 'casual' || style === 'conversational'
        ? 'casual, conversational, idiomatic spoken tone adapting slang naturally'
        : 'natural spoken tone preserving idioms, context and proper nouns';

  onProgress?.(25, `Traduzindo ${segments.length} falas para ${targetLabel}...`);

  const workerUrl = validateSafeProviderEnvUrl(process.env.AI_WORKER_URL);
  const extUrl = validateSafeProviderEnvUrl(process.env.TRANSLATION_PROVIDER_URL);
  const ollamaUrl = validateSafeProviderEnvUrl(process.env.OLLAMA_URL);

  // Provider 1: Local AI Worker
  if ((providerId === 'auto' || providerId === 'local_worker') && workerUrl) {
    try {
      const res = await undiciFetch(`${workerUrl}/translate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          texts: segments.map((s) => s.text),
          sourceLanguage: detectedSourceLanguage,
          targetLanguage: normalizedTarget,
          style,
          preserveProperNouns: true,
        }),
        signal: signal ?? AbortSignal.timeout(45_000),
        dispatcher: httpAgent,
      });
      if (res.ok) {
        const data = (await res.json()) as { translations?: unknown[] };
        if (Array.isArray(data.translations) && data.translations.length === segments.length) {
          return {
            detectedSourceLanguage,
            resolvedProvider: 'local_worker',
            translatedTexts: data.translations.map((t, i) =>
              finalizeGrammarAndPunctuation(String(t || segments[i].text), normalizedTarget)
            ),
          };
        }
      }
    } catch (err) {
      if (signal?.aborted) throw new Error('__TASK_CANCELLED__');
      if (providerId === 'local_worker') {
        throw new Error(
          `Falha no worker de tradução local: ${err instanceof Error ? err.message : 'indisponível'}`
        );
      }
    }
  }

  // Provider 2: Configured External HTTP Translation Provider (server env only)
  if ((providerId === 'auto' || providerId === 'external_http') && extUrl) {
    try {
      const res = await undiciFetch(extUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          texts: segments.map((s) => s.text),
          source: detectedSourceLanguage.slice(0, 2),
          target: normalizedTarget.slice(0, 2),
          targetLanguage: normalizedTarget,
          style,
        }),
        signal: signal ?? AbortSignal.timeout(30_000),
        dispatcher: httpAgent,
      });
      if (res.ok) {
        const data = (await res.json()) as { translations?: unknown[] };
        if (Array.isArray(data.translations) && data.translations.length === segments.length) {
          return {
            detectedSourceLanguage,
            resolvedProvider: 'external_http',
            translatedTexts: data.translations.map((t, i) =>
              finalizeGrammarAndPunctuation(String(t || segments[i].text), normalizedTarget)
            ),
          };
        }
      }
    } catch (err) {
      if (signal?.aborted) throw new Error('__TASK_CANCELLED__');
      if (providerId === 'external_http') {
        throw new Error(
          `Provedor externo de tradução falhou: ${err instanceof Error ? err.message : 'erro de rede'}`
        );
      }
    }
  }

  // Provider 3: Local Ollama LLM with context window + proper noun & idiom fidelity
  if ((providerId === 'auto' || providerId === 'ollama') && ollamaUrl) {
    try {
      const contextualPayload = segments.map((s, idx) => ({
        index: idx,
        speaker: s.speaker || 'Speaker 1',
        prev: idx > 0 ? segments[idx - 1].text : '',
        text: s.text,
        next: idx < segments.length - 1 ? segments[idx + 1].text : '',
      }));
      const res = await undiciFetch(`${ollamaUrl}/api/generate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: process.env.OLLAMA_MODEL || 'qwen2.5:3b',
          stream: false,
          format: 'json',
          prompt:
            `You are a native dubbing and subtitle translator from ${getLanguageDisplayName(detectedSourceLanguage)} to ${targetLabel}.\n` +
            `Translate each "text" item into ${targetLabel} using a ${styleLabel}.\n` +
            `Rules: use "prev" and "next" for context, avoid literal word-for-word phrasing, adapt slang/idioms naturally, preserve proper nouns and brand names unchanged, fix grammar and punctuation.\n` +
            `Return ONLY JSON {"translations": string[]} with exact length ${segments.length}.\n` +
            `Items: ${JSON.stringify(contextualPayload)}`,
        }),
        signal: signal ?? AbortSignal.timeout(45_000),
        dispatcher: httpAgent,
      });
      if (res.ok) {
        const data = (await res.json()) as { response?: string };
        const parsed = JSON.parse(data.response || '{}') as { translations?: unknown[] };
        if (Array.isArray(parsed.translations) && parsed.translations.length === segments.length) {
          return {
            detectedSourceLanguage,
            resolvedProvider: 'ollama',
            translatedTexts: parsed.translations.map((t, i) =>
              finalizeGrammarAndPunctuation(String(t || segments[i].text), normalizedTarget)
            ),
          };
        }
      }
    } catch (err) {
      if (signal?.aborted) throw new Error('__TASK_CANCELLED__');
      if (providerId === 'ollama') {
        throw new Error(
          `Provedor Ollama indisponível: ${err instanceof Error ? err.message : 'timeout'}`
        );
      }
    }
  }

  // Provider 4: Built-in Offline Context-Aware Translator
  const translatedTexts = segments.map((seg, i) =>
    offlineContextualTranslateLine({
      text: seg.text,
      prevText: i > 0 ? segments[i - 1].text : undefined,
      nextText: i < segments.length - 1 ? segments[i + 1].text : undefined,
      sourceLanguage: detectedSourceLanguage,
      targetLanguage: normalizedTarget,
      style,
    })
  );

  return {
    detectedSourceLanguage,
    resolvedProvider: 'offline',
    translatedTexts,
  };
}
