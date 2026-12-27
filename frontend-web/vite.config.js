import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

function offlineShell() {
  return {
    name: 'safespend-offline-shell',
    apply: 'build',
    writeBundle({ dir }, bundle) {
      const assets = [
        'index.html',
        'manifest.webmanifest',
        'icon-180.png',
        'icon-192.png',
        'icon-512.png',
        ...Object.keys(bundle).filter((name) => name.startsWith('assets/') && !name.endsWith('.map'))
      ];
      const worker = readFileSync('sw.js', 'utf8');
      const hash = createHash('sha256').update(worker);
      for (const name of assets) hash.update(name).update(readFileSync(join(dir, name)));
      writeFileSync(
        join(dir, 'sw.js'),
        worker
          .replace('__VERSION__', JSON.stringify(hash.digest('hex').slice(0, 16)))
          .replace('__ASSETS__', JSON.stringify(assets.map((name) => '/' + name)))
      );
    }
  };
}

export default defineConfig({
  plugins: [react(), offlineShell()],
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true
      }
    }
  }
});
