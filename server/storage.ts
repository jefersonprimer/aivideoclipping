import fs from 'fs';
import path from 'path';
import type { AppSettings, DatabaseState, SubtitleStyle } from './types.ts';

export const DEFAULT_SUBTITLE_STYLE: SubtitleStyle = {
  enabled: true,
  presetId: 'viral-bold',
  fontFamily: 'DejaVu Sans',
  fontSize: 56,
  primaryColor: '#FFFFFF',
  highlightColor: '#FACC15',
  outlineColor: '#000000',
  backgroundBox: false,
  backgroundColor: '#000000',
  position: 'bottom',
  wordHighlight: true,
  uppercase: true,
  animation: 'pop',
};

export const DEFAULT_SETTINGS: AppSettings = {
  defaultLanguage: 'pt-BR',
  defaultAspectRatio: '9:16',
  defaultFramingMode: 'smart_layout',
  defaultSubtitleStyle: DEFAULT_SUBTITLE_STYLE,
  favoriteHookHeadlines: [],
  storageDriver: 'local',
  storagePath: './storage',
};

export interface StorageDriver {
  readonly rootDir: string;
  ensureProjectDirs(projectId: string): void;
  resolveSafePath(relativePath: string): string;
  saveBuffer(relativePath: string, buffer: Buffer): Promise<string>;
  getFilePath(relativePath: string): string;
  fileExists(relativePath: string): boolean;
  deleteFile(relativePath: string): void;
  deleteProjectFiles(projectId: string): void;
  deleteProjectFilesAsync(projectId: string): Promise<void>;
  getPublicUrl(relativePath: string): string;
}

const STORAGE_CATEGORIES = [
  'originals',
  'audio',
  'transcripts',
  'clips',
  'subtitles',
  'thumbnails',
  'gaming_analysis',
  'longvideo_analysis',
  'talking_analysis',
  'music_library',
  'audio_enhanced',
  'broll_assets',
  'pip_assets',
  'media_library',
  'sfx_library',
  'sfx_cache',
  'zoom_cache',
  'transition_cache',
  'dubbing_cache',
  'job_checkpoints',
] as const;

export class LocalStorageDriver implements StorageDriver {
  public readonly rootDir: string;

  constructor(baseDir: string = path.resolve(process.cwd(), 'storage')) {
    this.rootDir = path.resolve(baseDir);
    fs.mkdirSync(this.rootDir, { recursive: true });
    for (const cat of STORAGE_CATEGORIES) {
      fs.mkdirSync(path.join(this.rootDir, cat), { recursive: true });
    }
  }

  public ensureProjectDirs(projectId: string): void {
    const safeId = this.sanitizeId(projectId);
    for (const cat of STORAGE_CATEGORIES) {
      fs.mkdirSync(path.join(this.rootDir, cat, safeId), { recursive: true });
    }
  }

  public resolveSafePath(relativePath: string): string {
    const cleaned = relativePath.replace(/^\/+/, '');
    const resolved = path.resolve(this.rootDir, cleaned);
    if (!resolved.startsWith(this.rootDir + path.sep) && resolved !== this.rootDir) {
      throw new Error('Acesso de caminho fora do diretório de armazenamento bloqueado.');
    }
    return resolved;
  }

  public async saveBuffer(relativePath: string, buffer: Buffer): Promise<string> {
    const target = this.resolveSafePath(relativePath);
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    await fs.promises.writeFile(target, buffer);
    return relativePath;
  }

  public getFilePath(relativePath: string): string {
    return this.resolveSafePath(relativePath);
  }

  public fileExists(relativePath: string): boolean {
    try {
      const target = this.resolveSafePath(relativePath);
      return fs.existsSync(target) && fs.statSync(target).isFile();
    } catch {
      return false;
    }
  }

  public deleteFile(relativePath: string): void {
    try {
      const target = this.resolveSafePath(relativePath);
      if (fs.existsSync(target)) {
        fs.unlinkSync(target);
      }
    } catch {
      // Ignore missing or invalid files on cleanup
    }
  }

  public deleteProjectFiles(projectId: string): void {
    let safeId: string;
    try {
      safeId = this.sanitizeId(projectId);
    } catch {
      return;
    }
    for (const cat of STORAGE_CATEGORIES) {
      try {
        const dirPath = this.resolveSafePath(path.join(cat, safeId));
        if (fs.existsSync(dirPath)) {
          fs.rmSync(dirPath, { recursive: true, force: true });
        }
      } catch {
        // Ignore locked or already-removed project files during cleanup
      }
    }
  }

  public async deleteProjectFilesAsync(projectId: string): Promise<void> {
    let safeId: string;
    try {
      safeId = this.sanitizeId(projectId);
    } catch {
      return;
    }
    await Promise.allSettled(
      STORAGE_CATEGORIES.map(async (cat) => {
        try {
          const dirPath = this.resolveSafePath(path.join(cat, safeId));
          await fs.promises.rm(dirPath, { recursive: true, force: true });
        } catch {
          // Ignore locked or already-removed project files during cleanup
        }
      })
    );
  }

  public getPublicUrl(relativePath: string): string {
    return `/storage/${relativePath.replace(/^\/+/, '')}`;
  }

  private sanitizeId(id: string): string {
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
      throw new Error('Identificador de projeto inválido.');
    }
    return id;
  }
}

export const storage = new LocalStorageDriver();

const DB_FILE = path.join(storage.rootDir, 'db.json');

function createInitialDb(): DatabaseState {
  return {
    projects: [],
    mediaFiles: [],
    mediaLibrary: [],
    transcripts: [],
    clips: [],
    jobs: [],
    settings: {
      ...DEFAULT_SETTINGS,
      defaultSubtitleStyle: { ...DEFAULT_SUBTITLE_STYLE },
    },
  };
}

class JsonDatabase {
  private state: DatabaseState;

  constructor() {
    this.state = this.load();
  }

  private load(): DatabaseState {
    try {
      if (fs.existsSync(DB_FILE)) {
        const raw = fs.readFileSync(DB_FILE, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<DatabaseState>;
        const initial = createInitialDb();
        // Reset any interrupted jobs from a previous shutdown to failed
        const jobs = (parsed.jobs ?? []).map((job) => {
          if (
            job.status !== 'completed' &&
            job.status !== 'failed' &&
            job.status !== 'cancelled'
          ) {
            return {
              ...job,
              status: 'failed' as const,
              error: 'Processamento interrompido ao reiniciar o servidor.',
              message: 'Interrompido ao reiniciar',
            };
          }
          return job;
        });
        return {
          projects: parsed.projects ?? initial.projects,
          mediaFiles: parsed.mediaFiles ?? initial.mediaFiles,
          mediaLibrary: parsed.mediaLibrary ?? initial.mediaLibrary,
          transcripts: parsed.transcripts ?? initial.transcripts,
          clips: (parsed.clips ?? initial.clips).map((c) =>
            c.renderStatus === 'rendering' ? { ...c, renderStatus: 'idle' as const } : c
          ),
          jobs,
          settings: {
            ...initial.settings,
            ...(parsed.settings ?? {}),
            favoriteHookHeadlines: Array.isArray(parsed.settings?.favoriteHookHeadlines)
              ? parsed.settings!.favoriteHookHeadlines.slice(0, 60)
              : [],
            defaultSubtitleStyle: {
              ...initial.settings.defaultSubtitleStyle,
              ...(parsed.settings?.defaultSubtitleStyle ?? {}),
            },
          },
        };
      }
    } catch (err) {
      console.error('Erro ao carregar db.json, recriando estado inicial:', err);
    }
    const fresh = createInitialDb();
    this.saveState(fresh);
    return fresh;
  }

  private saveState(state: DatabaseState): void {
    const tmpFile = `${DB_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf-8');
    fs.renameSync(tmpFile, DB_FILE);
  }

  public get(): DatabaseState {
    return this.state;
  }

  public commit(): void {
    this.saveState(this.state);
  }
}

export const db = new JsonDatabase();
