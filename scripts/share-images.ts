/** Draws the link preview images from HTML with the local copy of Chrome: node scripts/share-images.ts */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const root = resolve(import.meta.dirname, '..')
const font = pathToFileURL(join(root, 'node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2')).href

const glyph = (style: string) =>
  `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" style="${style}"><path d="M5 4.5v11M8.7 4.5v11M12.4 4.5v11M16.1 4.5v11M2.8 13.2 18.2 6.8"/></svg>`
const brand = `<div class="brand"><span class="mark">${glyph('width:32px')}</span>Tally Up</div>`

const PEOPLE = [
  { name: 'Ana', reps: 100, color: '#2a78d6' },
  { name: 'Ben', reps: 60, color: '#1baf7a' },
  { name: 'Cy', reps: 25, color: '#e87ba4' },
  { name: 'Dee', reps: 15, color: '#eb6834' },
]
const TARGET = 200

const IMAGES = {
  'site/public/og.png': `
    <style>
      body { background: #ecebe7; color: #151515 }
      .mark { background: #151515; color: #f1f36e }
      h1 { margin-top: 44px; font-size: 92px }
      h1 span { background: linear-gradient(#f1f36e, #f1f36e) 0 84% / 100% 36% no-repeat; padding: 0 8px; margin-left: -8px }
      .lead { margin-top: 30px; width: 500px; font-size: 28px; line-height: 1.36; color: #656460 }
      .card { position: absolute; right: 72px; top: 50%; transform: translateY(-50%); width: 460px; padding: 34px; border-radius: 32px; background: #fff }
      .row { display: flex; justify-content: space-between; align-items: baseline }
      .bar { display: flex; gap: 3px; height: 30px; margin: 24px 0; border-radius: 15px; overflow: hidden }
      .name { display: flex; align-items: center; gap: 8px; font-size: 21px; color: #656460 }
      .dot { width: 12px; height: 12px; border-radius: 6px }
    </style>
    ${brand}
    <h1>Work out<br><span>as a team.</span></h1>
    <p class="lead">One goal for the whole group. You win or lose together.</p>
    <div class="card">
      <div class="row"><b style="font-size:26px">Today's pushups</b><span style="font-size:24px;color:#656460"><b style="font-size:46px;color:#151515;letter-spacing:-.04em">${TARGET}</b> / ${TARGET}</span></div>
      <div class="bar">${PEOPLE.map(({ reps, color }) => `<i style="width:${(reps / TARGET) * 100}%;background:${color}"></i>`).join('')}</div>
      <div class="row">${PEOPLE.map(({ name, reps, color }) => `<div><div class="name"><i class="dot" style="background:${color}"></i>${name}</div><b style="font-size:32px">${reps}</b></div>`).join('')}</div>
    </div>`,
  'public/og-invite.png': `
    <style>
      body { background: #151515; color: #f3f2ee }
      .mark { background: #f1f36e; color: #151515 }
      .pill { display: inline-block; margin-top: 44px; padding: 11px 22px; border-radius: 30px; background: #f1f36e; color: #151515; font-size: 23px; font-weight: 600 }
      h1 { margin-top: 28px; font-size: 84px }
      .lead { margin-top: 48px; font-size: 28px; color: #a3a29b }
    </style>
    ${glyph('position:absolute;right:-90px;top:-40px;width:560px;color:#29291c')}
    ${brand}
    <div class="pill">You're invited</div>
    <h1>Join the team.<br>Hit the goal together.</h1>
    <p class="lead">Your reps and miles go toward the group's total.</p>`,
}

const dir = mkdtempSync(join(tmpdir(), 'share-images-'))
try {
  for (const [path, body] of Object.entries(IMAGES)) {
    const page = join(dir, 'page.html')
    writeFileSync(page, `<!doctype html><meta charset="utf-8"><style>
      @font-face { font-family: Geist; src: url(${font}); font-weight: 100 900 }
      * { box-sizing: border-box; margin: 0 }
      body { position: relative; width: 1200px; height: 630px; display: flex; flex-direction: column; align-items: flex-start; justify-content: center; padding: 72px; overflow: hidden; font-family: Geist; -webkit-font-smoothing: antialiased }
      h1, .brand, .pill, .lead { position: relative }
      h1 { font-weight: 600; line-height: 1.02; letter-spacing: -.045em }
      b { font-weight: 600 }
      .brand { display: flex; align-items: center; gap: 16px; font-size: 30px; font-weight: 600; letter-spacing: -.025em }
      .mark { display: grid; place-items: center; width: 56px; height: 56px; border-radius: 28px }
    </style>${body}`)
    execFileSync(CHROME, ['--headless', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', `--user-data-dir=${join(dir, 'profile')}`, '--window-size=1200,630', `--screenshot=${join(root, path)}`, pathToFileURL(page).href], { stdio: 'ignore', timeout: 30_000 })
    console.log(`Wrote ${path}`)
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}
