import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { renderBridge } from './render/server.mjs';
export default defineConfig({
  plugins: [viteSingleFile(), renderBridge()],
  server: { watch: { ignored: ['**/renders/**', '**/sim/**', '**/variants/**'] } },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
});
