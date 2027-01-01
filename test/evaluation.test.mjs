import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cacheMetrics,
  normalizeEvidence,
  reconstructTurns,
  evaluateRuns,
  compareEvaluations,
  evaluate,
} from "pi-cloudflare-agent-tracing/evaluation";

const submit = {
  name: "pi.durable.submit",
  result: "placed",
  conversation: { id: 1 },
  submission: { id: 8 },
};
const model = {
  name: "pi.ai.request",
  model: "test",
  usage: { cache_read: 30000, output: 2 },
  cost: { total: 0 },
};
const phase = { name: "pi.durable.phase", outcome: "done" };
const done = { ...phase, settlement: { submission_id: 8, status: "done", answer_entry_id: 10 } };
const tool = { ...phase, task: { id: 7 }, tool: { name: "read", call_id: "c" } };
const rows = (list) =>
  list.map((s, i) => ({
    timestamp: i * 10,
    $metadata: { spanStatus: "ok" },
    source: { traceId: "a", durationMS: 4, ...s },
  }));
const build = (list, options) => reconstructTurns(normalizeEvidence(rows(list)), options);
const clean = () => evaluateRuns(build([submit, model, done]));
test("neither placed nor ok is settlement", () => {
  const [r] = build([
    submit,
    model,
    { ...phase, event: [{ name: "pi.other", attribute: { status: "done" } }] },
  ]);
  assert.equal(r.outcome, "unknown");
  assert.equal(r.coverage, "partial");
  assert.equal(r.settlementStatus, null);
});
test("0.5.1 nested settlement in nonfirst event and committed answer", () => {
  const [r] = build([
    {
      ...phase,
      event: {
        3: {
          name: "pi.durable.submission",
          attribute: { submission: { id: 8 }, status: "done", answer: { entry_id: 11 } },
        },
      },
    },
    model,
    submit,
  ]);
  assert.equal(r.answerEntryId, 11);
  assert.equal(r.coverage, "complete");
});
test("0.5.2 mirror alone works, including unanswered", () => {
  const [r] = build([
    submit,
    model,
    { ...phase, settlement: { status: "unanswered", submission_id: 8 } },
  ]);
  assert.equal(r.outcome, "unanswered");
  assert.equal(r.answerEntryId, null);
  assert.equal(evaluateRuns([r]).findings[0].rule, "execution.unanswered");
});
test("done without committed answer is partial", () => {
  const [r] = build([
    submit,
    model,
    { ...phase, settlement: { status: "done", submission_id: 8 } },
  ]);
  assert.equal(r.coverage, "partial");
  assert.equal(r.answerEntryId, null);
});
test("conflicting submissions are never scoped as one", () => {
  const list = [submit, model, done, { ...submit, submission: { id: 9 } }];
  assert.equal(build(list)[0].ambiguous, true);
  assert.equal(build(list, { submissionId: 8 }).length, 0);
  assert.equal(
    build([
      submit,
      model,
      done,
      { ...done, settlement: { status: "done", submission_id: 8, answer_entry_id: 12 } },
    ])[0].outcome,
    "unknown",
  );
});
test("join separate roots only with exact session and submission", () => {
  const at = (s, id) => ({ ...s, cloudflare: { durable_object: { id } } });
  const list = [at(submit, "a"), at(model, "a")],
    terminal = { ...done, traceId: "b" };
  assert.equal(build([...list, at(terminal, "a")])[0].coverage, "complete");
  for (const unrelated of [terminal, at(terminal, "b")])
    assert.equal(build([...list, unrelated]).length, 2);
  const collision = build([...list, at({ ...submit, traceId: "c" }, "a"), at(terminal, "a")]);
  assert.equal(collision.length, 3);
});
test("span IDs and resumed phases don't inflate logical counts", () => {
  const m = { ...model, spanId: "same" };
  const [r] = build([
    submit,
    m,
    m,
    { ...tool, outcome: "waiting" },
    { ...tool, resumed: true },
    done,
  ]);
  assert.equal(r.modelCalls, 1);
  assert.equal(r.toolCalls, 1);
  assert.equal(r.steps[1].phases, 2);
  assert.equal(r.steps[1].durationMs, 8);
  assert.equal(r.totalTokens, 30002);
  assert.equal(r.unpricedCalls, 0);
  assert.equal(r.estimatedCalls, 0);
  assert.equal(evaluateRuns([r], { readTools: ["read"] }).findings[0].rule, "execution.resumed");
});
test("candidates require configured reads or matching opaque skill revision; raw errors are excluded", () => {
  const skill = (revision) => ({ ...phase, tool: { name: "activate_skill" }, skill: { revision } });
  const report = evaluateRuns(
    build([
      submit,
      model,
      tool,
      { ...tool, task: { id: 9 } },
      skill("one"),
      skill("two"),
      skill("two"),
      { ...phase, error: { name: "PRIVATE", message: "PRIVATE" }, arguments: "PRIVATE" },
      done,
    ]),
    { readTools: ["read"] },
  );
  assert.deepEqual(
    report.findings
      .filter((x) => x.classification === "candidate")
      .map((x) => [x.rule, x.occurrences]),
    [
      ["behavior.repeated-read", 1],
      ["behavior.repeated-skill", 1],
    ],
  );
  assert.ok(!JSON.stringify(report).includes("PRIVATE"));
});
test("cache deterioration, repeated faults, expensive tools and slow generations", () => {
  const fault = { ...phase, error: { name: "Error" }, tool: { name: "search" }, durationMS: 4000 };
  const report = evaluateRuns(
    build([
      submit,
      model,
      { ...model, durationMS: 16000, usage: { input: 60000, cache_read: 300 } },
      fault,
      fault,
      done,
    ]),
    { toolKinds: { search: "remote" } },
  );
  const rules = report.findings.map((x) => x.rule);
  for (const rule of [
    "execution.repeated-failure",
    "execution.answer-after-fault",
    "performance.slow-tool",
    "performance.slow-model",
    "cost.cache-drop",
    "cost.context-growth",
  ])
    assert.ok(rules.includes(rule), rule);
});
test("incomplete, empty and truncated samples do not support deltas", () => {
  const good = clean();
  assert.equal(compareEvaluations(good, clean()).delta.meanToolCalls, 0);
  for (const other of [
    evaluateRuns([]),
    evaluateRuns(build([submit])),
    evaluateRuns(build([submit, model, done]), { truncated: true }),
  ]) {
    assert.deepEqual(compareEvaluations(good, other).delta, {});
  }
  assert.throws(() => normalizeEvidence(Array(501)));
});
test("a missing required effect cannot pass, even with high semantic score", () => {
  for (const semanticJudge of [undefined, { verdict: "fulfilled", score: 100 }])
    assert.notEqual(
      evaluate({
        submissionStatus: "done",
        finalAnswerPresent: true,
        requiredEffects: [{ name: "store", required: true, status: "missing" }],
        semanticJudge,
      }).verdict,
      "fulfilled",
    );
});

test("only flag missing verification for declared expectations and complete evidence", () => {
  const [r] = build([submit, model, done]);
  const options = { requiredTools: ["check"] };
  assert.equal(evaluateRuns([r], options).findings[0].rule, "behavior.missing-verification");
  assert.deepEqual(evaluateRuns([r], { ...options, truncated: true }).findings, []);
  assert.deepEqual(evaluateRuns([{ ...r, coverage: "partial" }], options).findings, []);
});
test("do not estimate complete timings from a missing clock", () => {
  const source = rows([submit, model, done]);
  delete source[0].timestamp;
  assert.equal(reconstructTurns(normalizeEvidence(source))[0].coverage, "partial");
});
test("don't join across scope or count replays over compaction boundaries as reuse", () => {
  const s = { ...tool, tool: { name: "activate_skill", call_id: "c" }, skill: { revision: "r" } };
  const turn = (t, extra = []) =>
    [submit, model, s, ...extra, done].map((span) => ({
      ...span,
      traceId: t,
      cloudflare: { durable_object: { id: "session" } },
    }));
  assert.equal(
    evaluateRuns(build([...turn("a"), ...turn("b")])).findings[0].rule,
    "behavior.repeated-skill",
  );
  assert.deepEqual(
    evaluateRuns(
      build([
        ...turn("a"),
        ...turn("b", [
          {
            ...phase,
            event: [{ name: "pi.durable.entry", attribute: { entry: { kind: "pi.compaction" } } }],
          },
        ]),
      ]),
    ).findings,
    [],
  );
});

test("Workers AI IDs survive only in model fields", () => {
  const name = "@cf/meta/llama-3.1-8b-instruct-fast";
  const [run] = build([submit, { ...model, model: { id: name }, provider: name }, done]);
  assert.equal(run.steps[0].model, name);
  assert.equal(run.steps[0].provider, "unknown");
  assert.equal(run.coverage, "complete");
  for (const value of [
    "user@example.com",
    "@cf/a/b@x",
    "@cf/a",
    "@cf/a/b/c",
    "@cf/a/" + "b".repeat(160),
  ]) {
    const [r] = build([submit, { ...model, model: value, provider: "worker" }, done]);
    assert.equal(r.steps[0].model, "unknown");
    assert.equal(r.coverage, "partial");
  }
});

test("single faults are visible even without repeats or a completed answer", () => {
  for (const [span, rule] of [
    [{ ...submit, submission: undefined, error: { name: "PRIVATE" } }, "execution.submit-fault"],
    [{ ...phase, outcome: "faulted" }, "execution.phase-fault"],
    [{ ...tool, outcome: "faulted" }, "execution.tool-fault"],
    [{ ...model, stop: "error" }, "execution.model-error"],
  ]) {
    const report = evaluateRuns(build([span]));
    assert.deepEqual(
      report.findings.map((f) => f.rule),
      [rule],
    );
    assert.equal(report.findings[0].occurrences, 1);
    assert.equal(report.metrics.unknown, 1);
    assert.ok(!JSON.stringify(report).includes("PRIVATE"));
  }
});

test("slow tool defaults to >3s; explicit local uses >300ms", () => {
  for (const [kind, threshold] of [
    [undefined, 3000],
    ["remote", 3000],
    ["local", 300],
  ]) {
    for (const offset of [0, 1]) {
      const runs = build([submit, model, { ...tool, durationMS: threshold + offset }, done]);
      const report = evaluateRuns(runs, kind ? { toolKinds: { read: kind } } : {});
      assert.equal(
        report.findings.some((f) => f.rule === "performance.slow-tool"),
        !!offset,
      );
    }
  }
});

test("ambiguous faults and latency stay at the root; no turn behavior or settlement inferred", () => {
  const fault = { ...tool, durationMS: 4000, outcome: "faulted" };
  const [run] = build([
    submit,
    model,
    fault,
    { ...submit, submission: { id: 9 } },
    { ...model, durationMS: 18000, stop: "error" },
    { ...fault, task: { id: 8 } },
    done,
  ]);
  const report = evaluateRuns([run]);
  assert.equal(run.outcome, "unknown");
  assert.equal(report.coverage.partial, 1);
  assert.deepEqual(
    report.findings.map((f) => f.rule),
    [
      "execution.ambiguous",
      "execution.model-error",
      "execution.tool-fault",
      "performance.slow-model",
      "performance.slow-tool",
    ],
  );
  for (const f of report.findings) {
    assert.equal(f.scope, "root");
    assert.equal(f.affectedRoots, 1);
    assert.equal(f.affectedTurns, 0);
    assert.deepEqual(f.evidenceRefs, ["a"]);
  }
  assert.equal(report.findings.find((f) => f.rule === "execution.tool-fault").occurrences, 2);
});

test("unset terminal model evidence is partial and visible, not a failure or proven answer", () => {
  const missing = { name: "pi.ai.request", durationMS: 25000 };
  const [r] = reconstructTurns(
    normalizeEvidence([
      { timestamp: 0, source: { traceId: "a", ...missing }, $metadata: { spanStatus: "unset" } },
    ]),
    { estimateCost: () => 0 },
  );
  const report = evaluateRuns([r]);
  assert.equal(r.coverage, "partial");
  assert.equal(r.modelCalls, 0);
  assert.equal(r.outcome, "unknown");
  assert.equal(report.metrics.unattributedModelCalls, 1);
  assert.equal(report.metrics.costTotalUsd, null);
  assert.deepEqual(
    report.findings.map((f) => f.rule),
    ["execution.missing-model-attribution", "performance.slow-model"],
  );
  const [partial] = build([submit, model, { ...missing, model: "unset" }, done]);
  assert.equal(partial.coverage, "partial");
  assert.equal(partial.outcome, "completed");
  assert.equal(partial.unattributedModelCalls, 1);
  assert.ok(
    !evaluateRuns([partial]).findings.some((f) => f.rule === "execution.answer-after-fault"),
  );
});

test("evaluation totals use sampled token counts, both cache denominators and explicit cost provenance", () => {
  assert.deepEqual(cacheMetrics(0, 0, 0), { cacheHitRatePct: 0, cacheReadSharePct: 0 });
  const runs = build(
    [
      submit,
      { ...model, usage: { input: 10, cache_read: 30, cache_write: 20, output: 1 } },
      done,
      { ...model, traceId: "b", usage: { input: 20, output: 3 }, cost: undefined },
      { ...model, traceId: "b", model: "other", usage: { output: 2 }, cost: undefined },
    ],
    { estimateCost: (s) => (s.model === "test" ? 0.02 : undefined) },
  );
  const turn = runs.find((r) => r.admitted);
  assert.equal(turn.cacheHitRatePct, 75);
  assert.equal(turn.cacheReadSharePct, 50);
  const m = evaluateRuns(runs).metrics;
  assert.deepEqual(
    [m.inputTokens, m.outputTokens, m.cacheReadTokens, m.cacheWriteTokens, m.totalTokens],
    [30, 6, 30, 20, 86],
  );
  assert.equal(m.cacheHitRatePct, 50);
  assert.equal(m.cacheReadSharePct, 37.5);
  assert.deepEqual([m.pricedCalls, m.estimatedCalls, m.unpricedCalls], [1, 1, 1]);
  assert.equal(m.costTotalUsd, 0.02);
  assert.equal(m.meanCostUsd, 0);
});

test("only explicit input/continue caller links to a unique same-session tool describe nested submissions", () => {
  const session = { durable_object: { id: "one" } };
  const caller = { ...tool, cloudflare: session, spanId: "s" };
  const child = {
    ...submit,
    cloudflare: session,
    submission: { type: "input", id: 9 },
    conversation: { id: 2 },
    link: [{ trace_id: "a", span_id: "s" }],
  };
  const [run] = build([submit, caller, child, done]);
  assert.equal(run.ambiguous, true);
  assert.equal(run.settlementStatus, null);
  assert.deepEqual(run.linkedSubmissions, [
    { submissionId: 9, conversationId: 2, callerTraceId: "a", tool: "read", taskId: 7 },
  ]);
  for (const other of [
    { ...child, cloudflare: undefined },
    { ...child, link: undefined },
    { ...child, submission: { type: "write", id: 9 } },
    { ...child, cloudflare: { durable_object: { id: "two" } } },
    { ...child, link: [{ trace_id: "b", span_id: "s" }] },
  ]) {
    assert.deepEqual(build([caller, other])[0].linkedSubmissions, []);
  }
  const [missingOuter] = build([
    caller,
    child,
    model,
    { ...done, settlement: { ...done.settlement, submission_id: 9 } },
  ]);
  assert.equal(missingOuter.ambiguous, true);
  assert.equal(missingOuter.coverage, "partial");
  assert.equal(missingOuter.answerEntryId, null);
  assert.deepEqual(build([caller, caller, child])[0].linkedSubmissions, []);
  const separate = build([caller, { ...child, traceId: "b" }]);
  assert.equal(separate.length, 2);
  assert.equal(separate.find((r) => r.traceId === "b").linkedSubmissions.length, 1);
  const [scoped] = build([caller, { ...child, traceId: "b" }], { conversationId: 2 });
  assert.deepEqual(scoped.linkedSubmissions, []);
  const [many] = build([
    caller,
    ...Array.from({ length: 9 }, (_, i) => ({
      ...child,
      submission: { type: "continue", id: i + 1 },
    })),
  ]);
  assert.equal(many.linkedSubmissions.length, 8);
  assert.equal(many.linkedSubmissionsTruncated, true);
});
