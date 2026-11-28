import { execFile } from 'child_process';
import dns from 'dns';
import fs from 'fs';
import net from 'net';
import path from 'path';
import { Readable } from 'stream';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

const MAX_DOWNLOAD_BYTES = 500 * 1024 * 1024; // 500 MB
const ALLOWED_EXTENSIONS = new Set(['.mp4', '.mov', '.webm', '.mkv', '.m4v']);

const SOCIAL_HOST_PATTERNS = [
  /(^|\.)youtube\.com$/i,
  /(^|\.)youtu\.be$/i,
  /(^|\.)vimeo\.com$/i,
  /(^|\.)tiktok\.com$/i,
  /(^|\.)instagram\.com$/i,
  /(^|\.)twitch\.tv$/i,
  /(^|\.)x\.com$/i,
  /(^|\.)twitter\.com$/i,
];

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 127) return true; // Loopback 127.0.0.0/8
  if (a === 169 && b === 254) return true; // Link-local / metadata 169.254.0.0/16
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 192 && b === 0 && parts[2] === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isPrivateIp(ip: string): boolean {
  const cleaned = ip.trim().toLowerCase();
  if (net.isIPv4(cleaned)) {
    return isPrivateIpv4(cleaned);
  }
  if (net.isIPv6(cleaned)) {
    if (cleaned === '::' || cleaned === '::1') return true;
    if (cleaned.startsWith('fc') || cleaned.startsWith('fd')) return true; // ULA fc00::/7
    if (cleaned.startsWith('fe8') || cleaned.startsWith('fe9') || cleaned.startsWith('fea') || cleaned.startsWith('feb')) {
      return true; // Link-local fe80::/10
    }
    if (cleaned.startsWith('::ffff:')) {
      const v4 = cleaned.slice(7);
      if (net.isIPv4(v4)) return isPrivateIpv4(v4);
    }
    return false;
  }
  return true;
}

export async function validatePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('URL inválida. Informe um endereço http:// ou https:// válido.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Apenas links HTTP ou HTTPS são suportados.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('URLs com credenciais embutidas não são permitidas.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error('Endereços locais ou internos não são permitidos.');
  }

  if (net.isIP(host) !== 0) {
    throw new Error('Informe um domínio público válido em vez de um endereço IP literal.');
  }

  const records = await dns.promises.lookup(host, { all: true }).catch(() => []);
  if (records.length === 0) {
    throw new Error('Não foi possível resolver o domínio informado.');
  }

  for (const record of records) {
    if (isPrivateIp(record.address)) {
      throw new Error('O domínio aponta para um endereço de rede privado ou restrito.');
    }
  }

  return parsed;
}

function normalizeKnownDirectLinks(url: URL): URL {
  // Support public Google Drive file links -> direct download endpoint
  if (url.hostname === 'drive.google.com') {
    const match = url.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    const id = match?.[1] || url.searchParams.get('id');
    if (id) {
      return new URL(`https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`);
    }
  }
  // Support Dropbox share links -> raw download
  if (url.hostname === 'www.dropbox.com' || url.hostname === 'dropbox.com') {
    const copy = new URL(url.toString());
    copy.searchParams.set('dl', '1');
    return copy;
  }
  return url;
}

function isSocialPlatformHost(hostname: string): boolean {
  return SOCIAL_HOST_PATTERNS.some((re) => re.test(hostname));
}

function safeVideoTitle(title: string): string {
  const cleaned = title
    .normalize('NFC')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '')
    .slice(0, 180);
  return cleaned || 'video';
}

async function hasYtDlp(): Promise<boolean> {
  try {
    await execFileAsync('which', ['yt-dlp']);
    return true;
  } catch {
    return false;
  }
}

export interface DownloadedVideoResult {
  absPath: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
}

export async function downloadVideoFromUrl(
  rawUrl: string,
  destDir: string
): Promise<DownloadedVideoResult> {
  await fs.promises.mkdir(destDir, { recursive: true });
  let currentUrl = normalizeKnownDirectLinks(await validatePublicUrl(rawUrl));

  // If social video page (YouTube, Vimeo, etc.) and yt-dlp is installed locally, use it safely
  if (isSocialPlatformHost(currentUrl.hostname)) {
    const ytDlpAvailable = await hasYtDlp();
    if (!ytDlpAvailable) {
      throw new Error(
        'Links de páginas como YouTube, TikTok ou Instagram exigem o yt-dlp instalado no ambiente local. Cole um link direto de vídeo (.mp4, .mov, .webm) ou envie o arquivo do computador.'
      );
    }

    const outTemplate = path.join(destDir, `source-${Date.now()}.mp4`);
    const { stdout } = await execFileAsync(
      'yt-dlp',
      [
        '--no-playlist',
        '--print',
        'before_dl:%(title)s',
        // yt-dlp enables Deno by default; explicitly use Node when available.
        // This project already requires Node 22+ for the application itself.
        '--js-runtimes',
        'node',
        '--max-filesize',
        '500M',
        '-f',
        'bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best',
        '--merge-output-format',
        'mp4',
        '-o',
        outTemplate,
        currentUrl.toString(),
      ],
      { maxBuffer: 1024 * 1024 * 10 }
    );

    if (!fs.existsSync(outTemplate)) {
      throw new Error('Não foi possível baixar o vídeo a partir do link informado.');
    }
    const stat = fs.statSync(outTemplate);
    return {
      absPath: outTemplate,
      originalFilename: `${safeVideoTitle(stdout.trim().split(/\r?\n/)[0] || '')}.mp4`,
      mimeType: 'video/mp4',
      sizeBytes: stat.size,
    };
  }

  // Follow up to 5 redirects manually, validating every hop against SSRF rules
  let response: Response | null = null;
  for (let hop = 0; hop <= 5; hop++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60000);
    try {
      const res = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'AI-Video-Clipper/1.0',
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        await res.body?.cancel();
        if (!location) {
          throw new Error('Redirecionamento inválido ao baixar vídeo.');
        }
        const nextUrl = new URL(location, currentUrl);
        currentUrl = await validatePublicUrl(nextUrl.toString());
        continue;
      }

      response = res;
      break;
    } finally {
      clearTimeout(timeout);
    }
  }

  if (!response) {
    throw new Error('Muitos redirecionamentos ao tentar acessar o link do vídeo.');
  }

  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(
      `O link retornou erro HTTP ${response.status}. Verifique se o vídeo está público e acessível.`
    );
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const contentLength = Number(response.headers.get('content-length') || 0);
  if (contentLength > MAX_DOWNLOAD_BYTES) {
    await response.body?.cancel();
    throw new Error('O vídeo ultrapassa o limite máximo de 500 MB.');
  }

  if (contentType.includes('text/html')) {
    await response.body?.cancel();
    throw new Error(
      'Este link aponta para uma página web (HTML), não para um arquivo de vídeo direto. Cole a URL direta (.mp4, .mov, .webm) ou faça o upload do arquivo.'
    );
  }

  const urlPathExt = path.extname(currentUrl.pathname).toLowerCase();
  const extFromMime = contentType.includes('webm')
    ? '.webm'
    : contentType.includes('quicktime')
      ? '.mov'
      : contentType.includes('matroska')
        ? '.mkv'
        : '.mp4';
  const safeExt = ALLOWED_EXTENSIONS.has(urlPathExt) ? urlPathExt : extFromMime;

  const baseName =
    path.basename(currentUrl.pathname) && path.basename(currentUrl.pathname) !== '/'
      ? path.basename(currentUrl.pathname).slice(0, 80)
      : `video-link${safeExt}`;

  const outPath = path.join(destDir, `source-${Date.now()}${safeExt}`);
  if (!response.body) {
    throw new Error('Resposta vazia ao baixar vídeo do link.');
  }

  const fileStream = fs.createWriteStream(outPath);
  let totalBytes = 0;

  try {
    const readable = Readable.fromWeb(
      response.body as unknown as import('stream/web').ReadableStream<Uint8Array>
    );
    for await (const chunk of readable) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > MAX_DOWNLOAD_BYTES) {
        throw new Error('O vídeo ultrapassa o limite máximo de 500 MB.');
      }
      await new Promise<void>((resolve, reject) => {
        if (!fileStream.write(buf)) {
          fileStream.once('drain', resolve);
          fileStream.once('error', reject);
        } else {
          resolve();
        }
      });
    }
    await new Promise<void>((resolve, reject) => {
      fileStream.end(() => resolve());
      fileStream.on('error', reject);
    });

    return {
      absPath: outPath,
      originalFilename: baseName.endsWith(safeExt) ? baseName : `${baseName}${safeExt}`,
      mimeType: contentType.startsWith('video/') ? contentType.split(';')[0] : 'video/mp4',
      sizeBytes: totalBytes,
    };
  } catch (err) {
    fileStream.destroy();
    fs.unlink(outPath, () => undefined);
    throw err;
  }
}
