# Nocta 1.0

A dark, local-first calendar with AI, school mode, shared family calendars and apps for iPad, macOS, Android and Wear OS.

## Assets

| File | What it is |
| --- | --- |
| `nocta-android-1.2.apk` | Android phone app (Android 8+, sideload) |
| `nocta-watch-1.0.apk` | Wear OS app; on a phone it opens a round preview with a simulated bezel |
| `Nocta-macOS.zip` | macOS app (Apple silicon, macOS 14+) |
| `SHA256SUMS.txt` | Checksums |

The iPad app is in the repository under `ios/` and is built with `npm run ipad` (Xcode + your own signing team). The web app is deployed separately; the native apps load it, so they always run the latest UI.

## Highlights

- **AI that acts:** add, move, delete events, add homework, mark things done, all through voice or text. Destructive actions ask for approval.
- **School mode:** import your timetable from a photo, lessons live in their own calendar, homework lands in `Homework` with an exact reminder at the next lesson.
- **Family calendars:** share a calendar with a code, choose owner/editor/viewer, see the history and roll back with savepoints.
- **Done state:** completed events get a green dashed pattern and disappear from Up next and reminders.
- **Watch:** day/week/month/homework, bezel navigation, voice AI, standalone login.
- **Reminders:** multiple offsets per event, scheduled locally so they arrive with the app closed.

## Install

**Android:** download the APK, allow installs from your browser, open it. It installs over older builds signed with the same key.
**Watch:** enable developer options and wireless debugging, then `adb install nocta-watch-1.0.apk` (or use Bugjaeger).
**macOS:** unzip and drag `Nocta.app` to Applications. It is ad-hoc signed; on first launch use right-click → Open if Gatekeeper complains.

## Self-hosting

You need a Supabase project (run `supabase/schema.sql`, `shared.sql`, `shared-governance.sql`) and optionally a Cloudflare Worker for the AI relay. Copy `.env.example` to `.env.local`, add the project URL and anon key, then `npm install && npm run dev`.

## Known limits

- The home-screen widget needs App Groups, which a free Apple ID cannot sign; the Live Activity works without it.
- CalDAV is not implemented; use `.ics` import/export.
- Shared calendars sync every 20 seconds (polling), not via WebSocket push.
- The macOS app is ad-hoc signed, not notarised.
