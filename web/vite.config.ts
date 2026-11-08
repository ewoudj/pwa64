import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const base = process.env.VITE_BASE || '/';

export default defineConfig({
  base,
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'icons/**/*', 'vc64/**/*'],
      manifest: {
        name: 'PWA64 — Commodore 64 Emulator',
        short_name: 'PWA64',
        description: 'Mobile-first Commodore 64 PWA (VirtualC64 / vc64web)',
        lang: 'en',
        dir: 'ltr',
        id: base,
        start_url: base,
        scope: base,
        display: 'standalone',
        display_override: ['window-controls-overlay', 'standalone', 'minimal-ui'],
        orientation: 'any',
        background_color: '#000000',
        theme_color: '#000000',
        categories: ['games', 'entertainment', 'education'],
        icons: [
          {
            src: 'icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'icons/maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // App shell + WASM only. User firmware/PRGs live in IndexedDB.
        globPatterns: ['**/*.{js,css,html,ico,png,svg,wasm,webmanifest,json,mp3,wav,woff2}'],
        navigateFallback: `${base}index.html`.replace(/\/+/g, '/'),
        navigateFallbackDenylist: [/^\/api/],
      },
      devOptions: {
        enabled: true,
      },
    }),
  ],
});
