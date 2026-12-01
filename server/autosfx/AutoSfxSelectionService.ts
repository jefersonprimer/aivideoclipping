import crypto from 'crypto';
import type {
  AutoSfxAnalysisCache,
  AutoSfxAnalysisMoment,
  AutoSfxConfig,
  AutoSfxEvent,
  AutoSfxMomentKind,
  AutoSfxSnapshot,
  AutoSfxStyle,
  SfxCategory,
  SfxLibraryItem,
} from '../types.ts';

const VALID_STYLES = new Set<AutoSfxStyle>(['balanced', 'comedy', 'cinematic', 'gaming']);
const VALID_CATEGORIES = new Set<SfxCategory>([
  'comedy',
  'transitions',
  'impact',
  'suspense',
  'gaming',
  'ambient',
]);

export function createDefaultAutoSfxConfig(
  overrides: Partial<AutoSfxConfig> = {}
): AutoSfxConfig {
  return {
    enabled: Boolean(overrides.enabled),
    style: VALID_STYLES.has(overrides.style as AutoSfxStyle)
      ? (overrides.style as AutoSfxStyle)
      : 'balanced',
    intensity:
      typeof overrides.intensity === 'number' && Number.isFinite(overrides.intensity)
        ? Math.max(0, Math.min(100, Math.round(overrides.intensity)))
        : 60,
    masterVolume:
      typeof overrides.masterVolume === 'number' && Number.isFinite(overrides.masterVolume)
        ? Math.max(0.1, Math.min(1.5, Number(overrides.masterVolume.toFixed(2))))
        : 0.85,
    duckDuringSpeech: overrides.duckDuringSpeech !== false,
    events: Array.isArray(overrides.events) ? overrides.events : [],
    draftEvents: Array.isArray(overrides.draftEvents) ? overrides.draftEvents : undefined,
    hasPendingDraft: Boolean(overrides.hasPendingDraft),
    undoStack: Array.isArray(overrides.undoStack) ? overrides.undoStack.slice(-25) : [],
    redoStack: Array.isArray(overrides.redoStack) ? overrides.redoStack.slice(-25) : [],
    analysisCache: overrides.analysisCache,
    previewCacheHash: overrides.previewCacheHash,
    previewRelativePath: overrides.previewRelativePath,
    status: overrides.status ?? 'idle',
    progressPct: overrides.progressPct,
    progressStage: overrides.progressStage,
    progressMessage: overrides.progressMessage,
    lastGeneratedAt: overrides.lastGeneratedAt,
    error: overrides.error,
  };
}

function sanitizeEvent(raw: unknown, maxDurationSec?: number): AutoSfxEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const sfxId = typeof obj.sfxId === 'string' ? obj.sfxId.trim().slice(0, 120) : '';
  if (!sfxId) return null;

  const startRaw = Number(obj.startSec);
  const startSec = Number.isFinite(startRaw)
    ? Math.max(0, maxDurationSec ? Math.min(maxDurationSec - 0.05, startRaw) : startRaw)
    : 0;

  const durRaw = Number(obj.durationSec);
  const durationSec = Number.isFinite(durRaw)
    ? Math.max(0.12, Math.min(12, durRaw))
    : 0.65;

  const trimRaw = Number(obj.trimStartSec);
  const trimStartSec = Number.isFinite(trimRaw) ? Math.max(0, Math.min(5, trimRaw)) : 0;

  const volRaw = Number(obj.volume);
  const volume = Number.isFinite(volRaw) ? Math.max(0.05, Math.min(1.5, volRaw)) : 0.65;

  const fadeInRaw = Number(obj.fadeInSec);
  const fadeInSec = Number.isFinite(fadeInRaw)
    ? Math.max(0, Math.min(durationSec * 0.45, fadeInRaw))
    : 0.02;

  const fadeOutRaw = Number(obj.fadeOutSec);
  const fadeOutSec = Number.isFinite(fadeOutRaw)
    ? Math.max(0.02, Math.min(durationSec * 0.7, fadeOutRaw))
    : Math.min(0.18, durationSec * 0.35);

  const category = VALID_CATEGORIES.has(obj.category as SfxCategory)
    ? (obj.category as SfxCategory)
    : 'transitions';

  return {
    id:
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().slice(0, 64)
        : `sfx_${crypto.randomUUID().slice(0, 8)}`,
    sfxId,
    name:
      typeof obj.name === 'string' && obj.name.trim()
        ? obj.name.trim().slice(0, 80)
        : sfxId,
    category,
    startSec: Number(startSec.toFixed(3)),
    durationSec: Number(durationSec.toFixed(3)),
    trimStartSec: Number(trimStartSec.toFixed(3)),
    volume: Number(volume.toFixed(2)),
    fadeInSec: Number(fadeInSec.toFixed(3)),
    fadeOutSec: Number(fadeOutSec.toFixed(3)),
    reason:
      typeof obj.reason === 'string' && obj.reason.trim()
        ? obj.reason.trim().slice(0, 140)
        : 'Efeito sonoro',
    confidence:
      typeof obj.confidence === 'number' && Number.isFinite(obj.confidence)
        ? Math.max(0, Math.min(1, Number(obj.confidence.toFixed(2))))
        : 0.85,
    momentKind:
      typeof obj.momentKind === 'string'
        ? (obj.momentKind as AutoSfxMomentKind)
        : undefined,
    source: obj.source === 'manual' ? 'manual' : 'ai',
  };
}

export function sanitizeAutoSfxConfig(
  incoming: Partial<AutoSfxConfig>,
  base?: AutoSfxConfig,
  maxDurationSec?: number
): AutoSfxConfig {
  const merged = createDefaultAutoSfxConfig({
    ...(base ?? {}),
    ...incoming,
  });

  if (Array.isArray(incoming.events)) {
    merged.events = incoming.events
      .map((ev) => sanitizeEvent(ev, maxDurationSec))
      .filter((ev): ev is AutoSfxEvent => ev !== null)
      .sort((a, b) => a.startSec - b.startSec)
      .slice(0, 40);
  } else if (base?.events) {
    merged.events = base.events;
  }

  if (Array.isArray(incoming.draftEvents)) {
    merged.draftEvents = incoming.draftEvents
      .map((ev) => sanitizeEvent(ev, maxDurationSec))
      .filter((ev): ev is AutoSfxEvent => ev !== null)
      .sort((a, b) => a.startSec - b.startSec)
      .slice(0, 40);
  } else if (incoming.draftEvents === undefined && base?.draftEvents) {
    merged.draftEvents = base.draftEvents;
  }

  return merged;
}

function getCandidateIdsForMoment(
  kind: AutoSfxMomentKind,
  style: AutoSfxStyle
): string[] {
  if (style === 'comedy') {
    switch (kind) {
      case 'comedy':
        return ['comedy-risada', 'comedy-comico-pop', 'comedy-bruh', 'comedy-vine-boom'];
      case 'surprise':
        return ['comedy-vine-boom', 'comedy-surpresa', 'comedy-comico-pop'];
      case 'confusion':
        return ['comedy-confusao', 'comedy-bruh', 'comedy-comico-pop'];
      case 'failure':
        return ['comedy-falha', 'comedy-bruh', 'comedy-confusao'];
      case 'impact':
      case 'explosion':
      case 'fall':
        return ['comedy-vine-boom', 'impact-pancada', 'impact-queda'];
      case 'zoom':
      case 'highlight':
      case 'transition':
        return ['comedy-comico-pop', 'transitions-pop', 'transitions-swipe'];
      case 'suspense':
      case 'tension':
        return ['suspense-stinger', 'suspense-batimento', 'comedy-vine-boom'];
      case 'pause_subtle':
        return ['comedy-bruh', 'ambient-vento'];
      case 'victory':
        return ['gaming-vitoria', 'comedy-surpresa'];
      case 'gaming_action':
      case 'alert':
        return ['gaming-tiro', 'comedy-comico-pop'];
    }
  }

  if (style === 'cinematic') {
    switch (kind) {
      case 'impact':
      case 'explosion':
        return ['impact-grave', 'impact-explosao', 'suspense-stinger'];
      case 'fall':
        return ['impact-queda', 'impact-grave'];
      case 'transition':
        return ['transitions-whoosh', 'transitions-rapida', 'transitions-swipe'];
      case 'zoom':
      case 'highlight':
        return ['transitions-zoom', 'suspense-stinger', 'transitions-whoosh'];
      case 'suspense':
      case 'tension':
      case 'pause_subtle':
        return ['suspense-riser', 'suspense-tensao', 'ambient-fundo', 'suspense-batimento'];
      case 'surprise':
        return ['suspense-stinger', 'impact-grave', 'comedy-surpresa'];
      case 'victory':
        return ['impact-grave', 'ambient-fundo', 'gaming-vitoria'];
      default:
        return ['transitions-whoosh', 'suspense-misterioso', 'impact-batida'];
    }
  }

  if (style === 'gaming') {
    switch (kind) {
      case 'gaming_action':
        return ['gaming-tiro', 'gaming-colisao', 'gaming-alerta'];
      case 'victory':
        return ['gaming-vitoria', 'impact-batida'];
      case 'failure':
        return ['gaming-derrota', 'comedy-falha'];
      case 'explosion':
        return ['gaming-explosao', 'impact-explosao'];
      case 'impact':
      case 'fall':
        return ['gaming-colisao', 'impact-pancada', 'impact-batida'];
      case 'alert':
        return ['gaming-alerta', 'transitions-pop'];
      case 'comedy':
        return ['comedy-vine-boom', 'comedy-bruh', 'comedy-risada'];
      case 'surprise':
        return ['gaming-alerta', 'comedy-vine-boom', 'comedy-surpresa'];
      case 'confusion':
        return ['comedy-confusao', 'gaming-alerta'];
      case 'zoom':
      case 'highlight':
        return ['transitions-pop', 'transitions-zoom', 'gaming-alerta'];
      case 'transition':
        return ['transitions-rapida', 'transitions-swipe', 'transitions-whoosh'];
      case 'suspense':
      case 'tension':
        return ['suspense-riser', 'suspense-batimento', 'gaming-alerta'];
      case 'pause_subtle':
        return ['ambient-urbano', 'transitions-whoosh'];
    }
  }

  // 'balanced' default
  switch (kind) {
    case 'comedy':
      return ['comedy-risada', 'comedy-comico-pop', 'comedy-bruh'];
    case 'surprise':
      return ['comedy-surpresa', 'comedy-vine-boom', 'transitions-pop'];
    case 'confusion':
      return ['comedy-confusao', 'comedy-comico-pop'];
    case 'failure':
      return ['comedy-falha', 'comedy-bruh'];
    case 'transition':
      return ['transitions-whoosh', 'transitions-swipe', 'transitions-rapida'];
    case 'zoom':
    case 'highlight':
      return ['transitions-pop', 'transitions-zoom', 'transitions-swipe'];
    case 'impact':
      return ['impact-batida', 'impact-pancada', 'impact-grave'];
    case 'fall':
      return ['impact-queda', 'impact-batida'];
    case 'explosion':
      return ['impact-explosao', 'impact-grave'];
    case 'suspense':
    case 'tension':
      return ['suspense-riser', 'suspense-misterioso', 'suspense-batimento'];
    case 'gaming_action':
      return ['gaming-tiro', 'gaming-colisao'];
    case 'victory':
      return ['gaming-vitoria', 'comedy-surpresa'];
    case 'alert':
      return ['gaming-alerta', 'transitions-pop'];
    case 'pause_subtle':
      return ['ambient-vento', 'ambient-fundo', 'suspense-misterioso'];
  }
}

function isSpeechOverlapping(
  startSec: number,
  endSec: number,
  speechRanges: Array<{ startSec: number; endSec: number }>
): boolean {
  return speechRanges.some((r) => endSec > r.startSec + 0.05 && startSec < r.endSec - 0.05);
}

export function selectAutoSfxEvents(params: {
  analysis: AutoSfxAnalysisCache;
  library: SfxLibraryItem[];
  clipDuration: number;
  style: AutoSfxStyle;
  intensity: number;
  duckDuringSpeech: boolean;
  seed?: number;
}): AutoSfxEvent[] {
  const { analysis, library, clipDuration, style, intensity, duckDuringSpeech, seed = 0 } = params;
  if (!library.length || clipDuration < 0.6) return [];

  const normIntensity = Math.max(0, Math.min(100, intensity)) / 100;
  const minScore = normIntensity >= 0.72 ? 0.46 : normIntensity >= 0.35 ? 0.6 : 0.74;
  const minGapSec = normIntensity >= 0.72 ? 1.2 : normIntensity >= 0.35 ? 2.1 : 3.4;
  const maxEvents = Math.max(
    1,
    Math.min(20, Math.round((clipDuration / 15) * (1.8 + normIntensity * 4.5)))
  );

  const byId = new Map(library.map((item) => [item.id, item]));
  const customItems = library.filter((item) => item.source === 'custom');
  const candidates = analysis.moments
    .filter((m) => m.score >= minScore && m.startSec >= 0 && m.startSec <= clipDuration - 0.2)
    .sort((a, b) => b.score - a.score);

  const chosen: Array<{ moment: AutoSfxAnalysisMoment; item: SfxLibraryItem }> = [];
  const usageCounts = new Map<string, number>();

  for (const moment of candidates) {
    if (chosen.length >= maxEvents) break;
    const tooClose = chosen.some((c) => Math.abs(c.moment.startSec - moment.startSec) < minGapSec);
    if (tooClose) continue;

    // Build ordered pool of matching SFX items: preferred style mapping + tag/category matches including user custom files
    const preferredIds = getCandidateIdsForMoment(moment.kind, style);
    const pool: SfxLibraryItem[] = [];
    for (const id of preferredIds) {
      const hit = byId.get(id);
      if (hit && !pool.some((p) => p.id === hit.id)) pool.push(hit);
    }

    // Include custom WAV/MP3 assets dropped into matching categories
    const targetCategories = new Set(pool.map((p) => p.category));
    for (const custom of customItems) {
      if (targetCategories.has(custom.category) && !pool.some((p) => p.id === custom.id)) {
        pool.push(custom);
      }
    }

    if (pool.length === 0) pool.push(library[0]);

    // Sort pool preferring least-used items and rotating deterministically by seed
    const rotatedPool = pool.map((item, idx) => ({
      item,
      used: usageCounts.get(item.id) ?? 0,
      tieIdx: (idx + seed) % pool.length,
    }));
    rotatedPool.sort((a, b) => a.used - b.used || a.tieIdx - b.tieIdx);

    const picked = rotatedPool[0].item;
    usageCounts.set(picked.id, (usageCounts.get(picked.id) ?? 0) + 1);
    chosen.push({ moment, item: picked });
  }

  chosen.sort((a, b) => a.moment.startSec - b.moment.startSec);

  const events: AutoSfxEvent[] = [];
  for (let i = 0; i < chosen.length; i++) {
    const { moment, item } = chosen[i];
    const nextStart = i + 1 < chosen.length ? chosen[i + 1].moment.startSec : clipDuration;
    const maxPlayableDur = Math.max(0.22, Math.min(clipDuration - moment.startSec, nextStart - moment.startSec - 0.08));
    const effectiveDur = Number(
      Math.min(item.durationSec, maxPlayableDur, item.category === 'ambient' ? 2.2 : 1.6).toFixed(2)
    );
    if (effectiveDur < 0.2) continue;

    const endSec = moment.startSec + effectiveDur;
    const overlapsSpeech = isSpeechOverlapping(
      moment.startSec,
      endSec,
      analysis.speechActiveRanges
    );
    const speechDuckFactor = duckDuringSpeech && overlapsSpeech ? 0.62 : 0.92;
    const styleEnergyScale = 0.72 + normIntensity * 0.32;
    const volume = Number(
      Math.max(0.14, Math.min(1.15, item.defaultVolume * speechDuckFactor * styleEnergyScale)).toFixed(2)
    );

    const fadeInSec = item.category === 'ambient' || item.category === 'suspense'
      ? Number(Math.min(0.22, effectiveDur * 0.25).toFixed(3))
      : 0.015;
    const fadeOutSec = Number(Math.min(0.32, Math.max(0.08, effectiveDur * 0.3)).toFixed(3));

    events.push({
      id: `sfx_${crypto.randomUUID().slice(0, 8)}`,
      sfxId: item.id,
      name: item.name,
      category: item.category,
      startSec: Number(moment.startSec.toFixed(2)),
      durationSec: effectiveDur,
      trimStartSec: 0,
      volume,
      fadeInSec,
      fadeOutSec,
      reason: moment.reason,
      confidence: moment.score,
      momentKind: moment.kind,
      source: 'ai',
    });
  }

  return events;
}

function pushSnapshot(
  config: AutoSfxConfig,
  label: string
): AutoSfxConfig {
  const snap: AutoSfxSnapshot = {
    id: `snap_${crypto.randomUUID().slice(0, 8)}`,
    label,
    createdAt: new Date().toISOString(),
    events: config.events.map((e) => ({ ...e })),
  };
  return {
    ...config,
    undoStack: [...config.undoStack, snap].slice(-25),
    redoStack: [],
  };
}

export type AutoSfxActionType =
  | 'apply_draft'
  | 'discard_draft'
  | 'update_event'
  | 'delete_event'
  | 'add_manual_event'
  | 'remove_all'
  | 'undo'
  | 'redo';

export function applyAutoSfxAction(params: {
  config: AutoSfxConfig;
  action: AutoSfxActionType;
  clipDuration: number;
  library: SfxLibraryItem[];
  eventId?: string;
  eventPatch?: Partial<AutoSfxEvent>;
  manualEvent?: { sfxId: string; startSec: number; volume?: number; durationSec?: number };
}): AutoSfxConfig {
  const { config, action, clipDuration, library, eventId, eventPatch, manualEvent } = params;
  const byId = new Map(library.map((item) => [item.id, item]));

  if (action === 'apply_draft') {
    if (!config.draftEvents) return config;
    const withSnap = pushSnapshot(config, 'Aplicar Auto SFX');
    return {
      ...withSnap,
      enabled: withSnap.draftEvents ? withSnap.draftEvents.length > 0 : withSnap.enabled,
      events: withSnap.draftEvents!.map((e) => ({ ...e })),
      draftEvents: undefined,
      hasPendingDraft: false,
      previewCacheHash: undefined,
      previewRelativePath: undefined,
      status: 'ready',
      lastGeneratedAt: new Date().toISOString(),
    };
  }

  if (action === 'discard_draft') {
    return {
      ...config,
      draftEvents: undefined,
      hasPendingDraft: false,
      previewCacheHash: undefined,
      previewRelativePath: undefined,
    };
  }

  if (action === 'remove_all') {
    const withSnap = pushSnapshot(config, 'Remover todos os SFX');
    return {
      ...withSnap,
      enabled: false,
      events: [],
      draftEvents: undefined,
      hasPendingDraft: false,
      previewCacheHash: undefined,
      previewRelativePath: undefined,
      status: 'idle',
    };
  }

  if (action === 'undo') {
    if (config.undoStack.length === 0) return config;
    const prevSnap = config.undoStack[config.undoStack.length - 1];
    const currentSnap: AutoSfxSnapshot = {
      id: `snap_${crypto.randomUUID().slice(0, 8)}`,
      label: 'Estado atual',
      createdAt: new Date().toISOString(),
      events: config.events.map((e) => ({ ...e })),
    };
    return {
      ...config,
      enabled: prevSnap.events.length > 0,
      events: prevSnap.events.map((e) => ({ ...e })),
      undoStack: config.undoStack.slice(0, -1),
      redoStack: [...config.redoStack, currentSnap].slice(-25),
      previewCacheHash: undefined,
      previewRelativePath: undefined,
    };
  }

  if (action === 'redo') {
    if (config.redoStack.length === 0) return config;
    const nextSnap = config.redoStack[config.redoStack.length - 1];
    const currentSnap: AutoSfxSnapshot = {
      id: `snap_${crypto.randomUUID().slice(0, 8)}`,
      label: 'Estado anterior',
      createdAt: new Date().toISOString(),
      events: config.events.map((e) => ({ ...e })),
    };
    return {
      ...config,
      enabled: nextSnap.events.length > 0,
      events: nextSnap.events.map((e) => ({ ...e })),
      undoStack: [...config.undoStack, currentSnap].slice(-25),
      redoStack: config.redoStack.slice(0, -1),
      previewCacheHash: undefined,
      previewRelativePath: undefined,
    };
  }

  if (action === 'delete_event' && eventId) {
    const targetList = config.hasPendingDraft && config.draftEvents ? 'draftEvents' : 'events';
    const currentList = (targetList === 'draftEvents' ? config.draftEvents : config.events) ?? [];
    if (!currentList.some((e) => e.id === eventId)) return config;
    const withSnap =
      targetList === 'events' ? pushSnapshot(config, 'Excluir SFX') : config;
    const filtered = currentList.filter((e) => e.id !== eventId);
    return {
      ...withSnap,
      ...(targetList === 'draftEvents'
        ? { draftEvents: filtered }
        : { events: filtered, enabled: filtered.length > 0 }),
      previewCacheHash: undefined,
      previewRelativePath: undefined,
    };
  }

  if (action === 'update_event' && eventId && eventPatch) {
    const targetList = config.hasPendingDraft && config.draftEvents ? 'draftEvents' : 'events';
    const currentList = (targetList === 'draftEvents' ? config.draftEvents : config.events) ?? [];
    if (!currentList.some((e) => e.id === eventId)) return config;
    const withSnap =
      targetList === 'events' ? pushSnapshot(config, 'Editar SFX') : config;

    const updated = currentList
      .map((ev) => {
        if (ev.id !== eventId) return ev;
        const nextLibItem =
          typeof eventPatch.sfxId === 'string' ? byId.get(eventPatch.sfxId) : undefined;
        const startSec =
          typeof eventPatch.startSec === 'number' && Number.isFinite(eventPatch.startSec)
            ? Math.max(0, Math.min(Math.max(0, clipDuration - 0.15), Number(eventPatch.startSec.toFixed(2))))
            : ev.startSec;
        const maxLibDur = nextLibItem ? nextLibItem.durationSec : 4;
        const durationSec =
          typeof eventPatch.durationSec === 'number' && Number.isFinite(eventPatch.durationSec)
            ? Math.max(0.15, Math.min(maxLibDur, clipDuration - startSec, Number(eventPatch.durationSec.toFixed(2))))
            : nextLibItem
              ? Math.min(nextLibItem.durationSec, Math.max(0.2, clipDuration - startSec))
              : Math.min(ev.durationSec, Math.max(0.15, clipDuration - startSec));
        const volume =
          typeof eventPatch.volume === 'number' && Number.isFinite(eventPatch.volume)
            ? Math.max(0.05, Math.min(1.5, Number(eventPatch.volume.toFixed(2))))
            : ev.volume;

        return {
          ...ev,
          sfxId: nextLibItem ? nextLibItem.id : ev.sfxId,
          name: nextLibItem ? nextLibItem.name : ev.name,
          category: nextLibItem ? nextLibItem.category : ev.category,
          startSec,
          durationSec: Number(durationSec.toFixed(2)),
          volume,
          fadeOutSec: Number(Math.min(ev.fadeOutSec, durationSec * 0.6).toFixed(3)),
        };
      })
      .sort((a, b) => a.startSec - b.startSec);

    return {
      ...withSnap,
      ...(targetList === 'draftEvents' ? { draftEvents: updated } : { events: updated }),
      previewCacheHash: undefined,
      previewRelativePath: undefined,
    };
  }

  if (action === 'add_manual_event' && manualEvent) {
    const libItem = byId.get(manualEvent.sfxId);
    if (!libItem) return config;
    const targetList = config.hasPendingDraft && config.draftEvents ? 'draftEvents' : 'events';
    const currentList = (targetList === 'draftEvents' ? config.draftEvents : config.events) ?? [];
    const withSnap =
      targetList === 'events' ? pushSnapshot(config, `Adicionar ${libItem.name}`) : config;

    const startSec = Number(
      Math.max(0, Math.min(Math.max(0, clipDuration - 0.15), manualEvent.startSec)).toFixed(2)
    );
    const durationSec = Number(
      Math.max(
        0.15,
        Math.min(
          libItem.durationSec,
          clipDuration - startSec,
          manualEvent.durationSec ?? libItem.durationSec
        )
      ).toFixed(2)
    );
    const created: AutoSfxEvent = {
      id: `sfx_${crypto.randomUUID().slice(0, 8)}`,
      sfxId: libItem.id,
      name: libItem.name,
      category: libItem.category,
      startSec,
      durationSec,
      trimStartSec: 0,
      volume:
        typeof manualEvent.volume === 'number' && Number.isFinite(manualEvent.volume)
          ? Math.max(0.05, Math.min(1.5, Number(manualEvent.volume.toFixed(2))))
          : libItem.defaultVolume,
      fadeInSec: libItem.category === 'ambient' ? 0.16 : 0.015,
      fadeOutSec: Number(Math.min(0.28, durationSec * 0.35).toFixed(3)),
      reason: 'Adicionado manualmente na timeline',
      confidence: 1,
      source: 'manual',
    };
    const nextEvents = [...currentList, created].sort((a, b) => a.startSec - b.startSec);
    return {
      ...withSnap,
      enabled: true,
      status: 'ready',
      ...(targetList === 'draftEvents'
        ? { draftEvents: nextEvents }
        : { events: nextEvents }),
      previewCacheHash: undefined,
      previewRelativePath: undefined,
    };
  }

  return config;
}
