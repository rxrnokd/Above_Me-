import { defineConfig } from 'vite';

export default defineConfig({
  // VITE_* 변수(예: VITE_CARTO_API_KEY)를 저장소 루트의 .env 에서 읽는다.
  // VITE_ 접두어가 없는 서버 비밀값은 번들에 절대 포함되지 않는다.
  envDir: '..',
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://127.0.0.1:8787', changeOrigin: false },
    },
  },
  preview: {
    proxy: {
      '/api': { target: 'http://127.0.0.1:8787', changeOrigin: false },
    },
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
  },
});
