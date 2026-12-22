import ipaddress
import json
import re
import socket
import time
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit, urljoin
from urllib.request import Request, build_opener, HTTPRedirectHandler
from urllib.robotparser import RobotFileParser

from .model import Internship, canonical, clean, normalize

AGENT = "InternPulse/1.0"
ROBOTS: dict[str, RobotFileParser] = {}
LAST: dict[str, float] = {}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def fetch(url: str, payload: dict | None = None, page: bool = False,
          hops: int = 3, robots: bool = False) -> str:
    canonical(url)
    parts = urlsplit(url)
    host = parts.hostname
    if parts.port not in (443, None) or "\\" in parts.netloc or "%" in parts.netloc:
        raise ValueError("Unsafe host")
    for address in socket.getaddrinfo(host, 443):
        ip = ipaddress.ip_address(address[4][0])
        if not ip.is_global or ip.is_multicast:
            raise ValueError("Private host")
    delay = 1
    if page and not robots:
        if host not in ROBOTS:
            policy = RobotFileParser()
            try:
                policy.parse(fetch(f"https://{host}/robots.txt", robots=True).splitlines())
            except HTTPError as err:
                if err.code != 404:
                    raise
                policy.parse([])
            ROBOTS[host] = policy
        policy = ROBOTS[host]
        if not policy.can_fetch(AGENT, url):
            raise PermissionError("Disallowed by robots")
        rate = policy.request_rate(AGENT)
        delay = max(delay, policy.crawl_delay(AGENT) or 0, rate.seconds / rate.requests if rate else 0)
        if delay > 10:
            raise PermissionError("Deferred by crawl delay")
    req = Request(url, json.dumps(payload).encode() if payload else None,
                  {"User-Agent": AGENT, "Content-Type": "application/json"})
    for attempt in range(2):
        time.sleep(max(0, LAST.get(host, 0) + delay - time.monotonic()))
        LAST[host] = time.monotonic()
        try:
            with build_opener(NoRedirect).open(req, timeout=8) as res:
                data = res.read(16_000_001)
                if len(data) > 16_000_000:
                    raise ValueError("Oversize response")
                return data.decode("utf-8", "replace")
        except HTTPError as err:
            if hops and err.code in (301,302,303,307,308) and not payload and err.headers.get("Location"):
                return fetch(urljoin(url, err.headers["Location"]), page=page, hops=hops-1, robots=robots)
            if attempt or err.code not in (500,502,503,504):
                raise
        except (TimeoutError, URLError):
            if attempt:
                raise
        time.sleep(2)
    raise RuntimeError("Request failed")


def postings(html: str) -> list[dict]:
    result = []
    for raw in re.findall(r"""<script[^>]*application/ld\+json[^>]*>(.*?)</script>""", html, re.I|re.S):
        try:
            data = json.loads(raw)
        except ValueError:
            continue
        rows = data if isinstance(data, list) else data.get("@graph", [data]) if isinstance(data, dict) else []
        result.extend(r for r in rows if isinstance(r, dict) and r.get("@type") == "JobPosting")
    return result


class Source:
    def __init__(self, cfg: dict[str, Any]):
        self.cfg = cfg
        self.name = cfg["type"] + ":" + cfg["board"]
        self.health = dict(source=self.name, status="UNKNOWN", records_collected=0, last_error=None)

    def collect(self) -> list[Internship]:
        try:
            rows = self._collect()
            self.health.update(status="OK", records_collected=len(rows), last_error=None)
            return rows
        except Exception as exc:
            self.health.update(status="ERROR", last_error=type(exc).__name__ +
                               (f" {exc.code}" if isinstance(exc, HTTPError) else ""))
            return []

    def health_check(self) -> dict:
        return self.health.copy()

    def _collect(self) -> list[Internship]:
        cfg = self.cfg
        kind, board = cfg["type"], cfg["board"]
        result = []

        def add(title, url, sid=None, description="", location="", posted=None, mode="", deadline=None, company=None):
            row = normalize(self.name, company or cfg.get("company"), title, url, sid, description,
                            location, posted, deadline, mode, cfg.get("category"))
            if row:
                result.append(row)

        if kind == "greenhouse":
            for j in json.loads(fetch(f"https://boards-api.greenhouse.io/v1/boards/{board}/jobs?content=true"))["jobs"]:
                add(j["title"], j["absolute_url"], j["id"], j.get("content"), j["location"]["name"],
                    j.get("first_published"))
        elif kind == "lever":
            for j in json.loads(fetch(f"https://api.lever.co/v0/postings/{board}?mode=json")):
                add(j["text"], j["hostedUrl"], j["id"], j.get("descriptionPlain"), j["categories"].get("location"),
                    j.get("createdAt"), j.get("workplaceType"))
        elif kind == "ashby":
            for j in json.loads(fetch(f"https://api.ashbyhq.com/posting-api/job-board/{board}"))["jobs"]:
                if j.get("isListed", True):
                    add(j["title"], j["jobUrl"], j.get("id"), j.get("descriptionPlain"), j.get("location"),
                        j.get("publishedAt"), j.get("workplaceType") or ("Remote" if j.get("isRemote") else ""))
        elif kind == "remoteok":
            for j in json.loads(fetch("https://remoteok.com/api")):
                if "position" in j:
                    add(j["position"], j["url"], j["id"], j.get("description"), j.get("location"),
                        j.get("date"), "Remote", company=j["company"])
        elif kind == "workday":
            base = cfg["origin"] + "/wday/cxs/" + board + "/" + cfg["site"] + "/jobs"
            for offset in range(0,100,20):
                jobs = json.loads(fetch(base, dict(searchText="intern", limit=20, offset=offset, appliedFacets={}), page=True))
                for j in jobs["jobPostings"]:
                    add(j["title"], cfg["origin"]+"/"+cfg["site"]+j["externalPath"], location=j.get("locationsText"))
                if offset+20 >= jobs["total"]:
                    break
        elif kind == "page":
            jobs = postings(fetch(cfg["url"], page=True))
            if not jobs:
                raise ValueError("No JobPosting data")
            for j in jobs:
                address = j.get("jobLocation", {})
                if isinstance(address,list):
                    address = address[0] if address else {}
                add(j["title"], urljoin(cfg["url"], j.get("url") or cfg["url"]), description=j.get("description"),
                    location=address.get("address", {}).get("addressLocality"), posted=j.get("datePosted"),
                    deadline=j.get("validThrough"))
        else:
            raise ValueError("Unknown source")
        return result


def verify_listing(row: Internship, now: str) -> tuple[str,str]:
    if row.get("deadline") and row["deadline"] < now:
        return "EXPIRED", "Deadline passed"
    try:
        html = fetch(row["application_url"], page=True)
    except HTTPError as exc:
        return ("CLOSED" if exc.code in (404,410) else "UNKNOWN"), f"HTTP {exc.code}"
    except Exception as exc:
        return "UNKNOWN", type(exc).__name__
    visible = clean(re.sub(r"<(script|style)\b.*?</\1>", "", html, flags=re.I|re.S)).casefold()
    if re.search(r"no longer accepting applications|this (?:position|job) (?:has been filled|is closed|is no longer available)|applications (?:are )?closed", visible):
        return "CLOSED", "Closure notice"
    if row["title"].casefold() in visible and re.search(r"\bapply(?: now| for this job)?\b", visible) and re.search(
            r"""<(?:a|button|form|input)\b[^>]*(?:apply|application)|<(?:button|a)\b[^>]*>\s*apply\b""", html, re.I):
        return "VERIFIED_ACTIVE", "Job title and application control on listing page"
    return "UNVERIFIED", "No application evidence"
