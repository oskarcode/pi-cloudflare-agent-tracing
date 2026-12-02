import assert from "node:assert/strict";
import test from "node:test";
import { createCloudflareTelemetryContext } from "pi-cloudflare-agent-tracing/cloudflare";

class NativeSpan {
  attributes = {};
  statuses = [];
  constructor(name, id) {
    this.name = name;
    this.id = id;
  }
  setAttribute(key, value) {
    this.attributes[key] = value;
    return this;
  }
  setAttributes(attributes) {
    for (const [key, value] of Object.entries(attributes)) {
      if (value !== undefined) this.attributes[key] = value;
    }
    return this;
  }
  setStatus(status) {
    this.statuses.push(status);
    return this;
  }
  spanContext() {
    return { traceId: "trace-1", spanId: `span-${this.id}`, traceFlags: 1 };
  }
}

class Tracing {
  spans = [];
  enterSpan(name, callback) {
    const span = new NativeSpan(name, this.spans.length + 1);
    this.spans.push(span);
    return callback(span);
  }
}

test("records Pi attributes and bounded events without content", async () => {
  const tracing = new Tracing();
  const telemetry = createCloudflareTelemetryContext(tracing, { maxEventsPerSpan: 1 });
  await telemetry.startSpan(
    { name: "pi.ai.request", attributes: { provider: "openai", tags: ["agent", "local"] } },
    async (span) => {
      span.addEvent("pi.ai.first_chunk");
      span.addEvent("ignored");
      span.setAttributes({ "usage.output": 12, absent: undefined });
    },
  );

  assert.deepEqual(tracing.spans[0].attributes, {
    provider: "openai",
    tags: '["agent","local"]',
    "event.0.name": "pi.ai.first_chunk",
    "usage.output": 12,
  });
  assert.deepEqual(tracing.spans[0].statuses.at(-1), { code: "ok" });
});

test("mirrors submission settlement into stable attributes beyond the event limit", async () => {
  const tracing = new Tracing();
  const telemetry = createCloudflareTelemetryContext(tracing, { maxEventsPerSpan: 1 });
  await telemetry.startSpan({ name: "pi.durable.phase" }, async (span) => {
    span.addEvent("pi.durable.checkpoint", { phase: "commit" });
    span.addEvent("pi.durable.submission", {
      "submission.id": 17704,
      "conversation.id": 11811,
      "task.id": 17740,
      status: "done",
      "answer.entry_id": 17742,
      ignored: "private payload",
    });
  });

  assert.deepEqual(tracing.spans[0].attributes, {
    "event.0.name": "pi.durable.checkpoint",
    "event.0.attribute.phase": "commit",
    "settlement.observed": true,
    "settlement.submission_id": 17704,
    "settlement.conversation_id": 11811,
    "settlement.task_id": 17740,
    "settlement.status": "done",
    "settlement.answer_entry_id": 17742,
  });
});

test("redacts error messages by default", async () => {
  const tracing = new Tracing();
  const telemetry = createCloudflareTelemetryContext(tracing);
  await assert.rejects(
    telemetry.startSpan({ name: "pi.durable.phase" }, () => {
      throw new TypeError("private provider payload");
    }),
    /private provider payload/,
  );

  assert.equal(tracing.spans[0].attributes["error.name"], "TypeError");
  assert.deepEqual(tracing.spans[0].statuses.at(-1), { code: "error" });
});

test("encodes links using trace and span identifiers", async () => {
  const tracing = new Tracing();
  const telemetry = createCloudflareTelemetryContext(tracing);
  let parent;
  await telemetry.startSpan({ name: "parent" }, async (span) => {
    parent = span;
  });
  await telemetry.startSpan(
    { name: "child", links: [{ context: parent, attributes: { reason: "queued" } }] },
    async () => {},
  );

  assert.deepEqual(tracing.spans[1].attributes, {
    "link.0.trace_id": "trace-1",
    "link.0.span_id": "span-1",
    "link.0.attribute.reason": "queued",
  });
});
