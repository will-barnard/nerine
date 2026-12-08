import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  server: {
    port: 5173,
    // Same-origin /api in dev, matching the nginx proxy in production, so the
    // session cookie behaves identically in both.
    proxy: { '/api': 'http://localhost:3001' },
  },
});
