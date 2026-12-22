"""Conservative extraction. Amounts are comparable only for monthly INR."""
from datetime import datetime, timezone, timedelta
from html import unescape
from urllib.parse import urlsplit, urlunsplit, parse_qsl, urlencode
import hashlib
import re
from typing import Any

Internship = dict[str, Any]
ROLES = {
    "Android Development": "android",
    "iOS Development": "ios|swift",
    "Full Stack Development": "full[ -]?stack",
    "Backend Engineering": "back[ -]?end",
    "Frontend Engineering": "front[ -]?end",
    "Data Engineering": "data engineer(?:ing)?",
    "Data Science": "data scien(?:ce|tist)|data analy(?:st|tics)",
    "AI/ML": "ai|ml|machine learning|deep learning|artificial intelligence|nlp|llm",
    "DevOps": "devops|sre|site reliability",
    "Cloud Engineering": "cloud",
    "Cybersecurity": "cyber[ -]?security|security",
    "Quantitative Finance": "quant(?:itative)?",
    "Product Management": "product manag(?:er|ement)|apm",
    "UI/UX Design": "ui|ux|product design",
    "Business Development": "business development|bde",
    "Research": "research(?:er)?",
    "Software Development": "software|sde|swe|developer|programmer"
}
SKILLS = "Python Java JavaScript TypeScript SQL Go Golang Rust React Angular Node.js C++ C# Kubernetes AWS Azure Docker TensorFlow PyTorch Git Linux Swift Kotlin Excel Figma".split()


def utc(dt: datetime | None = None) -> str:
    return (dt or datetime.now(timezone.utc)).astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def date(value: Any, end: bool = False, india: bool = False) -> str | None:
    if not value:
        return None
    try:
        if isinstance(value, (int, float)):
            return utc(datetime.fromtimestamp(value / (1000 if value > 10**11 else 1), timezone.utc))
        dt = datetime.fromisoformat(value)
        if end and len(value) == 10:
            dt = dt.replace(hour=23, minute=59, second=59)
        zone = timezone(timedelta(hours=5, minutes=30)) if india else timezone.utc
        return utc(dt if dt.tzinfo else dt.replace(tzinfo=zone))
    except (ValueError, TypeError, OverflowError, OSError):
        return None


def clean(value: Any) -> str:
    return " ".join(re.sub(r"<[^>]{1,500}>", " ", unescape(str(value or ""))).split())


def canonical(url: str) -> str:
    parts = urlsplit(url)
    if parts.scheme != "https" or not parts.hostname or parts.username or any(c.isspace() for c in url):
        raise ValueError("Invalid job URL")
    params = [(k,v) for k,v in parse_qsl(parts.query, keep_blank_values=True)
              if not k.lower().startswith("utm_") and k.lower() not in ("gh_src", "fbclid")]
    return urlunsplit(("https", parts.netloc.lower(), parts.path.rstrip("/"),
                       urlencode(sorted(params)), parts.fragment if "/" in parts.fragment else ""))


def normalize(source: str, company: str, title: str, url: str, sid: Any = None,
              description: str = "", location: str = "", posted: Any = None,
              deadline: Any = None, mode: str = "", category: str | None = None) -> Internship | None:
    title, company, location, description = map(clean, (title, company, location, description))
    if not (company and url and re.search(r"\b(?:interns?(?:hips?)?|trainee|co-op)\b", title, re.I)):
        return None
    link = canonical(url)
    location = re.sub(r"\bBangalore\b", "Bengaluru", location, flags=re.I)
    location = re.sub(r"\bGurgaon\b", "Gurugram", location, flags=re.I)
    role = next((k for k,v in ROLES.items() if re.search(r"\b(?:"+v+r")\b", title, re.I)), "Other")
    work = (mode or title + " " + location).lower()
    work_mode = "Hybrid" if "hybrid" in work else "Remote" if "remote" in work else (
        "On-site" if re.search(r"on[ -]?site", work) else None)
    text = title + " " + description

    def extract(pattern: str) -> str | None:
        match = re.search(pattern, text, re.I)
        return match.group(1) if match else None

    duration = extract(r"\b(\d{1,2}(?:\s*[-–]\s*\d{1,2})?[ -]months?)\b(?! (?:of )?(?:prior )?experience)")
    months = int(re.match(r"\d+", duration)[0]) if duration and len(re.findall(r"\d+", duration)) == 1 else None
    stipend = extract(r"((?:INR|₹|Rs\.?)\s*[\d,]+(?:\s*k)?\s*(?:/|per)\s*(?:month|mo)\b)") or extract(r"\b(unpaid|paid) internship\b")
    amount = None
    if stipend:
        digits = re.search(r"[\d,]+", stipend)
        if digits and digits[0].replace(",","").isdigit() and len(digits[0]) <= 10:
            amount = int(digits[0].replace(",","")) * (1000 if "k" in stipend.lower() else 1)
        elif stipend.lower().startswith("unpaid"):
            amount = 0
    batches = re.findall(r"(?:class of|batch(?: of)?|graduat(?:ing|ion|es?)(?: year| in)?)\s*[:\-]?\s*(20\d\d(?:\s*(?:,|/|or|and)\s*20\d\d)*)", text, re.I)
    years = sorted(set(re.findall(r"20\d\d", " ".join(batches))))
    skills = [s for s in SKILLS if re.search(r"(?<!\w)"+re.escape(s)+r"(?!\w)", text, re.I if s != "Go" else 0)]
    deadline = deadline or extract(r"(?:deadline|apply by)\s*:?\s*(\d{4}-\d\d-\d\d)")
    identity = "|".join(x.casefold() for x in (company, title, location))
    fingerprint = hashlib.sha256(identity.encode()).hexdigest()
    return dict(source=source, source_id=str(sid or link), company=company, title=title,
                description=description[:6000] or None, role_category=role, location=location or None,
                work_mode=work_mode, stipend=stipend, stipend_amount=amount,
                duration=duration, duration_months=months, eligible_batches=",".join(years) or None,
                required_skills=",".join(skills) or None, posting_date=date(posted),
                deadline=date(deadline, True, "india" in location.lower()), application_url=url,
                company_category=category, degree=extract(r"\b(bachelor(?:'s)?|master(?:'s)?|B\.?Tech|Ph\.?D)\b"),
                experience=extract(r"(\d+\+? years? (?:of )?experience)"),
                canonical_url=link, fingerprint=fingerprint)
