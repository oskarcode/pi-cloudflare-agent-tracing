---
name: cloudflare-agent-tracing
description: Investigate instrumented Pi Durable applications on Cloudflare using Workers observability, Pi telemetry, Durable Object evidence, model usage, and bounded fulfillment evaluation. Use for traces, health, incidents, latency, model cost, errors, recovery, or whether an agent fulfilled a request.
compatibility: Requires Node.js 22+, the pi-cloudflare-agent-tracing runtime dependency wired into every production Harness.open(), Workers tracing enabled, and Cloudflare available through the official MCP.
metadata:
  author: oskarcode
  version: "0.3.0"
---

# Cloudflare agent tracing

Investigate from evidence. Never mutate Cloudflare resources, deploy code, alter Durable Object state, or expose private conversation content.

Resolve relative paths in this skill against the directory containing this `SKILL.md`, not the current project.

## Inputs

Interpret the first argument as one of `trace`, `health`, `cost`, `evaluate`, or `incident`. The rest identifies a Worker, request/Ray/trace/conversation/submission ID, deployment, or bounded time range. `--html` requests a saved human-review bundle and is not part of the target. If the target is ambiguous, profile the local project before asking one focused question.

## Start locally

1. Run `node <skill-directory>/scripts/project-profile.mjs --cwd <project-directory>`.
2. If the profiler reports multiple Wrangler configurations, select the relevant one from the user's target or ask one focused question. Re-run with `--config <path>` when needed.
3. Require `instrumentation.ready: true`. This means the application depends on `pi-cloudflare-agent-tracing`, Workers observability and traces are enabled, and every discovered production `Harness.open()` passes `telemetry`.
4. If instrumentation is not ready, stop before production analysis. Report the missing requirements and point to the package's required Worker setup. Platform-only traces are not a substitute for Pi telemetry.
5. Read only the selected Wrangler configuration, relevant composition root, and installed Pi versions as needed.
6. Use the Cloudflare MCP namespace. Read its namespace instructions before querying unfamiliar tools.
7. Search the Cloudflare OpenAPI schema before an unfamiliar API call.
8. Use only Cloudflare GET requests. The extension blocks `cloudflare_execute` unless all statically visible requests are explicit GETs.

## Evidence order

Use the cheapest authoritative source first:

1. Local source and selected Wrangler configuration.
2. Worker identity, current deployment/version, bindings, routes, and observability settings.
3. Workers logs and traces for the requested bounded time range.
4. AI Gateway, provider, or Pi usage telemetry when available.
5. Bounded authorized application diagnostics only when infrastructure evidence cannot answer the question.
6. Documentation search for API semantics or known limitations.

Do not infer that a missing span means success or failure. Sampling, retention, deployment changes, missing instrumentation, authorization, and late ingestion can all create gaps.

## Correlation

Prefer exact joins in this order: trace ID, Ray ID, deployment/version ID, request ID, Pi submission ID, task ID, conversation ID, then a narrow timestamp window. Label every temporal join as an inference.

For Dynamic Workers, inspect dispatcher and dispatched Worker separately and verify propagation. For Durable Objects, inspect RPC/invocation evidence and bounded application diagnostics. Never invent or expose arbitrary remote SQL or transcript endpoints.

## Modes

### Trace

Reconstruct only evidence-backed stages: edge request, Worker, Durable Object/RPC, Pi submission or task, model call, tools/subrequests, storage/commit, and streaming. Mark absent stages as unavailable.

### Health

Measure outcomes, exceptions, cancellations, latency, CPU/wall time, deployment boundaries, authorization failures, task faults, retries, recovery, and alarm gaps. Distinguish successful Pi Durable recovery from terminal failure.

### Cost

Use provider- or Pi-reported token and `cost.total` data when present. Label catalog estimates separately. Never present a precise total from sampled or incomplete telemetry.

### Evaluate

Tracing cannot establish semantic fulfillment by itself. Normalize deterministic evidence and run:

```bash
node <skill-directory>/scripts/evaluate.mjs /tmp/agent-evaluation.json
```

Use `references/evaluation-input.example.json` as the content-free contract. Check:

- submission settled `done`, not `unanswered`;
- final committed answer exists;
- required tools succeeded;
- required durable side effects exist;
- explicit constraints were met;
- no terminal failure invalidated the outcome.

Only use semantic evidence when the user authorized content inspection and an existing authorized application path provides it. If semantic evidence is unavailable, return `indeterminate` when appropriate.

### Incident

Combine bounded trace and health evidence into a timeline, impact statement, recovery assessment, and prioritized recommendations. Do not perform repairs.

## Optional application evidence

This package deliberately has no project-specific transcript reader. If the target project already provides a narrow, authorized diagnostic export, keep its raw output in `/tmp`, summarize it immediately, and delete it after use.

For Pi Durable-shaped context exports, use:

```bash
node <skill-directory>/scripts/summarize-session-context.mjs /tmp/session-context.json
```

The summarizer removes transcript text, thinking, tool arguments, and tool results. Do not save raw private content in reports.

If no authorized diagnostic path exists, do not create one during an investigation. Report fulfillment as `indeterminate` when infrastructure evidence is insufficient.

## Cloudflare query rules

- Bound every time range and page count.
- Query observability keys before selecting unfamiliar fields.
- Select only fields needed for the report.
- Avoid broad event output that may include request headers or private payloads.
- Stop on authorization errors and state the missing permission.
- Do not use POST, PUT, PATCH, or DELETE.
- Do not expose tokens, headers, emails, prompts, completions, tool arguments/results, or attachment contents.

## Output contract

Return a concise report with:

1. **Verdict and confidence**
2. **Scope** — Worker, environment, deployment, exact UTC time range
3. **Request path** — evidence-backed stages only
4. **Failures and recovery**
5. **Latency**
6. **Cost**
7. **Fulfillment** — `fulfilled`, `partial`, `not_fulfilled`, or `indeterminate`
8. **Durable state evidence** — bounded and authorized
9. **Recommendations** — prioritized; no automatic mutations
10. **Evidence and limitations** — IDs, queries, sampling gaps, unavailable sources

Distinguish observations from hypotheses. Every conclusion must name its evidence. Local source inspection alone is not production verification.

Always return the concise report in the conversation. When the command includes `--html`, or the user asks to save the report:

1. Create `.pi/agent-tracing-reports/` under the target project.
2. Use one collision-resistant basename: `<UTC timestamp>-<mode>-<safe target slug>`.
3. Write the concise Markdown report to `<basename>.md`.
4. Write normalized, content-free JSON to `<basename>.json` using `references/report.example.json` as the schema example. Use `schemaVersion: 1` and the current mode. Omit unavailable sections rather than inventing values.
5. Render the standalone HTML report:

```bash
node <skill-directory>/scripts/render-report.mjs \
  <project>/.pi/agent-tracing-reports/<basename>.json \
  --out <project>/.pi/agent-tracing-reports/<basename>.html
```

6. Return all three paths and state that the HTML contains the same bounded evidence, not additional private data.

The HTML renderer supports every report mode, is printable, embeds no remote assets, applies a restrictive content security policy, and escapes all report values. Never put prompts, answers, thinking, tool arguments/results, credentials, headers, attachment contents, or raw transcript text in any report format. Recommend ignoring `.pi/agent-tracing-reports/` in Git.
