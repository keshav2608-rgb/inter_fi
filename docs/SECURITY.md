# Operator security checklist

## Before launch

- [ ] Protect the default branch. Review changes to workflows, dependencies, source configuration, deployment scripts and anything executed alongside secrets. Keep untrusted pull request code separate from deployment credentials.
- [ ] Scope Cloudflare access to the deployment account and required resources. Keep tokens in the secret stores described in DEPLOYMENT.md. Never paste them into chat, logs, commit history, test fixtures or screenshots.
- [ ] Use a unique random Telegram webhook secret. Confirm a missing or incorrect header receives HTTP 403 on the deployed endpoint. Check that the public health endpoint returns aggregate health only.
- [ ] Verify that the registered webhook URL belongs to this deployment and test private commands with two separate Telegram accounts. Verify group messages and mismatched callback identities produce no personal responses.
- [ ] Review the source allowlist and applicable access policies. Treat externally supplied links and descriptions as untrusted. A verified listing does not guarantee the employer or application form is safe.

## Data handling

Telegram IDs, usernames, preferences, time zones, saved jobs and application records are personal data. Search state may include query text. The update cache may retain an unsent response during retries. Restrict D1, backups and workflow logs to authorized operators. Never publish database snapshots or real Telegram updates in issues or tests.

Define retention and deletion procedures before accepting users. Verify account ownership before deletion. Deleting a user cascades through linked preference, bookmark, application and notification tables. Review pending update payloads, digest execution keys and backups separately. Blocking the bot does not erase stored data.

## Recovery and assurance

Rotate exposed Telegram credentials and webhook secrets together, redeploy, register the webhook and check delivery. Revoke leaked Cloudflare tokens, replace workflow secrets and review audit history. Check affected data and notify users as appropriate.

Run `node --test tests/*.test.mjs` with Node 24. Tests use mocked Telegram and SQLite in memory. They cover webhook authentication, callback identity, multi-user separation, SQL rollback, retrieval, repeated delivery and transient outages. They cannot verify provider permissions, production rate limits or live delivery. A network failure after Telegram accepts a message but before the acknowledgement persists can cause duplicate delivery.
