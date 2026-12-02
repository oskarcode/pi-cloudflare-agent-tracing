#!/usr/bin/env node
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, extname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const REPORT_KIND = "pi-agent-trace";
const SCOPE_LEVELS = new Set(["turn", "thread", "service"]);
const MAX_INPUT_BYTES = 2_000_000;

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    const { input, output } = parseArguments(process.argv.slice(2));
    const source = await readFile(input, "utf8");
    if (Buffer.byteLength(source) > MAX_INPUT_BYTES) {
      throw new Error(`Report JSON exceeds ${MAX_INPUT_BYTES} bytes`);
    }
    const report = JSON.parse(source);
    const destination = resolve(output ?? replaceExtension(input, ".html"));
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, renderReportHtml(report), "utf8");
    console.log(destination);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}

export function renderReportHtml(report) {
  validateReport(report);
  const scope = asObject(report.scope);
  const level = text(scope.level, "service");
  const verdict = asObject(report.verdict);
  const verdictLabel = text(verdict.label, "Indeterminate");
  const confidence = text(verdict.confidence, "not stated");
  const generatedAt = text(report.generatedAt, new Date().toISOString());
  const title = text(report.title, "Pi agent trace");
  const sections = [
    renderAgentRuns(report.agentRuns),
    renderBehaviorTimeline(report.behaviorTimeline ?? report.requestPath),
    renderSkills(report.skills),
    renderModelCalls(report.modelCalls),
    renderToolCalls(report.toolCalls),
    renderEffects(report.effects),
    renderFulfillment(report.fulfillment),
    renderFailures(report.failures),
    renderRecommendations(report.recommendations),
    renderLatency(report.latency),
    renderCost(report.cost),
    renderMetrics(report.metrics),
    renderDurableState(report.durableState),
    renderScope(report.scope),
    renderEvidence(report.evidence),
    renderLimitations(report.limitations),
  ].filter(Boolean);

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<title>${escapeHtml(title)}</title>
<style>
:root{color-scheme:light dark;--bg:#f5f7fb;--panel:#fff;--ink:#172033;--muted:#5e687c;--line:#dce2ec;--accent:#3157d5;--good:#08795b;--warn:#a15c00;--bad:#b42318;--shadow:0 12px 32px rgba(23,32,51,.08)}
@media(prefers-color-scheme:dark){:root{--bg:#10141d;--panel:#181e29;--ink:#edf1f8;--muted:#aab3c3;--line:#303949;--accent:#8ba6ff;--good:#62d4ad;--warn:#ffc166;--bad:#ff8a82;--shadow:none}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}main{width:min(1120px,calc(100% - 32px));margin:32px auto 64px}.hero,.section{background:var(--panel);border:1px solid var(--line);border-radius:16px;box-shadow:var(--shadow)}.hero{padding:28px}.eyebrow{margin:0 0 6px;color:var(--accent);font-size:12px;font-weight:750;letter-spacing:.09em;text-transform:uppercase}h1{margin:0;font-size:clamp(28px,5vw,46px);line-height:1.1}h2{margin:0;font-size:20px}h3{margin:0 0 5px;font-size:15px}.subtitle{max-width:780px;margin:14px 0 0;color:var(--muted);font-size:16px}.hero-grid,.metric-grid,.scope-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin-top:22px}.stat,.scope-item{padding:14px;border:1px solid var(--line);border-radius:12px;background:color-mix(in srgb,var(--panel) 92%,var(--accent) 8%)}.label{display:block;color:var(--muted);font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase}.value{display:block;margin-top:4px;font-weight:700;overflow-wrap:anywhere}.section{margin-top:18px;padding:22px}.section-head{display:flex;align-items:baseline;justify-content:space-between;gap:14px;margin-bottom:15px}.count{color:var(--muted);font-size:13px}.cards{display:grid;gap:12px}.card{padding:15px;border:1px solid var(--line);border-radius:12px}.card p{margin:6px 0 0;color:var(--muted)}.meta{display:flex;flex-wrap:wrap;gap:7px;margin-top:10px}.chip{display:inline-flex;padding:3px 8px;border:1px solid var(--line);border-radius:999px;color:var(--muted);font-size:12px}.status-good{color:var(--good)}.status-warn{color:var(--warn)}.status-bad{color:var(--bad)}.run{border-left:4px solid var(--accent)}.run-summary{font-size:16px;color:var(--ink)!important}.behavior-kind{color:var(--accent);font-size:11px;font-weight:750;letter-spacing:.06em;text-transform:uppercase}.timeline{position:relative;display:grid;gap:0;margin-left:8px}.timeline:before{content:"";position:absolute;left:7px;top:12px;bottom:12px;width:2px;background:var(--line)}.timeline-item{position:relative;padding:0 0 20px 30px}.timeline-item:last-child{padding-bottom:0}.dot{position:absolute;left:0;top:6px;width:16px;height:16px;border:4px solid var(--panel);border-radius:50%;background:var(--accent);box-shadow:0 0 0 1px var(--line)}table{width:100%;border-collapse:collapse}th,td{padding:10px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top;overflow-wrap:anywhere}th{color:var(--muted);font-size:11px;letter-spacing:.05em;text-transform:uppercase}.table-wrap{overflow-x:auto}details{border:1px solid var(--line);border-radius:10px;padding:10px 12px}details+details{margin-top:8px}summary{cursor:pointer;font-weight:700}.empty{color:var(--muted);font-style:italic}.footer{margin-top:18px;color:var(--muted);font-size:12px;text-align:center}.mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px}.check{font-weight:800}.check.pass{color:var(--good)}.check.fail{color:var(--bad)}
@media print{body{background:#fff;color:#111}main{width:100%;margin:0}.hero,.section{break-inside:avoid;box-shadow:none}.section{margin-top:12px}details{break-inside:avoid}}
</style>
</head>
<body>
<main>
<header class="hero">
<p class="eyebrow">${escapeHtml(level)} · Pi agent trace</p>
<h1>${escapeHtml(title)}</h1>
<p class="subtitle">${escapeHtml(text(verdict.summary, "Evidence-backed report for human review."))}</p>
<div class="hero-grid">
${stat("Verdict", verdictLabel, statusClass(verdictLabel))}
${stat("Confidence", confidence)}
${stat("Generated", formatTimestamp(generatedAt))}
${stat("Schema", text(report.schemaVersion, "1"))}
</div>
</header>
${sections.join("\n")}
<p class="footer">Generated from bounded, content-safe evidence. Re-check source systems before acting on time-sensitive findings.</p>
</main>
</body>
</html>`;
}

export function validateReport(report) {
  if (!report || typeof report !== "object" || Array.isArray(report))
    throw new Error("Report must be a JSON object");
  if (report.kind !== REPORT_KIND) throw new Error(`Report kind must be ${REPORT_KIND}`);
  if (report.schemaVersion !== 2) throw new Error("Unsupported report schemaVersion");
  const level = asObject(report.scope).level;
  if (!SCOPE_LEVELS.has(level))
    throw new Error(`Report scope.level must be one of: ${[...SCOPE_LEVELS].join(", ")}`);
}

function renderScope(scopeValue) {
  const scope = asObject(scopeValue);
  const entries = [
    ["Level", scope.level],
    ["Worker", scope.worker],
    ["Environment", scope.environment],
    ["Deployment", scope.deployment],
    ["Target", scope.target],
    ["Start UTC", scope.startUtc],
    ["End UTC", scope.endUtc],
  ].filter(([, value]) => present(value));
  if (!entries.length) return "";
  return section(
    "Scope",
    `<div class="scope-grid">${entries.map(([label, value]) => `<div class="scope-item"><span class="label">${escapeHtml(label)}</span><span class="value mono">${escapeHtml(text(value))}</span></div>`).join("")}</div>`,
  );
}

function renderMetrics(metrics) {
  if (!Array.isArray(metrics) || metrics.length === 0) return "";
  const cards = metrics
    .slice(0, 50)
    .map((metric) => {
      const item = asObject(metric);
      const value = [text(item.value, "—"), text(item.unit)].filter(Boolean).join(" ");
      return `<div class="stat"><span class="label">${escapeHtml(text(item.label, "Metric"))}</span><span class="value ${statusClass(item.status)}">${escapeHtml(value)}</span>${present(item.detail) ? `<span class="count">${escapeHtml(text(item.detail))}</span>` : ""}</div>`;
    })
    .join("");
  return section("Key metrics", `<div class="metric-grid">${cards}</div>`, metrics.length);
}

function renderAgentRuns(items) {
  if (!Array.isArray(items) || items.length === 0) return "";
  const cards = items
    .slice(0, 100)
    .map((entry) => {
      const item = asObject(entry);
      const identifiers = [
        present(item.submissionId) ? `submission ${text(item.submissionId)}` : "",
        present(item.conversationId) ? `conversation ${text(item.conversationId)}` : "",
        ...array(item.taskIds).map((id) => `task ${text(id)}`),
      ];
      return `<article class="card run"><span class="behavior-kind">Agent run</span><h3>${escapeHtml(text(item.label, item.id ?? "Observed run"))} <span class="${statusClass(item.status)}">${escapeHtml(text(item.status))}</span></h3>${present(item.summary) ? `<p class="run-summary">${escapeHtml(text(item.summary))}</p>` : ""}<div class="meta">${chips([duration(item.durationMs), item.confidence, ...identifiers, ...array(item.evidenceIds)])}</div></article>`;
    })
    .join("");
  return section("Agent behavior summary", `<div class="cards">${cards}</div>`, items.length);
}

function renderBehaviorTimeline(items) {
  if (!Array.isArray(items) || items.length === 0) return "";
  const timeline = items
    .slice(0, 200)
    .map((entry) => {
      const item = asObject(entry);
      return `<div class="timeline-item"><span class="dot"></span><span class="behavior-kind">${escapeHtml(text(item.kind, "agent activity"))}</span><h3>${escapeHtml(text(item.label, item.stage ?? "Observed activity"))} <span class="${statusClass(item.status)}">${escapeHtml(text(item.status))}</span></h3>${present(item.detail) ? `<p>${escapeHtml(text(item.detail))}</p>` : ""}<div class="meta">${chips([item.timestampUtc, duration(item.durationMs), item.provenance, item.confidence, ...array(item.evidenceIds)])}</div></div>`;
    })
    .join("");
  return section("Behavior timeline", `<div class="timeline">${timeline}</div>`, items.length);
}

function renderSkills(items) {
  if (!Array.isArray(items) || items.length === 0) return "";
  return section(
    "Skills and guidance",
    `<div class="cards">${items.slice(0, 100).map((entry) => {
      const item = asObject(entry);
      return `<article class="card"><span class="behavior-kind">${escapeHtml(text(item.state, "observed"))}</span><h3>${escapeHtml(text(item.label, item.id ?? "Skill"))}</h3>${paragraph(item.purpose ?? item.detail)}<div class="meta">${chips([item.scope, item.selectionSource, item.provenance, item.confidence, ...array(item.evidenceIds)])}</div></article>`;
    }).join("")}</div>`,
    items.length,
  );
}

function renderModelCalls(items) {
  if (!Array.isArray(items) || items.length === 0) return "";
  return section(
    "AI generation",
    renderSimpleTable(items, ["purpose", "model", "provider", "stop", "durationMs", "tokens", "cost", "status", "evidenceId"]),
    items.length,
  );
}

function renderToolCalls(items) {
  if (!Array.isArray(items) || items.length === 0) return "";
  return section(
    "Tool behavior",
    renderSimpleTable(items, ["purpose", "tool", "status", "authorization", "durationMs", "effect", "evidenceId"]),
    items.length,
  );
}

function renderEffects(items) {
  if (!Array.isArray(items) || items.length === 0) return "";
  return section(
    "Verified effects",
    renderSimpleTable(items, ["label", "kind", "status", "owner", "verification", "evidenceId"]),
    items.length,
  );
}

function renderFailures(items) {
  if (!Array.isArray(items) || items.length === 0) return "";
  return section(
    "Failures and recovery",
    `<div class="cards">${items
      .slice(0, 100)
      .map((entry) => {
        const item = asObject(entry);
        return `<article class="card"><h3 class="${statusClass(item.severity)}">${escapeHtml(text(item.title, "Failure"))}</h3>${paragraph(item.detail)}${present(item.recovery) ? `<p><strong>Recovery:</strong> ${escapeHtml(text(item.recovery))}</p>` : ""}<div class="meta">${chips([item.severity, item.status, ...array(item.evidenceIds)])}</div></article>`;
      })
      .join("")}</div>`,
    items.length,
  );
}

function renderLatency(value) {
  const latency = asObject(value);
  const metrics = array(latency.metrics);
  if (!present(latency.summary) && metrics.length === 0) return "";
  return section(
    "Latency",
    `${paragraph(latency.summary)}${renderSimpleTable(metrics, ["label", "value", "unit", "source"])}`,
  );
}

function renderCost(value) {
  const cost = asObject(value);
  const items = array(cost.items);
  if (!present(cost.total) && !present(cost.summary) && items.length === 0) return "";
  const overview = `<div class="scope-grid">${[
    ["Total", [text(cost.currency), text(cost.total)].filter(Boolean).join(" ")],
    ["Source", cost.source],
    ["Completeness", cost.completeness],
  ]
    .filter(([, item]) => present(item))
    .map(
      ([label, item]) =>
        `<div class="scope-item"><span class="label">${escapeHtml(label)}</span><span class="value">${escapeHtml(text(item))}</span></div>`,
    )
    .join("")}</div>`;
  return section(
    "Cost",
    `${paragraph(cost.summary)}${overview}${renderSimpleTable(items, ["label", "model", "tokens", "cost", "source"])}`,
  );
}

function renderFulfillment(value) {
  const fulfillment = asObject(value);
  const checks = array(fulfillment.checks);
  if (!present(fulfillment.verdict) && checks.length === 0) return "";
  const header = `<div class="scope-grid">${[
    ["Verdict", fulfillment.verdict],
    ["Score", fulfillment.score],
    ["Semantic evidence", fulfillment.semanticEvidence],
  ]
    .filter(([, item]) => present(item))
    .map(
      ([label, item]) =>
        `<div class="scope-item"><span class="label">${escapeHtml(label)}</span><span class="value ${statusClass(item)}">${escapeHtml(text(item))}</span></div>`,
    )
    .join("")}</div>`;
  const rows = checks.length
    ? `<div class="table-wrap"><table><thead><tr><th>Check</th><th>Result</th><th>Evidence</th></tr></thead><tbody>${checks
        .slice(0, 100)
        .map((entry) => {
          const item = asObject(entry);
          const passed = item.passed === true;
          return `<tr><td>${escapeHtml(text(item.name, "Check"))}</td><td><span class="check ${passed ? "pass" : "fail"}">${passed ? "Passed" : "Failed"}</span></td><td>${escapeHtml(text(item.evidence, "—"))}</td></tr>`;
        })
        .join("")}</tbody></table></div>`
    : "";
  return section("Fulfillment", `${paragraph(fulfillment.summary)}${header}${rows}`);
}

function renderDurableState(items) {
  if (!Array.isArray(items) || items.length === 0) return "";
  return section(
    "Durable state evidence",
    renderSimpleTable(items, ["owner", "record", "status", "summary", "evidenceId"]),
    items.length,
  );
}

function renderRecommendations(items) {
  if (!Array.isArray(items) || items.length === 0) return "";
  return section(
    "Recommendations",
    `<div class="cards">${items
      .slice(0, 100)
      .map((entry, index) => {
        const item = asObject(entry);
        return `<article class="card"><h3>${index + 1}. ${escapeHtml(text(item.title, "Recommendation"))}</h3>${paragraph(item.detail)}<div class="meta">${chips([item.priority, item.owner, item.evidenceId])}</div></article>`;
      })
      .join("")}</div>`,
    items.length,
  );
}

function renderEvidence(items) {
  if (!Array.isArray(items) || items.length === 0) return "";
  const details = items
    .slice(0, 200)
    .map((entry) => {
      const item = asObject(entry);
      return `<details><summary><span class="mono">${escapeHtml(text(item.id, "evidence"))}</span> · ${escapeHtml(text(item.summary, item.type ?? "Evidence"))}</summary>${paragraph(item.detail)}<div class="meta">${chips([item.type, item.source, item.observedAt, item.correlation])}</div>${present(item.limitation) ? `<p><strong>Limitation:</strong> ${escapeHtml(text(item.limitation))}</p>` : ""}</details>`;
    })
    .join("");
  return section("Evidence", details, items.length);
}

function renderLimitations(items) {
  if (!Array.isArray(items) || items.length === 0) return "";
  return section(
    "Limitations",
    `<div class="cards">${items
      .slice(0, 100)
      .map((item) => `<div class="card">${escapeHtml(text(item))}</div>`)
      .join("")}</div>`,
    items.length,
  );
}

function renderSimpleTable(items, keys) {
  if (!items.length) return "";
  return `<div class="table-wrap"><table><thead><tr>${keys.map((key) => `<th>${escapeHtml(titleCase(key))}</th>`).join("")}</tr></thead><tbody>${items
    .slice(0, 100)
    .map((entry) => {
      const item = asObject(entry);
      return `<tr>${keys.map((key) => `<td>${escapeHtml(text(item[key], "—"))}</td>`).join("")}</tr>`;
    })
    .join("")}</tbody></table></div>`;
}

function section(title, body, count) {
  return `<section class="section"><div class="section-head"><h2>${escapeHtml(title)}</h2>${Number.isFinite(count) ? `<span class="count">${count} item${count === 1 ? "" : "s"}</span>` : ""}</div>${body}</section>`;
}

function stat(label, value, className = "") {
  return `<div class="stat"><span class="label">${escapeHtml(label)}</span><span class="value ${className}">${escapeHtml(text(value))}</span></div>`;
}

function paragraph(value) {
  return present(value) ? `<p>${escapeHtml(text(value))}</p>` : "";
}

function chips(values) {
  return values
    .filter(present)
    .map((value) => `<span class="chip">${escapeHtml(text(value))}</span>`)
    .join("");
}

function duration(value) {
  return Number.isFinite(value) ? `${value} ms` : "";
}

function statusClass(value) {
  const normalized = text(value).toLowerCase();
  if (/fulfilled|healthy|success|succeeded|done|recovered|verified|low|complete/.test(normalized))
    return "status-good";
  if (/fail|error|critical|high|not_fulfilled|unhealthy/.test(normalized)) return "status-bad";
  if (/partial|warning|warn|indeterminate|medium|incomplete|cancel/.test(normalized))
    return "status-warn";
  return "";
}

function formatTimestamp(value) {
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? value
    : date.toISOString().replace("T", " ").replace(".000Z", " UTC");
}

function parseArguments(args) {
  const input = args[0];
  if (!input || input === "--help")
    throw new Error("Usage: node render-report.mjs <report.json> [--out <report.html>]");
  const outIndex = args.indexOf("--out");
  if (outIndex >= 0 && !args[outIndex + 1]) throw new Error("--out requires a path");
  return { input: resolve(input), output: outIndex >= 0 ? args[outIndex + 1] : undefined };
}

function replaceExtension(path, extension) {
  const current = extname(path);
  return current ? path.slice(0, -current.length) + extension : path + extension;
}

function asObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function array(value) {
  return Array.isArray(value) ? value : [];
}

function present(value) {
  return value !== undefined && value !== null && text(value).trim() !== "";
}

function text(value, fallback = "") {
  if (value === undefined || value === null) return fallback;
  if (typeof value === "string") return value;
  if (["number", "boolean", "bigint"].includes(typeof value)) return String(value);
  return fallback;
}

function escapeHtml(value) {
  return text(value).replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character],
  );
}

function titleCase(value) {
  return value.replace(/([A-Z])/g, " $1").replace(/^./, (character) => character.toUpperCase());
}
