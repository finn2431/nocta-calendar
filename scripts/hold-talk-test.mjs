import { chromium } from 'playwright'

const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
await context.addInitScript(() => {
  class FakeRecognition {
    constructor() {
      this.lang = ''
      this.continuous = false
      this.interimResults = false
      this.onresult = null
      this.onerror = null
      this.onend = null
    }
    start() {
      window.setTimeout(() => {
        const result = [{ transcript: 'Move lunch with Maya to 1pm', confidence: 0.98 }]
        result.isFinal = true
        result.length = 1
        this.onresult?.({ resultIndex: 0, results: [result] })
      }, 160)
    }
    stop() {
      this.onend?.()
    }
    abort() {}
  }
  window.SpeechRecognition = FakeRecognition
})

const page = await context.newPage()
const errors = []
let sentBody = ''
let sessionHeader = ''
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text())
})
page.on('pageerror', (error) => errors.push(error.message))

await page.route('https://mock.local/v1/**', async (route) => {
  if (route.request().method() === 'OPTIONS') {
    await route.fulfill({
      status: 204,
      headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': '*',
      },
    })
    return
  }
  sentBody = route.request().postData() || ''
  sessionHeader = route.request().headers()['x-opencode-session'] || ''
  await route.fulfill({
    status: 200,
    headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' },
    body: JSON.stringify({
      choices: [
        {
          index: 0,
          finish_reason: 'stop',
          message: { role: 'assistant', content: 'Voice command received.' },
        },
      ],
    }),
  })
})

await page.goto('http://127.0.0.1:5173/?auth=off', { waitUntil: 'networkidle' })
await page.evaluate(() => {
  const data = JSON.parse(localStorage.getItem('nocta.calendar.v1'))
  data.settings.ai.apiKey = 'test-key'
  data.settings.ai.baseUrl = 'https://mock.local/v1'
  data.settings.ai.model = 'deepseek-v4.1-flash'
  data.settings.ai.useProxy = false
  localStorage.setItem('nocta.calendar.v1', JSON.stringify(data))
})
await page.reload({ waitUntil: 'networkidle' })
await page.waitForTimeout(400)

const aiButton = page.locator('.ai-trigger')
const box = await aiButton.boundingBox()
if (!box) throw new Error('AI button missing')
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
await page.mouse.down()
await page.waitForTimeout(650)
await page.locator('.voice-stage').waitFor({ timeout: 4000 })
console.log('voice stage visible while holding')
await page.screenshot({ path: 'screenshots/88-hold-to-talk.png' })
await page.mouse.up()
await page.locator('.ai-command-response').getByText('Voice command received.').waitFor({ timeout: 8000 })
const response = await page.locator('.ai-command-response').innerText()
console.log('assistant:', response)
console.log('sent voice text:', sentBody.includes('Move lunch with Maya to 1pm'))
console.log('session header:', Boolean(sessionHeader))
console.log('errors:', errors.length ? errors : 'none')
await page.screenshot({ path: 'screenshots/89-hold-result.png' })
if (!sentBody.includes('Move lunch with Maya to 1pm')) throw new Error('Voice transcript was not sent')
if (!sessionHeader) throw new Error('Missing opcode session header')
if (errors.length) throw new Error(errors.join('\n'))
await browser.close()
