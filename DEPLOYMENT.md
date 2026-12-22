# Cloud release and recovery

## One-time secure setup

Target repository [keshav2608-rgb/inter_fi](https://github.com/keshav2608-rgb/inter_fi). Replace any credentials previously shared in chat. Use [repository Actions secrets](https://github.com/keshav2608-rgb/inter_fi/settings/secrets/actions) for the four required credentials and IDs below. For the first push, run `python scripts/publish.py --push` from the project root in a terminal with GitHub access and permission to push workflows. This uses a temporary clone and stops on conflicting files. Check [workflow runs](https://github.com/keshav2608-rgb/inter_fi/actions) for Test and release.

1. Create a dedicated Telegram bot via @BotFather and keep its token private. Generate a random webhook secret in a password manager or with `python -c "import secrets; print(secrets.token_urlsafe(36))"`. Registration replaces any previous webhook for this bot.
2. Create the Cloudflare Workers subdomain and an empty D1 database named **internpulse**. Record its UUID and account ID. Create an API token scoped to this account with D1 Edit, Workers Scripts Edit and required account read permissions. Restrict access to trusted operators. Reserve the Worker name internpulse.
3. Create a GitHub repository with main as default branch. Before the initial push set these **repository Actions secrets** in Settings → Secrets and variables → Actions. Do not commit a populated .env or send tokens in chat.

| Secret | Value |
|---|---|
| TELEGRAM_BOT_TOKEN | BotFather token |
| TELEGRAM_WEBHOOK_SECRET | Random 32–256 characters, URL-safe letters, digits, hyphen and underscore |
| CLOUDFLARE_ACCOUNT_ID | Account identifier |
| CLOUDFLARE_API_TOKEN | Scoped token above |
| DATABASE_ID (optional) | Defaults to the project D1 UUID in wrangler.toml and both workflows. Override this when changing databases. |
| WORKER_URL (optional) | Defaults to https://internpulse.internpulse-api.workers.dev |

4. Review .github/workflows and source access policies. Enable Actions, protect main and publish this directory to the selected repository. Test and release executes tests and Wrangler packaging, then main pushes apply remote migrations, deploy the module, upload Worker secrets over stdin, check D1-backed health and unauthorized POST rejection, and register and read back the Telegram webhook. The first deployment can require a rerun if DNS is still propagating. No polling or laptop process is needed after a successful release.
5. Confirm the release log and inspect GET /health. Expect ok true. Wait for a scheduled Discovery and notifications run and verify lastCollection advances. Review failedSources and D1 source_health, check actual source links and compare verification evidence. Verify /start, /active, /save and /applied with two private accounts. Enable alerts and confirm delivery, digest timing and deduplication over successive cycles. Inspect notification_history and scheduled_jobs without exporting private data. Record evidence before claiming availability.

## Capacity and schedule

[Workers Free](https://developers.cloudflare.com/workers/platform/limits/) lists 100,000 requests per day and 10 ms CPU per HTTP invocation. [D1 Free](https://developers.cloudflare.com/d1/platform/pricing/) lists 5 million rows read and 100,000 written per day with 5 GB total storage. Index maintenance counts toward writes. Monitor actual dashboard usage including scans during sorting. A small pilot with 20 subscribed users, 12 rounds and 500 listings would touch 120,000 listing rows daily for one full scan per subscriber per round, before history, indexing, verification and command traffic. This is a sizing example, not a measured capacity guarantee.

[GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions) covers standard public Linux runners. For a private project check the account's included minutes and set a zero spend cap. 372 runs in 31 days at four billed minutes each would consume 1,488 minutes plus CI. [Scheduled runs](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) can be delayed or missed and public schedules can be disabled after 60 days without activity. Prefer a private repository when usage permits. Telegram uses ordinary [Bot API](https://core.telegram.org/bots/api) requests. No paid broadcasts or paid AI.

The UTC schedule at minute 30 every even hour includes 02:30 UTC (08:00 IST). Change jobs.yml cron and COLLECT_HOURS together. Set VERIFY_HOURS, VERIFY_LIMIT and COLLECT_LIMIT on the Python step and DIGEST_HOUR on the Node step. Verification defaults to six hours with a five-minute tolerance and extra checks within two days of closing. Up to 40 pages per round and 100 records per source. Large backlogs delay coverage. Reduce board count, caps or frequency before exceeding quotas. Jobs defer unsent matches by re-querying D1. Exhausted D1 quotas can interrupt commands until reset. Never delete user data to reduce traffic.

## Troubleshooting and rollback

- **No updates** — Check release status, Worker URL, getWebhookInfo errors and pending count, then compare the secret in Actions with the deployed version. Rotate compromised credentials and redeploy. Never log Telegram API URLs with tokens.
- **No matches** — Use /filter reset, inspect source_health and last_checked_at. A robots denial or JavaScript-only application form may preclude verification. Disable failing sources pending review.
- **Delayed alerts** — Check quiet hours, local date, notification frequency, verification freshness and retry_at. Telegram 403 disables delivery until the next private interaction. A 429 stops dispatch for the round.
- **Failed release** — Pause scheduled jobs if incompatible. Roll back the Worker to its last known good version in Cloudflare and revert the offending Git change. Use additive migrations and export D1 securely before schema changes. Code rollback leaves migrations applied. Test database recovery in a separate D1 instance before switching bindings. Recheck health, webhook, schedules and user isolation after recovery.


## Dashboard installation with the existing DB binding

Run `python scripts/bundle.py` or use the generated InternPulse.worker.mjs in the archive. Replace the entire starter Worker in Cloudflare's editor with this file and deploy. The dashboard copy initializes the empty bound D1 database when /health is first opened. The schema is additive and runs in a batch. The normal release workflow uses migrations. A healthy response with lastCollection null means there is no completed collection yet.

The dashboard copy handles chat requests. Complete the Actions setup above for Worker secrets, Telegram registration, scheduled collectors and alerts. Use the same database for both the Worker and the scheduled jobs.
