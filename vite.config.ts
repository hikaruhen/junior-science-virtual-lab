import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');
          if (normalized.includes('node_modules')) {
            if (normalized.includes('lucide-react')) return 'vendor-icons';
            return 'vendor-react';
          }
          // 每個單元獨立切出專屬 chunk（真正按需懶載入，平板只下載目前開啟的那 1 個單元）
          const moduleDirMatch = normalized.match(/\/src\/modules\/(M\d{2})_[^/]+\//);
          if (moduleDirMatch) {
            return `unit-${moduleDirMatch[1].toLowerCase()}`;
          }
          const lazyEntryMatch = normalized.match(/\/src\/modules\/lazy\/(M\d{2})Entry\.tsx/);
          if (lazyEntryMatch) {
            return `unit-${lazyEntryMatch[1].toLowerCase()}`;
          }
          if (normalized.includes('/src/components/instruments/')) {
            return 'tool-instruments';
          }
          if (
            normalized.includes('/src/engines/') ||
            normalized.includes('/src/components/') ||
            normalized.includes('/src/modules/lazy/types.ts') ||
            normalized.includes('/src/utils/')
          ) {
            return 'shared-lab';
          }
          return undefined;
        },
      },
    },
  },
});
