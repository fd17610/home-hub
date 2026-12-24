import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { viteSingleFile } from 'vite-plugin-singlefile';

// La démo tient dans un seul fichier HTML, sans icônes externes ni service worker.
const demoHtml: Plugin = {
  name: 'demo-html',
  transformIndexHtml: { order: 'pre', handler: h => h.replace(/\s*<link rel="(icon|apple-touch-icon)"[^>]*>/g, '') },
};

// Adresse GitHub Pages : https://<compte>.github.io/home-hub/
const BASE = '/home-hub/';

export default defineConfig(({ mode }) => (mode === 'demo' ? {
  base: './', publicDir: false, build: { outDir: 'dist-demo', chunkSizeWarningLimit: 3000 },
  plugins: [react(), demoHtml, viteSingleFile()],
} : {
  base: BASE, build: { chunkSizeWarningLimit: 700 },
  plugins: [react(), VitePWA({
    registerType: 'autoUpdate',
    includeAssets: ['icon.svg', 'apple-touch-icon.png'],
    workbox: { importScripts: ['notifications.js'], globPatterns: ['**/*.{js,css,html,svg,png,woff2}'], globIgnores: ['notifications.js'], ignoreURLParametersMatching: [/^(action|titre|texte|lien)$/], navigateFallbackDenylist: [/\.apk$/] },
    manifest: {
      id: BASE, name: 'Home Hub', short_name: 'Home Hub', lang: 'fr', start_url: BASE, scope: BASE, display: 'standalone',
      background_color: '#ffffff', theme_color: '#12403a',
      description: 'Dépenses, courses, repas, frigo et cartes de fidélité du foyer',
      icons: [
        { src: BASE + 'icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: BASE + 'icon-512.png', sizes: '512x512', type: 'image/png' },
        { src: BASE + 'icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
      // « Partager » depuis le navigateur du téléphone : la page de recette s'ouvre déjà remplie.
      share_target: { action: BASE, method: 'GET', enctype: 'application/x-www-form-urlencoded', params: { title: 'titre', text: 'texte', url: 'lien' } },
      shortcuts: [
        { name: 'Achat commun', url: BASE + '?action=commun', icons: [{ src: BASE + 'icon-192.png', sizes: '192x192' }] },
        { name: 'Écrire dans le fil', url: BASE + '#fil', icons: [{ src: BASE + 'icon-192.png', sizes: '192x192' }] },
        { name: 'Achat individuel', url: BASE + '?action=individuel', icons: [{ src: BASE + 'icon-192.png', sizes: '192x192' }] },
        { name: 'Liste de courses', url: BASE + '#courses', icons: [{ src: BASE + 'icon-192.png', sizes: '192x192' }] },
        { name: 'Cartes de fidélité', url: BASE + '#cartes', icons: [{ src: BASE + 'icon-192.png', sizes: '192x192' }] },
      ],
    },
  })],
}));
