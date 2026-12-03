import { chromium } from 'playwright'

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text())
})
page.on('pageerror', (err) => errors.push(err.message))

const calls = []
const targetStart = new Date()
targetStart.setDate(targetStart.getDate() + 1)
targetStart.setHours(9, 0, 0, 0)
const targetEnd = new Date(targetStart)
targetEnd.setHours(11, 0, 0, 0)

await page.route('https://mock.local/v1/**', async (route) => {
  const req = route.request()
  if (req.method() === 'OPTIONS') {
    await route.fulfill({
      status: 204,
      headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': '*',
        'access-control-allow-methods': '*',
      },
    })
    return
  }
  const body = JSON.parse(req.postData() || '{}')
  calls.push({
    model: body.model,
    reasoning_effort: body.reasoning_effort,
    tools: (body.tools || []).map((t) => t.function.name),
    roles: (body.messages || []).map((m) => m.role),
  })
  const followUp = (body.messages || []).some((m) => m.role === 'tool')
  const headers = {
    'content-type': 'application/json',
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
  }
  if (!followUp) {
    await route.fulfill({
      status: 200,
      headers,
      body: JSON.stringify({
        id: 'chatcmpl-mock',
        object: 'chat.completion',
        model: body.model,
        choices: [
          {
            index: 0,
            finish_reason: 'tool_calls',
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [
                {
                  id: 'call_abc123',
                  type: 'function',
                  function: {
                    name: 'create_event',
                    arguments: JSON.stringify({
                      title: 'AI planning block',
                      start: targetStart.toISOString(),
                      end: targetEnd.toISOString(),
                      calendar: 'Focus',
                      notes: 'Created through the assistant tool loop.',
                    }),
                  },
                },
              ],
            },
          },
        ],
      }),
    })
    return
  }
  await route.fulfill({
    status: 200,
    headers,
    body: JSON.stringify({
      id: 'chatcmpl-mock-2',
      object: 'chat.completion',
      model: body.model,
      choices: [
        {
          index: 0,
          finish_reason: 'stop',
          message: {
            role: 'assistant',
            content: `Done — I added **AI planning block** tomorrow from 09:00 to 11:00 in Focus.`,
          },
        },
      ],
    }),
  })
})

await page.goto('http://127.0.0.1:5173/?auth=off', { waitUntil: 'networkidle' })
await page.evaluate(() => {
  const raw = localStorage.getItem('nocta.calendar.v1')
  if (!raw) throw new Error('No saved data')
  const data = JSON.parse(raw)
  data.settings.ai.apiKey = 'test-key'
  data.settings.ai.baseUrl = 'https://mock.local/v1'
  data.settings.ai.model = 'deepseek-v4.1-flash'
  data.settings.ai.reasoningEffort = 'low'
  data.settings.ai.useProxy = false
  localStorage.setItem('nocta.calendar.v1', JSON.stringify(data))
})
await page.reload({ waitUntil: 'networkidle' })

await page.getByRole('button', { name: 'Ask Nocta AI' }).click()
await page.locator('.ai-command-input').fill('Add a planning block tomorrow at 9 for two hours in Focus')
await page.locator('.ai-command-input').press('Enter')
await page.locator('.tool-chip.done').waitFor({ timeout: 10000 })
await page.waitForTimeout(600)
const chips = await page.locator('.tool-chip').allTextContents()
const lastMessage = await page.locator('.ai-command-response').last().textContent()
const stored = await page.evaluate(() => {
  const data = JSON.parse(localStorage.getItem('nocta.calendar.v1'))
  return data.events.filter((e) => e.title === 'AI planning block')
})
await page.screenshot({ path: 'screenshots/12-ai-tool-loop.png' })
await page.getByRole('button', { name: 'Transcript' }).click()
await page.waitForTimeout(300)
const transcript = await page.locator('.ai-command-transcript').textContent()
await page.screenshot({ path: 'screenshots/12b-ai-transcript.png' })
if (!transcript?.includes('AI planning block')) throw new Error('Transcript is missing the tool result')
await page.getByRole('button', { name: 'back' }).click()

console.log('request calls:', JSON.stringify(calls, null, 2))
console.log('tool chips:', chips)
console.log('assistant:', lastMessage)
console.log('stored events:', stored)
console.log('console errors:', errors.length ? errors : 'none')

if (!stored.length) throw new Error('Tool did not create the event')
if (!chips.some((c) => c.includes('AI planning block') || c.includes('Creating'))) {
  throw new Error('Tool chip missing')
}
if (calls[0]?.reasoning_effort !== 'low') throw new Error('reasoning_effort not sent')
if (!calls[0]?.tools?.includes('create_event')) throw new Error('tools not sent')
await browser.close()
