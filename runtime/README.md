# Optional runtime telemetry

`cloudflare-telemetry-context.ts` is optional application code. The Pi coding-agent package does not inject it into target Workers.

Conceptual integration:

```ts
import { tracing } from "cloudflare:workers";
import { createCloudflareTelemetryContext } from "./cloudflare-telemetry-context";

const telemetry = createCloudflareTelemetryContext(tracing);

const harness = await Harness.open(
  storage,
  { ...harnessOptions, telemetry },
  context,
);
```

Before deployment, prove under workerd that the selected Cloudflare tracing object remains valid for every invocation type that can use the Harness: HTTP, RPC, WebSockets, alarms, retries, and resumed tasks. A long-lived Durable Object must not accidentally retain an invocation-owned context beyond its valid lifetime.

The adapter defaults to content-safe behavior:

- error names are recorded;
- error messages are omitted;
- events and links are bounded;
- arrays are encoded as JSON attributes because Workers custom spans do not expose native event/link APIs.

Do not claim `pi.durable.*` or `pi.ai.*` spans exist until a sampled runtime request proves them.
