# Upstream comparison and integration boundary

Public main trees and readmes inspected via web on 2026-12-23. Git HTTPS failed and individual source and license links were inaccessible. These are documented capabilities, pending code-level audit.

| Area | [Vihaan-dev/intern-radar](https://github.com/Vihaan-dev/intern-radar) | [Sarthzk/internship-tracker](https://github.com/Sarthzk/internship-tracker) |
|---|---|---|
| Layout | radar.py, config.json, seen.json, docs, daily Actions to Pages | tracker package, tests, web, uv.lock and pyproject, Actions to JSON and Markdown |
| Coverage | 50+ companies, Greenhouse, Lever, Ashby, RemoteOK, separate competitions, optional HN and LinkedIn | 190+ India-focused employers including Workday and bespoke career sites |
| Selection | tech keyword gate, employer tier dominates geography and term score | India tech, grouped roles, newest first, posting or first seen |
| State and delivery | new badges, optional Gemini summary, no documented Telegram interface | term, batch, duration, closed archive, health and public Telegram channel |
| Rights | no visible root license | LICENSE present, terms unconfirmed |

Implement board configuration and keyword classification independently. Combine this with explicit evidence, eligibility before ranking, health and closure history. Replace global JSON state and broadcast with per-user SQL and private webhook. Exclude competitions and unrestricted scraping. No copied code, data dumps or dependencies. Before any import pin revisions, read both licenses, inspect manifests, adapters, Actions and Telegram code, verify redistribution rights and retain notices. No upstream compatibility or code reuse claimed.
