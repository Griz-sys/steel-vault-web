import { fileURLToPath, URL } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  // HRMS backend for `npm run dev`. In production nginx does the same /api -> /api/vault mapping.
  const hrms = loadEnv(mode, process.cwd(), '').HRMS_API_URL || 'http://127.0.0.1:8000';
  return {
    plugins: [react(), tailwindcss()],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    server: {
      port: 3000,
      proxy: {
        '/api': { target: hrms, changeOrigin: true, rewrite: (path) => path.replace(/^\/api/, '/api/vault') },
      },
    },
  };
});
