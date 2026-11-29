"""Chile Official Gazette (Diario Oficial) via the Better Llama MCP server.

Tool: search_chile_official_gazette. Data: Diario Oficial de la República de Chile
(diariooficial.interior.gob.cl). Each result has its CVE, the official PDF link and
attribution. Judicial publications and trademarks are excluded for privacy. No key.

Usage: python diario_oficial.py [sociedades|normas|buscar <words>] [--from YYYY-MM-DD]
                                [--to YYYY-MM-DD] [--type TEXT] [--max N]
       python diario_oficial.py                       # new companies (constituciones) on the last weekday
       python diario_oficial.py sociedades --type Acciones --from 2026-11-23 --to 2026-11-27
       python diario_oficial.py normas --from 2026-11-27  # general rules (normas generales)
       python diario_oficial.py buscar energia litio --from 2026-11-01 --to 2026-11-27
"""
import sys
from collections import Counter
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from mcp_http import MCPClient, tool_json


def last_weekday() -> str:
    """Most recent Monday-Friday before today (Chile time): the gazette is published on weekdays."""
    d = datetime.now(ZoneInfo("America/Santiago")).date() - timedelta(days=1)
    while d.weekday() > 4:
        d -= timedelta(days=1)
    return d.isoformat()


args = sys.argv[1:]
opts = {}
for flag in ("--from", "--to", "--type", "--max"):
    if flag in args:
        i = args.index(flag)
        opts[flag] = args[i + 1]
        del args[i:i + 2]
mode = args.pop(0) if args else "sociedades"

to_date = opts.get("--to") or opts.get("--from") or last_weekday()
arguments: dict = {"fromDate": opts.get("--from", to_date), "toDate": to_date,
                   "maxItems": int(opts.get("--max", 15))}
if mode == "sociedades":
    arguments |= {"sections": ["empresas"], "empresaActs": ["CONSTITUCIÓN"]}
    if "--type" in opts:  # e.g. "Acciones" (SpA), "Responsabilidad Limitada", "Anónimas"
        arguments["companyTypes"] = [opts["--type"]]
elif mode == "normas":
    arguments["sections"] = ["normas_generales"]
elif mode == "buscar" and args:
    arguments["keywords"] = args
else:
    sys.exit(__doc__)

client = MCPClient()
client.initialize()
data = tool_json(client.call_tool("search_chile_official_gazette", arguments))
if isinstance(data, str) or "error" in data:  # validation error from the server
    sys.exit(data if isinstance(data, str) else data["error"])

# Sole-proprietor companies (E.I.R.L.) usually carry a person's full name: this example
# leaves them out unless you ask for them explicitly with --type Individuales.
hidden = 0
if "Individual" not in opts.get("--type", ""):
    kept = [p for p in data["results"] if "Individual" not in (p.get("category") or "")]
    hidden = len(data["results"]) - len(kept)
    data["results"], data["count"] = kept, len(kept)

period = arguments["fromDate"] if arguments["fromDate"] == to_date else f"{arguments['fromDate']}..{to_date}"
print(f"Diario Oficial, {mode} ({period}): {data['count']} shown")
for p in data["results"]:
    title = "[redacted]" if p.get("redacted") else p["title"].strip()
    print(f"\n  {p['date']}  ed. {p['edition']}  {p['section']} / {p.get('group') or p.get('category', '')}")
    print(f"  {title[:150]}")
    if p.get("category") and p.get("group"):
        print(f"  {p['category']}")
    print(f"  CVE {p['cve']}  {p['pdfUrl']}")

if data["results"]:
    by_type = Counter((p.get("category") if p.get("sectionKey") == "empresas" else p.get("group"))
                      or p["section"] for p in data["results"])
    print("\nBy type: " + ", ".join(f"{k} {v}" for k, v in by_type.most_common()))
if hidden:
    print(f"({hidden} sole-proprietor companies (E.I.R.L.) not shown: they usually carry a person's name)")
for w in data.get("warnings", []):
    print(f"Note: {w}")
if data.get("stopReason") == "maxItems":
    print(f"(stopped at maxItems={arguments['maxItems']}; use --max to see more, up to 200)")
print(f"\n{data.get('attribution', '')}")
