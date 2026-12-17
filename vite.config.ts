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
          globIgnores: ['cores/**'],
          navigateFallbackDenylist: [/^\/api\//, /^\/cores\//],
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
              urlPattern: /\/(src\/assets|assets)\/.*\.(png|jpg|jpeg|svg|webp)$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'arcade-artwork-cache',
                expiration: {
                  maxEntries: 40,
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
