import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { cloudflare } from '@cloudflare/vite-plugin'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

const liveAI = process.env.COMMISSIONER_LIVE === '1'

// The one inline script the content security policy allows, so editing index.html cannot leave the policy behind.
const startupScript = readFileSync(new URL('./index.html', import.meta.url), 'utf8').match(/<script>([\s\S]*?)<\/script>/)![1]
const startupScriptHash = `sha256-${createHash('sha256').update(startupScript).digest('base64')}`

export default defineConfig({
  define: {
    'import.meta.env.COMMISSIONER_LIVE': JSON.stringify(liveAI),
    'import.meta.env.STARTUP_SCRIPT_HASH': JSON.stringify(startupScriptHash),
  },
  plugins: [tailwindcss(), svelte(), cloudflare({ remoteBindings: liveAI })],
  resolve: {
    alias: {
      $lib: fileURLToPath(new URL('./src/lib', import.meta.url)),
      $shared: fileURLToPath(new URL('./shared', import.meta.url)),
    },
  },
})
