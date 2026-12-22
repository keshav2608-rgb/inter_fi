"""Configure production from CI, suppressing credentials in errors."""
import json
import os
from pathlib import Path
import re
import subprocess
import tomllib
from urllib.error import HTTPError
from urllib.request import Request, urlopen


def post(method: str, **body: object) -> dict:
    url = "https://api.telegram.org/bot" + os.environ["TELEGRAM_BOT_TOKEN"] + "/" + method
    with urlopen(Request(url, json.dumps(body).encode(), {"Content-Type":"application/json"}), timeout=20) as r:
        result = json.load(r)
    if not result["ok"]:
        raise RuntimeError(method)
    return result["result"]


def worker_url() -> str:
    url = (os.getenv("WORKER_URL") or "https://internpulse.internpulse-api.workers.dev").rstrip("/")
    if not re.fullmatch(r"https://internpulse\.[a-z0-9-]+\.workers\.dev", url):
        raise ValueError("WORKER_URL")
    return url


def deploy() -> None:
    url = worker_url()
    template = Path("wrangler.toml").read_text()
    default_db = tomllib.loads(template)["d1_databases"][0]["database_id"]
    db = os.getenv("DATABASE_ID") or default_db
    if not re.fullmatch("[a-f0-9-]{36}", db):
        raise ValueError("DATABASE_ID")
    secrets = {k:os.environ[k] for k in ("TELEGRAM_BOT_TOKEN","TELEGRAM_WEBHOOK_SECRET")}
    if not re.fullmatch("[A-Za-z0-9_-]{32,256}",secrets["TELEGRAM_WEBHOOK_SECRET"]):
        raise ValueError("TELEGRAM_WEBHOOK_SECRET")
    config = Path("wrangler.live.toml")
    config.write_text(template.replace(default_db,db))
    def wrangler(*args: str, stdin: str = "") -> None:
        subprocess.run(["npx","--yes","wrangler@4",*args,"--config",str(config)],check=True,
                       input=stdin,text=True)
    post("getMe")
    wrangler("d1","migrations","apply","internpulse","--remote")
    wrangler("deploy")
    wrangler("secret","bulk",stdin=json.dumps(secrets))
    with urlopen(url+"/health",timeout=20) as response:
        if not json.load(response)["ok"]:
            raise RuntimeError("health")
    try:
        urlopen(Request(url+"/webhook", b"{}"), timeout=20)
    except HTTPError as err:
        if err.code != 403:
            raise
    else:
        raise RuntimeError("Unauthenticated webhook accepted")
    post("setWebhook", url=url+"/webhook", secret_token=secrets["TELEGRAM_WEBHOOK_SECRET"],
         allowed_updates=["message","callback_query"])
    if post("getWebhookInfo")["url"] != url+"/webhook":
        raise RuntimeError("Webhook mismatch")
    print("Worker health, D1 read, bot token and webhook URL confirmed")


if __name__ == "__main__":
    try:
        deploy()
    except Exception as error:
        raise SystemExit("Deployment failed: "+type(error).__name__) from None
