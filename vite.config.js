import { defineConfig } from 'vite';
// Served from https://<user>.github.io/build-a-tiny-war-doggo/
export default defineConfig({
  base: '/build-a-tiny-war-doggo/',
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
