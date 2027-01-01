import { cacheMetrics } from "./turns.js";

export { investigateWindow, investigationDetails } from "./investigation.js";
export { FAILURE_TYPES, cacheMetrics, normalizeEvidence, reconstructTurns } from "./turns.js";
export { evaluate } from "./fulfillment.js";

const faultRules = new Map([
  ["submit_fault", "execution.submit-fault"],
  ["phase_fault", "execution.phase-fault"],
  ["tool_fault", "execution.tool-fault"],
  ["model_error", "execution.model-error"],
]);
const round = (x) => Number(x.toFixed(6));
const average = (items, key) =>
  items.length ? round(items.reduce((sum, item) => sum + item[key], 0) / items.length) : null;

// A finding describes the observed sample, never the user's intent or authority to change anything.
export function evaluateRuns(runs, options = {}) {
  const findings = new Map();
  const revisions = new Set();
  for (const r of [...runs].reverse()) {
    const seen = new Set();
    const scope = r.ambiguous || r.submissionId == null ? "root" : "turn";
    if (r.compaction) revisions.clear();
    function mark(rule, classification = "observed") {
      const key = scope + ":" + rule;
      const item = findings.get(key) ?? {
        scope,
        rule,
        classification,
        occurrences: 0,
        affectedRoots: 0,
        affectedTurns: 0,
        evidenceRefs: [],
      };
      item.occurrences++;
      if (!seen.has(rule)) {
        item.affectedRoots++;
        if (scope === "turn") item.affectedTurns++;
        seen.add(rule);
        item.evidenceRefs.unshift(r.traceId);
        item.evidenceRefs.length = Math.min(3, item.evidenceRefs.length);
      }
      findings.set(key, item);
    }
    // Span observations survive an ambiguous envelope. Cross-step inferences don't.
    const faults = new Set();
    for (const a of r.anomalies) {
      const rule = faultRules.get(a.kind);
      if (!rule) {
        if (a.kind === "prompt_cache_drop" && scope === "turn") mark("cost.cache-drop");
        continue;
      }
      mark(rule);
      const key = rule + ":" + (a.tool ?? a.model ?? "");
      if (scope === "turn" && faults.has(key)) mark("execution.repeated-failure");
      faults.add(key);
    }
    for (const s of r.steps) {
      if (s.kind === "model") {
        if (s.unattributed) mark("execution.missing-model-attribution");
        if (s.durationMs > 15000) mark("performance.slow-model");
      } else if (s.durationMs > (options.toolKinds?.[s.tool] === "local" ? 300 : 3000)) {
        mark("performance.slow-tool");
      }
    }
    if (r.ambiguous) mark("execution.ambiguous");
    if (r.resumed) mark("execution.resumed");
    if (scope === "root") continue;
    if (r.outcome === "unanswered") mark("execution.unanswered");
    if (r.outcome === "unknown" && r.admitted) mark("execution.missing-settlement");
    if (r.outcome === "completed" && !r.answerEntryId) mark("execution.missing-answer-evidence");
    if (r.modelCalls > 8 || r.durationMs > 25000) mark("performance.long-run", "candidate");
    if (faults.size && r.outcome === "completed" && r.answerEntryId)
      mark("execution.answer-after-fault");
    if (
      r.coverage === "complete" &&
      !options.truncated &&
      options.requiredTools?.some(
        (name) =>
          !r.steps.some(
            (step) =>
              step.kind === "tool" && step.tool === name && !step.failed && step.outcome === "done",
          ),
      )
    )
      mark("behavior.missing-verification", "candidate");
    const reads = new Set();
    let prev;
    for (const s of r.steps) {
      if (s.kind === "model") {
        const tokens = s.inTok + s.cacheRead + s.cacheWrite;
        if (prev && tokens - prev > 10000 && tokens > 1.5 * prev)
          mark("cost.context-growth", "candidate");
        prev = tokens;
        continue;
      }
      if (s.failed || s.outcome !== "done") continue;
      if (s.tool === "activate_skill" && s.revision) {
        const key = JSON.stringify([r.session ?? r.traceId, r.conversationId, s.revision]);
        if (revisions.has(key)) mark("behavior.repeated-skill", "candidate");
        revisions.add(key);
      } else if (options.discoveryTools?.includes(s.tool) || options.readTools?.includes(s.tool)) {
        if (reads.has(s.tool))
          mark(
            options.discoveryTools?.includes(s.tool)
              ? "behavior.repeated-discovery"
              : "behavior.repeated-read",
            "candidate",
          );
        reads.add(s.tool);
      }
    }
  }
  const complete = runs.filter((r) => r.coverage === "complete");
  const times = complete.map((r) => r.durationMs).sort((a, b) => a - b);
  const counts = { completed: 0, unanswered: 0, unknown: 0 };
  const sum = (key) => runs.reduce((n, r) => n + r[key], 0);
  for (const run of runs) counts[run.outcome]++;
  const inputTokens = sum("inputTokens"),
    cacheReadTokens = sum("cacheReadTokens"),
    cacheWriteTokens = sum("cacheWriteTokens"),
    pricedCalls = sum("pricedCalls"),
    estimatedCalls = sum("estimatedCalls");
  return {
    schemaVersion: 1,
    coverage: {
      observed: runs.length,
      complete: complete.length,
      partial: runs.length - complete.length,
      truncated: !!options.truncated,
    },
    versions: [...new Set(runs.flatMap((r) => r.versions))].slice(0, 8),
    metrics: {
      ...counts,
      medianDurationMs: times.length
        ? Math.round(
            (times[Math.floor((times.length - 1) / 2)] + times[Math.floor(times.length / 2)]) / 2,
          )
        : null,
      p95DurationMs: times[Math.ceil(times.length * 0.95) - 1] ?? null,
      meanToolCalls: average(complete, "toolCalls"),
      meanModelCalls: average(complete, "modelCalls"),
      meanCostUsd: average(
        complete.filter((r) => !r.unpricedCalls),
        "costTotalUsd",
      ),
      inputTokens,
      outputTokens: sum("outputTokens"),
      cacheReadTokens,
      cacheWriteTokens,
      totalTokens: sum("totalTokens"),
      ...cacheMetrics(inputTokens, cacheReadTokens, cacheWriteTokens),
      costTotalUsd: pricedCalls + estimatedCalls ? round(sum("costTotalUsd")) : null,
      pricedCalls,
      estimatedCalls,
      unpricedCalls: sum("unpricedCalls"),
      unattributedModelCalls: sum("unattributedModelCalls"),
    },
    findings: [...findings.values()].sort(
      (a, b) =>
        b.affectedRoots - a.affectedRoots ||
        a.rule.localeCompare(b.rule) ||
        a.scope.localeCompare(b.scope),
    ),
    limitations: [
      "Sampled traces, not a traffic census. Timing and means use complete trace envelopes only. Completion is not fulfillment.",
      "Token and cost totals cover observed spans, including partial traces. Cost includes estimates and excludes unpriced calls.",
      "Repeated operations are candidates; arguments, intent, freshness and business effects are not inferred.",
      ...(!runs.length ? ["No evidence available."] : []),
      ...(options.truncated
        ? ["Window truncated; narrow the interval or filter by trace ID."]
        : []),
      ...(complete.length < runs.length
        ? ["Partial evidence; missing events are not proof of failure."]
        : []),
    ],
  };
}

export function compareEvaluations(before, after) {
  if (before.schemaVersion !== 1 || after.schemaVersion !== 1)
    throw new TypeError("Expected evaluation schema 1");
  const comparable = [before, after].every(
    (r) => !r.coverage.truncated && r.coverage.complete > 0 && !r.coverage.partial,
  );
  const delta = {};
  if (comparable)
    for (const key of [
      "medianDurationMs",
      "p95DurationMs",
      "meanToolCalls",
      "meanModelCalls",
      "meanCostUsd",
    ]) {
      if (
        key === "meanCostUsd" &&
        [before, after].some((r) => r.metrics.unpricedCalls || r.metrics.estimatedCalls)
      )
        continue;
      if (Number.isFinite(after.metrics[key]) && Number.isFinite(before.metrics[key]))
        delta[key] = round(after.metrics[key] - before.metrics[key]);
    }
  return {
    comparable,
    delta,
    notice: comparable
      ? "Descriptive only; check workload, model and configuration mix before attributing changes."
      : "Insufficient comparable evidence; no deltas.",
  };
}
