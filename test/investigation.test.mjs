import test from "node:test";
import assert from "node:assert/strict";
import { investigateWindow } from "../evaluation/investigation.js";

test("replace capped parents, keep only disjoint leaves, and split the widest first", async () => {
  const { events, retrieval, truncated } = await investigateWindow(0, 800000, async (from, to) => ({
    truncated: to - from > 200000,
    events: [from + "-" + to],
  }));
  assert.equal(retrieval.queries, 7);
  assert.equal(truncated, false);
  assert.deepEqual(events, ["0-200000", "200000-400000", "400000-600000", "600000-800000"]);
  assert.equal(retrieval.intervals.length, 4);
});
test("retain explicit incomplete coverage at the query, interval and aggregate caps", async () => {
  const capped = async () => ({ truncated: true, events: Array(200).fill({}) });
  const a = await investigateWindow(0, 86400000, capped);
  assert.equal(a.retrieval.queries, 7);
  assert.equal(a.events.length, 500);
  assert.ok(a.truncated && a.retrieval.intervals.every((x) => x.truncated && x.events === 125));
  const b = await investigateWindow(0, 60000, capped);
  assert.equal(b.retrieval.queries, 1);
  assert.equal(b.events.length, 200);
  assert.ok(b.truncated);
});
test("split only incomplete pages; never count a complete parent twice or swallow errors", async () => {
  const a = await investigateWindow(0, 800000, async (from, to) => ({
    truncated: from === 0 && to > 200000,
    events: [from],
  }));
  assert.equal(a.retrieval.queries, 5);
  assert.deepEqual(a.events, [0, 200000, 400000]);
  assert.equal(a.truncated, false);
  await assert.rejects(
    investigateWindow(0, 86400000, async () => {
      throw Error("unavailable");
    }),
    /unavailable/,
  );
  await assert.rejects(
    investigateWindow(0, 86400000, async () => ({})),
    /page/,
  );
  await assert.rejects(
    investigateWindow(0, 86400001 * 7, async () => ({})),
    /window/,
  );
});

test("keep the slowest model and tool separately and preserve a recovered fault without payload", async () => {
  const { investigationDetails } = await import("../evaluation/investigation.js");
  const steps = Array.from({ length: 10 }, (_, i) => ({
    kind: "model",
    provider: "p",
    model: "m",
    durationMs: 20000 + i,
    inTok: 100000,
    cacheRead: 0,
    cacheWrite: 0,
    input: "private",
  }));
  steps.push({ kind: "tool", tool: "save", durationMs: 3001, callId: "private" });
  const details = investigationDetails([
    {
      traceId: "abc",
      resumed: true,
      steps,
      linkedSubmissions: [],
      anomalies: [
        {
          kind: "tool_fault",
          tool: "save",
          category: "private",
          reason: "private",
          durationMs: 12,
        },
      ],
    },
  ]);
  assert.equal(details.longestModels.length, 5);
  assert.equal(details.longestTools[0].rootResumed, true);
  assert.equal(details.resumedRoots, 1);
  assert.equal(details.longestModels[0].durationMs, 20009);
  assert.equal(details.longestTools[0].tool, "save");
  assert.equal(details.faults[0].tool, "save");
  assert.equal(details.largeContextCalls, 10);
  assert.ok(!JSON.stringify(details).includes("private"));
});
