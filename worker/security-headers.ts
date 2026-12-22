export const CANONICAL_ORIGIN = 'https://tally.ianm.app'
const TURNSTILE = 'https://challenges.cloudflare.com'

// Vite's dev server injects its own inline scripts, so scripts are only locked down in a real build.
const CONTENT_SECURITY_POLICY = [
  "frame-ancestors 'none'",
  ...(import.meta.env.DEV
    ? []
    : [
        "default-src 'self'",
        // The hash allows index.html's inline startup script and no other. vite.config.ts works it out.
        `script-src 'self' '${import.meta.env.STARTUP_SCRIPT_HASH}' ${TURNSTILE}`,
        `frame-src ${TURNSTILE}`,
        // Drawers, toasts and charts set inline styles.
        "style-src 'self' 'unsafe-inline'",
        // Google profile photos, and previews of a photo before it is uploaded.
        "img-src 'self' blob: data: https://*.googleusercontent.com",
        // Older versions of Safari do not count a WebSocket to this site as 'self'.
        `connect-src 'self' ${CANONICAL_ORIGIN.replace('https:', 'wss:')}`,
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'self'",
      ]),
].join('; ')

export const SECURITY_HEADERS = {
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
}
