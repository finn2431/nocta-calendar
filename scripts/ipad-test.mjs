import { chromium, devices } from 'playwright'

const browser = await chromium.launch()
const context = await browser.newContext({
  ...devices['iPad Pro 11'],
  viewport: { width: 1024, height: 768 },
})
const page = await context.newPage()
const errors = []
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text())
})
page.on('pageerror', (error) => errors.push(error.message))

await page.goto('http://127.0.0.1:5173/?auth=off', { waitUntil: 'networkidle' })
await page.evaluate(() => {
  const data = JSON.parse(localStorage.getItem('nocta.calendar.v1'))
  data.settings.schoolMode = true
  data.settings.ai.apiKey = 'test-key'
  data.school = {
    timetable: [
      { id: 'l1', subject: 'English', day: 0, start: '08:00', end: '08:45', room: 'B204' },
      { id: 'l2', subject: 'Math', day: 0, start: '09:00', end: '09:45', room: 'A101' },
      { id: 'l3', subject: 'German', day: 1, start: '10:00', end: '11:30', room: 'C3' },
      { id: 'l4', subject: 'Biology', day: 2, start: '08:00', end: '08:45' },
      { id: 'l5', subject: 'English', day: 3, start: '09:00', end: '09:45' },
      { id: 'l6', subject: 'History', day: 4, start: '11:00', end: '11:45' },
    ],
  }
  localStorage.setItem('nocta.calendar.v1', JSON.stringify(data))
})
await page.reload({ waitUntil: 'networkidle' })
await page.waitForTimeout(500)

// School is reachable from the compact view menu on iPad widths.
const schoolTab = page.getByRole('tab', { name: 'School' })
if (await schoolTab.count()) {
  await schoolTab.click()
} else {
  await page.locator('.mobile-view-toggle').click()
  await page.getByRole('menuitemradio', { name: /School/ }).click()
}
await page.locator('.school-view').waitFor({ timeout: 5000 })
await page.waitForTimeout(400)

const metrics = await page.evaluate(() => ({
  scrollWidth: document.documentElement.scrollWidth,
  innerWidth: window.innerWidth,
  days: document.querySelectorAll('.school-day').length,
  lessons: document.querySelectorAll('.school-lesson').length,
  cols: getComputedStyle(document.querySelector('.school-columns')).gridTemplateColumns,
}))
console.log(JSON.stringify(metrics))
if (metrics.scrollWidth > metrics.innerWidth + 1) throw new Error('Horizontal overflow on iPad')
if (metrics.lessons !== 6) throw new Error('Not all lessons rendered')
if (metrics.days !== 5) throw new Error('Expected 5 school days')

await page.screenshot({ path: 'screenshots/93-school-ipad.png', fullPage: false })
console.log('errors:', errors.length ? errors : 'none')
if (errors.length) throw new Error(errors.join('\n'))
await browser.close()
