/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The oldest phones the page aims at: iPhones on iOS 15, and Android 7, whose last Chrome is 119. MapLibre
  // ships syntax newer than iOS 15 has, in its worker too, so both are rewritten.
  build: { target: ['ios15', 'chrome119'] },
  worker: { format: 'es' },
  test: { environment: 'jsdom', setupFiles: ['src/test/support/frames.ts', 'src/test/support/screen.ts', 'src/test/support/motion.ts', 'src/test/support/welcomed.ts'] },
})
