import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { renderReportHtml, validateReport } from "./render-report.mjs";

function report(overrides = {}) {
  return {
    schemaVersion: 2,
    kind: "pi-agent-trace",
    title: "Pi agent trace",
    generatedAt: "2026-12-02T17:30:00Z",
    verdict: { label: "indeterminate", confidence: "medium", summary: "Bounded evidence." },
    scope: { level: "turn", worker: "portable-worker", startUtc: "2026-12-02T17:00:00Z" },
    evidence: [{ id: "E1", type: "trace", summary: "Request observed" }],
    limitations: ["Sampling enabled"],
    ...overrides,
  };
}

test("renders one unified Pi agent trace report", () => {
  const html = renderReportHtml(report());

  assert.match(html, /<!doctype html>/);
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /Pi agent trace/);
  assert.match(html, /portable-worker/);
  assert.match(html, /Request observed/);
  assert.match(html, /turn · Pi agent trace/);
});

test("renders agent behavior before supporting infrastructure evidence", () => {
  const html = renderReportHtml(
    report({
      agentRuns: [
        {
          id: "run-7",
          label: "Instagram research",
          status: "done",
          summary: "The agent searched Reels and committed an answer.",
          submissionId: 7,
          taskIds: [8],
          evidenceIds: ["E1"],
        },
      ],
      behaviorTimeline: [
        {
          kind: "tool",
          label: "Instagram Reels research",
          status: "succeeded",
          provenance: "observed",
          evidenceIds: ["E1"],
        },
      ],
      skills: [
        {
          id: "instagram-research",
          label: "Instagram content research",
          state: "selected",
          provenance: "observed",
        },
      ],
      modelCalls: [{ purpose: "Analyze results", model: "glm", status: "succeeded" }],
      toolCalls: [{ purpose: "Search Reels", tool: "treg_search", status: "succeeded" }],
      effects: [{ label: "Answer committed", kind: "answer_committed", status: "committed" }],
    }),
  );

  assert.match(html, /Agent behavior summary/);
  assert.match(html, /Behavior timeline/);
  assert.match(html, /Skills and guidance/);
  assert.match(html, /AI generation/);
  assert.match(html, /Tool behavior/);
  assert.match(html, /Verified effects/);
  assert.ok(html.indexOf("Agent behavior summary") < html.indexOf("Evidence"));
});

test("keeps legacy requestPath as a behavior timeline fallback", () => {
  const html = renderReportHtml(
    report({ requestPath: [{ stage: "Worker request", status: "succeeded" }] }),
  );
  assert.match(html, /Behavior timeline/);
  assert.match(html, /Worker request/);
});

test("supports turn, thread, and service scopes", () => {
  for (const level of ["turn", "thread", "service"]) {
    const html = renderReportHtml(report({ scope: { level } }));
    assert.match(html, new RegExp(`${level} · Pi agent trace`));
  }
});

test("escapes report values instead of emitting executable markup", () => {
  const html = renderReportHtml(
    report({
      title: "<script>alert(1)</script>",
      verdict: { label: "partial", summary: "<img src=x onerror=alert(1)>" },
      evidence: [{ id: "E1", summary: "<b>unsafe</b>" }],
    }),
  );

  assert.doesNotMatch(html, /<script>alert/);
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /&lt;b&gt;unsafe&lt;\/b&gt;/);
});

test("rejects legacy modes, unknown scopes, and schema versions", () => {
  assert.throws(
    () => validateReport({ ...report(), kind: undefined, mode: "health" }),
    /Report kind/,
  );
  assert.throws(() => validateReport(report({ scope: { level: "repair" } })), /scope.level/);
  assert.throws(() => validateReport(report({ schemaVersion: 1 })), /schemaVersion/);
});

test("CLI writes the report beside JSON by default", async () => {
  const directory = await mkdtemp(join(tmpdir(), "agent-report-"));
  try {
    const input = join(directory, "trace.json");
    await writeFile(input, JSON.stringify(report({ title: "Human trace review" })));
    const script = fileURLToPath(new URL("./render-report.mjs", import.meta.url));
    const result = spawnSync(process.execPath, [script, input], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const output = join(directory, "trace.html");
    assert.equal(result.stdout.trim(), output);
    assert.match(await readFile(output, "utf8"), /Human trace review/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
