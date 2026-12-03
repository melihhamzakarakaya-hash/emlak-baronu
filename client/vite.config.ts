import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// BASE: GitHub Pages için alt klasör (örn. /emlak-baronu/). Vercel/Render'da '/'.
export default defineConfig({
  base: process.env.BASE_PATH || '/',
  plugins: [react()],
  server: {
    port: 5173,
    fs: { allow: ['..'] },
    proxy: {
      '/socket.io': { target: 'http://localhost:3001', ws: true },
    },
  },
});
