CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, telegram_user_id INTEGER NOT NULL UNIQUE, username TEXT, created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
 timezone TEXT DEFAULT 'Asia/Kolkata', is_active INTEGER DEFAULT 1, state TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS user_preferences (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE UNIQUE, prefs TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(prefs)), created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')), updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')));
CREATE TABLE IF NOT EXISTS internships (
 id INTEGER PRIMARY KEY, source TEXT NOT NULL, source_id TEXT NOT NULL, company TEXT NOT NULL, title TEXT NOT NULL,
 role_category TEXT, description TEXT, location TEXT, work_mode TEXT, stipend TEXT, stipend_amount INTEGER,
 duration TEXT, duration_months REAL, eligible_batches TEXT, required_skills TEXT, posting_date TEXT, deadline TEXT,
 application_url TEXT NOT NULL CHECK(application_url LIKE 'https://%'), first_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
 last_seen_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')), last_checked_at TEXT, last_verified_at TEXT,
 status TEXT NOT NULL DEFAULT 'UNVERIFIED' CHECK(status IN ('VERIFIED_ACTIVE','UNVERIFIED','UNKNOWN','CLOSED','EXPIRED')),
 evidence TEXT, company_category TEXT, degree TEXT, experience TEXT, canonical_url TEXT UNIQUE, fingerprint TEXT,
 relevance_metadata TEXT, created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')), updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')), UNIQUE(source,source_id)
);
CREATE INDEX IF NOT EXISTS by_print ON internships(fingerprint);
CREATE INDEX IF NOT EXISTS by_company ON internships(company);
CREATE INDEX IF NOT EXISTS by_date ON internships(first_seen_at DESC);
CREATE INDEX IF NOT EXISTS by_deadline ON internships(status,deadline);
CREATE INDEX IF NOT EXISTS by_check ON internships(status,last_checked_at);
CREATE INDEX IF NOT EXISTS by_role ON internships(role_category,status);
CREATE TABLE IF NOT EXISTS listing_sources(source TEXT, source_id TEXT, internship_id INTEGER NOT NULL REFERENCES internships(id), application_url TEXT, last_seen_at TEXT, PRIMARY KEY(source,source_id));
CREATE INDEX IF NOT EXISTS provenance ON listing_sources(internship_id);
CREATE TABLE IF NOT EXISTS changes(id INTEGER PRIMARY KEY, internship_id INTEGER NOT NULL REFERENCES internships(id), old_status TEXT,new_status TEXT,old_url TEXT,new_url TEXT,changed_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')));
CREATE TRIGGER IF NOT EXISTS track_change AFTER UPDATE ON internships
WHEN OLD.application_url IS NOT NEW.application_url OR OLD.status IS NOT NEW.status
BEGIN
 INSERT INTO changes(internship_id,old_status,new_status,old_url,new_url) VALUES(NEW.id,OLD.status,NEW.status,OLD.application_url,NEW.application_url);
END;
CREATE TABLE IF NOT EXISTS saved_internships (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, internship_id INTEGER NOT NULL REFERENCES internships(id), saved_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')), UNIQUE(user_id,internship_id));
CREATE TABLE IF NOT EXISTS applications (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, internship_id INTEGER NOT NULL REFERENCES internships(id), application_status TEXT, applied_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')), notes TEXT, updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')), UNIQUE(user_id,internship_id));
CREATE TABLE IF NOT EXISTS notification_history (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, internship_id INTEGER NOT NULL REFERENCES internships(id), notification_type TEXT, sent_at TEXT, delivery_status TEXT, version TEXT, attempts INTEGER DEFAULT 0, retry_at TEXT, UNIQUE(user_id,internship_id,version));
CREATE INDEX IF NOT EXISTS sent ON notification_history(user_id,sent_at);
CREATE TABLE IF NOT EXISTS source_health (id INTEGER PRIMARY KEY, source TEXT UNIQUE,last_successful_run TEXT,last_error TEXT,records_collected INTEGER,status TEXT,last_run TEXT);
CREATE TABLE IF NOT EXISTS scheduled_jobs (id INTEGER PRIMARY KEY, job_type TEXT, execution_key TEXT, started_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')), completed_at TEXT,status TEXT,retry_count INTEGER DEFAULT 0, UNIQUE(job_type,execution_key));
CREATE TABLE IF NOT EXISTS updates (id INTEGER PRIMARY KEY, received INTEGER, response TEXT, sent INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS cleanup ON updates(received);
