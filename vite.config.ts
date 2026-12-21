import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true },
  server: { port: 8114, proxy: { '/api': 'http://localhost:8104', '/feed.xml': 'http://localhost:8104' } },
})
