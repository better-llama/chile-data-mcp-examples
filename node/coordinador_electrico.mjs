// Chile electricity market via the Better Llama MCP server (tool: get_chile_electricity_market).
// Data: Coordinador Eléctrico Nacional, Sistema de Información Pública (SIP). No key (shared
// quota of 60 requests/hour); set BETTERLLAMA_CEN_KEY to send your own free SIP key (X-CEN-Key).
//
// Usage: node coordinador_electrico.mjs                                # generation mix, last 7 days
//        node coordinador_electrico.mjs 2026-11-01 2026-11-28          # mix for a range (max 31 days)
//        node coordinador_electrico.mjs costos "quillota 220"          # marginal cost at a bus, yesterday
//        node coordinador_electrico.mjs costos "crucero 220" 2026-11-28
// The bus name (or exact code, e.g. QUILLOTA______220) is resolved by the server and filtered in
// the SIP API, so one request returns the full day (96 quarter-hours) even with the shared quota.
import { MCPClient, toolJson } from "./mcp_http.mjs";

const chileDate = (d) => d.toLocaleDateString("en-CA", { timeZone: "America/Santiago" });
const yesterday = chileDate(new Date(Date.now() - 86_400_000));
const argv = process.argv.slice(2);
const mode = argv[0] === "costos" ? argv.shift() : "mix";

const key = process.env.BETTERLLAMA_CEN_KEY;
const client = new MCPClient(undefined, key ? { "X-CEN-Key": key } : {});
await client.initialize();
const call = async (args) => {
  const data = toolJson(await client.callTool("get_chile_electricity_market", args));
  if (typeof data === "string" || data.error) throw new Error(data.error ?? data); // e.g. shared quota busy
  return data;
};

let data;
if (mode === "mix") {
  const [from = chileDate(new Date(Date.now() - 7 * 86_400_000)), endDate = yesterday] = argv;
  data = await call({ dataset: "generacion_diaria", startDate: from, endDate, maxItems: 250 });
  const techs = ["TOTAL SOLAR", "TOTAL EÓLICAS", "TOTAL HIDRÁULICO", "TOTAL TÉRMICAS", "TOTAL GEOTÉRMICAS", "BESS"];
  const byDay = {};
  for (const r of data.results) (byDay[r.date] ??= {})[r.name] = r.value;
  console.log(`Chile generation by technology, ${from}..${endDate} (share of daily total; BESS = battery discharge)\n`);
  console.log("  date        total GWh  " + techs.map((t) => t.replace("TOTAL ", "").padStart(12)).join(""));
  for (const [day, v] of Object.entries(byDay).sort()) {
    const total = v["TOTAL GENERACIÓN"];
    console.log(`  ${day}  ${(total / 1000).toFixed(1).padStart(9)}  ` +
      techs.map((t) => `${((100 * (v[t] ?? 0)) / total).toFixed(1)}%`.padStart(12)).join(""));
  }
} else {
  const [bus = "quillota 220", date = yesterday] = argv;
  data = await call({ dataset: "costo_marginal_online", filter: bus, startDate: date, endDate: date, maxItems: 200 });
  const queried = data.serverFilter?.queried;
  console.log(`Marginal cost (preliminary, online) at '${bus}' on ${date}: ${data.results.length} intervals` +
    (queried ? `\n  resolved by the API to: ${queried.join(", ")}` : ""));
  const byBus = {};
  for (const r of data.results) (byBus[`${r.name}  [${r.code}]`] ??= []).push(r);
  for (const [label, rows] of Object.entries(byBus)) {
    rows.sort((a, b) => a.localDateTime.localeCompare(b.localDateTime));
    const avg = rows.reduce((s, r) => s + r.value, 0) / rows.length;
    const clp = rows.reduce((s, r) => s + (r.costClpKwh ?? 0), 0) / rows.length;
    const lo = rows.reduce((a, r) => (r.value < a.value ? r : a));
    const hi = rows.reduce((a, r) => (r.value > a.value ? r : a));
    // Cheapest and most expensive hours (average of the quarter-hours in each hour).
    const hours = {};
    for (const r of rows) (hours[r.localDateTime.slice(11, 13)] ??= []).push(r.value);
    const prof = Object.entries(hours).sort(([a], [b]) => a.localeCompare(b)).map(([h, v]) => [h, v.reduce((s, x) => s + x, 0) / v.length]);
    const sorted = [...prof].sort((a, b) => a[1] - b[1]);
    const zero = prof.filter(([, v]) => v === 0).map(([h]) => h);
    console.log(`\n  ${label}  (${rows.length} intervals ${rows[0].localDateTime.slice(11)}-${rows.at(-1).localDateTime.slice(11)})`);
    console.log(`    average ${avg.toFixed(2)} USD/MWh (${clp.toFixed(2)} CLP/kWh)`);
    console.log(`    min ${lo.value.toFixed(2)} at ${lo.localDateTime.slice(11)}   max ${hi.value.toFixed(2)} at ${hi.localDateTime.slice(11)}`);
    if (zero.length) console.log(`    hours at 0 USD/MWh: ${zero.length} (${zero[0]}h-${zero.at(-1)}h)`);
    console.log(`    most expensive hours: ${sorted.slice(-3).reverse().map(([h, v]) => `${h}h ${v.toFixed(2)}`).join(", ")}`);
  }
  if (!data.results.length) console.log("Note: no intervals for that bus and date; try the exact code (e.g. QUILLOTA______220).");
}
for (const w of data.warnings ?? []) console.log(`Note: ${w}`);
console.log(`\n${data.attribution ?? ""}`);
