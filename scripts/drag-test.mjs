import { chromium } from 'playwright'

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text())
})
page.on('pageerror', (e) => errors.push(e.message))

await page.goto('http://127.0.0.1:5173/?auth=off', { waitUntil: 'networkidle' })
await page.getByRole('tab', { name: 'Week' }).click()
await page.waitForTimeout(500)

// Drag to create an event in the Wednesday column.
const col = page.locator('.tg-col').nth(2)
const box = await col.boundingBox()
if (!box) throw new Error('No week column')
const x = box.x + 12
const y = 620
await page.mouse.move(x, y)
await page.mouse.down()
await page.mouse.move(x, y + 90, { steps: 8 })
await page.mouse.up()
await page.locator('.event-title-input').waitFor({ timeout: 5000 })
const created = {
  startDate: await page.locator('input[type=date]').first().inputValue(),
  startTime: await page.locator('input[type=time]').first().inputValue(),
  endTime: await page.locator('input[type=time]').nth(1).inputValue(),
}
await page.screenshot({ path: 'screenshots/13-drag-create.png' })
await page.getByRole('button', { name: 'Cancel' }).click()
console.log('drag-create modal:', created)

// Move "Lunch with Maya" down by one hour.
await page.evaluate(() => {
  const scroll = document.querySelector('.tg-scroll')
  if (scroll) scroll.scrollTop = 10 * 56
})
await page.waitForTimeout(200)
const lunch = page.locator('.time-event', { hasText: 'Lunch with Maya' }).first()
const lunchBox = await lunch.boundingBox()
if (!lunchBox) throw new Error('Lunch event not found')
await page.mouse.move(lunchBox.x + lunchBox.width / 2, lunchBox.y + lunchBox.height / 2)
await page.mouse.down()
await page.mouse.move(lunchBox.x + lunchBox.width / 2, lunchBox.y + lunchBox.height / 2 + 56, { steps: 10 })
await page.mouse.up()
await page.waitForTimeout(500)
const moved = await page.evaluate(() => {
  const data = JSON.parse(localStorage.getItem('nocta.calendar.v1'))
  const ev = data.events.find((e) => e.id === 'seed_lunch')
  return { start: ev.start, end: ev.end }
})
const modalOpenAfterMove = await page.locator('.event-title-input').count()
console.log('moved lunch:', moved, 'modal open:', modalOpenAfterMove)

// Resize the moved event by 30 minutes.
const lunchAfter = page.locator('.time-event', { hasText: 'Lunch with Maya' }).first()
const afterBox = await lunchAfter.boundingBox()
if (!afterBox) throw new Error('Moved lunch not found in grid')
await page.mouse.move(afterBox.x + afterBox.width / 2, afterBox.y + afterBox.height - 3)
await page.mouse.down()
await page.mouse.move(afterBox.x + afterBox.width / 2, afterBox.y + afterBox.height + 25, { steps: 6 })
await page.mouse.up()
await page.waitForTimeout(500)
const resized = await page.evaluate(() => {
  const data = JSON.parse(localStorage.getItem('nocta.calendar.v1'))
  const ev = data.events.find((e) => e.id === 'seed_lunch')
  return ev.end
})
await page.screenshot({ path: 'screenshots/14-week-after-drag.png' })
console.log('resized end:', resized)
console.log('errors:', errors.length ? errors : 'none')

const startHour = new Date(moved.start).getHours()
const endHour = new Date(resized).getHours()
if (startHour !== 13) throw new Error(`Expected lunch at 13:xx, got ${moved.start}`)
if (endHour !== 14 || new Date(resized).getMinutes() !== 0) {
  throw new Error(`Expected end at 14:00, got ${resized}`)
}
if (modalOpenAfterMove !== 0) throw new Error('Move accidentally opened the editor')
await browser.close()
