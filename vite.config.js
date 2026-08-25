import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5175,
    strictPort: true,
    allowedHosts: true,
    // Development API uses a dedicated port so an older production server on
    // 3001 cannot silently receive login requests and return 404 responses.
    proxy: { '/api': 'http://127.0.0.1:3010' }
  },
  build: { outDir: 'dist' }
});
