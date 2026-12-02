# Required Worker telemetry

The `pi-cloudflare-agent-tracing/cloudflare` export adapts Pi's vendor-neutral telemetry contract to Cloudflare Workers custom spans. Install this package in the Worker application as well as in Pi:

```bash
pnpm add pi-cloudflare-agent-tracing
pi install npm:pi-cloudflare-agent-tracing
```

Enable `observability.enabled` and `observability.traces.enabled` in Wrangler, then wire every production Harness:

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

The adapter defaults to content-safe behavior:

- error names are recorded;
- error messages are omitted;
- events and links are bounded;
- `pi.durable.submission` settlement fields are mirrored into stable `settlement.*` attributes even when the ordinary event limit is exhausted;
- arrays are encoded as JSON attributes because Workers custom spans do not expose native event/link APIs;
- telemetry contexts are process objects and are never durable application state.

Cloudflare's `tracing.enterSpan()` automatically nests spans using the active JavaScript async context and ends them when the callback's promise settles. A Pi task resumed by an alarm or another invocation may correctly start a new root trace when no caller span is active.

The package profiler treats the runtime dependency and `Harness.open()` wiring as required setup. Still validate the selected compatibility date under workerd and prove sampled `pi.durable.*` and `pi.ai.*` spans in the deployed Worker before making production conclusions.
