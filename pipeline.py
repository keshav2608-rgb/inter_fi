"""Scheduled D1 collection entry point. No dependency on local files for state."""
import json
import os
import time
import urllib.request
from typing import Any

from collectors import run


class Database:
    def __init__(self) -> None:
        self.url = "https://api.cloudflare.com/client/v4/accounts/{}/d1/database/{}/query".format(
            os.environ["CLOUDFLARE_ACCOUNT_ID"], os.environ["DATABASE_ID"])
        self.token = os.environ["CLOUDFLARE_API_TOKEN"]

    def batch(self, statements: list) -> list:
        body = {"batch": [{"sql": s, "params": list(p)} for s, p in statements]}
        request = urllib.request.Request(self.url, json.dumps(body).encode(),
            {"Authorization": "Bearer " + self.token, "Content-Type": "application/json"})
        with urllib.request.urlopen(request, timeout=20) as response:
            data = json.load(response)
        if not data["success"] or any(not item["success"] for item in data["result"]):
            raise RuntimeError("D1 query failed")
        return data["result"]

    def query(self, sql: str, params: Any = ()) -> list[dict]:
        return self.batch([(sql, params)])[0]["results"]


def collect(db: Database, epoch: int) -> None:
    slot = str(epoch // (3600 * int(os.getenv("COLLECT_HOURS", "2"))))
    if not db.query("""INSERT INTO scheduled_jobs(job_type,execution_key,status)
        VALUES('collect',?,'running') ON CONFLICT(job_type,execution_key) DO UPDATE SET
        started_at=strftime('%Y-%m-%dT%H:%M:%SZ','now'),retry_count=retry_count+1,status='running'
        WHERE status='failed' OR (status='running' AND unixepoch(started_at)<unixepoch()-1800)
        RETURNING id""", [slot]):
        return
    try:
        verify = not db.query("""SELECT id FROM scheduled_jobs WHERE job_type='verify'
            AND unixepoch(completed_at)>unixepoch()-? LIMIT 1""",
            [int(os.getenv("VERIFY_HOURS","6")) * 3600 - 300])
        result = run(db, verify)
        print(json.dumps({"event": "collected", "result": result}))
        if result.get("errors") and not result["collected"]:
            raise RuntimeError("No listings collected during source failures")
        actions = [
            ("DELETE FROM updates WHERE received<unixepoch()-172800", []),
            ("DELETE FROM scheduled_jobs WHERE unixepoch(started_at)<unixepoch()-2592000", []),
            ("UPDATE scheduled_jobs SET status='done',completed_at=strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE job_type='collect' AND execution_key=?", [slot])]
        if verify:
            actions.append(("INSERT OR IGNORE INTO scheduled_jobs(job_type,execution_key,status,completed_at) VALUES('verify',?,'done',strftime('%Y-%m-%dT%H:%M:%SZ','now'))", [slot]))
        db.batch(actions)
    except Exception:
        db.query("UPDATE scheduled_jobs SET status='failed' WHERE job_type='collect' AND execution_key=?", [slot])
        raise


if __name__ == "__main__":
    collect(Database(), int(time.time()))
