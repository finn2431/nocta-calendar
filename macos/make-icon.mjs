#!/usr/bin/env node
/**
 * Renders the Nocta app icon and produces macos/Resources/AppIcon.icns.
 * Run: node macos/make-icon.mjs
 */
import { chromium } from 'playwright'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const outDir = path.join(here, 'Resources')
const iconset = path.join(outDir, 'AppIcon.iconset')

const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#1b1c21"/>
      <stop offset="1" stop-color="#08090b"/>
    </linearGradient>
    <linearGradient id="lime" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#e2ffa1"/>
      <stop offset="1" stop-color="#a8dd44"/>
    </linearGradient>
    <filter id="glow" x="-60%" y="-60%" width="220%" height="220%">
      <feGaussianBlur stdDeviation="18" result="blur"/>
      <feMerge>
        <feMergeNode in="blur"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>
    <filter id="soft" x="-40%" y="-40%" width="180%" height="180%">
      <feGaussianBlur stdDeviation="34"/>
    </filter>
  </defs>
  <rect x="100" y="112" width="824" height="824" rx="188" fill="url(#bg)"/>
  <rect x="100.5" y="112.5" width="823" height="823" rx="187.5" fill="none" stroke="#ffffff" stroke-opacity="0.09" stroke-width="1"/>
  <ellipse cx="512" cy="500" rx="286" ry="286" fill="#c8f169" opacity="0.10" filter="url(#soft)"/>
  <circle cx="500" cy="524" r="186" fill="none" stroke="url(#lime)" stroke-width="40" filter="url(#glow)"/>
  <circle cx="662" cy="366" r="74" fill="url(#lime)" filter="url(#glow)"/>
</svg>`

await mkdir(outDir, { recursive: true })
await rm(iconset, { recursive: true, force: true })
await mkdir(iconset, { recursive: true })

const browser = await chromium.launch()
const page = await browser.newPage({
  viewport: { width: 1024, height: 1024 },
  deviceScaleFactor: 1,
})
await page.setContent(
  `<html><body style="margin:0;background:transparent">${svg}</body></html>`,
)
const png = path.join(outDir, 'icon-1024.png')
await page.screenshot({ path: png, omitBackground: true })
await browser.close()

// iconutil requires these exact names and sizes.
const variants = [
  ['icon_16x16.png', 16],
  ['icon_16x16@2x.png', 32],
  ['icon_32x32.png', 32],
  ['icon_32x32@2x.png', 64],
  ['icon_128x128.png', 128],
  ['icon_128x128@2x.png', 256],
  ['icon_256x256.png', 256],
  ['icon_256x256@2x.png', 512],
  ['icon_512x512.png', 512],
  ['icon_512x512@2x.png', 1024],
]
for (const [name, size] of variants) {
  execFileSync(
    'sips',
    ['-z', String(size), String(size), png, '--out', path.join(iconset, name)],
    { stdio: 'ignore' },
  )
}

await writeFile(path.join(outDir, '.gitignore'), 'AppIcon.iconset\nicon-1024.png\n').catch(() => {})
const icns = path.join(outDir, 'AppIcon.icns')
execFileSync('iconutil', ['-c', 'icns', iconset, '-o', icns], { stdio: 'inherit' })
console.log(`✓ ${icns}`)
