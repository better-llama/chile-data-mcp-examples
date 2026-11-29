// Chile electricity generation mix via the Better Llama MCP server
// (tool: get_chile_electricity_market, dataset generacion_diaria). Data: Coordinador
// Eléctrico Nacional, Sistema de Información Pública (SIP). No key (shared quota of
// 60 requests/hour); set BETTERLLAMA_CEN_KEY to send your own free SIP key (X-CEN-Key).
//
// Usage: node coordinador_electrico.mjs                         # last 7 days
//        node coordinador_electrico.mjs 2026-11-01 2026-11-28   # a range (max 31 days)
import { MCPClient, toolJson } from "./mcp_http.mjs";

const chileDate = (d) => d.toLocaleDateString("en-CA", { timeZone: "America/Santiago" });
const yesterday = chileDate(new Date(Date.now() - 86_400_000));
const [from = chileDate(new Date(Date.now() - 7 * 86_400_000)), endDate = yesterday] = process.argv.slice(2);

const key = process.env.BETTERLLAMA_CEN_KEY;
const client = new MCPClient(undefined, key ? { "X-CEN-Key": key } : {});
await client.initialize();
const data = toolJson(await client.callTool("get_chile_electricity_market", {
  dataset: "generacion_diaria", startDate: from, endDate, maxItems: 250,
}));
if (typeof data === "string" || data.error) throw new Error(data.error ?? data); // e.g. shared quota busy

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
for (const w of data.warnings ?? []) console.log(`Note: ${w}`);
console.log(`\n${data.attribution ?? ""}`);
