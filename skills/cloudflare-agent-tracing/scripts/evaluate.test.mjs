import assert from "node:assert/strict";
import test from "node:test";
import { evaluate } from "./evaluate.mjs";

test("keeps deterministic success indeterminate without semantic evidence", () => {
  const result = evaluate({
    submissionStatus: "done",
    finalAnswerPresent: true,
    requiredTools: [{ name: "search", required: true, status: "succeeded" }],
    requiredEffects: [{ name: "saved", required: true, status: "verified" }],
    constraints: [{ name: "read-only", status: "met" }],
    terminalFailures: [],
  });
  assert.equal(result.deterministicScore, 100);
  assert.equal(result.verdict, "indeterminate");
});

test("reports a failed required effect as partial", () => {
  const result = evaluate({
    submissionStatus: "done",
    finalAnswerPresent: true,
    requiredEffects: [{ name: "saved", required: true, status: "missing" }],
    terminalFailures: [],
    semanticJudge: { verdict: "partial", score: 50, rubricVersion: "v1" },
  });
  assert.equal(result.verdict, "partial");
  assert.ok(result.score >= 45 && result.score < 85);
});

test("terminal failure prevents a fulfilled verdict", () => {
  const result = evaluate({
    submissionStatus: "unanswered",
    finalAnswerPresent: false,
    terminalFailures: ["restart_limit"],
    semanticJudge: { verdict: "not_fulfilled", score: 0, rubricVersion: "v1" },
  });
  assert.equal(result.verdict, "not_fulfilled");
});
