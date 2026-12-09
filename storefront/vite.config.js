import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  server: {
    port: 5174,
    // Same-origin /api like production (storefront nginx proxies it).
    proxy: { '/api': 'http://localhost:3001' },
  },
});
