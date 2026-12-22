import sitemap from '@astrojs/sitemap'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'astro/config'

export default defineConfig({
  site: 'https://tally.ianm.app',
  trailingSlash: 'never',
  // The default drops the space where a line of text breaks before a tag.
  compressHTML: true,
  build: {
    // /privacy, not /privacy/, matching the addresses these pages have always had.
    format: 'file',
    inlineStylesheets: 'never',
  },
  // Highlighting would put its own colors on the few plain formulas in the guides.
  markdown: { syntaxHighlight: false },
  integrations: [sitemap()],
  // Inlined scripts would be blocked by the content security policy in public/_headers.
  vite: { plugins: [tailwindcss()], build: { assetsInlineLimit: 0 } },
})
