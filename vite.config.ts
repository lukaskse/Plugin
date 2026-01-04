import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';
import { copyFileSync, mkdirSync, existsSync } from 'fs';

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    {
      name: 'copy-files',
      closeBundle() {
        // Copy manifest.json
        copyFileSync('manifest.json', 'dist/manifest.json');

        // Create assets folder if it doesn't exist
        if (!existsSync('dist/assets')) {
          mkdirSync('dist/assets', { recursive: true });
        }

        // Copy icon if it exists
        if (existsSync('src/assets/icon.png')) {
          copyFileSync('src/assets/icon.png', 'dist/assets/icon.png');
        }

        // Output message in dev mode
        if (mode === 'development') {
          console.log('\n✅ Dev build ready! Reload extension in chrome://extensions/\n');
        }
      }
    }
  ],
  build: {
    // Minification disabled in dev mode for fast debugging
    minify: mode === 'production',
    sourcemap: mode === 'development' ? 'inline' : false,
    rollupOptions: {
      input: {
        popup: resolve(__dirname, 'src/popup/popup.html'),
        background: resolve(__dirname, 'src/background/background.ts'),
        content: resolve(__dirname, 'src/content/content.ts'),
      },
      output: {
        entryFileNames: (chunkInfo) => {
          // background.ts → background.js
          if (chunkInfo.name === 'background') {
            return 'background.js';
          }
          return 'assets/[name]-[hash].js';
        },
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash].[ext]'
      }
    },
    outDir: 'dist',
    emptyOutDir: true,
    // Fast build in dev mode
    target: mode === 'development' ? 'esnext' : 'es2015'
  }
}));

