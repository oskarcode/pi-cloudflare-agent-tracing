import { FAILURE_TYPES } from "./turns.js";
// Query a fixed window, never a moving lookback. Replacing the parent (not
// appending its children) keeps a busy interval from dominating every split.
export async function investigateWindow(from, to, read) {
  if (
    !Number.isSafeInteger(from) ||
    !Number.isSafeInteger(to) ||
    from < 0 ||
    to <= from ||
    to - from > 604800000
  )
    throw new RangeError("Expected a positive investigation window of at most seven days");
  let queries = 0;
  async function page(start, end) {
    queries++;
    const result = await read(start, end);
    if (
      !Array.isArray(result?.events) ||
      result.events.length > 500 ||
      typeof result.truncated !== "boolean"
    )
      throw new TypeError("Invalid evidence page");
    return {
      from: start,
      to: end,
      events: result.events,
      truncated: result.truncated || result.events.length === 500,
    };
  }
  const leaves = [await page(from, to)];
  while (queries + 2 <= 7) {
    let widest = 60000,
      index = -1;
    for (const [i, p] of leaves.entries()) {
      if (p.truncated && p.to - p.from > widest) {
        widest = p.to - p.from;
        index = i;
      }
    }
    if (index < 0) break;
    const p = leaves[index],
      mid = p.from + Math.floor(widest / 2);
    leaves.splice(index, 1, await page(p.from, mid), await page(mid, p.to));
  }
  // Reserve a share for every interval first. Redistribute unused capacity
  // rather than dropping a later interval or a sparse page's last settlement.
  let remaining = 500;
  const counts = new Map();
  const shortestFirst = [...leaves].sort((a, b) => a.events.length - b.events.length);
  for (const [i, p] of shortestFirst.entries()) {
    const count = Math.min(p.events.length, Math.floor(remaining / (leaves.length - i)));
    counts.set(p, count);
    remaining -= count;
  }
  const intervals = leaves.map((p) => ({
    from: p.from,
    to: p.to,
    events: counts.get(p),
    truncated: p.truncated || counts.get(p) < p.events.length,
  }));
  return {
    events: leaves.flatMap((p) => p.events.slice(0, counts.get(p))),
    truncated: intervals.some((p) => p.truncated),
    retrieval: { queries, intervals },
  };
}

// Cumulative step durations include overlap. Do not present their sum as wall time.
export function investigationDetails(runs) {
  const models = [],
    tools = [],
    faults = [],
    links = [];
  let largeContextCalls = 0;
  for (const run of runs) {
    const traceId = run.traceId;
    for (const step of run.steps) {
      const { durationMs } = step;
      if (step.kind === "model") {
        const inputSideTokens = step.inTok + step.cacheRead + step.cacheWrite;
        if (inputSideTokens >= 100000) largeContextCalls++;
        models.push({
          traceId,
          provider: step.provider,
          model: step.model,
          durationMs,
          inputSideTokens,
          outputTokens: step.outTok,
          unattributed: step.unattributed,
        });
      } else
        tools.push({ traceId, tool: step.tool, durationMs, rootResumed: run.resumed === true });
    }
    for (const { kind, tool, model, durationMs, category } of run.anomalies) {
      if (kind.endsWith("_fault") || kind === "model_error")
        faults.push({
          traceId,
          kind,
          tool,
          model,
          durationMs,
          category: FAILURE_TYPES.includes(category) ? category : undefined,
        });
    }
    for (const { tool, callerTraceId } of run.linkedSubmissions)
      links.push({ traceId, tool, callerTraceId });
  }
  const top = (items) => items.sort((a, b) => b.durationMs - a.durationMs).slice(0, 5);
  return {
    resumedRoots: runs.filter((r) => r.resumed).length,
    modelSpans: models.length,
    toolCalls: tools.length,
    largeContextCalls,
    longestModels: top(models),
    longestTools: top(tools),
    faults: faults.slice(0, 5),
    faultsTruncated: faults.length > 5,
    callerLinks: links.slice(0, 5),
    callerLinksTruncated:
      links.length > 5 || runs.some((r) => r.linkedSubmissionsTruncated === true),
  };
}
