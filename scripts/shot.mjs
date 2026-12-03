import { chromium } from 'playwright'
import fs from 'node:fs'

const dir = 'screenshots'
fs.mkdirSync(dir, { recursive: true })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
const errors = []
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(`console: ${msg.text()}`)
})
page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`))

await page.goto('http://127.0.0.1:5173/?auth=off', { waitUntil: 'networkidle' })
await page.waitForTimeout(500)
console.log('title:', await page.title())
console.log('cells:', await page.locator('.month-cell').count())
console.log('chips:', await page.locator('.chip').count())
await page.screenshot({ path: `${dir}/01-month.png` })

// Week view
await page.getByRole('tab', { name: 'Week' }).click()
await page.waitForTimeout(450)
console.log('week cols:', await page.locator('.tg-col').count())
console.log('time events:', await page.locator('.time-event').count())
await page.screenshot({ path: `${dir}/02-week.png` })

// Day view
await page.getByRole('tab', { name: 'Day' }).click()
await page.waitForTimeout(400)
await page.screenshot({ path: `${dir}/03-day.png` })

// Agenda
await page.getByRole('tab', { name: 'Agenda' }).click()
await page.waitForTimeout(400)
console.log('agenda groups:', await page.locator('.agenda-day').count())
await page.screenshot({ path: `${dir}/04-agenda.png` })

// Year view
await page.getByRole('tab', { name: 'Year' }).click()
await page.waitForTimeout(400)
console.log('year months:', await page.locator('.year-month').count())
await page.screenshot({ path: `${dir}/04b-year.png` })

// Back to month
await page.getByRole('tab', { name: 'Month' }).click()
await page.waitForTimeout(300)

// Command palette quick add
await page.keyboard.press('Meta+k')
await page.waitForTimeout(250)
await page.locator('.palette-input').fill('Lunch with Sam tomorrow at 12:30 for 1h')
await page.waitForTimeout(250)
await page.screenshot({ path: `${dir}/05-palette.png` })
await page.keyboard.press('Enter')
await page.waitForTimeout(400)
console.log('editor title:', await page.locator('.event-title-input').inputValue().catch(() => 'missing'))
await page.screenshot({ path: `${dir}/06-editor.png` })
await page.locator('.modal-foot button', { hasText: 'Create event' }).click()
await page.waitForTimeout(400)

// AI panel
await page.getByRole('button', { name: /Ask Nocta AI/ }).click()
await page.waitForTimeout(450)
await page.screenshot({ path: `${dir}/07-ai.png` })
await page.getByRole('button', { name: 'Close AI' }).click()

// Settings
await page.locator('.topbar button[aria-label="Settings"]').click()
await page.waitForTimeout(400)
await page.screenshot({ path: `${dir}/08-settings.png` })
await page.locator('.settings-tabs').getByRole('tab', { name: 'Account' }).click()
await page.waitForTimeout(250)
await page.screenshot({ path: `${dir}/08b-settings-account.png` })
await page.locator('.settings-tabs').getByRole('tab', { name: 'Appearance' }).click()
await page.waitForTimeout(250)
await page.screenshot({ path: `${dir}/08c-settings-appearance.png` })
await page.locator('.settings-tabs').getByRole('tab', { name: 'Calendars' }).click()
await page.waitForTimeout(250)
await page.screenshot({ path: `${dir}/08d-settings-calendars.png` })
await page.locator('.settings-tabs').getByRole('tab', { name: 'Data' }).click()
await page.waitForTimeout(250)
await page.screenshot({ path: `${dir}/08e-settings-data.png` })
await page.getByRole('button', { name: 'Done' }).click()

// Keyboard new event + escape
await page.keyboard.press('n')
await page.waitForTimeout(300)
await page.keyboard.press('Escape')
await page.waitForTimeout(250)

// Mobile month
await page.setViewportSize({ width: 390, height: 844 })
await page.waitForTimeout(400)
await page.screenshot({ path: `${dir}/09-mobile-month.png` })
await page.getByRole('button', { name: /Change view/ }).click()
await page.waitForTimeout(250)
await page.screenshot({ path: `${dir}/10a-mobile-view-menu.png` })
await page.getByRole('menuitemradio', { name: 'Week' }).click()
await page.waitForTimeout(400)
await page.screenshot({ path: `${dir}/10b-mobile-week.png` })
await page.getByRole('button', { name: /Change view/ }).click()
await page.getByRole('menuitemradio', { name: 'Month' }).click()
await page.waitForTimeout(250)

await page.getByRole('button', { name: 'Open menu' }).click()
await page.waitForTimeout(350)
await page.screenshot({ path: `${dir}/10-mobile-sidebar.png` })
await page.mouse.click(370, 400)
await page.waitForTimeout(300)

// Mobile AI
await page.getByRole('button', { name: /Ask Nocta AI/ }).click()
await page.waitForTimeout(400)
await page.screenshot({ path: `${dir}/11-mobile-ai.png` })

console.log('errors:', errors.length ? errors : 'none')
await browser.close()
