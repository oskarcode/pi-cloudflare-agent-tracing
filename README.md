# Pi Cloudflare Agent Tracing

A Pi package and required Worker runtime adapter for content-safe tracing of Pi Durable applications running on Cloudflare.

It adds one command:

```text
/pi-trace [target] [--scope turn|thread|service] [--html]
```

One report combines a Pi-specific agent behavior timeline, skills and guidance, AI generation, tool execution, verified business effects, durable settlement, reliability, latency, usage, cost, fulfillment, recovery, anomalies, and evidence-linked improvements.

The package registers Cloudflare's official MCP server, applies an evidence-first investigation skill, and blocks `cloudflare_execute` unless every statically visible API request is an explicit `GET`.

## What it does

- Profiles `wrangler.jsonc`, `wrangler.json`, and `wrangler.toml` projects.
- Supports a single Worker or a monorepo with multiple Wrangler configurations.
- Discovers `Harness.open()` without assuming a source path.
- Distinguishes Workers platform tracing from custom Pi telemetry.
- Queries deployments, versions, bindings, logs, traces, and bounded metrics.
- Builds machine-readable agent runs from submissions, tasks, phases, model calls, tools, effects, and settlement.
- Translates technical telemetry into source-grounded agent and business behavior without inventing hidden reasoning.
- Distinguishes configured skills from skills explicitly requested, selected, injected, observed, or fulfilled.
- Evaluates deterministic fulfillment from normalized, content-free evidence.
- Summarizes Pi Durable-shaped context exports without transcript or tool content.
- Emits `pi.durable.*` and `pi.ai.*` spans through Cloudflare Workers custom spans.
- Requires the runtime adapter on every production `Harness.open()` before investigations run.

It does **not** deploy, repair state, mutate Cloudflare resources, or create diagnostic endpoints.

## Install

### 1. Install the Pi investigation package

```bash
pi install npm:pi-cloudflare-agent-tracing
```

The `pi-package` keyword makes the published package eligible for discovery in the [Pi package gallery](https://pi.dev/packages).

### 2. Install the required Worker runtime dependency

From every Pi Durable Worker project that will be investigated:

```bash
pnpm add pi-cloudflare-agent-tracing
# or: npm install pi-cloudflare-agent-tracing
```

Enable Workers observability and tracing:

```jsonc
{
  "observability": {
    "enabled": true,
    "traces": { "enabled": true },
  },
}
```

Wire the package into every production `Harness.open()`:

```ts
import { tracing } from "cloudflare:workers";
import { createCloudflareTelemetryContext } from "pi-cloudflare-agent-tracing/cloudflare";

const harness = await Harness.open(
  storage,
  {
    ...harnessOptions,
    telemetry: createCloudflareTelemetryContext(tracing),
  },
  context,
);
```

The profiler requires all three conditions—the dependency, Workers tracing, and `Harness.open()` wiring. Investigation commands stop with setup guidance when any condition is missing because platform traces alone do not provide Pi execution telemetry.

### Try from a local checkout

```bash
pi -e /absolute/path/to/pi-cloudflare-agent-tracing
```

### Install for one project

From the target project:

```bash
pi install --local /absolute/path/to/pi-cloudflare-agent-tracing
```

This writes the package declaration to the target project's `.pi/settings.json`.

### Install for your user

```bash
pi install /absolute/path/to/pi-cloudflare-agent-tracing
```

The same package can be installed from Git:

```bash
pi install git:github.com/oskarcode/pi-cloudflare-agent-tracing@v0.7.0
```

Use a pinned release tag or commit for reproducible investigations.

## Start

Inside Pi:

```text
/reload
/mcp
```

If Cloudflare authentication is required:

```text
/mcp login cloudflare
```

Then run, for example:

```text
/pi-trace
/pi-trace my-worker --since 30m
/pi-trace <ray-or-trace-id>
/pi-trace <submission-or-task-id>
/pi-trace <conversation-id>
/pi-trace my-worker --since 6h --html
```

The target automatically selects the narrowest useful scope: request, Ray, trace, submission, and task identifiers produce a `turn` report; a conversation produces a `thread`; a Worker or deployment plus time range produces a `service` report. Use `--scope` only to override that inference.

Each saved report produces matching `.md`, content-free `.json`, and standalone `.html` files under the target project's `.pi/agent-tracing-reports/`. The JSON preserves rich safe evidence for the coding agent. The printable, responsive, self-contained HTML translates that evidence into agent runs, behavior, skills, AI generation, tools, effects, fulfillment, and recommendations; Cloudflare infrastructure details appear later as supporting evidence.

## How it works

```text
slash command
  → extension dispatches /skill:cloudflare-agent-tracing
  → skill verifies required Pi runtime instrumentation
  → Cloudflare MCP performs bounded GET and read-only telemetry queries
  → optional authorized diagnostics provide durable evidence
  → evaluator produces a content-free verdict
```

The extension and skill have different responsibilities:

- `extensions/cloudflare-agent-tracing.ts` owns executable Pi wiring, command registration, MCP registration, queue behavior, and the read-only gate.
- `skills/cloudflare-agent-tracing/SKILL.md` owns investigation policy, evidence order, privacy rules, and report structure.
- `skills/cloudflare-agent-tracing/scripts/` contains dependency-free local evidence utilities.
- `runtime/` contains the required Worker adapter that forwards Pi telemetry to Cloudflare custom spans.

## Project discovery

The profiler searches up to four directory levels for:

- `wrangler.jsonc`
- `wrangler.json`
- `wrangler.toml`

If exactly one configuration exists, it selects it. A root-level configuration wins when present. If a monorepo has multiple candidates, select one explicitly:

```bash
node skills/cloudflare-agent-tracing/scripts/project-profile.mjs \
  --cwd /path/to/project \
  --config apps/agent/wrangler.jsonc
```

Source discovery is bounded and excludes build output, dependencies, and hidden directories. It searches common TypeScript and JavaScript files for every production `Harness.open()` and reports whether each call passes `telemetry:`. `instrumentation.ready` is true only when the package dependency and Wrangler tracing settings are also present.

The profiler is heuristic setup evidence. A sampled production span remains the runtime proof.

## Fulfillment evaluation

Create normalized evidence using:

```text
skills/cloudflare-agent-tracing/references/evaluation-input.example.json
```

Then run:

```bash
node skills/cloudflare-agent-tracing/scripts/evaluate.mjs /tmp/evidence.json
```

Deterministic evidence checks submission settlement, final answer presence, required tools, required durable effects, constraints, and terminal failures. Semantic evidence is optional; without authorized semantic evidence, a deterministic pass can remain `indeterminate`.

## Agent evidence and human-review reports

Every investigation uses one normalized Pi trace schema. Its detailed JSON is the coding agent's authoritative artifact. `agentRuns`, `behaviorTimeline`, `skills`, `modelCalls`, `toolCalls`, and `effects` retain provenance and evidence IDs. Skill availability is never treated as observed use, and binding activity is never treated as a verified business effect without commit or read-back evidence. See:

```text
skills/cloudflare-agent-tracing/references/report.example.json
```

Render a normalized report directly:

```bash
node skills/cloudflare-agent-tracing/scripts/render-report.mjs \
  path/to/report.json \
  --out path/to/report.html
```

If `--out` is omitted, the renderer writes beside the JSON input with an `.html` extension. The renderer validates schema version 2, `kind: "pi-agent-trace"`, and the resolved `turn`, `thread`, or `service` scope. It caps CLI input at 2 MB, escapes every displayed value, and emits a restrictive content security policy. Unknown JSON fields are not rendered, reducing the risk of accidentally exposing unrelated diagnostic data. The HTML leads with agent behavior and user-facing recommendations, then presents performance, scope, and expandable technical evidence.

Saved reports should remain content-free and should normally be ignored by Git:

```gitignore
.pi/agent-tracing-reports/
```

## Optional application diagnostics

The package intentionally has no project-specific transcript reader. A target application may expose an existing narrow, authorized diagnostic export. Keep raw output in `/tmp`, summarize it locally, and remove it.

For Pi Durable-shaped context JSON:

```bash
node skills/cloudflare-agent-tracing/scripts/summarize-session-context.mjs \
  /tmp/session-context.json
```

The summary retains IDs, roles, tool names/statuses, stop reasons, token counts, and reported cost. It removes text, thinking, tool arguments, and tool results.

## Required Pi telemetry adapter

`pi-cloudflare-agent-tracing/cloudflare` structurally implements Pi's telemetry context over Cloudflare Workers custom spans without importing project packages. It must be passed to every production `Harness.open()`.

Pi Durable emits content-free admission, phase, task, tool, recovery, and commit evidence. Pi AI emits model, timing, usage, and cost evidence when the provider supplies it. The adapter redacts error messages by default. Workers custom spans do not expose native event and link APIs, so bounded events and links are encoded as attributes. Submission-settlement events are also mirrored into stable `settlement.*` attributes so they remain queryable even when indexed event slots are exhausted.

The package never persists a telemetry context in Durable Object state. Cloudflare's `tracing.enterSpan()` uses the active JavaScript async context for request-time nesting; resumed Durable Object work can begin a new trace when no caller span exists.

After integration, verify the adapter under workerd and then prove expected `pi.durable.*` and `pi.ai.*` spans with one bounded, authorized production smoke before relying on the reports.

## Security model

- Cloudflare API work uses GET by default. The only permitted POST requests are Cloudflare's read-only Workers Observability telemetry `keys`, `values`, and `query` endpoints.
- The extension gate requires inline millisecond bounds no more than seven days apart, literal limits of 1–500, an exact service filter, datasets, filters, and `dry: true` for telemetry queries.
- Broad key discovery and raw event output that could expose headers or payloads are prohibited by skill policy; telemetry must be projected through a strict safe-field allowlist inside the Cloudflare execution.
- Reports must not include credentials, prompts, answers, thinking, tool arguments/results, or attachments.
- The extension's static method gate is defense in depth, not a security sandbox.
- Pi extensions execute with the local Pi process's operating-system permissions. Review source before installation.

## Testing

No package installation is required:

```bash
npm test
```

The suite uses Node's built-in test runner and covers extension registration, the exact read-only telemetry POST allowlist, mutation blocking, JSONC/TOML project discovery, evaluation, content summarization, and telemetry adaptation.

## Package layout

```text
extensions/cloudflare-agent-tracing.ts
skills/cloudflare-agent-tracing/SKILL.md
skills/cloudflare-agent-tracing/scripts/
  render-report.mjs
skills/cloudflare-agent-tracing/references/
  report.example.json
runtime/cloudflare-telemetry-context.js
runtime/cloudflare-telemetry-context.d.ts
test/extension.test.mjs
```

## Compatibility

- Node.js 22 or newer
- Pi package loading and extension APIs described by `@earendil-works/pi-coding-agent`
- Cloudflare's official MCP server
- Cloudflare Workers observability for production evidence

Pi Durable provides the task, recovery, model, usage, and durable outcome evidence required by the unified trace report.

## Content-free evaluations (0.6)

```js
import { normalizeEvidence, reconstructTurns, evaluateRuns, compareEvaluations } from "pi-cloudflare-agent-tracing/evaluation";
const spans = normalizeEvidence(events); // ≤500 sanitized Workers OTEL event records
const runs = reconstructTurns(spans);
const report = evaluateRuns(runs, { truncated, readTools: ["read_document"], discoveryTools: ["list_skills"], toolKinds: { read_document: "local", web_search: "remote" } });
const comparison = compareEvaluations(previousReport, report);
```

Use the CLI above with `{ "events": [...], "truncated": false }` for this report, or its original fulfillment evidence input. No Node built-ins, credentials, network or model access in the evaluation export. Supply numeric millisecond timestamps, nested OTEL attributes and content-free events only. Keep intermediate spans and runs internal; report findings contain at most three trace references per rule, not tool arguments, object identities or error messages.

One envelope per trace, joining an alarm's settlement only by an exact, unambiguous Durable Object + submission match. Multiple submissions in one trace are ambiguous rather than guessed. Admission or a successful span never implies settlement. Only explicit Pi `done` and `unanswered` are terminal. Missing outcomes stay unknown. Complete means visible admission, conversation, model, settlement, identifiable tool steps and, for done, an answer ID. It cannot establish full sampling, fulfillment or external effects. Mark truncated input even when individual envelopes look complete. Use equal, adjacent windows and consistent filters/rules; no deltas for partial, empty or capped samples.

Tool phases deduplicate by session, tool and task (falling back to call ID). Local lookups are slow over 300 ms; everything else, including unclassified external tools, over 3 s. Individual faults and missing model attribution surface even without settlement. Ambiguous or unidentified roots produce root findings only, never guessed turn outcomes. Other diagnostics include repeated faults, resumed phases, cache drops, input growth, slow models (>15 s), long traces (>25 s or >8 generations), repeated reads/discovery and repeated successful skill activations with an opaque revision marker. Optional `requiredTools` checks for missing verification only on complete, uncapped envelopes and emits candidates, never a judgment. No configured read list or marker means no corresponding candidate. Different arguments, revisions, freshness requests, lost context and authorization can justify repeats. A suggestion is not permission to act. Semantic fulfillment requires separate authorized evidence; a failed required check can no longer score as fulfilled.

### Broad windows and accounting (0.7)

```js
import { investigateWindow, investigationDetails } from "pi-cloudflare-agent-tracing/evaluation";
const {events, truncated, retrieval} = await investigateWindow(fromMs, toMs, readPage);
const runs = reconstructTurns(normalizeEvidence(events));
const review = { ...evaluateRuns(runs, { truncated }), ...investigationDetails(runs), retrieval };
```

Supply a read-only `readPage(fromMs, toMs)` returning `{events, truncated}` for a half-open interval, with at most 500 content-free events. Keep session aliases stable within one investigation only. The library never opens a connection. It replaces the widest capped interval with its halves until no eligible interval remains or seven reads have been made. It never adds parent counts to child counts. Intervals of one minute or less aren't split. Any remaining truncation or cut to fit the 500-event combined budget stays visible. A failed read fails the investigation. The longest steps and fault examples are bounded, not a census; overlapping step durations aren't wall time.

`cacheMetrics(input, read, write)` exposes both the historical `cacheHitRatePct` (read / (input + read)) and `cacheReadSharePct` (read / (input + read + write)). Totals cover observed spans, including partial roots. Costs exclude unpriced calls and include identified estimates; no priced or estimated calls means null, not a zero bill. Model IDs support the Workers AI `@cf/vendor/model` form without allowing arbitrary @ labels. Only fixed `failure.type` codes are accepted, not raw exception text.

Input/continue submissions can describe a caller via the first Pi link to a unique tool phase on the same known object. Caller links never merge traces or settle a parent. The project profiler skips non-production `benchmarks/` just like tests. It is a heuristic; verify production wiring at the actual entrypoint.
