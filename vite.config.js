import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base so the built bundle also works inside the Android APK (file:// WebView)
  base: './',
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    // The in-app preview proxies the sandbox through an e2b.app host — allow it.
    allowedHosts: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    allowedHosts: true,
  },
  build: {
    chunkSizeWarningLimit: 900,
  },
});
