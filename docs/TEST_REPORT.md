# Local validation · 2026-12-23

Windows, Node 24.19, Python 3.13.15. The README commands passed 22 Node and 10 Python tests.

| Scope | Local evidence |
|---|---|
| Telegram and storage | SQL-backed commands, typed and skipped onboarding, isolation, authentication, concurrent duplicate updates, malformed input, group rejection, pagination, all sorts, combined filters, stale verification, transaction rollback and change history |
| Recovery | Simulated D1 outage and failed Telegram response, cached reply retry, quiet hours, digest timing, blocked account, rate limit backoff, urgent transition and duplicate suppression |
| Collection | Adapter fixtures for all six families, normalization, cross-source and repeated records, verification evidence, stale or closed listings and source failure |
| Operations | Repeated slot, expired lease, failed collection retry, schema parity, mocked deployment order and webhook registration |

Both workflow YAML files and wrangler.toml parsed locally. The deliberately injected webhook failures produce structured error logs. SQLite in memory exercises the SQL but cannot reproduce D1 API behavior, Worker CPU limits, actual process termination, independent concurrent collectors or live service availability. Deployment and source network calls in automated tests are simulated. See [release evidence](DEPLOYMENT_REPORT.md).

Dashboard checks simulate an empty bound database, a repeated health check preserving user data, and a missing binding.
