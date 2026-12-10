# Nocta — portfolio notes

**Dark, local-first calendar with AI, school mode, shared family calendars and native apps for iPad, macOS, Android and Wear OS.**

| | |
| --- | --- |
| Live app | <https://nocta-calendar.nocta-calendar.workers.dev> |
| Repository | <https://github.com/finn2431/nocta-calendar> |
| Latest release | <https://github.com/finn2431/nocta-calendar/releases/tag/v1.0.1> |
| Android APK | <https://github.com/finn2431/nocta-calendar/releases/download/v1.0.1/nocta-android-1.2.apk> |
| Wear OS APK | <https://github.com/finn2431/nocta-calendar/releases/download/v1.0.1/nocta-watch-1.0.apk> |
| macOS app | <https://github.com/finn2431/nocta-calendar/releases/download/v1.0.1/Nocta-macOS.zip> |
| Screenshots | [`docs/screenshots/`](docs/screenshots) |
| License | ISC |

## One paragraph

Nocta is a calendar that works offline, syncs through your own Supabase account, and can be driven entirely by voice. It ships as a web app and as native shells on four platforms. The interesting part is not the calendar grid — it is the combination of an AI tool-calling layer with a multi-user permission model, a school timetable/homework workflow, and a speech pipeline that runs on-device where possible and through the user's own API key where not. Everything is BYOK and local-first; there is no server that stores keys, prompts or calendar content outside the user's own Supabase project.

## Screenshots

| Desktop | Mobile | Watch |
| --- | --- | --- |
| ![Desktop](docs/screenshots/desktop.png) | ![Mobile](docs/screenshots/mobile.png) | ![Watch](docs/screenshots/watch.png) |

## Feature set

### Calendar
- Month, week, day, agenda and year views, drag-to-move, quick create, recurring events.
- Multiple calendars, per-calendar colors and visibility.
- ICS import/export, JSON backup, paper-calendar import from a photo via an LLM prompt.
- Multiple reminders per event (e.g. 7 minutes, 5 hours and 1 day before), scheduled locally.
- “Done” state with a green dashed fill; completed events leave Up next and reminders.

### AI
- Bring your own key: OpenCode Go, OpenAI, OpenRouter or any OpenAI-compatible endpoint.
- Tool calling for events, calendars, timetable queries, homework creation and completion.
- Destructive actions require explicit approval, with native dialogs on every platform.
- Local AI history with the exact action taken (e.g. `delete_event · deleted “Job application session”`).
- Hold-to-talk voice input; Apple's new `SpeechAnalyzer` on iPad/macOS, Android `SpeechRecognizer`, browser speech as fallback.

### School mode
- Timetable import from a photo via Gemini → JSON, stored in its own `Timetable` calendar.
- Homework lands in a dedicated `Homework` calendar, with an exact-start reminder at the next lesson of that subject.
- If the user forgets the subject, the current/next lesson is inferred from the timetable.

### Multi-user family calendars
- Shared calendars joined by a short code, syncing every 20 seconds while open.
- Owner / editor / viewer roles enforced by Postgres RLS.
- Change history with member email and action, savepoints with restore, per-user ignore, new-event notifications.
- Shared data is excluded from the personal cloud snapshot, so the private snapshot stays small.

### Platforms
- Web/PWA, native iPad app (WKWebView + Apple Speech), native macOS app (WKWebView + SpeechAnalyzer), Android APK (WebView + native speech/notifications), Wear OS app with round UI, bezel navigation and a phone preview mode.

## Architecture

```
React + TypeScript + Vite
├─ localStorage (offline-first source of truth)
├─ Supabase Auth + Postgres (personal snapshot, shared tables with RLS)
└─ Cloudflare Worker
   ├─ static assets (the SPA)
   └─ /api/ai  stateless BYOK relay (host allowlist, no storage)

Native shells
├─ macOS  WKWebView + SpeechAnalyzer + NSAlert confirmations
├─ iPad   WKWebView + SpeechAnalyzer + UIAlertController confirmations
├─ Android WebView + SpeechRecognizer + AlarmManager + AlertDialog confirmations
└─ Wear    WebView, round layout, rotary/bezel events, standalone login
```

### Data model
- `nocta_state` — one JSONB snapshot per user, protected by RLS (owner-only).
- `nocta_shared_calendars` / `nocta_shared_members` / `nocta_shared_events` — shared calendars; write policies require role `owner` or `editor`.
- `nocta_shared_history` — append-only audit log with member, action, before/after.
- `nocta_shared_snapshots` — savepoints with a JSON copy and a restore RPC.
- The client keeps a local cache; shared rows are never written into the personal snapshot.

### AI pipeline
1. Voice or text input.
2. Speech → transcript (native on iOS/macOS/Android, browser or cloud elsewhere).
3. OpenAI-compatible chat completion with function tools.
4. Tool calls executed locally against the calendar store, with approval for destructive actions.
5. Results returned to the model, then a short confirmation to the user.

The relay only forwards a single request to an allowlisted host; it never sees the key at rest and refuses cross-origin calls.

## Engineering decisions worth discussing

- **Local-first over realtime sync.** The app works without a connection, then reconciles. Shared calendars use polling instead of WebSockets to keep the free tier simple.
- **One JSONB snapshot per user** instead of normalized event tables: fast, cheap, easy to back up. The trade-off is whole-document writes and last-write-wins; the next step would be row-level sync for large accounts.
- **Native shells around one web UI**, so features ship once. The trade-off is resolving platform capabilities (speech, notifications, confirm dialogs) through small bridges.
- **BYOK everywhere.** No AI keys on a server, no prompt storage, no per-token billing risk.
- **RLS as the permission system.** UI roles are a convenience; the database is the source of truth.
- **SpeechAnalyzer instead of Whisper** for on-device dictation: free, private and low-latency, at the cost of Apple-platform lock-in for that one feature.

## Honest limits

- Home-screen widget on iPad is blocked by App Groups, which a free Apple ID cannot sign. The Live Activity works without it.
- CalDAV is not implemented; `.ics` import/export is.
- Shared calendars sync by polling (20 s), not push.
- The macOS app is ad-hoc signed, not notarised; the iPad app is built from source with the user's own team.
- Whole-snapshot sync means last-write-wins; no per-event merge conflict UI yet.
- AI approvals use the platform's native confirm dialog, not a custom sheet.

## Run it

```bash
npm install
cp .env.example .env.local   # Supabase URL + anon key
npm run dev
```

Supabase: run `supabase/schema.sql`, then `supabase/shared.sql` and `supabase/shared-governance.sql`.
Deploy: `npm run deploy` (Cloudflare Workers, static assets + AI relay).
Native: `npm run app` (macOS), `npm run ipad` (iPad, needs Xcode + a team), `npm run watch` (Wear OS APK), `bash android/build.sh` (phone APK).

## AI-assisted workflow

This project was built iteratively with an AI coding agent: features were specified in natural language, implemented across the web app and four native shells, then verified with Playwright tests, server-side RLS checks against Supabase and real device installs. The commit history and `scripts/` show the verification loop (hold-to-talk, AI tool calls, school import, paper import, reminders).

## Next

- CalDAV/ICS feed endpoint for calendar subscriptions.
- Row-level shared-event sync and per-event conflict resolution.
- Custom approval sheet and per-calendar notification preferences.
- Android home-screen widget.
- Notarised macOS build and TestFlight for iPad.
