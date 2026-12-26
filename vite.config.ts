import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'favicon.ico',
          'apple-touch-icon.png',
          'icon.svg',
        ],
        manifest: {
          id: '/',
          name: 'HD Player',
          short_name: 'HD Player',
          description:
            'Trình phát đa phương tiện Windows 11 64-bit hoạt động offline với bộ lọc màu điện ảnh và tạo phụ đề thời gian thực.',
          theme_color: '#0B0D11',
          background_color: '#0B0D11',
          display: 'standalone',
          display_override: ['window-controls-overlay', 'standalone'],
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
          file_handlers: [
            {
              action: '/',
              accept: {
                'video/*': ['.mp4', '.mkv', '.webm', '.mov', '.avi', '.m4v', '.ogv'],
                'audio/*': ['.mp3', '.wav', '.flac', '.ogg', '.aac', '.m4a', '.opus'],
              },
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,jpg,mp4,woff,woff2}'],
          maximumFileSizeToCacheInBytes: 35 * 1024 * 1024,
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/huggingface\.co\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'whisper-offline-models',
                expiration: {
                  maxEntries: 60,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/cdn\.jsdelivr\.net\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'onnx-wasm-cache',
                expiration: {
                  maxEntries: 30,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: process.env.DISABLE_HMR !== 'true',
          type: 'module',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      {
        name: 'generate-update-manifest',
        apply: 'build',
        async closeBundle(error?: Error): Promise<void> {
          if (error) return;
          const crypto = await import('crypto');
          const distDir = path.resolve(__dirname, 'dist');
          if (!fs.existsSync(distDir)) return;

          let appVersion = '2.0.11';
          try {
            const electronPkgPath = path.resolve(__dirname, 'electron/package.json');
            if (fs.existsSync(electronPkgPath)) {
              const parsed = JSON.parse(fs.readFileSync(electronPkgPath, 'utf8'));
              if (parsed?.version) appVersion = String(parsed.version);
            }
          } catch {
            // Keep default version string if electron/package.json isn't present in staged build
          }

          const files: Record<string, {sha256: string; size: number}> = {};
          const skipExact = new Set([
            'update-manifest.json',
            'sw.js',
            'sw.js.map',
            'registerSW.js',
          ]);

          const walk = (dir: string) => {
            for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
              const fullPath = path.join(dir, entry.name);
              if (entry.isDirectory()) {
                walk(fullPath);
                continue;
              }
              const rel = path.relative(distDir, fullPath).replace(/\\/g, '/');
              if (
                skipExact.has(rel) ||
                rel.startsWith('workbox-') ||
                rel.startsWith('assets/aistudio/') ||
                rel.endsWith('.map')
              ) {
                continue;
              }
              const content = fs.readFileSync(fullPath);
              const sha256 = crypto
                .createHash('sha256')
                .update(content)
                .digest('hex');
              files[rel] = {
                sha256,
                size: content.length,
              };
            }
          };

          walk(distDir);
          const manifest = {
            version: appVersion,
            builtAt: new Date().toISOString(),
            fileCount: Object.keys(files).length,
            files,
          };
          fs.writeFileSync(
            path.join(distDir, 'update-manifest.json'),
            JSON.stringify(manifest),
            'utf8'
          );
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    worker: {
      format: 'es' as const,
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
