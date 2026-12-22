import os
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch, MagicMock
from urllib.error import HTTPError

from scripts import deploy


class DeploymentTest(unittest.TestCase):
    @patch.dict(os.environ, WORKER_URL="")
    def test_default_worker_url(self):
        self.assertEqual(deploy.worker_url(), "https://internpulse.internpulse-api.workers.dev")
        os.environ["WORKER_URL"] = deploy.worker_url() + "/"
        self.assertEqual(deploy.worker_url() + "/webhook", "https://internpulse.internpulse-api.workers.dev/webhook")

    @patch.dict(os.environ, WORKER_URL="https://internpulse.example.workers.dev",
                TELEGRAM_BOT_TOKEN="test-only", TELEGRAM_WEBHOOK_SECRET="x"*32,
                DATABASE_ID="12345678-1234-1234-1234-123456789012")
    @patch.object(deploy, "post")
    @patch.object(deploy, "urlopen")
    @patch.object(deploy.subprocess, "run")
    def test_release_order_and_registration(self, command, http, telegram):
        health = MagicMock()
        health.__enter__.return_value.read.return_value = b'{"ok":true}'
        http.side_effect = [health, HTTPError("test",403,"denied",{},None)]
        telegram.return_value = {"url": os.environ["WORKER_URL"]+"/webhook"}
        template = Path("wrangler.toml").read_text()
        with TemporaryDirectory() as directory:
            previous = os.getcwd()
            try:
                os.chdir(directory)
                Path("wrangler.toml").write_text(template)
                deploy.deploy()
                self.assertNotIn("test-only",Path("wrangler.live.toml").read_text())
            finally:
                os.chdir(previous)
        self.assertEqual([c.args[0][3] for c in command.call_args_list], ["d1","deploy","secret"])
        self.assertEqual([c.args[0] for c in telegram.call_args_list],["getMe","setWebhook","getWebhookInfo"])

    def test_schema_snapshot(self):
        self.assertEqual(Path("database/schema.sql").read_text(),
                         Path("database/migrations/0001_initial.sql").read_text())
