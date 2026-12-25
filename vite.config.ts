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
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: '/',
          name: 'THDR RetroCade',
          short_name: 'RetroCade',
          description:
            'Your personal retro-gaming library for organizing and playing your own collection offline.',
          theme_color: '#100A20',
          background_color: '#100A20',
          display: 'standalone',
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
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,jpg,jpeg,svg,woff,woff2}'],
          globIgnores: ['cores/**', 'homebrew-vault/**', 'bios/**'],
          navigateFallbackDenylist: [/^\/api\//, /^\/cores\//, /^\/homebrew-vault\//, /^\/bios\//],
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
              urlPattern: /\/(src\/assets|assets|homebrew-vault\/media)\/.*\.(png|jpg|jpeg|svg|webp)$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'arcade-artwork-cache',
                expiration: {
                  maxEntries: 200,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          // Disabled in dev because vite-plugin-pwa's registerDevSW calls import.meta.hot.send()
          // before WebSocket connect (and HMR is disabled in AI Studio), causing SendBeforeConnectError.
          // Full Workbox SW + manifest remain enabled for all production builds.
          enabled: false,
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
      // Bundles pre-fetched Libretro WebAssembly cores from cores-vault/ into dist/cores/
      // (with manifest.json) so Capacitor Android APKs boot all WASM cores 100% offline.
      {
        name: 'copy-offline-wasm-cores',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const coresVault = path.resolve(__dirname, 'cores-vault');
          if (!fs.existsSync(distDir) || !fs.existsSync(coresVault)) {
            return;
          }
          const entries = fs.readdirSync(coresVault);
          const jsSlugs = new Set<string>();
          const wasmSlugs = new Set<string>();
          for (const name of entries) {
            const m = name.match(/^([a-z0-9_]+)_libretro\.(js|wasm)$/);
            if (!m) continue;
            if (m[2] === 'js') jsSlugs.add(m[1]);
            else wasmSlugs.add(m[1]);
          }
          const bundledSlugs = Array.from(jsSlugs)
            .filter((slug) => wasmSlugs.has(slug))
            .sort();
          if (bundledSlugs.length === 0) {
            return;
          }
          const distCores = path.resolve(distDir, 'cores');
          fs.mkdirSync(distCores, {recursive: true});
          for (const slug of bundledSlugs) {
            fs.copyFileSync(
              path.join(coresVault, `${slug}_libretro.js`),
              path.join(distCores, `${slug}_libretro.js`),
            );
            fs.copyFileSync(
              path.join(coresVault, `${slug}_libretro.wasm`),
              path.join(distCores, `${slug}_libretro.wasm`),
            );
          }
          fs.writeFileSync(
            path.join(distCores, 'manifest.json'),
            JSON.stringify(
              {
                bundledSlugs,
                count: bundledSlugs.length,
              },
              null,
              2,
            ),
            'utf8',
          );
        },
      },
      // Bundles root arcade system BIOS archives (NEOGEO.ZIP -> dist/bios/neogeo.zip, PGM.ZIP -> dist/bios/pgm.zip)
      // so PWA Cache Storage and Capacitor Android APKs have Neo Geo & PGM BIOS support 100% offline.
      {
        name: 'copy-offline-bios',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          if (!fs.existsSync(distDir)) {
            return;
          }
          const biosSources: Array<{target: string; candidates: string[]}> = [
            {target: 'neogeo.zip', candidates: ['neogeo.zip', 'NEOGEO.ZIP']},
            {target: 'pgm.zip', candidates: ['pgm.zip', 'PGM.ZIP']},
          ];
          const distBios = path.resolve(distDir, 'bios');
          let copiedAny = false;
          for (const entry of biosSources) {
            const src = entry.candidates
              .map((name) => path.resolve(__dirname, name))
              .find((p) => fs.existsSync(p));
            if (!src) continue;
            if (!copiedAny) {
              fs.mkdirSync(distBios, {recursive: true});
              copiedAny = true;
            }
            fs.copyFileSync(src, path.join(distBios, entry.target));
          }
        },
      },
      // Bundles verified legal homebrew ROMs & artwork from homebrew-vault/ into dist/homebrew-vault/
      // so Capacitor Android APKs ship with all 106 playable games & covers 100% offline.
      {
        name: 'copy-offline-homebrew-vault',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const vaultRoot = path.resolve(__dirname, 'homebrew-vault');
          const manifestPath = path.join(vaultRoot, 'manifest.json');
          if (!fs.existsSync(distDir) || !fs.existsSync(manifestPath)) {
            return;
          }
          const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
            sourceRepo?: string;
            sourceBranch?: string;
            items?: Array<{
              id: string;
              title: string;
              fileName: string;
              folder: string;
              folderLabel: string;
              systemId: string;
              sizeBytes: number;
              romPath: string;
              artworkPath?: string | null;
              screenshotPath?: string | null;
              sha256?: string;
              license?: string;
              sourceAttribution?: string;
            }>;
          };
          const distVault = path.resolve(distDir, 'homebrew-vault');
          const verifiedItems: Array<Record<string, unknown>> = [];
          const localPaths = new Set<string>();
          const seenHashes = new Set<string>();
          const seenKeys = new Set<string>();

          const copyVerifiedRel = (relPath: string): boolean => {
            if (
              !relPath ||
              relPath.startsWith('/') ||
              relPath.includes('..') ||
              relPath.includes('\\')
            ) {
              return false;
            }
            const srcAbs = path.resolve(vaultRoot, relPath);
            if (!srcAbs.startsWith(vaultRoot + path.sep) || !fs.existsSync(srcAbs)) {
              return false;
            }
            const dstAbs = path.resolve(distVault, relPath);
            if (!dstAbs.startsWith(distVault + path.sep)) {
              return false;
            }
            if (!localPaths.has(relPath)) {
              fs.mkdirSync(path.dirname(dstAbs), {recursive: true});
              fs.copyFileSync(srcAbs, dstAbs);
              localPaths.add(relPath);
            }
            return true;
          };

          for (const item of parsed.items || []) {
            const dedupKey = `${item.systemId}::${String(item.title || '')
              .toLowerCase()
              .replace(/\s*\([^)]*\)/g, ' ')
              .replace(/[^a-z0-9]+/g, '')}`;
            if (
              (item.sha256 && seenHashes.has(item.sha256)) ||
              seenKeys.has(dedupKey)
            ) {
              continue;
            }
            if (!copyVerifiedRel(item.romPath)) {
              continue;
            }
            if (item.sha256) seenHashes.add(item.sha256);
            seenKeys.add(dedupKey);

            let artPath: string | null = null;
            if (item.artworkPath && copyVerifiedRel(item.artworkPath)) {
              artPath = item.artworkPath;
            }
            let shotPath: string | null = null;
            if (item.screenshotPath && copyVerifiedRel(item.screenshotPath)) {
              shotPath = item.screenshotPath;
            } else {
              shotPath = artPath;
            }

            verifiedItems.push({
              ...item,
              artworkPath: artPath,
              screenshotPath: shotPath,
            });
          }

          if (verifiedItems.length === 0) {
            return;
          }

          fs.mkdirSync(distVault, {recursive: true});
          fs.writeFileSync(
            path.join(distVault, 'manifest.json'),
            JSON.stringify(
              {
                repo: `${parsed.sourceRepo || 'daveanthony315/THDRRetrocade1'} (Bundled Offline Vault)`,
                archiveUrl:
                  'https://github.com/daveanthony315/THDRRetrocade1/tree/main/homebrew-vault',
                count: verifiedItems.length,
                items: verifiedItems,
                localPaths: Array.from(localPaths).sort(),
              },
              null,
              2,
            ),
            'utf8',
          );
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
