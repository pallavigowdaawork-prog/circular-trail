import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// "--mode pages" builds the hosted copy: under the repository's name, and with no feed to point to
export default defineConfig(({ mode }) => {
  const pages = mode === 'pages'
  const noFeed = { name: 'no-feed', transformIndexHtml: (html: string) => html.replace(/\s*<link rel="alternate".*>/, '') }
  return {
    root: 'web',
    base: pages ? '/circular-trail/' : '/',
    plugins: [react(), pages && noFeed],
    build: { outDir: pages ? '../site' : '../dist', emptyOutDir: true },
    server: { port: 8114, proxy: { '/api': 'http://localhost:8104', '/feed.xml': 'http://localhost:8104' } },
  }
})
