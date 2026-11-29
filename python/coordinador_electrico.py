"""Chile electricity market (Coordinador Eléctrico Nacional) via the Better Llama MCP server.

Tool: get_chile_electricity_market. Data: Coordinador Eléctrico Nacional, Sistema de
Información Pública (SIP). No key: calls share a quota of 60 requests/hour; send your own
free SIP key in the X-CEN-Key header (BETTERLLAMA_CEN_KEY) for more pages per call.

Usage: python coordinador_electrico.py [mix|costos] [args] [--from YYYY-MM-DD] [--to YYYY-MM-DD]
       python coordinador_electrico.py                     # generation mix by technology, last 7 days
       python coordinador_electrico.py mix --from 2026-11-01 --to 2026-11-28
       python coordinador_electrico.py costos "quillota 220"  # marginal cost at a bus, yesterday
"""
import os
import sys
from collections import defaultdict
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from mcp_http import MCPClient, tool_json

args = sys.argv[1:]
opts = {}
for flag in ("--from", "--to"):
    if flag in args:
        i = args.index(flag)
        opts[flag] = args[i + 1]
        del args[i:i + 2]
mode = args.pop(0) if args else "mix"
yesterday = datetime.now(ZoneInfo("America/Santiago")).date() - timedelta(days=1)

if mode == "mix":
    # Daily generation per technology (getDailySum): complete data, 7 rows per day.
    to_date = opts.get("--to", yesterday.isoformat())
    from_date = opts.get("--from", (datetime.fromisoformat(to_date) - timedelta(days=6)).date().isoformat())
    arguments = {"dataset": "generacion_diaria", "startDate": from_date, "endDate": to_date, "maxItems": 250}
elif mode == "costos":
    bus = " ".join(args) or "quillota 220"
    arguments = {"dataset": "costo_marginal_online", "filter": bus, "maxItems": 200,
                 "startDate": opts.get("--from", yesterday.isoformat())}
    arguments["endDate"] = opts.get("--to", arguments["startDate"])
else:
    sys.exit(__doc__)

key = os.environ.get("BETTERLLAMA_CEN_KEY")
client = MCPClient(extra_headers={"X-CEN-Key": key} if key else None)
client.initialize()
data = tool_json(client.call_tool("get_chile_electricity_market", arguments))
if isinstance(data, str) or "error" in data:  # validation error or shared quota busy
    sys.exit(data if isinstance(data, str) else data["error"])
rows = data["results"]

if mode == "mix":
    by_day = defaultdict(dict)
    for r in rows:
        by_day[r["date"]][(r["name"].replace("TOTAL ", "").title() if r["name"] != "BESS" else "BESS")] = r["value"]
    techs = [t for t in ("Solar", "Eólicas", "Hidráulico", "Térmicas", "Geotérmicas", "BESS")
             if any(t in d for d in by_day.values())]
    print(f"Chile generation by technology, {arguments['startDate']}..{arguments['endDate']} "
          f"(share of daily total; BESS = battery discharge)\n")
    print(f"  {'date':<10} {'total GWh':>9}  " + "  ".join(f"{t[:11]:>11}" for t in techs))
    for day, d in sorted(by_day.items()):
        total = d.get("Generación") or sum(d.values())
        shares = "  ".join(f"{100 * d.get(t, 0) / total:10.1f}%" for t in techs)
        print(f"  {day:<10} {total / 1000:9.1f}  {shares}")
    renewable = sum(d.get(t, 0) for d in by_day.values() for t in ("Solar", "Eólicas", "Hidráulico", "Geotérmicas"))
    total_all = sum(d.get("Generación") or 0 for d in by_day.values())
    if total_all:
        print(f"\n  Solar + wind + hydro + geothermal: {100 * renewable / total_all:.1f}% of {total_all / 1000:,.0f} GWh")
else:
    by_bus = defaultdict(list)
    for r in rows:
        by_bus[(r["date"], r["name"])].append(r)
    print(f"Marginal cost (preliminary, online) at '{arguments['filter']}': {len(rows)} intervals")
    for (day, name), items in sorted(by_bus.items()):
        lo = min(items, key=lambda r: r["value"])
        hi = max(items, key=lambda r: r["value"])
        avg = sum(r["value"] for r in items) / len(items)
        first, last = items[0]["localDateTime"][11:], items[-1]["localDateTime"][11:]
        print(f"\n  {day}  {name}  ({len(items)} intervals {first}-{last})")
        print(f"    average {avg:.2f} USD/MWh ({avg * items[0]['costClpKwh'] / items[0]['value']:.2f} CLP/kWh)"
              if items[0]["value"] else f"    average {avg:.2f} USD/MWh")
        print(f"    min {lo['value']:.2f} at {lo['localDateTime'][11:]}   max {hi['value']:.2f} at {hi['localDateTime'][11:]}")

for w in data.get("warnings", []):
    print(f"Note: {w}")
if mode == "costos" and data.get("stopReason") == "maxPages" and not key:
    print("Note: with the shared quota each call reads one page (the first intervals of the day, all buses).\n"
          "      Set BETTERLLAMA_CEN_KEY to your free SIP key for up to 5 pages per call.")
print(f"\n{data.get('attribution', '')}")
