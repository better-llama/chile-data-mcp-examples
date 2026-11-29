// Chile Official Gazette (Diario Oficial) via the Better Llama MCP server
// (tool: search_chile_official_gazette). Each result has its CVE, the official PDF and
// attribution; judicial publications and trademarks are excluded. No key.
//
// Usage: node diario_oficial.mjs                          # new companies, last weekday
//        node diario_oficial.mjs sociedades Acciones      # only SpA (sociedades por acciones)
//        node diario_oficial.mjs normas 2026-11-27        # general rules of a date
//        node diario_oficial.mjs buscar "energia electrica" 2026-11-23 2026-11-27
import { MCPClient, toolJson } from "./mcp_http.mjs";

const [mode = "sociedades", a, b, c] = process.argv.slice(2);
const chileDate = (d) => d.toLocaleDateString("en-CA", { timeZone: "America/Santiago" });
// Last Monday-Friday before today (Chile time): the gazette is published on weekdays.
let d = new Date(Date.now() - 86_400_000);
while ([0, 6].includes(new Date(chileDate(d) + "T12:00:00Z").getUTCDay())) d = new Date(d - 86_400_000);
const lastWeekday = chileDate(d);

const args = { maxItems: 10 };
if (mode === "sociedades") {
  Object.assign(args, { fromDate: lastWeekday, toDate: lastWeekday, sections: ["empresas"], empresaActs: ["CONSTITUCIÓN"] });
  if (a) args.companyTypes = [a]; // "Acciones", "Responsabilidad Limitada", "Anónimas"...
} else if (mode === "normas") {
  Object.assign(args, { fromDate: a ?? lastWeekday, toDate: a ?? lastWeekday, sections: ["normas_generales"] });
} else if (mode === "buscar" && a) {
  Object.assign(args, { keywords: a.split(/\s+/), fromDate: b ?? lastWeekday, toDate: c ?? b ?? lastWeekday });
} else {
  console.error('Usage: node diario_oficial.mjs [sociedades [type] | normas [date] | buscar "words" [from] [to]]');
  process.exit(1);
}

const client = new MCPClient();
await client.initialize();
const data = toolJson(await client.callTool("search_chile_official_gazette", args));
if (typeof data === "string" || data.error) throw new Error(data.error ?? data);

// Sole-proprietor companies (E.I.R.L.) usually carry a person's name: skipped unless asked for.
const askedIndividual = (args.companyTypes ?? []).some((t) => /individual/i.test(t));
const rows = data.results.filter((p) => askedIndividual || !/Individual/.test(p.category ?? ""));
console.log(`Diario Oficial, ${mode} (${args.fromDate}..${args.toDate}): ${rows.length} shown`);
for (const p of rows) {
  console.log(`\n  ${p.date}  ed. ${p.edition}  ${p.section} / ${p.group ?? ""}`);
  console.log(`  ${p.redacted ? "[redacted]" : p.title.trim().slice(0, 150)}`);
  console.log(`  CVE ${p.cve}  ${p.pdfUrl}`);
}
if (rows.length < data.results.length) console.log(`\n(${data.results.length - rows.length} E.I.R.L. not shown)`);
for (const w of data.warnings ?? []) console.log(`Note: ${w}`);
console.log(`\n${data.attribution ?? ""}`);
