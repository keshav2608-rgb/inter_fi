import time
import unittest
from unittest.mock import patch
from test_data import DB
from pipeline import collect


class SchedulerTest(unittest.TestCase):
    @patch("pipeline.run",return_value={})
    def test_repeated_execution(self, run):
        db = DB()
        now = int(time.time())
        collect(db,now)
        collect(db,now)
        run.assert_called_once_with(db,True)
        collect(db,now+7200)
        run.assert_called_with(db,False)

    @patch("pipeline.run",side_effect=[TimeoutError,{}])
    def test_retry(self, run):
        db = DB()
        now = int(time.time())
        with self.assertRaises(TimeoutError):
            collect(db,now)
        collect(db,now)
        self.assertEqual(db.query("SELECT retry_count FROM scheduled_jobs WHERE job_type='collect'")[0]["retry_count"],1)

    @patch("pipeline.run",return_value={})
    def test_expired_lease(self, run):
        db = DB()
        now = int(time.time())
        db.query("INSERT INTO scheduled_jobs(job_type,execution_key,started_at,status) VALUES('collect',?,'2000-01-01','running')",[str(now//7200)])
        collect(db,now)
        run.assert_called_once()
