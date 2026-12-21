// Preview/production smoke: node scripts/smoke.mjs https://iantech-ai.vercel.app
const base = (process.argv[2] || "http://localhost:3000").replace(/\/$/, "");
const checks = [["/api/v1/health",[200,503]],["/api/openapi.json",[200]],["/docs",[200]],["/playground",[200]],["/providers",[200]],["/billing",[200]],["/v1/models",[401,403]]];
let fail = 0;
for (const [path, ok] of checks) {
  try { const r = await fetch(base + path); const pass = ok.includes(r.status); if (!pass) fail++;
    console.log(`${pass ? "PASS" : "FAIL"} ${path} -> ${r.status}`); }
  catch (e) { fail++; console.log(`FAIL ${path} -> ${e.message}`); }
}
process.exit(fail ? 1 : 0);
