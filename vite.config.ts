import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

function copyCanonicalDataPlugin(): Plugin {
  const dataDir = path.resolve(__dirname, './data');
  const distDataDir = path.resolve(__dirname, './dist/data');

  return {
    name: 'copy-canonical-data',
    configureServer(server) {
      server.middlewares.use('/data', (req, res, next) => {
        const cleanUrl = (req.url ?? '').split('?')[0] ?? '';
        const filename = path.basename(cleanUrl);
        if (!filename.endsWith('.json')) {
          next();
          return;
        }
        const filePath = path.join(dataDir, filename);
        if (!fs.existsSync(filePath)) {
          next();
          return;
        }
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        fs.createReadStream(filePath).pipe(res);
      });
    },
    writeBundle() {
      if (!fs.existsSync(dataDir)) return;
      fs.mkdirSync(distDataDir, { recursive: true });
      for (const entry of fs.readdirSync(dataDir)) {
        if (entry.endsWith('.json')) {
          fs.copyFileSync(path.join(dataDir, entry), path.join(distDataDir, entry));
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    copyCanonicalDataPlugin(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'ZZZ Team Composition Optimizer',
        short_name: 'ZZZ Optimizer',
        description: 'Client-side Zenless Zone Zero team composition, Endgame & Tier List optimizer',
        theme_color: '#0B0C10',
        background_color: '#0B0C10',
        display: 'standalone',
        start_url: '/',
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,json}'],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@data': path.resolve(__dirname, './data'),
    },
  },
  worker: {
    format: 'es',
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
