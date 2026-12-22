import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 設定 base: './' 以確保部署到 GitHub Pages 子路徑時，所有資源皆能正確載入
export default defineConfig({
  base: './',
  plugins: [react()],
});
