import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { viteSingleFile } from 'vite-plugin-singlefile';

// La démo tient dans un seul fichier HTML, sans icônes externes ni service worker.
const demoHtml: Plugin = {
  name: 'demo-html',
  transformIndexHtml: { order: 'pre', handler: h => h.replace(/\s*<link rel="(icon|apple-touch-icon)"[^>]*>/g, '') },
};

export default defineConfig(({ mode }) => (mode === 'demo' ? {
  base: './', publicDir: false, build: { outDir: 'dist-demo', chunkSizeWarningLimit: 3000 },
  plugins: [react(), demoHtml, viteSingleFile()],
} : {
  build: { chunkSizeWarningLimit: 700 },
  plugins: [react(), VitePWA({
    registerType: 'autoUpdate',
    includeAssets: ['icon.svg', 'apple-touch-icon.png'],
    workbox: { globPatterns: ['**/*.{js,css,html,svg,png,woff2}'], ignoreURLParametersMatching: [/^action$/], navigateFallbackDenylist: [/\.apk$/] },
    manifest: {
      id: '/', name: 'Home Hub', short_name: 'Home Hub', lang: 'fr', start_url: '/', display: 'standalone',
      background_color: '#ffffff', theme_color: '#12403a',
      description: 'Compte commun, dépenses, courses et cartes de fidélité du foyer',
      icons: [
        { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
        { src: '/icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
      shortcuts: [
        { name: 'Achat commun', url: '/?action=commun', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
        { name: 'Achat individuel', url: '/?action=individuel', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
        { name: 'Liste de courses', url: '/#courses', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
        { name: 'Cartes de fidélité', url: '/#cartes', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
      ],
    },
  })],
}));
