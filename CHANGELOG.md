# Changelog

## 1.0.1 — 2026-12-10

- Native confirmation dialogs for AI approvals and destructive actions on macOS, iPad, Android and Wear OS (`window.confirm` now works inside the WebView shells instead of silently returning false).
- Approval text names the affected event or calendar.

## 1.0.0 — 2026-12-10

First public release.

### Calendar
- Month, week, day, agenda and year views; drag to move, quick create, recurring events.
- Multiple calendars, ICS import/export, JSON backup, paper-calendar import from a Gemini photo.
- Per-event reminders with several offsets (e.g. 7 minutes, 5 hours, 1 day before), delivered locally on every platform.

### AI
- Bring your own key: OpenCode Go, OpenAI, OpenRouter or any OpenAI-compatible endpoint.
- Tool calling for events, calendars, homework and timetable queries.
- Hold-to-talk dictation, on-device speech on iPad/macOS, approvals for destructive edits, local AI history with the exact action taken.

### School mode
- Timetable import from a photo via Gemini, stored in its own `Timetable` calendar.
- Homework in a dedicated `Homework` calendar, with an exact-start due reminder at the next lesson.
- Subject inference when the user forgets the subject.

### Multi-user
- Shared family calendars with join codes, owner/editor/viewer roles and RLS.
- Per-calendar history of who changed what, savepoints with restore, per-user ignore and new-event notifications.

### Apps
- Web/PWA, native iPad app, native macOS app, Android APK and Wear OS watch app with bezel navigation and a round phone preview.

### Security
- Supabase RLS for personal and shared data, BYOK relay on Cloudflare Workers with a host allowlist, no stored keys.
