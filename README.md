# InternPulse

A private-chat Telegram internship tracker for India, remote and international searches. **Local implementation. Cloud release and end-to-end live verification pending.** Read [deployment](DEPLOYMENT.md) before enabling Actions.

## Try it locally

Use Node 24 and Python 3.13 from the repository root. Tests run without credentials.

```
node --test tests/*.test.mjs
python -m unittest discover -s tests
```

## Telegram guide

| Command | Behavior |
|---|---|
| /start, /help | Guided preferences with optional skips, or command list |
| /latest, /today, /active | Newest, discovered since local midnight, or verified in the last 12 hours |
| /search Python, /browse, /deadline | Keyword search, personal ranking, deadline order |
| /filter, /roles, /location, /settings | Inline options or typed values |
| /save 42, /saved, /details 42 | Bookmark, review or inspect evidence |
| /status 42 interview, /applied | Track applied, shortlisted, interview, offer, accepted, rejected or withdrawn |
| /digest on, /digest off, /stats | Manage summaries or review coverage |

Combine `/filter roles Backend,AI/ML`, `/filter batches 2027,2028`, `/filter locations Bangalore,Remote`, `/filter skills Python,SQL`, `/filter minimum_stipend 15000` and `/filter sort relevance`. Within a list any match suffices. Different fields must all match. Monthly amounts are INR. Strict filters exclude missing values. Clear one with `/filter batches clear` or use `/filter reset`. Browse saved and tracked records independently of active search filters.

Use `/settings timezone Asia/Kolkata`, `/settings quiet_hours 22-07` and `/settings notification_frequency both`. Alerts default off. Instant means after a scheduled collection. Only fresh verified matches qualify. The digest groups up to five unsent matches after 08:00 local time. Empty digests are suppressed. Both modes share delivery history. A changed deadline or crossing into the final 72 hours may generate another alert. Marking applied records progress locally in D1 and never submits a form.

## Coverage and limitations

Edit config/companies.json after checking each provider's access rules. Use an official board slug and display name. Workday requires origin and site. The page adapter expects JobPosting JSON-LD. Both are disabled by default. RemoteOK entries link back to RemoteOK. Classifier and eligibility hints use deterministic rules, without an external language model. Keyword matches can include optional skills. The city dictionary is incomplete. Date-only deadlines use end of day in India when the location contains India, otherwise UTC. Confirm eligibility and dates with the employer.

See [architecture](ARCHITECTURE.md), [storage contracts](API_CONTRACTS.md), [upstream comparison](INTEGRATION_PLAN.md), [ownership](AGENT_ASSIGNMENTS.md), [roadmap](DEVELOPMENT_ROADMAP.md), [security](docs/SECURITY.md), [test results](docs/TEST_REPORT.md) and [deployment status](docs/DEPLOYMENT_REPORT.md).
