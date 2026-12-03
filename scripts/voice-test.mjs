import { chromium } from 'playwright'

const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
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
      }, 180)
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
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text())
})
page.on('pageerror', (error) => errors.push(error.message))

await page.goto('http://127.0.0.1:5173/?auth=off', { waitUntil: 'networkidle' })
await page.evaluate(() => {
  const data = JSON.parse(localStorage.getItem('nocta.calendar.v1'))
  data.settings.ai.apiKey = 'mock-key'
  localStorage.setItem('nocta.calendar.v1', JSON.stringify(data))
})
await page.reload({ waitUntil: 'networkidle' })
await page.getByRole('button', { name: 'Ask Nocta AI' }).click()
await page.getByRole('button', { name: 'Start dictation' }).click()
await page.locator('.voice-stage').waitFor({ timeout: 5000 })
await page.waitForTimeout(400)
const transcript = await page.locator('.voice-live').textContent()
await page.getByRole('button', { name: 'Stop dictation' }).click()
await page.locator('.transcript-card').waitFor({ timeout: 5000 })
console.log('live transcript:', transcript)
await page.screenshot({ path: 'screenshots/18-voice-transcript.png' })
await page.getByRole('button', { name: 'use' }).click()
const input = await page.locator('.ai-command-input').inputValue()
console.log('composer:', input)
await page.screenshot({ path: 'screenshots/19-voice-inserted.png' })
if (!transcript?.includes('Move lunch')) throw new Error('Live transcript did not render')
if (!input.includes('Move lunch with Maya')) throw new Error('Transcript was not inserted into the composer')
console.log('errors:', errors.length ? errors : 'none')
await browser.close()
