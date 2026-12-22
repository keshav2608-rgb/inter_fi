import json
from pathlib import Path
import sqlite3
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

from collectors import Source, persist, run, verify_listing
from collectors.model import normalize, utc


class DB:
    def __init__(self):
        self.conn = sqlite3.connect(":memory:")
        self.conn.row_factory = sqlite3.Row
        self.conn.executescript(Path("database/schema.sql").read_text())

    def query(self, sql, params=()):
        return [dict(row) for row in self.conn.execute(sql, params)]

    def batch(self, statements):
        with self.conn:
            for sql, params in statements:
                self.query(sql, params)


class DataTest(unittest.TestCase):
    def setUp(self):
        self.db = DB()
        self.addCleanup(self.db.conn.close)
        self.row = normalize("greenhouse:test","Example","Backend Intern",
            "https://example.org/jobs/1?utm_source=abc",1,
            "Class of 2027 or 2028. Python, JavaScript. 6 months INR 25,000/month",
            "Bangalore, India")

    def test_attributes(self):
        self.assertEqual(self.row["eligible_batches"],"2027,2028")
        self.assertEqual(self.row["required_skills"],"Python,JavaScript")
        self.assertEqual(self.row["duration_months"],6)
        self.assertEqual(self.row["role_category"],"Backend Engineering")
        self.assertEqual(self.row["stipend_amount"],25000)
        self.assertIsNone(self.row["deadline"])
        self.assertIsNone(normalize("source","Example","Internal Manager","https://example.org"))

    def test_repeated_alias_and_url_change(self):
        for row in (self.row,self.row,dict(self.row,source="lever:test"),
                    dict(self.row,source="page:test",canonical_url="https://example.org/b")):
            persist(self.db,row,utc())
        self.assertEqual(len(self.db.query("SELECT * FROM internships")),1)
        self.assertEqual(len(self.db.query("SELECT * FROM listing_sources")),3)
        url = "https://example.org/jobs/2"
        persist(self.db,dict(self.row,application_url=url,canonical_url=url),utc())
        self.assertEqual(self.db.query("SELECT new_url FROM changes"),[dict(new_url=url)])

    @patch("collectors.sources.fetch")
    def test_verification(self,fetch):
        for html, status in [("Backend Intern","UNVERIFIED"),
                             ("Backend Intern <button>Apply now</button>","VERIFIED_ACTIVE"),
                             ("Applications closed","CLOSED")]:
            fetch.return_value = html
            self.assertEqual(verify_listing(self.row,utc())[0],status)
        for code,status in [(404,"CLOSED"),(403,"UNKNOWN")]:
            fetch.side_effect = HTTPError("https://example.org",code,"",None,None)
            self.assertEqual(verify_listing(self.row,utc())[0],status)
        self.assertEqual(verify_listing(dict(self.row,deadline="2000-01-01"),utc())[0],"EXPIRED")

    @patch("collectors.sources.fetch")
    def test_other_adapters(self,fetch):
        url = "https://example.org/jobs/1"
        title = "Product Management Intern"
        for kind, response in [
            ("lever",[dict(text=title,hostedUrl=url,id=1,categories={})]),
            ("ashby",dict(jobs=[dict(title=title,jobUrl=url)])),
            ("remoteok",[{"legal":"credit"},dict(company="Example",position=title,url=url,id=1)]),
            ("workday",dict(total=1,jobPostings=[dict(title=title,externalPath="/1")])),
            ("page",{"@type":"JobPosting","title":title,"url":url}),
        ]:
            with self.subTest(kind=kind):
                fetch.return_value = json.dumps(response)
                if kind=="page":
                    fetch.return_value = '<script type="application/ld+json">'+fetch.return_value+'</script>'
                adapter = Source(dict(type=kind,board="example",company="Example",
                                      origin="https://example.org",site="jobs",url=url))
                rows = adapter.collect()
                self.assertEqual(len(rows),1)
                self.assertEqual(rows[0]["application_url"],url)
                self.assertEqual(rows[0]["role_category"],"Product Management")

    @patch("collectors.sources.fetch")
    def test_pipeline(self,fetch):
        def response(url, **kwargs):
            if "greenhouse.io" in url:
                return json.dumps(dict(jobs=[dict(title="Software Intern",id=3,location=dict(name="India"),
                    absolute_url="https://example.org/job")]))
            if url.startswith("https://example.org"):
                return "Software Intern <button>Apply</button>"
            raise TimeoutError()
        fetch.side_effect = response
        self.assertGreater(run(self.db,False)["errors"],0)
        self.assertEqual(self.db.query("SELECT status FROM internships"),[{"status":"VERIFIED_ACTIVE"}])
        fetch.side_effect = TimeoutError()
        run(self.db,True)
        self.assertEqual(self.db.query("SELECT status FROM internships"),[{"status":"UNKNOWN"}])
