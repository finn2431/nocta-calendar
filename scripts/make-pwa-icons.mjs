#!/usr/bin/env node
/**
 * Renders the PWA / iPad home-screen icons into public/icons.
 * Run: node scripts/make-pwa-icons.mjs
 */
import { chromium } from 'playwright'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const outDir = path.join(here, '..', 'public', 'icons')

const svg = (size, bleed) => `
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1024 1024">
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
  </defs>
  ${bleed ? '<rect width="1024" height="1024" fill="#0a0b0d"/>' : ''}
  <rect x="${bleed ? 0 : 100}" y="${bleed ? 0 : 112}" width="${bleed ? 1024 : 824}" height="${bleed ? 1024 : 824}" rx="${bleed ? 0 : 188}" fill="url(#bg)"/>
  <circle cx="500" cy="524" r="186" fill="none" stroke="url(#lime)" stroke-width="40" filter="url(#glow)"/>
  <circle cx="662" cy="366" r="74" fill="url(#lime)" filter="url(#glow)"/>
</svg>`

await mkdir(outDir, { recursive: true })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1024, height: 1024 }, deviceScaleFactor: 1 })

async function render(file, size, bleed = false) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(
    `<html><body style="margin:0;background:transparent">${svg(size, bleed)}</body></html>`,
  )
  await page.screenshot({ path: path.join(outDir, file), omitBackground: !bleed })
  console.log('✓', file)
}

await render('icon-192.png', 192)
await render('icon-512.png', 512)
await render('icon-maskable-512.png', 512, true)
await render('apple-touch-icon.png', 180, true)
await browser.close()
