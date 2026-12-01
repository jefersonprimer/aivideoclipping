import fs from 'fs';
import path from 'path';
import { storage } from '../storage.ts';

const NOTO_COLOR_EMOJI_PATH = '/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf';
const DEJAVU_BOLD_PATH = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';

interface SfntTableRef {
  offset: number;
  length: number;
}

function readSfntTables(buf: Buffer): Record<string, SfntTableRef> {
  const numTables = buf.readUInt16BE(4);
  const tables: Record<string, SfntTableRef> = {};
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16;
    const tag = buf.toString('latin1', rec, rec + 4);
    const offset = buf.readUInt32BE(rec + 8);
    const length = buf.readUInt32BE(rec + 12);
    tables[tag] = { offset, length };
  }
  return tables;
}

function parseCmapCodepoints(buf: Buffer, cmapOffset: number): Map<number, number> {
  const map = new Map<number, number>();
  const numTables = buf.readUInt16BE(cmapOffset + 2);
  let fmt12Offset: number | null = null;
  let fmt4Offset: number | null = null;

  for (let i = 0; i < numTables; i++) {
    const rec = cmapOffset + 4 + i * 8;
    const subOffset = cmapOffset + buf.readUInt32BE(rec + 4);
    const format = buf.readUInt16BE(subOffset);
    if (format === 12 && fmt12Offset === null) {
      fmt12Offset = subOffset;
    } else if (format === 4 && fmt4Offset === null) {
      fmt4Offset = subOffset;
    }
  }

  if (fmt12Offset !== null) {
    const numGroups = buf.readUInt32BE(fmt12Offset + 12);
    for (let i = 0; i < numGroups; i++) {
      const rec = fmt12Offset + 16 + i * 12;
      const startCp = buf.readUInt32BE(rec);
      const endCp = buf.readUInt32BE(rec + 4);
      const startGlyph = buf.readUInt32BE(rec + 8);
      for (let cp = startCp; cp <= endCp; cp++) {
        map.set(cp, startGlyph + (cp - startCp));
      }
    }
    return map;
  }

  if (fmt4Offset !== null) {
    const segCount = buf.readUInt16BE(fmt4Offset + 6) / 2;
    const endCodeOff = fmt4Offset + 14;
    const startCodeOff = endCodeOff + segCount * 2 + 2;
    const idDeltaOff = startCodeOff + segCount * 2;
    const idRangeOffsetOff = idDeltaOff + segCount * 2;
    for (let i = 0; i < segCount; i++) {
      const endCode = buf.readUInt16BE(endCodeOff + i * 2);
      const startCode = buf.readUInt16BE(startCodeOff + i * 2);
      if (startCode === 0xffff && endCode === 0xffff) continue;
      const idDelta = buf.readInt16BE(idDeltaOff + i * 2);
      const rangePos = idRangeOffsetOff + i * 2;
      const idRangeOffset = buf.readUInt16BE(rangePos);
      for (let cp = startCode; cp <= endCode; cp++) {
        let gid = 0;
        if (idRangeOffset === 0) {
          gid = (cp + idDelta) & 0xffff;
        } else {
          const glyphOffset = rangePos + idRangeOffset + (cp - startCode) * 2;
          const raw = buf.readUInt16BE(glyphOffset);
          gid = raw === 0 ? 0 : (raw + idDelta) & 0xffff;
        }
        if (gid > 0) map.set(cp, gid);
      }
    }
  }

  return map;
}

function readCoverageIndex(buf: Buffer, covOffset: number, glyphId: number): number {
  const format = buf.readUInt16BE(covOffset);
  if (format === 1) {
    const count = buf.readUInt16BE(covOffset + 2);
    let lo = 0;
    let hi = count - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const g = buf.readUInt16BE(covOffset + 4 + mid * 2);
      if (g === glyphId) return mid;
      if (g < glyphId) lo = mid + 1;
      else hi = mid - 1;
    }
    return -1;
  }
  if (format === 2) {
    const rangeCount = buf.readUInt16BE(covOffset + 2);
    let lo = 0;
    let hi = rangeCount - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const rec = covOffset + 4 + mid * 6;
      const startGlyph = buf.readUInt16BE(rec);
      const endGlyph = buf.readUInt16BE(rec + 2);
      if (glyphId < startGlyph) hi = mid - 1;
      else if (glyphId > endGlyph) lo = mid + 1;
      else {
        const startCoverageIdx = buf.readUInt16BE(rec + 4);
        return startCoverageIdx + (glyphId - startGlyph);
      }
    }
  }
  return -1;
}

interface LigatureEntry {
  components: number[];
  ligatureGlyph: number;
}

function parseGsubLigatures(buf: Buffer, gsubOffset: number): Map<number, LigatureEntry[]> {
  const ligMap = new Map<number, LigatureEntry[]>();
  const lookupListOff = gsubOffset + buf.readUInt16BE(gsubOffset + 8);
  const lookupCount = buf.readUInt16BE(lookupListOff);

  for (let i = 0; i < lookupCount; i++) {
    const lookupOff = lookupListOff + buf.readUInt16BE(lookupListOff + 2 + i * 2);
    const lookupType = buf.readUInt16BE(lookupOff);
    if (lookupType !== 4) continue;
    const subTableCount = buf.readUInt16BE(lookupOff + 4);

    for (let s = 0; s < subTableCount; s++) {
      const subOff = lookupOff + buf.readUInt16BE(lookupOff + 6 + s * 2);
      const fmt = buf.readUInt16BE(subOff);
      if (fmt !== 1) continue;
      const covOff = subOff + buf.readUInt16BE(subOff + 2);
      const ligSetCount = buf.readUInt16BE(subOff + 4);

      const covFmt = buf.readUInt16BE(covOff);
      const firstGlyphs: number[] = [];
      if (covFmt === 1) {
        const cnt = buf.readUInt16BE(covOff + 2);
        for (let k = 0; k < cnt; k++) {
          firstGlyphs.push(buf.readUInt16BE(covOff + 4 + k * 2));
        }
      } else if (covFmt === 2) {
        const rCnt = buf.readUInt16BE(covOff + 2);
        for (let r = 0; r < rCnt; r++) {
          const rec = covOff + 4 + r * 6;
          const sg = buf.readUInt16BE(rec);
          const eg = buf.readUInt16BE(rec + 2);
          for (let g = sg; g <= eg; g++) firstGlyphs.push(g);
        }
      }

      for (let setIdx = 0; setIdx < Math.min(ligSetCount, firstGlyphs.length); setIdx++) {
        const firstGlyph = firstGlyphs[setIdx];
        const covIdx = readCoverageIndex(buf, covOff, firstGlyph);
        if (covIdx < 0 || covIdx >= ligSetCount) continue;
        const ligSetOff = subOff + buf.readUInt16BE(subOff + 6 + covIdx * 2);
        const ligCount = buf.readUInt16BE(ligSetOff);
        const entries = ligMap.get(firstGlyph) ?? [];

        for (let l = 0; l < ligCount; l++) {
          const ligOff = ligSetOff + buf.readUInt16BE(ligSetOff + 2 + l * 2);
          const ligatureGlyph = buf.readUInt16BE(ligOff);
          const compCount = buf.readUInt16BE(ligOff + 2);
          const components: number[] = [];
          for (let c = 0; c < compCount - 1; c++) {
            components.push(buf.readUInt16BE(ligOff + 4 + c * 2));
          }
          entries.push({ components, ligatureGlyph });
        }
        // Longer sequences first so ZWJ chains win over shorter prefixes
        entries.sort((a, b) => b.components.length - a.components.length);
        ligMap.set(firstGlyph, entries);
      }
    }
  }

  return ligMap;
}

interface CblcSubtable {
  firstGlyph: number;
  lastGlyph: number;
  indexFormat: number;
  imageFormat: number;
  imageDataOffset: number;
  subHeaderOffset: number;
}

interface ParsedNotoEmojiFont {
  buf: Buffer;
  cmap: Map<number, number>;
  ligatures: Map<number, LigatureEntry[]>;
  cbdtOffset: number;
  subtables: CblcSubtable[];
}

interface ParsedDejaVuMetrics {
  unitsPerEm: number;
  cmap: Map<number, number>;
  advances: number[];
  fallbackAdvance: number;
}

let cachedNotoFont: ParsedNotoEmojiFont | null = null;
let cachedDejaVuMetrics: ParsedDejaVuMetrics | null = null;

function loadNotoFont(): ParsedNotoEmojiFont | null {
  if (cachedNotoFont) return cachedNotoFont;
  if (!fs.existsSync(NOTO_COLOR_EMOJI_PATH)) return null;

  const buf = fs.readFileSync(NOTO_COLOR_EMOJI_PATH);
  const tables = readSfntTables(buf);
  if (!tables.cmap || !tables.CBLC || !tables.CBDT) return null;

  const cmap = parseCmapCodepoints(buf, tables.cmap.offset);
  const ligatures = tables.GSUB
    ? parseGsubLigatures(buf, tables.GSUB.offset)
    : new Map<number, LigatureEntry[]>();

  const cblcOff = tables.CBLC.offset;
  const idxArrayOffset = buf.readUInt32BE(cblcOff + 8);
  const numSubtables = buf.readUInt32BE(cblcOff + 16);
  const subtables: CblcSubtable[] = [];

  for (let i = 0; i < numSubtables; i++) {
    const rec = cblcOff + idxArrayOffset + i * 8;
    const firstGlyph = buf.readUInt16BE(rec);
    const lastGlyph = buf.readUInt16BE(rec + 2);
    const addOff = buf.readUInt32BE(rec + 4);
    const subHeaderOffset = cblcOff + idxArrayOffset + addOff;
    const indexFormat = buf.readUInt16BE(subHeaderOffset);
    const imageFormat = buf.readUInt16BE(subHeaderOffset + 2);
    const imageDataOffset = buf.readUInt32BE(subHeaderOffset + 4);
    subtables.push({
      firstGlyph,
      lastGlyph,
      indexFormat,
      imageFormat,
      imageDataOffset,
      subHeaderOffset,
    });
  }

  cachedNotoFont = {
    buf,
    cmap,
    ligatures,
    cbdtOffset: tables.CBDT.offset,
    subtables,
  };
  return cachedNotoFont;
}

function loadDejaVuMetrics(): ParsedDejaVuMetrics | null {
  if (cachedDejaVuMetrics) return cachedDejaVuMetrics;
  if (!fs.existsSync(DEJAVU_BOLD_PATH)) return null;

  const buf = fs.readFileSync(DEJAVU_BOLD_PATH);
  const tables = readSfntTables(buf);
  if (!tables.head || !tables.hhea || !tables.hmtx || !tables.cmap) return null;

  const unitsPerEm = buf.readUInt16BE(tables.head.offset + 18) || 2048;
  const numberOfHMetrics = buf.readUInt16BE(tables.hhea.offset + 34);
  const hmtxOff = tables.hmtx.offset;
  const advances: number[] = [];
  for (let i = 0; i < numberOfHMetrics; i++) {
    advances.push(buf.readUInt16BE(hmtxOff + i * 4));
  }
  const fallbackAdvance = advances[advances.length - 1] ?? Math.round(unitsPerEm * 0.6);
  const cmap = parseCmapCodepoints(buf, tables.cmap.offset);

  cachedDejaVuMetrics = { unitsPerEm, cmap, advances, fallbackAdvance };
  return cachedDejaVuMetrics;
}

function resolveEmojiGlyphId(font: ParsedNotoEmojiFont, emoji: string): number | null {
  const cps = Array.from(emoji).map((ch) => ch.codePointAt(0) ?? 0).filter((cp) => cp > 0);
  if (cps.length === 0) return null;

  const trySequence = (seq: number[]): number | null => {
    const gids = seq.map((cp) => font.cmap.get(cp) ?? 0);
    if (gids.length === 1 && gids[0] > 0) return gids[0];
    if (gids.some((g) => g === 0)) return null;

    const first = gids[0];
    const entries = font.ligatures.get(first) ?? [];
    const rest = gids.slice(1);
    for (const entry of entries) {
      if (
        entry.components.length === rest.length &&
        entry.components.every((g, idx) => g === rest[idx])
      ) {
        return entry.ligatureGlyph;
      }
    }
    return null;
  };

  const exact = trySequence(cps);
  if (exact) return exact;

  // Strip variation selector U+FE0F / U+FE0E (e.g. ❤️ -> ❤, ⚡️ -> ⚡)
  const noVs = cps.filter((cp) => cp !== 0xfe0f && cp !== 0xfe0e);
  if (noVs.length !== cps.length) {
    const hit = trySequence(noVs);
    if (hit) return hit;
  }

  // Fallback to first renderable codepoint glyph (ignoring ZWJ)
  for (const cp of noVs) {
    if (cp === 0x200d) continue;
    const gid = font.cmap.get(cp);
    if (gid && gid > 0) return gid;
  }

  return null;
}

function extractPngForGlyphId(font: ParsedNotoEmojiFont, gid: number): Buffer | null {
  const sub = font.subtables.find((s) => gid >= s.firstGlyph && gid <= s.lastGlyph);
  if (!sub || sub.indexFormat !== 1 || sub.imageFormat !== 17) return null;

  const relIdx = gid - sub.firstGlyph;
  const off0 = font.buf.readUInt32BE(sub.subHeaderOffset + 8 + relIdx * 4);
  const off1 = font.buf.readUInt32BE(sub.subHeaderOffset + 8 + (relIdx + 1) * 4);
  if (off1 <= off0 + 9) return null;

  const glyphDataPos = font.cbdtOffset + sub.imageDataOffset + off0;
  const dataLen = font.buf.readUInt32BE(glyphDataPos + 5);
  const pngStart = glyphDataPos + 9;
  const pngEnd = pngStart + dataLen;
  if (pngEnd > font.buf.length || dataLen < 16) return null;

  const slice = font.buf.subarray(pngStart, pngEnd);
  // Verify PNG signature
  if (slice[0] !== 0x89 || slice[1] !== 0x50 || slice[2] !== 0x4e || slice[3] !== 0x47) {
    return null;
  }
  return slice;
}

/**
 * Extracts a crisp full-color RGBA PNG for the requested Unicode emoji directly from
 * `/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf` and caches it in `storage/.emoji_cache/`.
 */
export async function ensureEmojiPngFile(emoji: string): Promise<string | null> {
  const clean = emoji.trim();
  if (!clean) return null;

  const cacheDir = storage.resolveSafePath('.emoji_cache');
  const hexKey = Array.from(clean)
    .map((c) => (c.codePointAt(0) ?? 0).toString(16))
    .join('_');
  const outPath = path.join(cacheDir, `${hexKey}.png`);

  if (fs.existsSync(outPath) && fs.statSync(outPath).size > 64) {
    return outPath;
  }

  const font = loadNotoFont();
  if (!font) return null;

  const gid = resolveEmojiGlyphId(font, clean);
  if (!gid) return null;

  const pngBuf = extractPngForGlyphId(font, gid);
  if (!pngBuf) return null;

  await fs.promises.mkdir(cacheDir, { recursive: true });
  await fs.promises.writeFile(outPath, pngBuf);
  return outPath;
}

export function measureTextWidthPx(
  text: string,
  fontSizePx: number,
  letterSpacingPx: number = 0
): number {
  const metrics = loadDejaVuMetrics();
  if (!metrics) {
    // Reasonable Bold sans-serif fallback if font file unavailable
    return text.length * fontSizePx * 0.58 + Math.max(0, text.length - 1) * letterSpacingPx;
  }

  let total = 0;
  const chars = Array.from(text);
  for (let i = 0; i < chars.length; i++) {
    const cp = chars[i].codePointAt(0) ?? 32;
    const gid = metrics.cmap.get(cp);
    const adv =
      gid !== undefined && gid < metrics.advances.length
        ? metrics.advances[gid]
        : gid !== undefined
          ? metrics.fallbackAdvance
          : Math.round(metrics.unitsPerEm * 0.34);
    total += (adv * fontSizePx) / metrics.unitsPerEm;
    if (i > 0) total += letterSpacingPx;
  }
  return total;
}

/**
 * Returns the exact invisible ASS spacer string (`{\alpha&HFF&}...\alpha&H00&`) whose
 * horizontal advance width matches `targetEmojiWidthPx` in DejaVu Sans Bold.
 */
export function buildAssSpacerToken(
  fontSizePx: number,
  letterSpacingPx: number
): { assToken: string; spacerWidthPx: number; emojiSizePx: number } {
  const emojiSizePx = Math.round(fontSizePx * 1.06);
  const emDash = '\u2003'; // EM SPACE (1em)
  const emWidth = Math.max(10, measureTextWidthPx(emDash, fontSizePx, letterSpacingPx));
  // Compute percentage fscx so 1 EM space (plus letterSpacing) equals emojiSizePx * 1.08
  const targetWidth = Math.round(emojiSizePx * 1.1);
  const scalePct = Math.max(60, Math.min(240, Math.round((targetWidth / emWidth) * 100)));
  const actualWidth = (emWidth * scalePct) / 100;
  const assToken = `{\\1a&HFF&\\3a&HFF&\\4a&HFF&\\fscx${scalePct}}${emDash}{\\1a&H00&\\3a&H00&\\4a&H00&\\fscx100}`;
  return {
    assToken,
    spacerWidthPx: actualWidth,
    emojiSizePx,
  };
}
