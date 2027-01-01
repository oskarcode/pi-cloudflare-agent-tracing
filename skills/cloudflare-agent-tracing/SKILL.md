---
name: cloudflare-agent-tracing
description: Investigate instrumented Pi Durable applications on Cloudflare using Workers observability, Pi telemetry, Durable Object evidence, model usage, and bounded fulfillment evaluation. Use for traces, health, incidents, latency, model cost, errors, recovery, or whether an agent fulfilled a request.
compatibility: Requires Node.js 22+, the pi-cloudflare-agent-tracing runtime dependency wired into every production Harness.open(), Workers tracing enabled, and Cloudflare available through the official MCP.
metadata:
  author: oskarcode
  version: "0.7.0"
---

# Cloudflare agent tracing

Investigate from evidence. Never mutate Cloudflare resources, deploy code, alter Durable Object state, or expose private conversation content.

Resolve relative paths in this skill against the directory containing this `SKILL.md`, not the current project.

## Inputs

Treat the arguments as one target plus optional controls. A target can be a Worker, request/Ray/trace/submission/task/conversation ID, deployment, or bounded time range. `--html` requests a saved human-review bundle. `--scope turn|thread|service` overrides automatic scope selection. If the target is ambiguous, profile the local project before asking one focused question.

Infer one report scope:

- **turn** — one request, trace, submission, or task and its nested Pi work;
- **thread** — related turns for one conversation;
- **service** — one Worker or deployment over a bounded time window.

Use the narrowest scope supported by exact identifiers. A Worker plus time range is `service`; a conversation is `thread`; request, Ray, trace, submission, and task IDs are `turn`. Never make the user choose separate health, cost, evaluation, or incident modes.

## Start locally

1. Run `node <skill-directory>/scripts/project-profile.mjs --cwd <project-directory>`.
2. If the profiler reports multiple Wrangler configurations, select the relevant one from the user's target or ask one focused question. Re-run with `--config <path>` when needed.
3. Require `instrumentation.ready: true`. The source heuristic skips tests and `benchmarks/`; verify the selected production entrypoint. This means the application depends on `pi-cloudflare-agent-tracing`, Workers observability and traces are enabled, and every discovered production `Harness.open()` passes `telemetry`.
4. If instrumentation is not ready, stop before production analysis. Report the missing requirements and point to the package's required Worker setup. Platform-only traces are not a substitute for Pi telemetry.
5. Read only the selected Wrangler configuration, relevant composition root, and installed Pi versions as needed.
6. Use the Cloudflare MCP namespace. Read its namespace instructions before querying unfamiliar tools.
7. Search the Cloudflare OpenAPI schema before an unfamiliar API call.
8. Use Cloudflare GET requests by default. For generic Workers telemetry, the extension also permits explicit POST requests only to `/workers/observability/telemetry/keys`, `/values`, and `/query`; Cloudflare defines these POST endpoints as read-only queries. Every other POST and all PUT, PATCH, and DELETE requests remain blocked.

## Evidence order

Use the cheapest authoritative source first:

1. Local source and selected Wrangler configuration.
2. Worker identity, current deployment/version, bindings, routes, and observability settings.
3. Workers logs and traces for the requested bounded time range.
4. AI Gateway, provider, or Pi usage telemetry when available.
5. Bounded authorized application diagnostics only when infrastructure evidence cannot answer the question.
6. Documentation search for API semantics or known limitations.

Do not infer that a missing span means success or failure. Sampling, retention, deployment changes, missing instrumentation, authorization, and late ingestion can all create gaps.

### Generic Workers telemetry

Cloudflare Agent Traces may not classify vendor-neutral Pi custom spans. After the Agent Traces check, use the generic Workers Observability telemetry endpoints when Pi spans are missing:

1. For known Pi telemetry, skip broad key discovery and run one primary `telemetry/query` against the `otel` dataset, exact service, exact window, and `name starts_with "pi."`. Use `dry: true` and a limit no greater than 500.
2. Sanitize inside the Cloudflare execution before returning events. Return only span IDs and hierarchy, timing, status, deployment/service identity, submission/conversation/task IDs, phase/outcome, model/usage/cost, tool identity, bounded event names, and stable `settlement.*` attributes.
3. If an unfamiliar field is required, call `telemetry/keys` with a narrow `keyNeedle`; never list the full key catalog. Call `telemetry/values` only for a named safe identity field such as service, span name, deployment, outcome, or trigger.
4. After discovering an exact trace or submission, make at most one narrow follow-up query for supporting Worker, Durable Object, or binding evidence. Normalize locally rather than repeating the service-window query.
5. Record query statistics when returned. If rows or bytes scanned are unexpectedly high, narrow by trace, span name, deployment, submission, or a smaller interval instead of increasing the limit.
6. Separate interactive request and Pi execution spans from alarms, scheduled work, notification delivery, catalog RPC, and maintenance before calculating service latency or failure rates.

For broad windows use the evaluation export's `investigateWindow` with an authorized read-only page callback when available. At most seven queries, half-open time slices, no overlapping parent totals. Report the retained intervals and any remaining caps. Report `cacheReadSharePct` (writes included in denominator) separately from the legacy hit rate. Attribute a nested submission only from an explicit same-object caller link. Do not add nested model and tool time to infer wall time.

Treat these POST requests as read-only evidence retrieval. Do not create or update saved queries. Never return source objects wholesale. Apply a strict allowlist and discard all fields containing `header`, `cookie`, `authorization`, `jwt`, `message`, `prompt`, `completion`, `argument`, `result`, `content`, `attachment`, `email`, or `token` unless the field is an explicitly safe numeric usage count.

## Correlation

Prefer exact joins in this order: trace ID, Ray ID, deployment/version ID, request ID, Pi submission ID, task ID, conversation ID, then a narrow timestamp window. Label every temporal join as an inference.

For Dynamic Workers, inspect dispatcher and dispatched Worker separately and verify propagation. For Durable Objects, inspect RPC/invocation evidence and bounded application diagnostics. Never invent or expose arbitrary remote SQL or transcript endpoints.

## Unified trace analysis

The detailed JSON evidence is primarily for a coding agent. Preserve every safe identifier, timing, status, relationship, model/tool name, bounded event, and infrastructure operation that can help troubleshoot, evaluate, or improve the agent. Do not discard high-cardinality evidence merely because it is too technical for the human view; keep it out of metric dimensions when appropriate.

Produce one report from the same correlated evidence. Every report includes the sections below when evidence exists and marks unavailable sections explicitly.

### Agent runs and behavior

Make detected agent runs the primary unit. For each run, correlate submission, conversation, tasks, phases, model requests, tool calls, application effects, committed entries, settlement, recovery, and linked Cloudflare invocations. Service reports summarize agent runs before alarms, maintenance, catalog RPC, notifications, or other platform work.

Translate telemetry into observable agent behavior using bounded project evidence:

- registered Pi tasks, phases, tools, and their descriptions;
- configured runtime, Kind, skill registry, and scoped skill metadata;
- explicit application effect and authorization events;
- relevant architecture documentation and composition source.

Use friendly labels such as “Instagram Reels research” only when source or telemetry establishes that meaning. Otherwise retain the technical name. Never infer hidden reasoning from a model call or tool choice.

Classify each fact as `observed`, `verified`, `derived`, `inferred`, `missing`, or `indeterminate`. Keep exact evidence IDs. A skill being configured or available is not proof that it was selected or applied; report skill use only from an explicit command, selection event, injected runtime evidence, or another exact project-owned signal.

Reconstruct edge request, Worker, Durable Object/RPC, Pi submission or task, model calls, tools/subrequests, storage/commit, recovery, and streaming. Preserve parent-child relationships; label timestamp-only joins as inferences.

### Reliability and performance

Measure outcomes, exceptions, cancellations, latency, CPU/wall time, deployment boundaries, authorization failures, task faults, retries, recovery, and alarm gaps. Distinguish successful Pi Durable recovery from terminal failure and identify the largest evidenced bottleneck.

### Usage and cost

Use provider- or Pi-reported tokens and `cost.total` when present. Label catalog estimates separately. Never present a precise total from sampled or incomplete telemetry.

### Agent-specific behavior

For model activity, retain purpose when evidenced, provider, API, model, reasoning level, stop reason, first-chunk and total duration, token categories, cache usage, cost, response ID, content-block shape, retry/fallback, and status.

For tools, retain technical and source-grounded friendly names, purpose, authorization decision, task/call IDs, timing, replay/retry, bounded outcome, and verified effect. Never retain arguments or results.

For skills, distinguish `available`, `requested`, `selected`, `injected`, `observed`, and `fulfilled`. Do not promote availability to use.

For durable effects, prefer explicit bounded application evidence such as `gadget_revision_created`, `notification_scheduled`, or `campaign_report_saved`. A binding call proves infrastructure activity, not business success. Label effects as verified only after commit/read-back evidence.

### Outcome and fulfillment

Tracing cannot establish semantic fulfillment by itself. For an exact turn with normalized evidence, run:

```bash
node <skill-directory>/scripts/evaluate.mjs /tmp/agent-evaluation.json
```

For telemetry alone pass the same script a JSON object with `events` (at most 500 sanitized nested Workers OTEL events) and `truncated`. Use its shared evaluation findings before requesting more detail. A successful span or admission is not settlement. Report coverage and candidate repeats separately from verified effects. Compare matched windows via the package's `compareEvaluations` export; missing evidence is not success or permission to change anything.

Use `references/evaluation-input.example.json` as the content-free contract. Check settlement, final committed answer, required tools, required durable effects, explicit constraints, and terminal failures. Only use semantic evidence when the user authorized content inspection and an existing authorized application path provides it. Otherwise report `indeterminate` when appropriate.

### Anomalies and improvements

Explain errors, retries, recovery, user impact, and prioritized evidence-linked improvements. Do not perform repairs. An ordinary successful trace still includes a short anomaly section stating what was checked.

## Optional application evidence

This package deliberately has no project-specific transcript reader. If the target project already provides a narrow, authorized diagnostic export, keep its raw output in `/tmp`, summarize it immediately, and delete it after use.

For Pi Durable-shaped context exports, use:

```bash
node <skill-directory>/scripts/summarize-session-context.mjs /tmp/session-context.json
```

The summarizer removes transcript text, thinking, tool arguments, and tool results. Do not save raw private content in reports.

If no authorized diagnostic path exists, do not create one during an investigation. Report fulfillment as `indeterminate` when infrastructure evidence is insufficient.

## Cloudflare query rules

- Bound every time range and page count. The extension requires inline millisecond `from`/`to` bounds no more than seven days apart, an exact `$metadata.service` filter, explicit datasets and filters, and literal limits from 1 through 500.
- Every `telemetry/query` must set `dry: true`; `query` and `values` must include `timeframe`.
- Query known Pi span fields directly. Use a narrow `keyNeedle` before selecting unfamiliar fields; never request the full key catalog.
- Select only fields needed for the report. Prefer span names, IDs, timing, status, service, deployment, and bounded Pi attributes.
- Sanitize telemetry inside `cloudflare_execute`; never return raw event source objects or broad event output.
- Stop on authorization errors and state the missing permission.
- Use GET by default. POST is permitted only for `/accounts/{account_id}/workers/observability/telemetry/keys`, `/values`, and `/query`; these calls must remain temporary read-only queries and must not invoke saved-query or mutation endpoints.
- Never use PUT, PATCH, DELETE, or any other POST endpoint.
- Do not expose tokens, headers, emails, prompts, completions, tool arguments/results, or attachment contents.

## Output contract

Return a user-friendly interpretation backed by a detailed machine-readable report:

1. **Verdict and confidence**
2. **Agent behavior summary** — one result per detected run
3. **Behavior timeline** — request, skill/guidance, AI generation, tools, effects, settlement, and recovery
4. **Skills and capabilities** — availability and observed use kept distinct
5. **Model and tool behavior** — purpose, status, timing, usage, authorization, and effects
6. **Fulfillment** — `fulfilled`, `partial`, `not_fulfilled`, or `indeterminate`
7. **Failures, recovery, and recommendations**
8. **Interactive latency and cost** — background/platform work separate
9. **Scope and durable evidence** — bounded and authorized
10. **Technical evidence and limitations** — IDs, queries, platform spans, sampling gaps, and unavailable sources

The JSON is the coding agent’s authoritative evidence artifact. The Markdown and HTML explain that evidence to a user. Preserve detailed safe evidence in JSON even when the human view summarizes it.

Distinguish observations from hypotheses. Every conclusion must name its evidence. Local source inspection alone is not production verification.

Always return the concise report in the conversation. When the command includes `--html`, or the user asks to save the report:

1. Create `.pi/agent-tracing-reports/` under the target project.
2. Use one collision-resistant basename: `<UTC timestamp>-pi-trace-<safe target slug>`.
3. Write the concise Markdown report to `<basename>.md`.
4. Write normalized, content-free JSON to `<basename>.json` using `references/report.example.json` as the schema example. Use `schemaVersion: 2`, `kind: "pi-agent-trace"`, and the resolved `scope.level`. Populate `agentRuns`, `behaviorTimeline`, `skills`, `modelCalls`, `toolCalls`, and `effects` when evidence supports them. Omit unavailable sections rather than inventing values.
5. Render the standalone HTML report:

```bash
node <skill-directory>/scripts/render-report.mjs \
  <project>/.pi/agent-tracing-reports/<basename>.json \
  --out <project>/.pi/agent-tracing-reports/<basename>.html
```

6. Return all three paths and state that the HTML contains the same bounded evidence, not additional private data.

The HTML renderer leads with agent behavior, AI generation, skills, tools, verified business effects, settlement, and recommendations. Infrastructure scope and raw evidence appear later as supporting technical detail. It is printable, embeds no remote assets, applies a restrictive content security policy, and escapes all report values. Never put prompts, answers, thinking, tool arguments/results, credentials, headers, attachment contents, or raw transcript text in any report format. Recommend ignoring `.pi/agent-tracing-reports/` in Git.
