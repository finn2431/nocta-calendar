import { chromium } from 'playwright'

const PAPER = {
  calendars: [
    { name: 'Family', color: '#7cc4ff' },
    { name: 'Work' },
  ],
  events: [
    { calendar: 'Family', title: 'Dentist', date: '2026-03-04', start: '09:00', end: '10:00' },
    { calendar: 'Work', title: 'Offsite', date: '2026-03-05', start: '13:30', end: '17:00', location: 'Berlin' },
    { calendar: 'Family', title: 'Birthday', date: '2026-03-07', allDay: true },
  ],
}

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text())
})

await page.goto('http://127.0.0.1:5173/?auth=off', { waitUntil: 'networkidle' })
await page.waitForTimeout(400)

await page.locator('.icon-btn.topbar-settings').first().click()
await page.getByRole('tab', { name: 'Data' }).click()
await page.locator('.paper-import').waitFor({ timeout: 4000 })

await page.locator('.paper-json').fill(JSON.stringify(PAPER))
await page.getByRole('button', { name: 'Check JSON' }).click()
await page.locator('.paper-preview').waitFor({ timeout: 4000 })
const chips = await page.locator('.paper-chip').allInnerTexts()
console.log('preview chips:', chips)

await page.getByRole('button', { name: /Import 3 events/ }).click()
await page.waitForTimeout(500)

const state = await page.evaluate(() => JSON.parse(localStorage.getItem('nocta.calendar.v1')))
const family = state.calendars.find((calendar) => calendar.name === 'Family')
const work = state.calendars.find((calendar) => calendar.name === 'Work')
const imported = state.events.filter((event) => ['Dentist', 'Offsite', 'Birthday'].includes(event.title))
const dentist = imported.find((event) => event.title === 'Dentist')
const birthday = imported.find((event) => event.title === 'Birthday')

console.log('calendars:', Boolean(family), Boolean(work))
console.log('imported events:', imported.length)
console.log('dentist start:', dentist ? new Date(dentist.start).toString() : 'missing')
console.log('birthday allDay:', birthday?.allDay)
console.log('family id matches:', dentist?.calendarId === family?.id)
console.log('work id matches:', imported.find((e) => e.title === 'Offsite')?.calendarId === work?.id)

if (!family || !work) throw new Error('Calendars were not created')
if (imported.length !== 3) throw new Error('Not all events imported')
if (!dentist || new Date(dentist.start).getHours() !== 9) throw new Error('Start time is not exact')
if (!birthday?.allDay) throw new Error('All-day flag was lost')

// Second import must dedupe.
await page.locator('.paper-json').fill(JSON.stringify(PAPER))
await page.locator('.paper-actions .btn-primary').click()
await page.waitForTimeout(400)
const after = await page.evaluate(() => JSON.parse(localStorage.getItem('nocta.calendar.v1')))
const importedAgain = after.events.filter((event) => ['Dentist', 'Offsite', 'Birthday'].includes(event.title))
console.log('after second import:', importedAgain.length)
if (importedAgain.length !== 3) throw new Error('Duplicate import created extra events')

console.log('errors:', errors.length ? errors : 'none')
if (errors.length) throw new Error(errors.join('\n'))
await browser.close()
