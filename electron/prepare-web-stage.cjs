const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const stageDir = path.join(__dirname, '.web-stage');
const electronDistDir = path.join(__dirname, 'dist');

if (process.argv.includes('--copy-dist')) {
  const builtDistDir = path.join(stageDir, 'dist');
  if (!fs.existsSync(path.join(builtDistDir, 'index.html'))) {
    console.error('Khong tim thay dist/index.html sau khi bien dich.');
    process.exit(1);
  }
  fs.rmSync(electronDistDir, {recursive: true, force: true});
  fs.cpSync(builtDistDir, electronDistDir, {recursive: true, force: true});
  console.log('Copied built dist to:', electronDistDir);
  process.exit(0);
}

// Only include packages strictly needed to bundle the Electron frontend UI
const NEEDED_WEB_DEPS = new Set([
  'react',
  'react-dom',
  'lucide-react',
  'mpegts.js',
  '@huggingface/transformers',
]);

const NEEDED_WEB_DEV_DEPS = new Set([
  'vite',
  '@vitejs/plugin-react',
  '@tailwindcss/vite',
  'tailwindcss',
]);

const SKIP_PUBLIC_ENTRIES = new Set([
  'assets',
  'pwa-512x512.png',
  'pwa-maskable-512x512.png',
  'apple-touch-icon.png',
]);

function copyFilteredSrc(srcDir, destDir) {
  if (!fs.existsSync(srcDir)) return;
  fs.mkdirSync(destDir, {recursive: true});
  for (const entry of fs.readdirSync(srcDir, {withFileTypes: true})) {
    // src/assets is unused by Electron UI (2.1MB saved)
    if (entry.name === 'assets') continue;
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      fs.cpSync(srcPath, destPath, {recursive: true, force: true});
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function copyFilteredPublic(pubDir, destDir) {
  if (!fs.existsSync(pubDir)) return;
  fs.mkdirSync(destDir, {recursive: true});
  for (const entry of fs.readdirSync(pubDir, {withFileTypes: true})) {
    if (SKIP_PUBLIC_ENTRIES.has(entry.name)) continue;
    const srcPath = path.join(pubDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    fs.cpSync(srcPath, destPath, {recursive: true, force: true});
  }
}

function cleanOldStageFiles() {
  if (!fs.existsSync(stageDir)) {
    fs.mkdirSync(stageDir, {recursive: true});
    return;
  }
  for (const name of [
    'src',
    'public',
    'dist',
    'index.html',
    'tsconfig.json',
    'vite.config.ts',
    'vite.config.mjs',
    'pwa-stub.js',
  ]) {
    const target = path.join(stageDir, name);
    if (fs.existsSync(target)) {
      fs.rmSync(target, {recursive: true, force: true});
    }
  }
}

cleanOldStageFiles();

copyFilteredSrc(path.join(rootDir, 'src'), path.join(stageDir, 'src'));
copyFilteredPublic(path.join(rootDir, 'public'), path.join(stageDir, 'public'));

for (const file of ['index.html', 'tsconfig.json']) {
  const srcFile = path.join(rootDir, file);
  if (fs.existsSync(srcFile)) {
    fs.copyFileSync(srcFile, path.join(stageDir, file));
  }
}

// Lightweight PWA stub + Vite config without vite-plugin-pwa/workbox (~100+ fewer npm packages)
fs.writeFileSync(
  path.join(stageDir, 'pwa-stub.js'),
  'export function registerSW() {\n  return () => {};\n}\n',
  'utf8'
);

fs.writeFileSync(
  path.join(stageDir, 'vite.config.mjs'),
  `import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {fileURLToPath} from 'url';
import {defineConfig} from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': __dirname,
      'virtual:pwa-register': path.join(__dirname, 'pwa-stub.js'),
    },
  },
  worker: {
    format: 'es',
  },
});
`,
  'utf8'
);

const rootPkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const allRootDeps = {
  ...(rootPkg.devDependencies || {}),
  ...(rootPkg.dependencies || {}),
};

const pickDepsFromAll = (allowSet) => {
  const out = {};
  for (const pkgName of allowSet) {
    if (allRootDeps[pkgName]) out[pkgName] = allRootDeps[pkgName];
  }
  return out;
};

const stagePkg = {
  name: rootPkg.name || 'hd-player-web',
  private: true,
  version: rootPkg.version || '1.0.0',
  type: rootPkg.type || 'module',
  scripts: {
    build: 'vite build',
  },
  dependencies: pickDepsFromAll(NEEDED_WEB_DEPS),
  devDependencies: pickDepsFromAll(NEEDED_WEB_DEV_DEPS),
  overrides: {
    'onnxruntime-node': 'npm:noop2@2.0.0',
    sharp: 'npm:noop2@2.0.0',
  },
};

fs.writeFileSync(
  path.join(stageDir, 'package.json'),
  JSON.stringify(stagePkg, null, 2) + '\n',
  'utf8'
);

console.log('Prepared minimal web build staging at:', stageDir);
