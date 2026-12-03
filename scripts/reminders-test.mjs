import { chromium } from 'playwright'

const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 1200, height: 900 } })
await context.addInitScript(() => {
  window.__scheduled = null
  window.__live = null
  window.noctaNative = {
    version: 'test',
    platform: 'ios',
    speechStart() {},
    speechStop() {},
    scheduleNotifications(json) {
      window.__scheduled = json
    },
    startLiveActivity(json) {
      window.__live = json
    },
    updateLiveActivity(json) {
      window.__live = json
    },
    endLiveActivity() {},
  }
})

const page = await context.newPage()
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text())
})

// Next Thursday at 09:00 local, the way a model would resolve it.
const start = new Date()
start.setDate(start.getDate() + 10)
start.setHours(9, 0, 0, 0)

await page.route('https://mock.local/v1/**', async (route) => {
  if (route.request().method() === 'OPTIONS') {
    return route.fulfill({
      status: 204,
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
    })
  }
  await route.fulfill({
    status: 200,
    headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' },
    body: JSON.stringify({
      choices: [
        {
          index: 0,
          finish_reason: 'tool_calls',
          message: {
            role: 'assistant',
            content: null,
            tool_calls: [
              {
                id: 'call_1',
                type: 'function',
                function: {
                  name: 'create_event',
                  arguments: JSON.stringify({
                    title: 'Computer Science Presentation',
                    start: start.toISOString(),
                    duration_minutes: 60,
                    reminders: [7, 300, 1440],
                  }),
                },
              },
            ],
          },
        },
      ],
    }),
  })
})

await page.goto('http://127.0.0.1:5173/?auth=off', { waitUntil: 'networkidle' })
await page.evaluate(() => {
  const data = JSON.parse(localStorage.getItem('nocta.calendar.v1'))
  data.settings.ai.apiKey = 'k'
  data.settings.ai.baseUrl = 'https://mock.local/v1'
  data.settings.ai.model = 'm'
  data.settings.ai.useProxy = false
  data.settings.notifications = true
  localStorage.setItem('nocta.calendar.v1', JSON.stringify(data))
})
await page.reload({ waitUntil: 'networkidle' })
await page.waitForTimeout(500)

await page.locator('.ai-trigger').click()
await page
  .locator('.ai-command-input')
  .fill("computer science presentation next thursday, 9 o'clock, remind me 7 minutes, 5 hours and a day before")
await page.locator('.ai-command-input').press('Enter')
await page.waitForTimeout(1500)

const state = await page.evaluate(() => JSON.parse(localStorage.getItem('nocta.calendar.v1')))
const event = state.events.find((ev) => ev.title === 'Computer Science Presentation')
console.log('event reminders:', JSON.stringify(event?.reminders))
console.log('event start:', event?.start)

const scheduledRaw = await page.evaluate(() => window.__scheduled)
const scheduled = scheduledRaw ? JSON.parse(scheduledRaw) : []
const entry = scheduled.find((item) => item.title === 'Computer Science Presentation')
console.log('native schedule entry reminders:', JSON.stringify(entry?.reminders))
console.log('native schedule count:', scheduled.length)

const live = await page.evaluate(() => (window.__live ? JSON.parse(window.__live) : null))
console.log('live activity payload:', JSON.stringify(live))

if (!event) throw new Error('Event was not created')
if (JSON.stringify(event.reminders) !== JSON.stringify([1440, 300, 7])) {
  throw new Error(`Wrong reminder offsets: ${JSON.stringify(event.reminders)}`)
}
if (!entry) throw new Error('Reminder was not handed to native scheduling')
if (entry.reminders.length !== 3) throw new Error('Not all offsets were scheduled')
if (!live || live.title !== 'Computer Science Presentation') throw new Error('Live Activity payload missing')

// The event modal exposes the offsets as chips.
await page.keyboard.press('Escape')
await page.waitForTimeout(200)
const modalOk = await page.evaluate(() => {
  const data = JSON.parse(localStorage.getItem('nocta.calendar.v1'))
  return Boolean(data.events.find((ev) => ev.reminders?.length === 3))
})
console.log('stored reminders:', modalOk)
console.log('errors:', errors.length ? errors : 'none')
if (errors.length) throw new Error(errors.join('\n'))
await browser.close()
