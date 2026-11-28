// Latin American public procurement via the Better Llama MCP server (no API keys needed).
// - Colombia: SECOP II signed contracts (colombia_secop_search, datos.gov.co, CC BY-SA 4.0)
// - Peru: SEACE processes (peru_public_procurement_search, OECE open data in OCDS via the
//   Open Contracting Partnership Data Registry, CC BY 4.0; monthly snapshot, the last
//   4-8 weeks are not there yet). Awarded suppliers are companies only (RUC 20).
// Usage: node compras_publicas.mjs [co|pe ...] [--q text]   (default: both, query "software")
//        node compras_publicas.mjs pe --q computadoras
import { MCPClient, toolJson } from "./mcp_http.mjs";

const argv = process.argv.slice(2);
const qi = argv.indexOf("--q");
const query = qi >= 0 ? argv.splice(qi, 2)[1] : "software";
const wanted = new Set(argv.map((a) => a.toLowerCase()));
const want = (c) => wanted.size === 0 || wanted.has(c);
const money = (cur, v) => (v == null ? "-" : `${cur} ${Number(v).toLocaleString("en-US", { maximumFractionDigits: 0 })}`);

const client = new MCPClient();
await client.initialize();

if (want("co")) {
  const data = toolJson(await client.callTool("colombia_secop_search", {
    dataset: "contratos", query, maxItems: 3,
  }));
  console.log(`Colombia - SECOP II contracts (colombia_secop_search), "${query}": ${data.count} shown`);
  for (const r of data.results ?? []) {
    const date = (r.fecha_firma ?? r.fecha_publicacion ?? "").slice(0, 10);
    console.log(`  ${date}  ${money("COP", r.valor_contrato ?? r.precio_base)}  ${r.entidad?.nombre ?? ""}`);
    console.log(`    ${(r.objeto ?? r.nombre ?? "").slice(0, 120)}`);
    if (r.proveedor) console.log(`    Supplier: ${r.proveedor.nombre} (NIT ${r.proveedor.nit})`);
  }
  for (const w of data.warnings ?? []) console.log(`  Note: ${w}`);
  console.log(`  ${data.attribution ?? ""}`);
}

if (want("pe")) {
  const data = toolJson(await client.callTool("peru_public_procurement_search", {
    query, maxItems: 3,
  }));
  console.log(`\nPeru - SEACE processes (peru_public_procurement_search), "${query}": ${data.count} shown`);
  for (const p of data.results ?? []) {
    console.log(`  ${p.fechaPublicacion}  ${money("S/", p.valorReferencial)}  [${p.categoria}] ${p.entidad} (${p.region})`);
    console.log(`    ${(p.objeto ?? "").slice(0, 120)}`);
    if (p.adjudicatarios?.length) {
      const who = p.adjudicatarios.map((a) => `${a.name} (RUC ${a.ruc})`).join(", ");
      console.log(`    Bidders: ${p.postores ?? "-"}  Awarded: ${money("S/", p.montoAdjudicado)} to ${who}`);
    }
  }
  for (const w of data.warnings ?? []) console.log(`  Note: ${w}`);
  console.log(`  ${data.attribution ?? ""}`);
}
