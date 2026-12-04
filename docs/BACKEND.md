# Backend limits & scaling

Nocta is local-first. The only hosted pieces are a static site plus a
stateless AI relay on Cloudflare Workers, and one Supabase project for
accounts and sync. Reminders, speech recognition and Live Activities run on
the device, so they cost nothing server-side.

## What actually hits the backend

| Action | Backend | Frequency |
| --- | --- | --- |
| Loading the app | Workers static assets | once per start |
| Opening the app / auto sync | Supabase REST (one row) | login + every 5 min while open |
| Editing events | Supabase REST (one upsert, debounced 1.8 s) | after a change |
| Shared calendars | Supabase REST (2 selects) | every 20 s while open, plus focus |
| Editing a shared event | Supabase REST row insert/update/delete | immediately |
| AI request | Workers `/api/ai` → provider | per chat / voice command |
| Login | Supabase Auth | once per session |
| Reminders, notifications, dictation, Live Activity | device only | — |

The Worker relay stores nothing: it forwards a single request to an
allowlisted host and returns the response. It refuses cross-origin calls.

## Free tier limits

### Cloudflare Workers (Free)

- 100,000 requests/day (UTC reset), 10 ms CPU per request, 50 subrequests.
- Static asset requests are free and do not count as Worker invocations.
- No egress fees, free TLS and custom domain.
- Consequence: normal calendar use consumes **zero** Worker requests. Only AI
  calls count. 100k/day is far beyond personal use.

### Supabase (Free)

- 500 MB database, 1 GB storage, 5 GB egress/month.
- 50,000 monthly active users, 500k Edge Function invocations.
- 2 active projects; connections: 60 direct / 200 pooled.
- Built-in auth email is heavily throttled (a few per hour). This project
  disables email confirmation, so that limit is not in the way.
- **Free projects pause after ~7 days without API activity.** Login and sync
  fail until the project is restored from the dashboard.

The sync payload is a single JSON document per user in `nocta_state.data`
(`jsonb`, so Postgres TOAST compresses it automatically). A realistic
calendar is 10–60 KB.

- Storage: 500 MB ≈ 8,000–50,000 accounts at that size.
- Egress: one full pull per sync. 5 GB/month ≈ 85,000 pulls at 60 KB, or
  roughly 2,800 device-days of 5-minute syncing. Ordinary use is far below.
- 5-minute pulls are the biggest lever: a small `select=updated_at` probe
  before fetching `data` would cut egress by ~95 %.

The shared events table also stores the `done` flag, so a completed family event looks the same on every device.

Shared calendars also have `nocta_shared_history` and `nocta_shared_snapshots`. History grows by one row per change; with a family-sized calendar this stays in the kilobytes. Snapshots store a JSON copy of all events per savepoint, so delete old savepoints if a calendar becomes huge. Current usage: **12 MB of 500 MB**, 1 account, 1 snapshot (5.5 KB).

Shared calendars add a light polling load: two selects every 20 seconds per
open device. A family calendar with a few hundred events is a few KB per poll,
which is negligible against 5 GB of egress, but raising the interval to 60 s
cuts it by two thirds if needed. Shared rows are not part of the personal
snapshot, so storage stays small.

### OpenCode Go

- Go $10/month, Go Plus $40/month; per-model usage limits come from the
  subscription. Nocta never proxies without the user's own key.
- `reasoningEffort: low` and a small model (`deepseek-v4.1-flash` by default)
  keep token usage down. The relay adds no AI cost.
- If the key is rejected, the app shows the provider's status (401 = key,
  403 = plan/model, 404 = wrong model/endpoint).

## Cost by stage

| Stage | Setup | Monthly |
| --- | --- | --- |
| Personal (now) | Workers Free + Supabase Free + own Go key | $0 + Go |
| Public beta | Workers Free + Supabase Pro | ~$25 |
| Heavy AI / many users | Workers Paid + Supabase Pro | ~$30 + Go |

Supabase Pro removes pausing and raises the database to 8 GB / 250 GB egress.
Workers Paid ($5) raises the relay to 10M requests and 30 s CPU.

## How to stay inside the free tier

1. **Keep-warm cron.** A daily Workers cron hitting Supabase with the anon key
   prevents the 7-day pause. One request per day.
2. **Probe before pull.** Store `saved_at`/hash in the client and fetch
   `updated_at` first; only download `data` when it changed.
3. **Debounce writes.** Already 1.8 s; coalesce rapid edits.
4. **Compress snapshots.** `jsonb` handles it server-side; avoid base64 blobs
   in events.
5. **Rate-limit the relay** before a public launch (Cloudflare WAF or a
   Durable Object counter). The relay is otherwise an open proxy to the
   allowlisted AI hosts, usable only with the caller's own key.
6. **Local notifications only.** No push service is involved; devices schedule
   reminders 31 days ahead. No APNs/FCM quota to manage.
7. **Ship binaries as GitHub Releases.** The APKs and the macOS app do not
   need a server.

## Security notes

- The Supabase anon key is public by design; RLS restricts every row to its
  owner.
- The service-role key is never in the client or the repository.
- The AI key lives in `localStorage` and, only if the user opts in, in their
  own Supabase row. Keys are never stored by the relay.
- `*.keystore`, `.env*` and provisioning profiles are gitignored.

## When to change the architecture

- **>500 MB or >5 GB/month**: move to Supabase Pro, or split `events` into a
  real table with row-level updates instead of one snapshot.
- **>100k relays/day or >10 ms CPU**: Workers Paid, and stream provider
  responses instead of buffering.
- **Multi-user sharing**: add per-calendar membership and move RLS to the
  event/calendar tables.
