import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: Number(process.env.PORT ?? 5173),
    strictPort: true,
    // Dev-only proxy: lets several dev servers (any port) reach the API without CORS.
    // Use with VITE_API_URL=/api/v1.
    proxy: { '/api': { target: 'http://localhost:8000', changeOrigin: true, ws: true } },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rolldownOptions: {
      output: {
        // Stable vendor chunks: they stay cached between deploys.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom)[\\/]/, priority: 30 },
            { name: 'i18n', test: /node_modules[\\/](i18next|react-i18next|date-fns)[\\/]/, priority: 20 },
            { name: 'kit', test: /src[\\/]components[\\/]/, priority: 10 },
            { name: 'core', test: /src[\\/](api|realtime|lib|stores|store|hooks)[\\/]/, priority: 10 },
            { name: 'admin', test: /src[\\/]features[\\/](admin|portfolio)[\\/]/, priority: 10 },
            { name: 'workspace', test: /src[\\/]features[\\/]projects[\\/]/, priority: 10 },
            { name: 'app', test: /src[\\/]features[\\/](dashboard|tasks|teams|search|profile)[\\/]/, priority: 10 },
            { name: 'icons', test: /node_modules[\\/]lucide-react[\\/]/, priority: 20 },
            { name: 'ui-vendor', test: /node_modules[\\/](@radix-ui|@floating-ui|@dnd-kit|sonner|zustand|@tanstack|zod|react-hook-form|@hookform)[\\/]/, priority: 20 },
            { name: 'charts', test: /node_modules[\\/](recharts|d3-[^\\/]+|victory-vendor)[\\/]/, priority: 20 },
          ],
        },
      },
    },
  },
});
