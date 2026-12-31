import { test } from "node:test";
import assert from "node:assert/strict";
import {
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
