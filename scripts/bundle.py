"""Produce the optional Cloudflare dashboard copy from the four local modules."""
from pathlib import Path
import json
import re
import sqlite3

ROOT = Path(__file__).resolve().parents[1]


def schema() -> list[str]:
    commands = []
    statement = ""
    for line in (ROOT / "database/schema.sql").read_text(encoding="utf-8-sig").splitlines(True):
        statement += line
        if sqlite3.complete_statement(statement):
            command = statement.strip()
            if not re.match(r"^CREATE (TABLE|INDEX|TRIGGER) IF NOT EXISTS ", command):
                raise ValueError("Dashboard initialization accepts only additive DDL")
            commands.append(command)
            statement = ""
    if statement.strip() or not commands:
        raise ValueError("Incomplete schema")
    return commands


def bundle() -> str:
    blocks = []
    for name in ("bot/query.mjs", "bot/view.mjs", "bot/index.mjs", "cloudflare/worker.mjs"):
        source = (ROOT / name).read_text(encoding="utf-8-sig")
        source = re.sub(r"^(?:import .*|export \{.*\})$", "", source, flags=re.M)
        source = re.sub(r"^export (?!default )", "", source, flags=re.M)
        blocks.append("// " + name + "\n" + source.strip())
    blocks[-1] = blocks[-1].replace("export default {", "const app = {", 1)
    blocks.append("const initialSchema = " + json.dumps(schema()))
    blocks.append("""
// Dashboard installation only. CI uses Wrangler migrations.
export default {
  async fetch(request, env) {
    if (request.method === 'GET' && new URL(request.url).pathname === '/health') {
      if (!env.DB) return Response.json({ok:false,error:'Missing DB binding'}, {status:503})
      try {
        const ready = await env.DB.prepare(
          "SELECT 1 FROM sqlite_master WHERE type='table' AND name='scheduled_jobs'"
        ).first()
        if (!ready) await env.DB.batch(initialSchema.map(sql => env.DB.prepare(sql)))
      } catch {
        console.error(JSON.stringify({event:'schema_initialization_failed'}))
        return Response.json({ok:false,error:'D1 initialization failed'}, {status:503})
      }
    }
    return app.fetch(request, env)
  }
}
""")
    return "\n\n".join(blocks) + "\n"


if __name__ == "__main__":
    (ROOT / "InternPulse.worker.mjs").write_text(bundle(), encoding="utf-8")
