import { defineConfig } from 'vite';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

// Model files keep their names between releases, so their addresses carry a fingerprint of the whole set. Without it
// a browser can pair a new parts list with an old mesh file from its cache, and nothing loads.
const models = new URL('./public/models/', import.meta.url), hash = createHash('sha256');
for (const f of readdirSync(models).sort()) hash.update(f).update(readFileSync(new URL(f, models)));

// Served from https://<user>.github.io/build-a-tiny-war-doggo/
export default defineConfig({
  base: '/build-a-tiny-war-doggo/',
  define: { __MODELS__: JSON.stringify(hash.digest('hex').slice(0, 12)) },
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
