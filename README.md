# Pi Cloudflare Agent Tracing

A dependency-free Pi package for read-only investigation of Pi Durable and other agent applications running on Cloudflare.

It adds:

```text
/agent-trace
/agent-health
/agent-cost
/agent-eval
/agent-incident
```

The package registers Cloudflare's official MCP server, applies an evidence-first investigation skill, and blocks `cloudflare_execute` unless every statically visible API request is an explicit `GET`.

## What it does

- Profiles `wrangler.jsonc`, `wrangler.json`, and `wrangler.toml` projects.
- Supports a single Worker or a monorepo with multiple Wrangler configurations.
- Discovers `Harness.open()` without assuming a source path.
- Distinguishes Workers platform tracing from custom Pi telemetry.
- Queries deployments, versions, bindings, logs, traces, and bounded metrics.
- Evaluates deterministic fulfillment from normalized, content-free evidence.
- Summarizes Pi Durable-shaped context exports without transcript or tool content.
- Includes an optional Cloudflare custom-span adapter for future runtime integration.

It does **not** deploy, repair state, mutate Cloudflare resources, or create diagnostic endpoints.

## Install

### Install from npm

```bash
pi install npm:pi-cloudflare-agent-tracing
```

The `pi-package` keyword makes the published package eligible for discovery in the [Pi package gallery](https://pi.dev/packages).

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
pi install git:github.com/oskarcode/pi-cloudflare-agent-tracing@v0.2.0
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
/agent-health
/agent-trace my-worker last 30m
/agent-cost my-worker last 24h
/agent-eval submission 42
/agent-incident my-worker last 15m
```

Add `--html` to save a detailed human-review bundle:

```text
/agent-health my-worker last 6h --html
/agent-trace ray-id --html
/agent-cost my-worker last 24h --html
/agent-eval submission 42 --html
/agent-incident my-worker last 30m --html
```

Each saved report produces matching `.md`, content-free `.json`, and standalone `.html` files under the target project's `.pi/agent-tracing-reports/`. The HTML is printable, responsive, self-contained, uses no remote assets, and renders the same bounded evidence as the Markdown and JSON versions.

## How it works

```text
slash command
  → extension dispatches /skill:cloudflare-agent-tracing
  → skill profiles the selected local Worker
  → Cloudflare MCP performs bounded GET queries
  → optional authorized diagnostics provide durable evidence
  → evaluator produces a content-free verdict
```

The extension and skill have different responsibilities:

- `extensions/cloudflare-agent-tracing.ts` owns executable Pi wiring, command registration, MCP registration, queue behavior, and the read-only gate.
- `skills/cloudflare-agent-tracing/SKILL.md` owns investigation policy, evidence order, privacy rules, and report structure.
- `skills/cloudflare-agent-tracing/scripts/` contains dependency-free local evidence utilities.
- `runtime/` contains an optional application telemetry adapter; it is never wired automatically.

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

Source discovery is bounded and excludes build output, dependencies, and hidden directories. It searches common TypeScript and JavaScript files for `Harness.open()` and reports whether a nearby `telemetry:` option was detected.

The profiler is heuristic evidence, not runtime proof.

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

## Human-review HTML reports

All five investigation modes use one normalized report schema. See:

```text
skills/cloudflare-agent-tracing/references/report.example.json
```

Render a normalized report directly:

```bash
node skills/cloudflare-agent-tracing/scripts/render-report.mjs \
  path/to/report.json \
  --out path/to/report.html
```

If `--out` is omitted, the renderer writes beside the JSON input with an `.html` extension. The renderer validates the schema version and mode, caps CLI input at 2 MB, escapes every displayed value, and emits a restrictive content security policy. Unknown JSON fields are not rendered, reducing the risk of accidentally exposing unrelated diagnostic data.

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

## Optional Pi telemetry adapter

`runtime/cloudflare-telemetry-context.ts` structurally implements Pi's telemetry context over Cloudflare Workers custom spans without importing project packages.

It is reference application code, not an automatically loaded Pi extension. Before integrating it into a long-lived Durable Object:

1. Verify invocation-scoped tracing behavior under workerd.
2. Cover HTTP, RPC, WebSocket, alarms, retries, and resumed tasks.
3. Keep error-message recording disabled unless content safety is established.
4. Pass the adapter as `telemetry` to `Harness.open()`.
5. Verify expected `pi.durable.*` and `pi.ai.*` spans in a bounded production smoke.

Workers custom spans currently lack native event and link APIs, so bounded events and links are encoded as attributes.

## Security model

- Cloudflare API work is GET-only.
- Time ranges and pagination must be bounded.
- Broad event output that could expose headers or payloads is prohibited by skill policy.
- Reports must not include credentials, prompts, answers, thinking, tool arguments/results, or attachments.
- The extension's static method gate is defense in depth, not a security sandbox.
- Pi extensions execute with the local Pi process's operating-system permissions. Review source before installation.

## Testing

No package installation is required:

```bash
npm test
```

The suite uses Node's built-in test runner and covers extension registration, read-only enforcement, JSONC/TOML project discovery, evaluation, content summarization, and telemetry adaptation.

## Package layout

```text
extensions/cloudflare-agent-tracing.ts
skills/cloudflare-agent-tracing/SKILL.md
skills/cloudflare-agent-tracing/scripts/
  render-report.mjs
skills/cloudflare-agent-tracing/references/
  report.example.json
runtime/cloudflare-telemetry-context.ts
test/extension.test.mjs
```

## Compatibility

- Node.js 22 or newer
- Pi package loading and extension APIs described by `@earendil-works/pi-coding-agent`
- Cloudflare's official MCP server
- Cloudflare Workers observability for production evidence

Pi Durable provides the richest task and usage evidence, but Worker-level trace, health, and incident modes can also investigate other Cloudflare agent frameworks.
