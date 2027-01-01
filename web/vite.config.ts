import { defineConfig } from 'vite'

import { tanstackRouter } from '@tanstack/router-plugin/vite'

import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

const config = defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [
    tailwindcss(),
    tanstackRouter({ target: 'react', autoCodeSplitting: true }),
    viteReact(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        navigateFallbackDenylist: [
          /^\/api\//,
          /^\/(healthz|readyz|third-party-licenses\.txt)$/,
        ],
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2,wasm}'],
        globIgnores: ['**/ort-wasm-*'],
        runtimeCaching: [
          {
            urlPattern: /\/assets\/(ort-wasm-.*\.wasm|.*\.onnx)$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'text-recognition',
              expiration: { maxEntries: 3 },
            },
          },
        ],
      },
      manifest: {
        name: 'NIMAP',
        short_name: 'NIMAP',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        theme_color: '#ffffff',
        background_color: '#ffffff',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'maskable-icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
    }),
  ],
  optimizeDeps: {
    exclude: ['maplibre-gl'],
    // Found only once a photo is read, which would reload the page and lose it.
    include: ['onnxruntime-web/wasm', 'paddleocr', 'zxing-wasm/reader'],
  },
  build: {
    license: { fileName: 'third-party-licenses.json' },
  },
  worker: {
    format: 'es',
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
        secure: false,
      },
    },
  },
})

export default config
