import { chromium } from 'playwright'

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
const errors = []
let relayHeader = ''
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', (e) => errors.push(e.message))

await page.route('**/api/ai', async (route) => {
  const headers = route.request().headers()
  relayHeader = headers['x-nocta-target'] || ''
  console.log('session header:', Boolean(headers['x-opencode-session']))
  await route.fulfill({
    status: 200,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      id: 'mock',
      object: 'chat.completion',
      choices: [
        {
          index: 0,
          finish_reason: 'stop',
          message: { role: 'assistant', content: 'Relay path works.' },
        },
      ],
    }),
  })
})

await page.goto('http://127.0.0.1:5173/?auth=off', { waitUntil: 'networkidle' })
await page.evaluate(() => {
  const data = JSON.parse(localStorage.getItem('nocta.calendar.v1'))
  data.settings.ai.apiKey = 'test-key'
  data.settings.ai.baseUrl = 'https://opencode.ai/inference/openai/v1'
  data.settings.ai.model = 'deepseek-v4.1-flash'
  data.settings.ai.useProxy = true
  localStorage.setItem('nocta.calendar.v1', JSON.stringify(data))
})
await page.reload({ waitUntil: 'networkidle' })
await page.getByRole('button', { name: 'Ask Nocta AI' }).click()
await page.locator('.ai-command-input').fill('Hello')
await page.locator('.ai-command-input').press('Enter')
await page.locator('.ai-command-response').getByText('Relay path works.').waitFor({ timeout: 8000 })
console.log('relay target:', relayHeader)
console.log('errors:', errors.length ? errors : 'none')
if (!relayHeader.endsWith('/chat/completions')) throw new Error('Relay header missing target')
if (!relayHeader.includes('/inference/go/openai/v1/chat/completions')) throw new Error('Wrong relay target')
await browser.close()
