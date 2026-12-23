# HackCrew

HackCrew is a collaborative workspace built for **exactly 6 hackathon team members** to discover live hackathons, vote them into Selected status, research together, chat, track Kanban tasks, run Jitsi calls, and ship submissions.

## Stack

- **Frontend**: React, TypeScript, Vite, Tailwind CSS v4
- **Backend**: Express + dual-mode SQLite (**Turso / libSQL** over HTTPS on Vercel, or local `better-sqlite3` in WAL mode)
- **Live Updates**: 10-second HTTP polling + 60-second member presence heartbeat
- **AI (CrewPilot)**: Provider-agnostic multi-thread assistant & fail-closed moderation supporting **two API keys and two endpoint base URLs**, automatic `/models` discovery, failover/round-robin routing, and full controls inside the **Admin Console**.

## Environment Variables

Copy `.env.example` to `.env` (or configure secrets in your hosting platform, or configure CrewPilot endpoints directly inside **Admin → CrewPilot Endpoints & Model Console**):

| Variable | Required | Purpose |
| --- | --- | --- |
| `TURSO_DATABASE_URL` | Vercel only | Cloud libSQL/Turso database URL (`libsql://...`) for persistent serverless storage |
| `TURSO_AUTH_TOKEN` | Vercel only | Auth token for the Turso/libSQL database |
| `CRON_SECRET` | Vercel only | Bearer secret protecting the scheduled `GET /api/cron/sync` endpoint |
| `AI_PRIMARY_API_KEY` | Optional* | Server API key for the primary chat-completions endpoint |
| `AI_PRIMARY_BASE_URL` | Optional* | Base URL for the primary endpoint (e.g. `https://host/v1` or full `/chat/completions` URL) |
| `AI_PRIMARY_MODEL` | Optional | Default model ID sent to the primary endpoint |
| `AI_SECONDARY_API_KEY` | Optional | Server API key for the secondary failover endpoint |
| `AI_SECONDARY_BASE_URL` | Optional | Base URL for the secondary failover endpoint |
| `AI_SECONDARY_MODEL` | Optional | Default model ID sent to the secondary endpoint |
| `ALLOW_LOCAL_AI_ENDPOINTS` | Optional | Set `true` only when pointing at a self-hosted local gateway (cloud metadata remains blocked) |
| `SESSION_SECRET` | Required on Vercel | Random secret (`>= 16` chars) for encrypting stored AI keys and signing sessions |
| `APP_URL` | Optional | Public URL where HackCrew is hosted |
| `DATA_DIR` | Optional | Persistent directory path for local `hackcrew.db` (defaults to `./data`) |
| `MLH_FEED_URL` | Optional | Override URL for MLH public events (Markdown, JSON, or HTML) |
| `DEVPOST_FEED_URL` | Optional | Override URL for Devpost public listings (JSON or HTML) |
| `DEVFOLIO_FEED_URL` | Optional | Override URL for Devfolio public listings (JSON or page HTML) |
| `UNSTOP_FEED_URL` | Optional | Override URL for Unstop public hackathon JSON feed |

\* Without either endpoint configured, the app still runs normally and saves user-submitted posts as `pending` for Admin review instead of letting unmoderated text through.

## Live Hackathon Feed Sources

HackCrew syncs automatically on server startup and every **4 hours** on persistent hosts, or via **Vercel Cron** (`GET /api/cron/sync`, daily on Hobby plan; change `schedule` in `vercel.json` to `0 */4 * * *` on Pro), plus on demand from **Admin → Run sync now**. Every feed obeys `robots.txt`, blocks private/internal networks (including redirect hops), caps response sizes, deduplicates by canonical URL, and preserves the last good snapshot if a fetch fails.

1. **MLH** (required) — pulls `https://www.mlh.com/seasons/<year>/events.md` and `https://www.mlh.com/seasons/<year+1>/events.md` (official Markdown schedule, or JSON/HTML via `MLH_FEED_URL`).
2. **Devpost** (required) — pulls up to 3 pages of `https://devpost.com/api/hackathons?status[]=open&status[]=upcoming&order_by=deadline&per_page=40` (or JSON/HTML via `DEVPOST_FEED_URL`).
3. **Devfolio** (optional) — pulls `https://devfolio.co/hackathons` page data / JSON (`DEVFOLIO_FEED_URL`). Skips cleanly if unavailable.
4. **Unstop** (optional) — pulls `https://unstop.com/api/public/opportunity/search-result?opportunity=hackathons&oppstatus=open&per_page=30` (`UNSTOP_FEED_URL`). Skips cleanly if unavailable.

## Local Development

```bash
npm install
npm run dev
```

Runs Express + Vite middleware on **port 3000**.

## Deploy on Vercel (with Turso)

1. Push the updated repo to GitHub (Vercel automatically picks up `vercel.json` and `api/index.ts`).
2. In Vercel, open **Storage → Marketplace → Turso** (or create a free Turso database directly) and connect it to your project so `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` are added. *(Or add them manually under **Settings → Environment Variables**.)*
3. Add `SESSION_SECRET` (a random 32+ char string) and `CRON_SECRET` (a random string) in **Settings → Environment Variables**.
4. **Redeploy** from Vercel. Schema tables seed automatically on the first request, and you can trigger the first hackathon sync from **Admin → Run sync now**.

## Production Build & Deploy (Persistent Node.js Host)

```bash
npm install
npm run build
npm start
```

- `npm run build` compiles the Vite frontend into `dist/` and bundles `server.ts` into `server.js`.
- `npm start` runs `NODE_ENV=production node server.js`, serving static assets from `dist/` and exposing `GET /api/health` for platform health checks.
- Mount a persistent disk and point `DATA_DIR` to it so SQLite accounts, votes, tasks, and chat history survive redeploys.

## Creating the 6 Team Accounts

- Open the **Create account** tab on the login screen.
- The **first account created automatically becomes Admin**.
- After the **6th account** claims a seat, sign-up permanently locks.

## Demo Mode (Opt-In Only)

- Demo Mode is **off by default** and never loads automatically.
- Admins can toggle sample data inside **Admin → Demo Mode**.
