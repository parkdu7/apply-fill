import { crx } from '@crxjs/vite-plugin';
import { defineConfig } from 'vite';
import manifest from './manifest.config.ts';

export default defineConfig({
  plugins: [crx({ manifest })],
  // 프로필 편집 화면은 매니페스트에 없는 페이지라 따로 넣는다 (사이드패널이 chrome.runtime.getURL로 연다)
  build: { target: 'chrome116', outDir: 'dist', emptyOutDir: true, sourcemap: false, rollupOptions: { input: { profile: 'src/profile/index.html' } } },
  server: { fs: { allow: ['..'] } },
});
