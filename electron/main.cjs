const {app, BrowserWindow, dialog, ipcMain, powerSaveBlocker, screen, session, shell} = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const https = require('https');
const path = require('path');

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch(
  'enable-features',
  'PlatformHEVCDecoderSupport,MediaFoundationVideoCapture,PlatformAudioDecoder'
);

const VIDEO_EXTENSIONS = new Set([
  'mp4',
  'mkv',
  'webm',
  'mov',
  'avi',
  'm4v',
  'ogv',
  'ts',
  'm2ts',
  'mts',
  '3gp',
  '3g2',
  'mpg',
  'mpeg',
  'vob',
  'wmv',
  'asf',
  'flv',
  'f4v',
  'divx',
  'rmvb',
]);

const AUDIO_EXTENSIONS = new Set([
  'mp3',
  'wav',
  'flac',
  'ogg',
  'oga',
  'aac',
  'm4a',
  'm4b',
  'opus',
  'weba',
  'wma',
  'aiff',
  'aif',
  'mp2',
  'ac3',
  'dts',
  'mka',
  'ape',
  'amr',
]);

const SUBTITLE_EXTENSIONS = new Set(['srt', 'vtt', 'ass', 'ssa']);

const MEDIA_EXTENSIONS = new Set([
  ...VIDEO_EXTENSIONS,
  ...AUDIO_EXTENSIONS,
  ...SUBTITLE_EXTENSIONS,
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  // Serve MKV as video/webm so Chromium's built-in EBML/Matroska demuxer accepts valid H.264/VP9/AV1/AAC/Opus streams
  '.mkv': 'video/webm',
  '.webm': 'video/webm',
  // Serve MOV as video/mp4 so H.264/HEVC camera/phone MOV containers play natively in Chromium
  '.mov': 'video/mp4',
  '.avi': 'video/x-msvideo',
  '.divx': 'video/x-msvideo',
  '.ogv': 'video/ogg',
  '.ts': 'video/mp2t',
  '.m2ts': 'video/mp2t',
  '.mts': 'video/mp2t',
  '.3gp': 'video/3gpp',
  '.3g2': 'video/3gpp2',
  '.mpg': 'video/mpeg',
  '.mpeg': 'video/mpeg',
  '.vob': 'video/mpeg',
  '.wmv': 'video/x-ms-wmv',
  '.asf': 'video/x-ms-asf',
  '.flv': 'video/x-flv',
  '.f4v': 'video/mp4',
  '.rmvb': 'application/vnd.rn-realmedia-vbr',
  '.mp3': 'audio/mpeg',
  '.mp2': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.aac': 'audio/aac',
  '.m4a': 'audio/mp4',
  '.m4b': 'audio/mp4',
  '.opus': 'audio/opus',
  '.weba': 'audio/webm',
  '.mka': 'audio/webm',
  '.wma': 'audio/x-ms-wma',
  '.aiff': 'audio/aiff',
  '.aif': 'audio/aiff',
  '.ac3': 'audio/ac3',
  '.dts': 'audio/vnd.dts',
  '.ape': 'audio/ape',
  '.amr': 'audio/amr',
  '.srt': 'text/plain; charset=utf-8',
  '.vtt': 'text/vtt; charset=utf-8',
  '.ass': 'text/plain; charset=utf-8',
  '.ssa': 'text/plain; charset=utf-8',
};

const ALT_MIME_TYPES = {
  '.mkv': 'video/x-matroska',
  '.mov': 'video/quicktime',
  '.m4v': 'video/x-m4v',
  '.mp4': 'video/webm',
  '.webm': 'video/x-matroska',
  '.m4a': 'audio/x-m4a',
  '.aac': 'audio/mp4',
  '.opus': 'audio/ogg',
};

async function detectMediaContentType(filePath, ext, useAltMime = false) {
  if (useAltMime && ALT_MIME_TYPES[ext]) {
    return ALT_MIME_TYPES[ext];
  }

  const extNoDot = ext.startsWith('.') ? ext.slice(1) : ext;
  const isAudioExt = AUDIO_EXTENSIONS.has(extNoDot);

  // Sniff first 16 bytes (<0.1 ms) so mislabeled files (e.g. MP4/MKV saved as .avi/.flv/.ts) still play
  let handle;
  try {
    handle = await fs.promises.open(filePath, 'r');
    const buf = Buffer.alloc(16);
    const {bytesRead} = await handle.read(buf, 0, 16, 0);
    if (bytesRead >= 12) {
      const box = buf.toString('ascii', 4, 8);
      if (box === 'ftyp') {
        return isAudioExt ? 'audio/mp4' : 'video/mp4';
      }
      if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
        return isAudioExt ? 'audio/webm' : 'video/webm';
      }
      if (buf.toString('ascii', 0, 4) === 'OggS') {
        return isAudioExt ? 'audio/ogg' : 'video/ogg';
      }
      if (
        buf.toString('ascii', 0, 4) === 'RIFF' &&
        buf.toString('ascii', 8, 12) === 'WAVE'
      ) {
        return 'audio/wav';
      }
      if (buf.toString('ascii', 0, 4) === 'fLaC') {
        return 'audio/flac';
      }
      if (
        buf.toString('ascii', 0, 3) === 'ID3' ||
        (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0 && isAudioExt)
      ) {
        return 'audio/mpeg';
      }
    }
  } catch {
    // Fall back to extension MIME map if header read fails
  } finally {
    await handle?.close().catch(() => undefined);
  }

  return MIME_TYPES[ext] || 'application/octet-stream';
}

const DIST_DIR = path.join(__dirname, 'dist');
const DEFAULT_UPDATE_URL = 'https://hoiclub.github.io/HD-Player';
const allowedLaunchFiles = new Map();
let pendingLaunchEntries = [];
let mainWindow = null;
let localServer = null;
let powerSaveId = null;
let webUpdateDir = null;
let webUpdateStagingDir = null;
let webUpdateMetaPath = null;
let cachedUpdateCheck = null;

function compareVersions(a, b) {
  const pa = String(a || '0.0.0').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

function isSafeRelativePath(rel) {
  if (typeof rel !== 'string' || !rel || rel.length > 260) return false;
  if (rel.includes('\0') || rel.includes('\\') || rel.includes(':')) return false;
  if (rel.startsWith('/') || rel.startsWith('..')) return false;
  const parts = rel.split('/');
  return parts.every((p) => p.length > 0 && p !== '.' && p !== '..');
}

function validateUpdateBaseUrl(rawUrl) {
  const trimmed = String(rawUrl || DEFAULT_UPDATE_URL).trim().replace(/\/+$/, '');
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Địa chỉ máy chủ cập nhật không hợp lệ.');
  }
  const isLocalHost =
    parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocalHost)) {
    throw new Error('Chỉ hỗ trợ địa chỉ cập nhật HTTPS để đảm bảo an toàn.');
  }
  return trimmed;
}

function readWebUpdateMeta() {
  if (!webUpdateMetaPath) return null;
  try {
    return JSON.parse(fs.readFileSync(webUpdateMetaPath, 'utf8'));
  } catch {
    return null;
  }
}

function resolveStaticFile(relative) {
  if (!isSafeRelativePath(relative)) {
    return {status: 403, filePath: null};
  }
  if (webUpdateDir) {
    const overridePath = path.normalize(path.join(webUpdateDir, relative));
    if (overridePath.startsWith(webUpdateDir + path.sep) && fs.existsSync(overridePath)) {
      return {status: 200, filePath: overridePath};
    }
  }
  const bundledPath = path.normalize(path.join(DIST_DIR, relative));
  if (!bundledPath.startsWith(DIST_DIR + path.sep)) {
    return {status: 403, filePath: null};
  }
  return {status: 200, filePath: bundledPath};
}

function resolveIndexHtmlPath() {
  if (webUpdateDir) {
    const overrideIndex = path.join(webUpdateDir, 'index.html');
    if (fs.existsSync(overrideIndex)) return overrideIndex;
  }
  return path.join(DIST_DIR, 'index.html');
}

async function computeFileSha256(filePath) {
  try {
    const content = await fs.promises.readFile(filePath);
    return crypto.createHash('sha256').update(content).digest('hex');
  } catch {
    return null;
  }
}

function fetchBufferFromUrl(urlStr, maxBytes, redirectLeft = 5) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(urlStr);
    } catch {
      reject(new Error('URL không hợp lệ.'));
      return;
    }
    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.get(
      parsed,
      {
        headers: {
          'Cache-Control': 'no-cache',
          'User-Agent': `HD-Player/${app.getVersion()}`,
        },
        timeout: 20000,
      },
      (res) => {
        if (
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location &&
          redirectLeft > 0
        ) {
          res.resume();
          const nextUrl = new URL(res.headers.location, parsed).toString();
          if (
            nextUrl.includes('/__cookie_check.html') ||
            nextUrl.includes('applet-auth-bridge') ||
            nextUrl.includes('accounts.google.com')
          ) {
            reject(
              new Error(
                'Địa chỉ này yêu cầu đăng nhập (link xem trước riêng tư). Hãy xuất bản công khai rồi dán link công khai vào nút Nguồn.'
              )
            );
            return;
          }
          resolve(fetchBufferFromUrl(nextUrl, maxBytes, redirectLeft - 1));
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`Máy chủ trả về mã HTTP ${res.statusCode}`));
          return;
        }
        const chunks = [];
        let total = 0;
        res.on('data', (chunk) => {
          total += chunk.length;
          if (total > maxBytes) {
            req.destroy();
            reject(new Error('Tệp tải về vượt quá giới hạn an toàn.'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', reject);
      }
    );
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Kết nối cập nhật quá thời gian chờ.'));
    });
    req.on('error', reject);
  });
}

function registerTokenForFile(resolvedPath, sizeBytes, ext, selected = false) {
  if (allowedLaunchFiles.size > 1200) {
    const oldestKey = allowedLaunchFiles.keys().next().value;
    if (oldestKey) allowedLaunchFiles.delete(oldestKey);
  }
  const token = crypto.randomBytes(12).toString('hex');
  allowedLaunchFiles.set(token, resolvedPath);
  return {
    name: path.basename(resolvedPath),
    url: `/__hdplayer_local_file__/${token}`,
    sizeBytes,
    ext,
    selected,
  };
}

function expandMediaFileWithFolder(resolvedPath) {
  const clickedExt = path.extname(resolvedPath).slice(1).toLowerCase();
  const clickedStat = fs.statSync(resolvedPath);
  if (!clickedStat.isFile()) return [];

  if (SUBTITLE_EXTENSIONS.has(clickedExt)) {
    return [registerTokenForFile(resolvedPath, clickedStat.size, clickedExt, true)];
  }

  const targetGroup = VIDEO_EXTENSIONS.has(clickedExt)
    ? VIDEO_EXTENSIONS
    : AUDIO_EXTENSIONS.has(clickedExt)
    ? AUDIO_EXTENSIONS
    : null;

  if (!targetGroup) {
    return [registerTokenForFile(resolvedPath, clickedStat.size, clickedExt, true)];
  }

  const dir = path.dirname(resolvedPath);
  const clickedBase = path.basename(resolvedPath, path.extname(resolvedPath)).toLowerCase();
  let siblingMedia = [];
  let matchingSubtitle = null;

  try {
    const dirents = fs.readdirSync(dir, {withFileTypes: true});
    for (const dirent of dirents) {
      if (!dirent.isFile()) continue;
      const ext = path.extname(dirent.name).slice(1).toLowerCase();
      const fullPath = path.join(dir, dirent.name);
      if (targetGroup.has(ext)) {
        siblingMedia.push({name: dirent.name, fullPath, ext});
      } else if (
        !matchingSubtitle &&
        SUBTITLE_EXTENSIONS.has(ext) &&
        path.basename(dirent.name, path.extname(dirent.name)).toLowerCase() === clickedBase
      ) {
        matchingSubtitle = {fullPath, ext};
      }
    }
  } catch {
    return [registerTokenForFile(resolvedPath, clickedStat.size, clickedExt, true)];
  }

  siblingMedia.sort((a, b) =>
    a.name.localeCompare(b.name, undefined, {numeric: true, sensitivity: 'base'})
  );

  // Keep up to 400 items centered around the clicked video for huge folders
  let selectedIdx = siblingMedia.findIndex(
    (item) => item.fullPath.toLowerCase() === resolvedPath.toLowerCase()
  );
  if (selectedIdx === -1) {
    siblingMedia.unshift({
      name: path.basename(resolvedPath),
      fullPath: resolvedPath,
      ext: clickedExt,
    });
    selectedIdx = 0;
  }

  const MAX_FOLDER_ITEMS = 400;
  if (siblingMedia.length > MAX_FOLDER_ITEMS) {
    const half = Math.floor(MAX_FOLDER_ITEMS / 2);
    const start = Math.max(
      0,
      Math.min(siblingMedia.length - MAX_FOLDER_ITEMS, selectedIdx - half)
    );
    siblingMedia = siblingMedia.slice(start, start + MAX_FOLDER_ITEMS);
  }

  const entries = [];
  for (const item of siblingMedia) {
    try {
      const st = fs.statSync(item.fullPath);
      if (!st.isFile()) continue;
      const isSelected = item.fullPath.toLowerCase() === resolvedPath.toLowerCase();
      entries.push(registerTokenForFile(item.fullPath, st.size, item.ext, isSelected));
    } catch {
      // Skip unreadable sibling file
    }
  }

  if (matchingSubtitle) {
    try {
      const subStat = fs.statSync(matchingSubtitle.fullPath);
      if (subStat.isFile()) {
        entries.push(
          registerTokenForFile(
            matchingSubtitle.fullPath,
            subStat.size,
            matchingSubtitle.ext,
            false
          )
        );
      }
    } catch {
      // Ignore unreadable subtitle
    }
  }

  return entries;
}

function registerFilePathsFast(filePaths) {
  const validFiles = [];
  for (const rawPath of filePaths || []) {
    if (!rawPath || rawPath.startsWith('-')) continue;
    const ext = path.extname(rawPath).slice(1).toLowerCase();
    if (!MEDIA_EXTENSIONS.has(ext)) continue;
    try {
      const resolved = path.resolve(rawPath);
      const stat = fs.statSync(resolved);
      if (stat.isFile()) {
        validFiles.push({resolved, stat, ext});
      }
    } catch {
      // Ignore unreadable or non-file CLI args
    }
  }

  if (validFiles.length === 0) return [];

  return validFiles.map((item, idx) =>
    registerTokenForFile(item.resolved, item.stat.size, item.ext, idx === 0)
  );
}

async function expandFolderSiblingsAsync(selectedUrl) {
  const prefix = '/__hdplayer_local_file__/';
  if (typeof selectedUrl !== 'string' || !selectedUrl.startsWith(prefix)) return [];
  const token = selectedUrl.slice(prefix.length);
  const resolvedPath = allowedLaunchFiles.get(token);
  if (!resolvedPath) return [];

  const clickedExt = path.extname(resolvedPath).slice(1).toLowerCase();
  if (SUBTITLE_EXTENSIONS.has(clickedExt)) return [];

  const targetGroup = VIDEO_EXTENSIONS.has(clickedExt)
    ? VIDEO_EXTENSIONS
    : AUDIO_EXTENSIONS.has(clickedExt)
    ? AUDIO_EXTENSIONS
    : null;
  if (!targetGroup) return [];

  const dir = path.dirname(resolvedPath);
  const clickedBase = path.basename(resolvedPath, path.extname(resolvedPath)).toLowerCase();
  const siblingMedia = [];
  let matchingSubtitle = null;

  try {
    const dirents = await fs.promises.readdir(dir, {withFileTypes: true});
    for (const dirent of dirents) {
      if (!dirent.isFile()) continue;
      const ext = path.extname(dirent.name).slice(1).toLowerCase();
      const fullPath = path.join(dir, dirent.name);
      if (targetGroup.has(ext)) {
        siblingMedia.push({name: dirent.name, fullPath, ext});
      } else if (
        !matchingSubtitle &&
        SUBTITLE_EXTENSIONS.has(ext) &&
        path.basename(dirent.name, path.extname(dirent.name)).toLowerCase() === clickedBase
      ) {
        matchingSubtitle = {fullPath, ext};
      }
    }
  } catch {
    return [];
  }

  siblingMedia.sort((a, b) =>
    a.name.localeCompare(b.name, undefined, {numeric: true, sensitivity: 'base'})
  );

  let selectedIdx = siblingMedia.findIndex(
    (item) => item.fullPath.toLowerCase() === resolvedPath.toLowerCase()
  );
  if (selectedIdx === -1) return [];

  const MAX_FOLDER_ITEMS = 400;
  let sliced = siblingMedia;
  if (siblingMedia.length > MAX_FOLDER_ITEMS) {
    const half = Math.floor(MAX_FOLDER_ITEMS / 2);
    const start = Math.max(
      0,
      Math.min(siblingMedia.length - MAX_FOLDER_ITEMS, selectedIdx - half)
    );
    sliced = siblingMedia.slice(start, start + MAX_FOLDER_ITEMS);
  }

  const results = await Promise.all(
    sliced.map(async (item) => {
      if (item.fullPath.toLowerCase() === resolvedPath.toLowerCase()) {
        return {
          name: path.basename(resolvedPath),
          url: selectedUrl,
          sizeBytes: 0,
          ext: clickedExt,
          selected: true,
        };
      }
      try {
        const st = await fs.promises.stat(item.fullPath);
        if (!st.isFile()) return null;
        return registerTokenForFile(item.fullPath, st.size, item.ext, false);
      } catch {
        return null;
      }
    })
  );

  const entries = results.filter(Boolean);

  if (matchingSubtitle) {
    try {
      const subStat = await fs.promises.stat(matchingSubtitle.fullPath);
      if (subStat.isFile()) {
        entries.push(
          registerTokenForFile(
            matchingSubtitle.fullPath,
            subStat.size,
            matchingSubtitle.ext,
            false
          )
        );
      }
    } catch {
      // Ignore unreadable subtitle
    }
  }

  return entries;
}

function registerFilePaths(filePaths) {
  return registerFilePathsFast(filePaths);
}

function registerLaunchFilesFromArgv(argv) {
  return registerFilePaths(argv);
}

function sendFileWithRange(req, res, filePath, contentType, knownStat = null, cacheHeader = null) {
  let stat = knownStat;
  if (!stat) {
    try {
      stat = fs.statSync(filePath);
      if (!stat.isFile()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
    } catch {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
  }

  const total = stat.size;
  const range = req.headers.range;

  const defaultCacheHeader = contentType.startsWith('text/html')
    ? 'no-store, no-cache, must-revalidate'
    : null;
  const resolvedCache = cacheHeader ?? defaultCacheHeader;

  const securityHeaders = {
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'credentialless',
    'Cross-Origin-Resource-Policy': 'same-origin',
    ...(resolvedCache ? {'Cache-Control': resolvedCache} : {}),
  };

  if (range) {
    const match = /bytes=(\d*)-(\d*)/.exec(range);
    if (match) {
      const start = match[1] ? parseInt(match[1], 10) : 0;
      const end = match[2] ? Math.min(total - 1, parseInt(match[2], 10)) : total - 1;
      if (start >= total || start > end) {
        res.writeHead(416, {'Content-Range': `bytes */${total}`, ...securityHeaders});
        res.end();
        return;
      }
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': end - start + 1,
        'Content-Type': contentType,
        ...securityHeaders,
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(filePath, {start, end});
      stream.on('error', () => {
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
      stream.pipe(res);
      return;
    }
  }

  res.writeHead(200, {
    'Content-Length': total,
    'Accept-Ranges': 'bytes',
    'Content-Type': contentType,
    ...securityHeaders,
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
  stream.pipe(res);
}

function startLocalServer() {
  const server = http.createServer((req, res) => {
    const [rawUrl, rawQuery = ''] = (req.url || '/').split('?');
    const useAltMime = new URLSearchParams(rawQuery).get('altMime') === '1';
    let decodedPath = '/';
    try {
      decodedPath = decodeURIComponent(rawUrl);
    } catch {
      decodedPath = '/';
    }

    // Serve explicitly launched Windows Explorer media files via single-session allowlist token
    if (decodedPath.startsWith('/__hdplayer_local_file__/')) {
      const token = decodedPath.slice('/__hdplayer_local_file__/'.length);
      const targetFile = allowedLaunchFiles.get(token);
      if (!targetFile) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(targetFile).toLowerCase();
      fs.promises
        .stat(targetFile)
        .then(async (st) => {
          if (!st.isFile()) {
            res.writeHead(404);
            res.end('Not found');
            return;
          }
          const contentType = await detectMediaContentType(targetFile, ext, useAltMime);
          sendFileWithRange(
            req,
            res,
            targetFile,
            contentType,
            st,
            'no-store'
          );
        })
        .catch(() => {
          res.writeHead(404);
          res.end('Not found');
        });
      return;
    }

    const relative = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
    const resolved = resolveStaticFile(relative);

    if (resolved.status === 403 || !resolved.filePath) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    const safePath = resolved.filePath;
    fs.promises
      .stat(safePath)
      .then((st) => {
        if (st.isFile()) {
          const ext = path.extname(safePath).toLowerCase();
          // Allow immutable browser/V8 bytecode caching for hashed Vite bundles,
          // while always revalidating index.html so upgrades appear immediately.
          const isImmutableAsset =
            decodedPath.startsWith('/assets/') ||
            ext === '.wasm' ||
            ext === '.woff2' ||
            ext === '.woff';
          const cacheHeader = isImmutableAsset
            ? 'public, max-age=31536000, immutable'
            : ext === '.html'
            ? 'no-store, no-cache, must-revalidate'
            : 'public, max-age=3600';
          sendFileWithRange(
            req,
            res,
            safePath,
            MIME_TYPES[ext] || 'application/octet-stream',
            st,
            cacheHeader
          );
          return;
        }
        const indexPath = resolveIndexHtmlPath();
        sendFileWithRange(
          req,
          res,
          indexPath,
          'text/html; charset=utf-8',
          null,
          'no-store, no-cache, must-revalidate'
        );
      })
      .catch(() => {
        // SPA fallback
        const indexPath = resolveIndexHtmlPath();
        sendFileWithRange(
          req,
          res,
          indexPath,
          'text/html; charset=utf-8',
          null,
          'no-store, no-cache, must-revalidate'
        );
      });
  });

  const preferredPorts = [43127, 43128, 43129, 0];

  return new Promise((resolve, reject) => {
    let idx = 0;

    const tryListen = () => {
      const port = preferredPorts[idx++];
      const onError = (err) => {
        if (err && err.code === 'EADDRINUSE' && idx < preferredPorts.length) {
          tryListen();
        } else {
          reject(err);
        }
      };
      server.once('error', onError);
      server.listen(port, '127.0.0.1', () => {
        server.removeListener('error', onError);
        const addr = server.address();
        localServer = server;
        resolve(`http://127.0.0.1:${addr.port}`);
      });
    };

    tryListen();
  });
}

function createWindow(baseUrl) {
  const {workAreaSize} = screen.getPrimaryDisplay();
  const defaultWidth = Math.min(
    workAreaSize.width - 24,
    Math.max(600, Math.round(workAreaSize.width * 0.44))
  );
  const defaultHeight = Math.min(
    workAreaSize.height - 24,
    Math.max(465, Math.round((defaultWidth - 14) * (9 / 16)) + 140)
  );

  mainWindow = new BrowserWindow({
    width: defaultWidth,
    height: defaultHeight,
    useContentSize: true,
    minWidth: 440,
    minHeight: 340,
    center: true,
    title: 'HD Player',
    backgroundColor: '#0B0D11',
    icon: path.join(__dirname, 'icon.ico'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({action: 'deny'}));
  mainWindow.webContents.setAudioMuted(false);
  mainWindow.loadURL(baseUrl);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  pendingLaunchEntries = registerLaunchFilesFromArgv(process.argv.slice(1));

  app.on('second-instance', (_event, argv) => {
    const newEntries = registerLaunchFilesFromArgv(argv.slice(1));
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
      if (newEntries.length > 0) {
        mainWindow.webContents.send('hd:open-files', newEntries);
      }
    } else if (newEntries.length > 0) {
      pendingLaunchEntries.push(...newEntries);
    }
  });

  app.whenReady().then(async () => {
    // Only clear HTTP disk cache & old Service Workers once per app version upgrade
    // so normal launches open instantaneously with full V8 bytecode caching.
    const verMarkerPath = path.join(app.getPath('userData'), 'hdplayer-cache-ver.txt');
    const currentVer = app.getVersion();
    let cachedVer = '';
    try {
      cachedVer = fs.readFileSync(verMarkerPath, 'utf8').trim();
    } catch {
      cachedVer = '';
    }
    if (cachedVer !== currentVer) {
      await session.defaultSession.clearCache().catch(() => undefined);
      await session.defaultSession
        .clearStorageData({storages: ['serviceworkers']})
        .catch(() => undefined);
      try {
        fs.mkdirSync(path.dirname(verMarkerPath), {recursive: true});
        fs.writeFileSync(verMarkerPath, currentVer, 'utf8');
      } catch {
        // Ignore write error
      }
    }

    session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
      const allowed = new Set([
        'fullscreen',
        'media',
        'pointerLock',
        'screen-wake-lock',
        'idle-detection',
      ]);
      callback(allowed.has(permission));
    });

    ipcMain.handle('hd:get-launch-files', () => {
      const batch = [...pendingLaunchEntries];
      pendingLaunchEntries = [];
      return batch;
    });

    ipcMain.handle('hd:get-folder-siblings', (_event, selectedUrl) => {
      return expandFolderSiblingsAsync(selectedUrl);
    });

    ipcMain.handle('hd:open-external-player', async (_event, selectedUrl) => {
      const prefix = '/__hdplayer_local_file__/';
      if (typeof selectedUrl !== 'string' || !selectedUrl.startsWith(prefix)) {
        return {ok: false, error: 'Đường dẫn tệp không hợp lệ.'};
      }
      const token = selectedUrl.slice(prefix.length).split('?')[0];
      const resolvedPath = allowedLaunchFiles.get(token);
      if (!resolvedPath) {
        return {ok: false, error: 'Không tìm thấy tệp trong phiên hiện tại.'};
      }
      const errMsg = await shell.openPath(resolvedPath);
      return errMsg ? {ok: false, error: errMsg} : {ok: true};
    });

    ipcMain.handle('hd:open-file-dialog', async () => {
      const result = await dialog.showOpenDialog(mainWindow || undefined, {
        title: 'Mở video, âm thanh hoặc phụ đề',
        properties: ['openFile', 'multiSelections'],
        filters: [
          {
            name: 'Media & Phụ đề',
            extensions: Array.from(MEDIA_EXTENSIONS),
          },
          {name: 'Tất cả tệp', extensions: ['*']},
        ],
      });
      if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
        return [];
      }
      return registerFilePaths(result.filePaths);
    });

    ipcMain.on('hd:keep-awake', (_event, active) => {
      if (active) {
        if (powerSaveId === null || !powerSaveBlocker.isStarted(powerSaveId)) {
          powerSaveId = powerSaveBlocker.start('prevent-display-sleep');
        }
      } else if (powerSaveId !== null && powerSaveBlocker.isStarted(powerSaveId)) {
        powerSaveBlocker.stop(powerSaveId);
        powerSaveId = null;
      }
    });

    ipcMain.on('hd:minimize-window', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.minimize();
      }
    });

    ipcMain.on('hd:quit-app', () => {
      app.quit();
    });

    webUpdateDir = path.join(app.getPath('userData'), 'web-update');
    webUpdateStagingDir = path.join(app.getPath('userData'), 'web-update-staging');
    webUpdateMetaPath = path.join(webUpdateDir, 'active-meta.json');

    // Automatically discard older web overrides when a newer .exe installer is installed
    const existingMeta = readWebUpdateMeta();
    if (
      existingMeta?.baseExeVersion &&
      compareVersions(app.getVersion(), existingMeta.baseExeVersion) > 0
    ) {
      fs.rmSync(webUpdateDir, {recursive: true, force: true});
    }

    ipcMain.handle('hd:get-update-info', () => {
      const meta = readWebUpdateMeta();
      return {
        exeVersion: app.getVersion(),
        activeVersion: meta?.version || app.getVersion(),
        hasWebUpdate: Boolean(meta?.version),
        updateUrl: meta?.baseUrl || DEFAULT_UPDATE_URL,
        updatedAt: meta?.updatedAt || null,
      };
    });

    ipcMain.handle('hd:check-update', async (_event, customUrl) => {
      let baseUrl;
      try {
        baseUrl = validateUpdateBaseUrl(customUrl || readWebUpdateMeta()?.baseUrl);
      } catch (err) {
        return {ok: false, error: err instanceof Error ? err.message : String(err)};
      }

      try {
        const manifestBuf = await fetchBufferFromUrl(
          `${baseUrl}/update-manifest.json?t=${Date.now()}`,
          512 * 1024
        );
        const text = manifestBuf.toString('utf8');
        let manifest;
        try {
          manifest = JSON.parse(text);
        } catch {
          const isHtml = /^\s*</.test(text);
          const isCookieGate =
            text.includes('Cookie check') || text.includes('applet-auth-bridge');
          return {
            ok: false,
            error: isCookieGate
              ? 'Địa chỉ này yêu cầu đăng nhập (link xem trước riêng tư). Hãy xuất bản công khai rồi dán link công khai vào nút Nguồn.'
              : isHtml
              ? 'Địa chỉ này trả về trang web (HTML) thay vì tệp update-manifest.json. Hãy kiểm tra lại đường dẫn công khai sau khi xuất bản.'
              : 'Tệp update-manifest.json không đúng định dạng JSON.',
          };
        }
        if (!manifest || typeof manifest.files !== 'object' || !manifest.files) {
          return {ok: false, error: 'Định dạng bảng cập nhật không hợp lệ.'};
        }

        const changedFiles = [];
        let totalDownloadBytes = 0;
        const entries = Object.entries(manifest.files);

        for (const [rel, info] of entries) {
          if (!isSafeRelativePath(rel) || !info || typeof info.sha256 !== 'string') {
            continue;
          }
          const localRes = resolveStaticFile(rel);
          const localHash =
            localRes.status === 200 && localRes.filePath
              ? await computeFileSha256(localRes.filePath)
              : null;
          if (localHash !== info.sha256) {
            const size = Number(info.size) || 0;
            changedFiles.push({path: rel, sha256: info.sha256, size});
            totalDownloadBytes += size;
          }
        }

        const meta = readWebUpdateMeta();
        cachedUpdateCheck = {
          baseUrl,
          remoteVersion: String(manifest.version || 'mới'),
          manifestFiles: new Set(Object.keys(manifest.files).filter(isSafeRelativePath)),
          changedFiles,
          totalDownloadBytes,
        };

        return {
          ok: true,
          baseUrl,
          remoteVersion: cachedUpdateCheck.remoteVersion,
          activeVersion: meta?.version || app.getVersion(),
          totalFiles: entries.length,
          changedCount: changedFiles.length,
          totalDownloadBytes,
          upToDate: changedFiles.length === 0,
        };
      } catch (err) {
        return {
          ok: false,
          error: `Không kiểm tra được cập nhật (${err instanceof Error ? err.message : String(err)}).`,
        };
      }
    });

    ipcMain.handle('hd:apply-update', async () => {
      if (!cachedUpdateCheck || cachedUpdateCheck.changedFiles.length === 0) {
        return {ok: false, error: 'Không có tệp nào cần cập nhật.'};
      }
      const plan = cachedUpdateCheck;
      fs.rmSync(webUpdateStagingDir, {recursive: true, force: true});
      fs.mkdirSync(webUpdateStagingDir, {recursive: true});

      let bytesDownloaded = 0;
      try {
        for (let i = 0; i < plan.changedFiles.length; i++) {
          const item = plan.changedFiles[i];
          const encodedRel = item.path
            .split('/')
            .map((seg) => encodeURIComponent(seg))
            .join('/');
          const buf = await fetchBufferFromUrl(
            `${plan.baseUrl}/${encodedRel}?v=${item.sha256.slice(0, 12)}`,
            60 * 1024 * 1024
          );
          const actualHash = crypto.createHash('sha256').update(buf).digest('hex');
          if (actualHash !== item.sha256) {
            throw new Error(`Tệp "${item.path}" tải lỗi (sai mã kiểm tra SHA-256).`);
          }
          const destPath = path.join(webUpdateStagingDir, item.path);
          fs.mkdirSync(path.dirname(destPath), {recursive: true});
          fs.writeFileSync(destPath, buf);
          bytesDownloaded += buf.length;

          mainWindow?.webContents.send('hd:update-progress', {
            completed: i + 1,
            total: plan.changedFiles.length,
            bytesDownloaded,
            totalBytes: plan.totalDownloadBytes,
            currentFile: item.path,
          });
        }

        // Commit verified delta files into web-update directory
        fs.mkdirSync(webUpdateDir, {recursive: true});
        for (const item of plan.changedFiles) {
          const src = path.join(webUpdateStagingDir, item.path);
          const dst = path.join(webUpdateDir, item.path);
          fs.mkdirSync(path.dirname(dst), {recursive: true});
          fs.copyFileSync(src, dst);
        }

        // Clean obsolete hashed JS/CSS chunks inside web-update/assets
        const assetsDir = path.join(webUpdateDir, 'assets');
        if (fs.existsSync(assetsDir)) {
          for (const name of fs.readdirSync(assetsDir)) {
            const rel = `assets/${name}`;
            if (!plan.manifestFiles.has(rel)) {
              try {
                fs.unlinkSync(path.join(assetsDir, name));
              } catch {
                // Ignore locked asset file
              }
            }
          }
        }

        fs.writeFileSync(
          webUpdateMetaPath,
          JSON.stringify({
            version: plan.remoteVersion,
            baseExeVersion: app.getVersion(),
            baseUrl: plan.baseUrl,
            updatedAt: new Date().toISOString(),
          }),
          'utf8'
        );

        fs.rmSync(webUpdateStagingDir, {recursive: true, force: true});
        cachedUpdateCheck = null;

        await session.defaultSession.clearCache().catch(() => undefined);
        if (mainWindow) {
          windowReloadTimer();
        }
        return {
          ok: true,
          version: plan.remoteVersion,
          updatedFiles: plan.changedFiles.length,
          bytesDownloaded,
        };
      } catch (err) {
        fs.rmSync(webUpdateStagingDir, {recursive: true, force: true});
        return {
          ok: false,
          error: `Cập nhật thất bại (${err instanceof Error ? err.message : String(err)}). Bản đang dùng được giữ nguyên an toàn.`,
        };
      }
    });

    ipcMain.handle('hd:reset-web-update', async () => {
      try {
        if (webUpdateDir) {
          fs.rmSync(webUpdateDir, {recursive: true, force: true});
        }
        cachedUpdateCheck = null;
        await session.defaultSession.clearCache().catch(() => undefined);
        if (mainWindow) {
          windowReloadTimer();
        }
        return {ok: true};
      } catch (err) {
        return {ok: false, error: err instanceof Error ? err.message : String(err)};
      }
    });

    const windowReloadTimer = () => {
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.reloadIgnoringCache();
        }
      }, 600);
    };

    const baseUrl = await startLocalServer();
    createWindow(baseUrl);
  });

  app.on('window-all-closed', () => {
    if (powerSaveId !== null && powerSaveBlocker.isStarted(powerSaveId)) {
      powerSaveBlocker.stop(powerSaveId);
      powerSaveId = null;
    }
    if (localServer) {
      localServer.close();
      localServer = null;
    }
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
