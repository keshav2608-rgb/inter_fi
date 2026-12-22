"""Publish the reviewed InternPulse files with the operator's Git credentials."""
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile, ZIP_DEFLATED
import sys

ROOT = Path(__file__).resolve().parents[1]
REMOTE = "https://github.com/keshav2608-rgb/inter_fi.git"
DIRECTORIES = (".github/workflows", "bot", "cloudflare", "collectors", "config",
               "database", "docs", "notifications", "scripts", "tests")


def sources() -> dict[str, bytes]:
    files = [ROOT / name for name in (".env.example", ".gitignore", "pipeline.py",
             "requirements.txt", "wrangler.toml")]
    files.extend(ROOT.glob("*.md"))
    for folder in DIRECTORIES:
        files.extend(path for path in (ROOT / folder).rglob("*")
                     if path.suffix in {".py", ".mjs", ".json", ".md", ".sql", ".yml"}
                     and path.name != "secrets.json")
    result = {}
    for path in files:
        if not path.resolve().is_relative_to(ROOT) or path.is_symlink():
            raise ValueError("Unexpected source path")
        data = path.read_bytes()
        if re.search(rb"\d{7,12}:[\w-]{30,}|(?:TOKEN|WEBHOOK_SECRET)=[\w-]{20,}", data):
            raise ValueError(f"Possible credential in {path.name}")
        result[path.relative_to(ROOT).as_posix()] = data
    return result


def publish(remote: str, files: dict[str, bytes]) -> None:
    with TemporaryDirectory() as directory:
        root = Path(directory)

        def git(*args: str) -> str:
            return subprocess.run(["git", *args], cwd=root, check=True, text=True,
                                  stdout=subprocess.PIPE).stdout.strip()

        git("clone", "--quiet", "--single-branch", "--", remote, ".")
        branches = git("branch", "-r")
        if branches and git("branch", "--show-current") != "main":
            raise ValueError("Expected main as default branch. No changes pushed.")
        if not branches:
            if git("ls-remote", "--heads", "origin"):
                raise ValueError("Remote has branches but no checked-out default branch")
            git("symbolic-ref", "HEAD", "refs/heads/main")
        for name, data in files.items():
            path = root / name
            if not path.resolve().is_relative_to(root.resolve()) or path.is_symlink():
                raise ValueError("Unsafe destination")
            if path.exists():
                if path.read_bytes().replace(b"\r\n", b"\n") != data.replace(b"\r\n", b"\n"):
                    raise ValueError(f"Remote file differs: {name}. No changes pushed.")
                continue
            path.parent.mkdir(exist_ok=True, parents=True)
            path.write_bytes(data)
        git("add", "--", *files.keys())
        if not git("diff", "--cached", "--name-only"):
            print("All files already present")
            return
        git("-c", "user.name=InternPulse setup", "-c", "user.email=internpulse@users.noreply.github.com",
            "commit", "-m", "Add InternPulse bot, ingestion, tests and cloud workflows")
        git("push", "origin", "HEAD:refs/heads/main")
        print("Published", git("rev-parse", "HEAD"))


if __name__ == "__main__":
    if sys.argv[1:] == ["--archive"]:
        from bundle import bundle
        with ZipFile(ROOT / "InternPulse.zip", "w", ZIP_DEFLATED) as archive:
            archive.writestr("InternPulse.worker.mjs", bundle())
            for name, data in sources().items():
                archive.writestr(name, data)
    elif sys.argv[1:] == ["--push"]:
        publish(REMOTE, sources())
    else:
        raise SystemExit("Use --archive to package or --push to publish to " + REMOTE)
