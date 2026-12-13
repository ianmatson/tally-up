import { fileURLToPath } from 'node:url'
import { cloudflare } from '@cloudflare/vite-plugin'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

const liveAI = process.env.COMMISSIONER_LIVE === '1'

export default defineConfig({
  define: { 'import.meta.env.COMMISSIONER_LIVE': JSON.stringify(liveAI) },
  plugins: [tailwindcss(), svelte(), cloudflare({ remoteBindings: liveAI })],
  resolve: {
    alias: {
      $lib: fileURLToPath(new URL('./src/lib', import.meta.url)),
      $shared: fileURLToPath(new URL('./shared', import.meta.url)),
    },
  },
})
