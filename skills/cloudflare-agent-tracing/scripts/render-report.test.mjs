import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { renderReportHtml, validateReport } from "./render-report.mjs";

const modes = ["trace", "health", "cost", "evaluate", "incident"];

for (const mode of modes) {
  test(`renders a standalone ${mode} report`, () => {
    const html = renderReportHtml({
      schemaVersion: 1,
      mode,
      title: `${mode} report`,
      generatedAt: "2026-12-02T17:30:00Z",
      verdict: { label: "indeterminate", confidence: "medium", summary: "Bounded evidence." },
      scope: { worker: "portable-worker", startUtc: "2026-12-02T17:00:00Z" },
      evidence: [{ id: "E1", type: "trace", summary: "Request observed" }],
      limitations: ["Sampling enabled"],
    });

    assert.match(html, /<!doctype html>/);
    assert.match(html, /Content-Security-Policy/);
    assert.match(html, new RegExp(`${mode} report`));
    assert.match(html, /portable-worker/);
    assert.match(html, /Request observed/);
  });
}

test("escapes report values instead of emitting executable markup", () => {
  const html = renderReportHtml({
    mode: "trace",
    title: "<script>alert(1)</script>",
    verdict: { label: "partial", summary: "<img src=x onerror=alert(1)>" },
    evidence: [{ id: "E1", summary: "<b>unsafe</b>" }],
  });

  assert.doesNotMatch(html, /<script>alert/);
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /&lt;b&gt;unsafe&lt;\/b&gt;/);
});

test("rejects unknown report modes and schema versions", () => {
  assert.throws(() => validateReport({ mode: "repair" }), /Report mode/);
  assert.throws(() => validateReport({ mode: "health", schemaVersion: 2 }), /schemaVersion/);
});

test("CLI writes the report beside JSON by default", async () => {
  const directory = await mkdtemp(join(tmpdir(), "agent-report-"));
  try {
    const input = join(directory, "health.json");
    await writeFile(input, JSON.stringify({ mode: "health", title: "Health review", verdict: { label: "healthy" } }));
    const script = fileURLToPath(new URL("./render-report.mjs", import.meta.url));
    const result = spawnSync(process.execPath, [script, input], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const output = join(directory, "health.html");
    assert.equal(result.stdout.trim(), output);
    assert.match(await readFile(output, "utf8"), /Health review/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
