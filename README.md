# Nocta

A local-first calendar with a neutral, rounded dark interface, five calendar views, colorful events, BYOK AI control and a private Supabase account for cross-device sync.

**Live:** <https://nocta-calendar.nocta-calendar.workers.dev>  
**Account system:** email/password via Supabase Auth  
**Cloud sync:** one private snapshot per user in Supabase Postgres (RLS protected)

## Screenshots

| Desktop | Mobile | Watch |
| --- | --- | --- |
| ![Desktop](docs/screenshots/desktop.png) | ![Mobile](docs/screenshots/mobile.png) | ![Watch](docs/screenshots/watch.png) |

## Features

### Calendar

- **Five views** — month, week, day, agenda and year
- **Drag to create** events in week/day view, drag to move, resize from the bottom edge
- **Drag and drop** events between days in month view
- **Natural-language quick add** — `⌘K`, then type `Lunch with Sam tomorrow at 12:30 for 1h`
- **Overlapping event layout**, current-time line and all-day rows
- **Recurring events** — daily, weekly, monthly, optional end date
- **Multiple calendars** with visibility toggles and hex color editing
- **Mini calendar**, chronological up-next list and keyboard-first navigation
- **Keyboard shortcuts** — `N`, `T`, `M`/`W`/`D`/`A`/`Y`, arrows, `/`, `⌘K`, `⌘J`, `?`
- **Event labels**, locations and notes

### Supabase account & sync

- **Mandatory email/password account** — no OAuth setup, no client secrets
- **New accounts start empty** — no seeded example events; old `seed_*` demo events are filtered out
- **Private cloud snapshot** in `public.nocta_state` with Row Level Security
- Calendars, events, view, cursor and preferences sync automatically
- Sync on sign-in, every 5 minutes, on tab focus, and about 2 seconds after local edits
- **Sync now** and sign-out in **Settings → Account**
- **Optional AI-key sync** (off by default; enable “Also sync AI API key” if you want it)
- Last-write-wins between devices; one private snapshot per Supabase user

### Done events

Any event can be marked done in the editor or by voice: *“mark the Job application session as done”*. Completed events keep their place in the calendar but get a green dashed fill and a strikethrough, so a finished day reads at a glance. Done events are skipped by Up next, the Live Activity, the watch highlight and all reminders. `complete_event` with `done: false` reopens one.

### AI assistant (BYOK)

- OpenAI-compatible chat completions with tool calling
- **OpenCode Go preset** — `https://opencode.ai/inference/go/openai/v1`, model `deepseek-v4.1-flash`, reasoning `low` (Go session ID is sent automatically)
- Reasoning selector: off/low/medium/high
- Full calendar control: list events, find free slots, create/update/delete events, manage calendars, switch views
- Minimal top command bar (slides down from the top) with input + voice, compact results, and a session transcript with copy/download
- **Hold-to-talk** — hold the Ask Nocta button, speak, release to transcribe and send automatically; short click opens the text command bar
- **Live voice stage** — orb, animated waveform and live transcript while recording
- **Voice input with a live editable transcript** — browser speech recognition, or a recorded cloud model (`gpt-4o-transcribe` by default)
- API keys are stored locally and optionally synced to your Supabase account
- **Stateless AI relay** in the Worker for providers without browser CORS (OpenCode Go, OpenAI); only allowlisted hosts and same-origin requests are accepted

### Interoperability & extras

- **ICS export/import** for Apple Calendar, Google Calendar, Outlook and Fantastical
- **JSON backups** (API key excluded)
- **Desktop reminders** while Nocta is open
- Custom accent **hex** colors and per-calendar hex colors
- **Duplicate** events, delete confirmation, undo-free direct editing
- Responsive iPad/touch layout with 42–46 px controls

## Run locally

```bash
npm install
cp .env.example .env.local
# fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run dev
```

Open <http://localhost:5173>. For UI-only testing, add `?auth=off` while running Vite in development mode. Production builds never contain this bypass.

Production build:

```bash
npm run build
npm run preview
```

## Supabase setup

The live deployment uses a Supabase Free project. To run your own:

1. Create a project at [supabase.com](https://supabase.com).
2. Open the **SQL Editor** and run [`supabase/schema.sql`](./supabase/schema.sql). It creates `nocta_state` and enables RLS policies so each authenticated user can only access their own row.
3. In **Authentication → Sign In / Providers**, ensure Email is enabled.
4. **Confirm email** is disabled in the current project for an immediate sign-up flow. If you enable it, the login screen already tells users to confirm their email before signing in.
5. Copy the project URL and **anon public** key into `.env.local` / `.env.production`:

```bash
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon-key>
```

The anon key is public and safe to ship **only because RLS is enabled**. Never put a service-role key in the frontend.

### Schema

```sql
create table public.nocta_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null,
  saved_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
```

RLS policies restrict select/insert/update/delete to `auth.uid() = user_id`.

### Sync semantics

- One JSON snapshot per user: calendars, events, view, cursor, appearance, reminders and AI settings.
- The AI API key is excluded unless **Also sync AI API key** is enabled. That toggle stores the key in your private Supabase row.
- Sync is last-write-wins based on local edit time vs. the remote snapshot timestamp. Simultaneous edits on multiple devices are not merged.
- A fresh device with no local edits pulls the cloud snapshot. An existing device with newer local edits pushes them.
- The login gate is client-side UI enforcement. For hard access control, put the deployment behind Cloudflare Access or a backend.

## AI setup

1. Open **Settings → AI**.
2. Pick **OpenCode Go** (default) or another preset, or enter any OpenAI-compatible base URL.
3. Paste your API key.
4. Keep model `deepseek-v4.1-flash` and reasoning `low` for the recommended OpenCode Go setup, or choose `none` for maximum speed.
5. Press **Test connection**.

OpenCode Go and OpenAI do not allow direct browser CORS requests. The same-origin Worker relay (`/api/ai`) forwards requests, including OpenCode Go’s required `x-opencode-session`, to a fixed allowlist of AI hosts. It is stateless and does not log or store keys or payloads. Disable **Use Nocta relay** for a CORS-enabled custom endpoint.

## Deploy free on Cloudflare Workers

```bash
npm run build
npx wrangler deploy
```

or simply:

```bash
npm run deploy
```

Wrangler needs authentication: run `npx wrangler login` locally or set `CLOUDFLARE_API_TOKEN` in CI. The committed `wrangler.jsonc` publishes `./dist` as SPA assets and includes the `/api/ai` relay.

The production build includes the public Supabase URL/anon key from `.env.production`, so every visitor gets the account gate and cloud sync.

## macOS app

`build/Nocta.app` is a small native Swift shell around the live web app. It exists because Safari — including the iPad home-screen web app — starts text selection on a long press, which cancels hold-to-talk. Inside a real app that can't happen.

```bash
npm run app          # swift build → bundle → ad-hoc sign → build/Nocta.app
npm run app:icon     # regenerate macos/Resources/AppIcon.icns
open build/Nocta.app
```

Drag `build/Nocta.app` into `/Applications` to keep it in Launchpad and Spotlight.

Differences from the browser build:

- Hold-to-talk uses Apple's on-device speech recognizer (`SFSpeechRecognizer`), because WKWebView has no Web Speech API. It is exposed to the page as `window.noctaNative`; no API key or local bridge is needed for dictation.
- The first recording asks once for **Microphone** and **Speech Recognition**. Allow both under System Settings → Privacy & Security.
- Dictation language follows **Settings → AI → Dictation language**.
- The window loads the deployed URL, so web updates apply immediately. `⌘R` reloads and `⌘+` / `⌘−` zoom.
- Voice engine keeps working normally in the browser too: native Web Speech where available, otherwise the configured cloud endpoint.

Verify a build without a screen capture:

```bash
NOCTA_SELFTEST=1 build/Nocta.app/Contents/MacOS/Nocta
```

## School mode

Enable **Settings → Appearance → School mode** to add the School tab (`S`).

1. Open **School → Copy prompt**, attach a photo of your timetable in Gemini, and paste the returned JSON into the import box.
2. The timetable becomes weekly lessons in its own `Timetable` calendar, so your main calendars stay clean. Lessons are excluded from the sidebar's Up next list.
3. Say **“add homework in English p.44 read and summarize”**. Nocta creates an all-day entry on `Homework` for the day it was given and a timed due entry at the next English lesson, also on `Homework`, with a reminder exactly at the lesson start.
4. Say **“mark my English homework as done”** to tick it off (the linked lesson entry is updated too).

If you omit the subject — **“homework page 44 exercise 4”** — Nocta uses the lesson you are currently in, otherwise the next lesson on the timetable. The import prompt and parser accept English or German weekday and subject spellings, `08:00-08:45` ranges, and `{ "lessons": […] }` or a plain array.

The timetable is stored in your normal Nocta snapshot and syncs with your Supabase account.

## Reminders & Live Activity

Every event can carry **multiple reminder offsets** in minutes. Say *"computer science presentation next Thursday, 9 o'clock, remind me 7 minutes, 5 hours and a day before"* and the assistant fills `reminders: [7, 300, 1440]`.

- iPad app: the schedule is handed to iOS (`UNUserNotificationCenter`), so reminders fire while the app is closed.
- Browser: the tab has to stay open; notifications are checked every 30 seconds.
- All-day events are skipped.

The iPad app also keeps a **Live Activity** with the next event, the open-homework count and a mic link. Tapping it opens Nocta with dictation already running (`nocta://listen`). It is not a true press-and-hold because iOS Live Activities only receive taps.

**Home-screen widget:** blocked by the free Apple ID. Widgets read app data through an App Group, and free personal teams cannot sign App Groups (verified: the entitlement is stripped from the provisioning profile). It works with a paid Apple Developer account; the Live Activity does not need the group and is included.

## Galaxy Watch (Wear OS)

`android-watch/` builds **Nocta Watch** with `npm run watch` (or `bash android-watch/build.sh`). It is one APK with two faces:

- On a watch it runs full-screen and round, standalone (own Supabase login, local cache, works without the phone).
- On a phone it renders the same UI inside a round case with a simulated bezel: drag along the rim, use the mouse wheel or the arrow keys.

Features:

- Four modes, switched by tapping the date: **Day**, **Week**, **Month**, **Homework**.
- Week shows seven days with the first event and dots; month is a full grid with event dots. Tapping a day opens Day.
- Homework lists open tasks and lets you tick them off on the watch.
- Bezel / rotary / swipe / wheel moves by day, week or month depending on the mode.
- Tap an event for its time, location and notes.
- Reminders are scheduled with `AlarmManager` and delivered as watch notifications.
- **AI by voice:** the mic button records, transcribes through the native speech bridge, then runs the same assistant tools as the phone — including `add_homework`, `complete_homework` and `create_event`. Homework uses the synced timetable, so “homework page 44” infers the subject.

AI on the watch needs the key: on the phone enable **Settings → Account → Also sync AI API key**, then sync. The watch pulls the key with the rest of the snapshot. Without it the voice sheet explains what to enable.

Known limits: the UI runs in a WebView (Wear OS must include Android WebView), and adding events by typing is not implemented — voice is the input method.

## iPad & install

**Native iPad app:** `npm run ipad` builds `ios/Nocta.xcodeproj`, signs it with the personal team, installs it over the cable and launches it. The project is generated by `xcodegen` from `ios/project.yml`. The app is a WKWebView shell around the live site, so web updates appear immediately; only the wrapper itself needs a rebuild.

Free personal profiles allow **3 installed apps** and expire after **7 days** — re-run `npm run ipad` to refresh. Put your team and device in an untracked `.nocta.env`:

```
NOCTA_TEAM=XXXXXXXXXX
NOCTA_DEVICE=00000000-0000000000000000
```

Without these the script auto-detects your Apple Development team and the first connected iPad, or builds for a generic device. The first launch needs one manual trust step on the device: **Settings → General → VPN & Device Management → Apple Development → Trust**.

**PWA (no app slot needed):** Safari → Share → Add to Home Screen. It opens without browser chrome, keeps its own storage, and long presses do not select text.

Voice on iPad: choose **Settings → AI → Voice engine → Keyboard — Hex / Superwhisper**. Holding the AI button then only focuses the input, so you can dictate with Hex or Superwhisper and press Enter instead of using Apple's dictation. The native macOS app uses Apple's recognizer by default; the same setting switches it off in favour of the keyboard.

## Shared family calendars

A shared calendar syncs between accounts through Supabase. Personal calendars stay private.

1. Run `supabase/shared.sql` once in the Supabase SQL editor (tables, RLS and the two RPCs).
2. **Settings → Calendars → Family & shared calendars** → create a calendar. Copy its code.
3. The other person signs in with their own account, enters the code under **Join**, and sees the same calendar.
4. Events created in it sync every 20 seconds, when the window regains focus and right after a local change. Everyone with the code can add, edit and delete events.
5. The owner can delete the shared calendar for everyone; members can leave.

**Governance** (run `supabase/shared-governance.sql` once):

- **Roles:** owner, editor, viewer. Viewers can read but not add, edit or delete; enforced by RLS.
- **History:** every create, edit, delete and restore is logged with the member's email. Open *Manage* on a shared calendar to see it.
- **Savepoints:** snapshot all events of a calendar, then restore or delete it later. Restores are logged too.
- **Ignore for me:** hide a single shared event from your own views, Up next, Live Activity and reminders without touching it for others. Manage the list under Settings → Calendars.
- **New event notifications:** while the app is open, new shared events from other members show a toast and a browser notification.
- **Collision warning:** creating or moving a timed event that overlaps another one shows a toast.
- **AI approvals:** destructive AI actions (delete, delete calendar, edit event) ask for confirmation before running.
- **AI history:** the last 50 assistant calls are stored locally and listed in Settings → AI.

**CalDAV:** Nocta exports and imports `.ics`, which covers calendar files. True CalDAV is a sync protocol and would need a CalDAV server endpoint or a published feed; it is not implemented yet.

Shared calendars and their events are **excluded from the personal cloud snapshot** and cached locally, so enabling sharing does not bloat `nocta_state`. Last write wins.

## Import a paper calendar

**Settings → Data → Import from a photo.** Copy the prompt, attach a photo of a paper calendar in Gemini, then paste the JSON it returns.

- The JSON can carry `calendars` and `events`; several people on one page become separate calendars.
- Dates and times are parsed strictly (`date`, `start`, `end`, `allDay`, `endDate`) and previewed per calendar before import.
- Importing the same JSON twice does not duplicate events.
- Works with handwritten or printed plans, as long as Gemini can read the entries.

## Data & privacy

- Calendar data and settings live in `localStorage` and, while signed in, in your private Supabase row.
- Passwords are handled by Supabase Auth; Nocta never sees them.
- The AI API key lives in `localStorage` and optionally in your Supabase row.
- AI requests are relayed statelessly to the allowlisted provider you configure; the relay does not log or store keys, bodies or responses.
- Google/Apple/Outlook interoperability is file-based via ICS.
- **Export a backup** before clearing browser storage.

## Notes & limits

- Email confirmation is currently disabled in the Supabase project for low-friction sign-up; enable it for stricter verification.
- No password-reset UI yet.
- **Superwhisper / Hex:** these are local desktop apps without a public browser API. Nocta supports them through an optional local OpenAI-compatible bridge (`tools/local-stt-bridge.mjs`); run the bridge on the same machine, then select **Cloud — recorded** in voice settings and point the transcription endpoint at `http://127.0.0.1:4666/v1`.
- Browser speech recognition may require a secure context and microphone permission. On touch devices, grant the microphone permission once. Long presses never select text: the whole chrome is non-selectable (`user-select: none`, no iOS callout) and document-level guards block `selectstart`, `contextmenu` and `dragstart` outside text fields. Inputs, textareas and contenteditable elements opt back in. The macOS and iPad apps inject the same rule before the page loads.
- In the macOS app, dictation is handled by Apple's recognizer, so the **Voice engine** setting only affects browsers.
- Drive-style conflict merging is not implemented: cloud sync is last-write-wins.
- API-key sync is off by default; enable it explicitly in **Settings → Account**.
- The login gate is client-side; it is not a substitute for server-side authorization.
- Desktop reminders work while the tab is open.
- Exact ICS timezone handling is simplified: UTC dates are converted, non-UTC `TZID` values are treated as local time.
- Recurring event edits apply to the whole series.
- Hosted limits and cost planning are documented in [docs/BACKEND.md](docs/BACKEND.md): Workers Free covers static traffic, only AI calls count; Supabase Free pauses after ~7 days of inactivity.

## Repository & GitHub

The repo is ready to push:

```bash
git init -b main
git add .
git commit -m "Initial commit"
gh repo create nocta-calendar --private --source=. --remote=origin --push
```

Without `gh`: create an empty repo on GitHub, then

```bash
git remote add origin git@github.com:<you>/nocta-calendar.git
git push -u origin main
```

What is intentionally **not** in git (see `.gitignore`): `node_modules`, `dist`, `build`, `ios/build`, `ios/Nocta.xcodeproj` (generated by xcodegen), `macos/.build`, `screenshots`, all `.env*` files, signing keystores and provisioning profiles.

A fresh checkout needs:

```bash
npm install
cp .env.example .env.local   # add your Supabase URL + anon key
npm run dev
```

The anon key is public by design (RLS protects the rows). Never commit the service-role key.

Backend limits, costs and scaling: **[docs/BACKEND.md](docs/BACKEND.md)**.

## Stack

React + TypeScript + Vite, Supabase JS/Auth/Postgres, date-fns, lucide-react, Tailwind layout utilities and a hand-built CSS design system. Inter + JetBrains Mono, self-hosted via Fontsource.

## Scripts

- `npm run dev` — local development
- `npm run build` — typecheck and production build
- `npm run preview` — preview the build
- `npm run deploy` — build and deploy to Cloudflare Workers
- `npm run app` — build and sign `build/Nocta.app`
- `npm run app:icon` — regenerate the macOS app icon
