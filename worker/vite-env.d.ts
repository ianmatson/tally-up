// Vite replaces these at build time; the worker's tsconfig doesn't load vite/client.
interface ImportMetaEnv {
  readonly DEV: boolean
  readonly COMMISSIONER_LIVE: boolean
  readonly STARTUP_SCRIPT_HASH: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

declare module '*.md?raw' {
  const text: string
  export default text
}
