"""Ingestion under the scheduler's exclusive lease."""
from datetime import datetime, timedelta, timezone
from difflib import SequenceMatcher
import json
import os
from pathlib import Path
from typing import Any

from .model import Internship, utc
from .sources import Source, verify_listing

CONFIG = Path(__file__).resolve().parents[1] / "config" / "companies.json"


def persist(db: Any, row: Internship, now: str) -> None:
    source, sid, link = row["source"], row["source_id"], row["canonical_url"]
    found = db.query("""SELECT * FROM internships WHERE canonical_url=? OR (source=? AND source_id=?)
        OR id=(SELECT internship_id FROM listing_sources WHERE source=? AND source_id=?)
        ORDER BY canonical_url=? DESC LIMIT 1""", [link, source, sid, source, sid, link])
    if not found and row.get("location"):
        candidates = db.query("""SELECT * FROM internships WHERE company=? AND location=? AND source<>?
            AND status NOT IN ('EXPIRED','CLOSED') ORDER BY last_seen_at DESC LIMIT 25""",
                              [row["company"],row["location"],source])
        for old in candidates:
            if old["posting_date"] and row["posting_date"] and old["posting_date"] != row["posting_date"]:
                continue
            if old["fingerprint"] == row["fingerprint"] or (
                    row["description"] and len(row["description"]) > 100 and row["description"] == old["description"]
                    and SequenceMatcher(None, row["title"].lower(), old["title"].lower()).ratio() > .92):
                found = [old]
                break
    fields = dict(row, last_seen_at=now)
    if found:
        old = found[0]
        if (old["source"], old["source_id"]) != (source, sid):
            fields = {k:v for k,v in fields.items() if old[k] is None or k=="last_seen_at"}
        elif old["canonical_url"] != link:
            fields.update(status="UNVERIFIED", evidence="URL changed", last_checked_at=None, last_verified_at=None)
        if any(old[k] != v for k,v in fields.items() if k != "last_seen_at"):
            fields["updated_at"] = now
        sql = "UPDATE internships SET "+",".join(k+"=?" for k in fields)+" WHERE id=?"
        write = (sql, [*fields.values(), old["id"]])
        ref, args = "?", [old["id"]]
    else:
        fields.update(first_seen_at=now, created_at=now, updated_at=now)
        sql = f"INSERT INTO internships({','.join(fields)}) VALUES ({','.join('?' for _ in fields)}) ON CONFLICT DO NOTHING"
        write = (sql,list(fields.values()))
        ref, args = "(SELECT id FROM internships WHERE canonical_url=? OR (source=? AND source_id=?) LIMIT 1)", [link,source,sid]
    db.batch([write, (f"""INSERT INTO listing_sources(source,source_id,internship_id,application_url,last_seen_at)
        VALUES(?,?,{ref},?,?) ON CONFLICT(source,source_id) DO UPDATE SET
        internship_id=excluded.internship_id, application_url=excluded.application_url,last_seen_at=excluded.last_seen_at""",
        [source,sid,*args,row["application_url"],now])])


def run(db: Any, verify: bool) -> dict:
    stats = dict(collected=0, errors=0, checked=0)
    for cfg in json.loads(CONFIG.read_text(encoding="utf8")):
        if not cfg.get("enabled",True):
            continue
        source = Source(cfg)
        rows = source.collect()
        now = utc()
        for row in rows[:int(os.getenv("COLLECT_LIMIT","100"))]:
            persist(db,row,now)
            stats["collected"] += 1
        health = source.health_check()
        print(json.dumps(health), flush=True)
        stats["errors"] += int(health["status"] != "OK")
        db.query("""INSERT INTO source_health(source,last_successful_run,last_error,records_collected,status,last_run)
            VALUES(?,?,?,?,?,?) ON CONFLICT(source) DO UPDATE SET
            last_successful_run=coalesce(excluded.last_successful_run,source_health.last_successful_run),
            last_error=excluded.last_error,records_collected=excluded.records_collected,
            status=excluded.status,last_run=excluded.last_run""",
            [source.name, now if health["status"]=="OK" else None,health["last_error"],len(rows),health["status"],now])
    now = datetime.now(timezone.utc)
    db.query("""UPDATE internships SET status='EXPIRED',evidence='Deadline passed',updated_at=?
        WHERE deadline<? AND status NOT IN ('EXPIRED','CLOSED')""",[utc(now),utc(now)])
    db.query("""UPDATE internships SET status='UNKNOWN',evidence='Stale verification',updated_at=?
        WHERE status='VERIFIED_ACTIVE' AND last_verified_at<?""",[utc(now),utc(now-timedelta(hours=12))])
    rows = db.query("""SELECT id,title,application_url,deadline FROM internships
        WHERE status NOT IN ('CLOSED','EXPIRED') AND (last_checked_at IS NULL OR deadline<=? OR ?=1)
        ORDER BY last_checked_at ASC,first_seen_at DESC LIMIT ?""",
        [utc(now+timedelta(days=2)),int(verify),int(os.getenv("VERIFY_LIMIT","40"))])
    for row in rows:
        checked = utc()
        status,evidence = verify_listing(row, checked)
        db.query("""UPDATE internships SET last_checked_at=?,last_verified_at=CASE WHEN ?='VERIFIED_ACTIVE'
            THEN ? ELSE last_verified_at END,updated_at=CASE WHEN status<>? THEN ? ELSE updated_at END,
            status=?, evidence=? WHERE id=? AND application_url=?""",
            [checked,status,checked,status,checked,status,evidence,row["id"],row["application_url"]])
        stats["checked"] += 1
    return stats
