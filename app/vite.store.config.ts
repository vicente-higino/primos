import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The customers' store. A bundle of its own: nothing of the staff app is reachable from it.
export default defineConfig({
  root: 'store',
  base: '/loja/',
  plugins: [react()],
  build: { outDir: '../dist-store', emptyOutDir: true, assetsInlineLimit: 0 },
})
