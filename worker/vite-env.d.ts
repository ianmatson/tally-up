// Vite replaces these at build time; the worker's tsconfig doesn't load vite/client.
interface ImportMetaEnv {
  readonly DEV: boolean
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
