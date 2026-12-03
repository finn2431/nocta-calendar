import { chromium } from 'playwright'

const TIMETABLE = {
  lessons: [
    { subject: 'English', day: 'Monday', start: '08:00', end: '08:45', room: 'B204' },
    { subject: 'English', day: 'Wednesday', start: '10:00', end: '10:45', room: 'B204' },
    { subject: 'English', day: 'Friday', start: '09:00', end: '09:45', room: 'B204' },
  ],
}

const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 1440, height: 950 } })
const page = await context.newPage()
const errors = []
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text())
})
page.on('pageerror', (error) => errors.push(error.message))

let requestCount = 0
await page.route('https://mock.local/v1/**', async (route) => {
  if (route.request().method() === 'OPTIONS') {
    await route.fulfill({
      status: 204,
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
    })
    return
  }
  requestCount += 1
  const body = JSON.parse(route.request().postData() || '{}')
  const messages = body.messages || []
  const last = messages[messages.length - 1] || {}
  const userText = [...messages].reverse().find((m) => m.role === 'user')?.content || ''
  const headers = { 'content-type': 'application/json', 'access-control-allow-origin': '*' }

  if (last.role === 'tool') {
    await route.fulfill({
      status: 200,
      headers,
      body: JSON.stringify({
        choices: [
          {
            index: 0,
            finish_reason: 'stop',
            message: { role: 'assistant', content: 'Homework filed.' },
          },
        ],
      }),
    })
    return
  }

  const marking = /mark/i.test(userText)
  const toolName = marking ? 'complete_homework' : 'add_homework'
  const args = marking
    ? { subject: 'english' }
    : userText.includes('english')
      ? { task: 'read and summarize p.44', subject: 'english' }
      : { task: 'page 44 exercise 4' }

  await route.fulfill({
    status: 200,
    headers,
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
                id: `call_${requestCount}`,
                type: 'function',
                function: { name: toolName, arguments: JSON.stringify(args) },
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
  data.settings.schoolMode = true
  data.school = { timetable: [] }
  data.settings.ai.apiKey = 'test-key'
  data.settings.ai.baseUrl = 'https://mock.local/v1'
  data.settings.ai.model = 'test-model'
  data.settings.ai.useProxy = false
  data.settings.ai.sttEngine = 'keyboard'
  localStorage.setItem('nocta.calendar.v1', JSON.stringify(data))
})
await page.reload({ waitUntil: 'networkidle' })
await page.waitForTimeout(300)

// School tab appears once school mode is on.
await page.getByRole('tab', { name: 'School' }).click()
await page.locator('.school-view').waitFor({ timeout: 5000 })
console.log('school tab visible')

// Import through the real UI (the panel is open when the timetable is empty).
await page.locator('.school-json').waitFor({ timeout: 5000 })
await page.locator('.school-json').fill(JSON.stringify(TIMETABLE))
await page.locator('.school-import-foot button.btn-primary').click()
await page.locator('.school-lesson').first().waitFor({ timeout: 5000 })
const lessonCount = await page.locator('.school-lesson').count()
console.log('imported lessons:', lessonCount)

// Ask the AI to add homework with a subject.
await page.locator('.ai-trigger').click()
const input = page.locator('.ai-command-input')
await input.fill('add a homework in english p.44 read and summarize')
await input.press('Enter')
await page.locator('.ai-command-response').getByText('Homework filed.').waitFor({ timeout: 8000 })
console.log('ai response received')
await page.keyboard.press('Escape')
await page.waitForTimeout(300)

const state1 = await page.evaluate(() => JSON.parse(localStorage.getItem('nocta.calendar.v1')))
const homework = state1.events.filter((ev) => ev.homework)
const dueEvent = state1.events.find((ev) => ev.title.startsWith('Homework English'))
const homeworkCal = state1.calendars.find((c) => c.name === 'Homework')
const timetableCal = state1.calendars.find((c) => c.name === 'Timetable')
console.log('homework events:', homework.length)
console.log('homework calendar:', Boolean(homeworkCal))
console.log('timetable calendar:', Boolean(timetableCal), 'due in homework:', dueEvent?.calendarId === homeworkCal?.id)
console.log('due lesson event:', dueEvent ? dueEvent.title : 'missing')
console.log('due is after now:', dueEvent ? new Date(dueEvent.start) > new Date() : false)
console.log('homework meta:', JSON.stringify(homework[0]?.homework || null))

if (!homeworkCal || !timetableCal) throw new Error('Homework/Timetable calendars missing')
if (dueEvent && dueEvent.calendarId !== homeworkCal.id) throw new Error('Due entry is not on the Homework calendar')
if (JSON.stringify(dueEvent?.reminders) !== JSON.stringify([0])) throw new Error('Due entry needs an exact start reminder')
const lessonEvents = state1.events.filter((ev) => ev.schoolLessonId)
if (lessonEvents.some((ev) => ev.calendarId !== timetableCal.id)) throw new Error('Lessons are not on the Timetable calendar')
if (!dueEvent) throw new Error('No due lesson event created')
if (!homework.length || homework[0].homework.done) throw new Error('Open homework missing')

await page.locator('.hw-item').first().waitFor({ timeout: 5000 })
await page.screenshot({ path: 'screenshots/90-school-homework.png' })

// Mark it done from the UI.
await page.locator('.hw-check').first().click()
await page.waitForTimeout(400)
const state2 = await page.evaluate(() => JSON.parse(localStorage.getItem('nocta.calendar.v1')))
const doneHomework = state2.events.find((ev) => ev.homework)
console.log('marked done:', Boolean(doneHomework?.homework.done))
console.log('title has check:', doneHomework?.title.startsWith('✓'))
if (!doneHomework?.homework.done) throw new Error('Homework was not marked done')

// No subject given: infer from the timetable.
await page.locator('.ai-trigger').click()
await page.locator('.ai-command-input').fill('homework page 44 exercise 4')
await page.locator('.ai-command-input').press('Enter')
await page.locator('.ai-command-response').getByText('Homework filed.').waitFor({ timeout: 8000 })
await page.keyboard.press('Escape')
await page.waitForTimeout(300)

const state3 = await page.evaluate(() => JSON.parse(localStorage.getItem('nocta.calendar.v1')))
const inferred = state3.events.find(
  (ev) => ev.homework && !ev.homework.done && /page 44 exercise 4/i.test(ev.homework.task),
)
console.log('inferred subject:', inferred?.homework.subject || 'none')
if (!inferred) throw new Error('Homework without subject was not created')
if (inferred.homework.subject !== 'English') throw new Error('Subject was not inferred from the timetable')

await page.screenshot({ path: 'screenshots/91-school-inferred.png' })

// "mark my english homework as done" through the assistant.
await page.locator('.ai-trigger').click()
await page.locator('.ai-command-input').fill('mark my english homework as done')
await page.locator('.ai-command-input').press('Enter')
await page.locator('.ai-command-response').getByText('Homework filed.').waitFor({ timeout: 8000 })
await page.keyboard.press('Escape')
await page.waitForTimeout(400)
const state4 = await page.evaluate(() => JSON.parse(localStorage.getItem('nocta.calendar.v1')))
const openAfter = state4.events.filter((ev) => ev.homework && !ev.homework.done).length
const doneAfter = state4.events.filter((ev) => ev.homework && ev.homework.done).length
console.log('done after ai:', doneAfter, 'open:', openAfter)
if (doneAfter < 2) throw new Error('AI did not mark homework as done')

// Invalid JSON is rejected with a readable error.
await page.locator('.school-actions').getByText('Re-import').click()
await page.locator('.school-json').fill('this is not json')
await page.locator('.school-import-foot button.btn-primary').click()
await page.locator('.school-alert.error').waitFor({ timeout: 4000 })
console.log('invalid json rejected:', await page.locator('.school-alert.error').innerText())
await page.locator('.school-actions').getByText('Re-import').click()

// Settings toggle controls the tab.
await page.locator('.topbar-settings, .icon-btn.topbar-settings').first().click()
await page.getByRole('tab', { name: 'Appearance' }).click()
const schoolSwitch = page.getByRole('button', { name: 'School mode' })
await schoolSwitch.click()
await page.keyboard.press('Escape')
await page.waitForTimeout(250)
const tabCountOff = await page.getByRole('tab', { name: 'School' }).count()
console.log('school tab while off:', tabCountOff)
if (tabCountOff !== 0) throw new Error('School tab should hide when school mode is off')

await page.locator('.icon-btn.topbar-settings').first().click()
await page.getByRole('tab', { name: 'Appearance' }).click()
await page.getByRole('button', { name: 'School mode' }).click()
await page.keyboard.press('Escape')
await page.waitForTimeout(250)
if ((await page.getByRole('tab', { name: 'School' }).count()) !== 1) throw new Error('School tab did not return')
console.log('school tab restored')

await page.getByRole('tab', { name: 'School' }).click()
await page.waitForTimeout(300)
await page.screenshot({ path: 'screenshots/92-school-final.png' })

console.log('requests:', requestCount)
console.log('errors:', errors.length ? errors : 'none')
if (errors.length) throw new Error(errors.join('\n'))
await browser.close()
