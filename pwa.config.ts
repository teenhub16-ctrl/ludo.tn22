import type { VitePWAOptions } from 'vite-plugin-pwa';

export const pwaOptions: Partial<VitePWAOptions> = {
  outDir: 'build/client',
  // تحديث تلقائي: النسخة الجديدة تُفعَّل وحدها دون سؤال اللاعب
  registerType: 'autoUpdate',
  filename: 'sw.js',
  injectRegister: false,
  manifest: {
    name: 'Ludotn',
    short_name: 'Ludotn',
    description: 'Play Ludo in your browser against bot opponents or with friends on the same device.',
    // مسارات نسبية إلى مجلد اللعبة: تعمل مع أي دومين
    id: '/ludo/',
    start_url: '/ludo/',
    scope: '/ludo/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#7C5FFF',
    icons: [
      {
        src: '/icons/favicon.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/favicon.svg',
        sizes: 'any',
        type: 'image/svg+xml',
        purpose: 'maskable',
      },
    ],
  },
  workbox: {
    globDirectory: 'build/client',
    globPatterns: ['**/*.{js,css,html,ico,png,jpg,jpeg,svg,webp,gif,woff2,woff,ttf,eot,json}'],
    globIgnores: ['icons/favicon.png', 'icons/favicon.svg'],
    navigateFallbackDenylist: [
      /sitemap\.xml$/,
      /robots\.txt$/,
      /manifest\.webmanifest$/,
      /LICENSE\.txt$/,
      /THIRD_PARTY_LICENSES\.txt$/,
    ],
    navigateFallback: '/index.html',
    mode: process.env.NODE_ENV,
    maximumFileSizeToCacheInBytes: 5 * 1024 * 1024, // 5 MB
    cleanupOutdatedCaches: true,
    clientsClaim: true,
    skipWaiting: true,
  },
};
