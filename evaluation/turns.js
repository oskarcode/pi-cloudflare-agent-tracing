// Normalize only the content-free Pi vocabulary, not arbitrary attributes, bodies or errors.
const id = (value) =>
  (typeof value === "number" || (typeof value === "string" && /^\d+$/.test(value))) &&
  Number.isSafeInteger(Number(value)) &&
  Number(value) > 0
    ? Number(value)
    : null;
const amount = (value) =>
  Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : 0;
const label = (value) =>
  typeof value === "string" && /^[\w./:+=-]{1,160}$/.test(value) ? value : undefined;
const modelLabel = (value) =>
  typeof value === "string" && value.length <= 160 && /^@cf\/[\w.-]+\/[\w.-]+$/.test(value)
    ? value
    : label(value);
const money = (n) => Number(n.toFixed(6));
const unique = (values) => [...new Set(values.filter((v) => v != null))];

// Failure labels are intentional categories. Never copy arbitrary names, reasons, or thrown values.
export const FAILURE_TYPES = Object.freeze([
  "resource_not_found",
  "invalid_request",
  "edit_failed",
  "deployment_failed",
  "provider_error",
  "task_failed",
  "task_orphaned",
  "task_faulted",
]);

// Keep the historical hit rate; cache writes count only in the full prompt share.
export function cacheMetrics(input, cacheRead, cacheWrite) {
  const percent = (total) => (total ? Number(((cacheRead * 100) / total).toFixed(1)) : 0);
  return {
    cacheHitRatePct: percent(input + cacheRead),
    cacheReadSharePct: percent(input + cacheRead + cacheWrite),
  };
}

export function normalizeEvidence(events) {
  if (!Array.isArray(events) || events.length > 500)
    throw new RangeError("Expected at most 500 telemetry events");
  const spans = [];
  for (const e of events) {
    const s = e?.source,
      meta = e?.$metadata;
    const traceId = label(s?.traceId ?? meta?.traceId);
    if (
      !traceId ||
      traceId === "unknown" ||
      !["pi.durable.submit", "pi.durable.phase", "pi.ai.request"].includes(s?.name)
    )
      continue;
    const start = s.startTime ?? e.timestamp;
    const ts = amount(start);
    const durationMs = amount(s.durationMS ?? s.endTime - ts);
    const settlements = [];
    const add = (submission, status, answer, conversation) => {
      if (status === "done" || status === "unanswered")
        settlements.push({
          submission: id(submission),
          status,
          answer: id(answer),
          conversation: id(conversation),
        });
    };
    // The stable mirror protects late settlement on v0.5.2+. Earlier adapters only emit events.
    const m = s.settlement;
    if (m) add(m.submission_id, m.status, m.answer_entry_id, m.conversation_id);
    let compaction = false;
    for (const entry of Object.values(s.event ?? {}).slice(0, 64)) {
      const a = entry?.attribute;
      if (entry?.name === "pi.durable.submission")
        add(
          a?.submission?.id,
          a?.status,
          a?.answer?.entry_id ?? a?.answer?.entry?.id,
          a?.conversation?.id,
        );
      if (entry?.name === "pi.durable.entry" && a?.entry?.kind === "pi.compaction")
        compaction = true;
    }
    const span = {
      traceId,
      timingKnown:
        Number.isFinite(start) &&
        start >= 0 &&
        ((Number.isFinite(s.durationMS) && s.durationMS >= 0) ||
          (Number.isFinite(s.endTime) && s.endTime >= ts)),
      ts,
      durationMs,
      name: s.name,
      spanId: label(s.spanId),
      session: label(s.cloudflare?.durable_object?.id),
      version: label(s.cloudflare?.script_version?.id),
      submission: id(s.submission?.id),
      conversation: id(s.conversation?.id),
      settlements,
      compaction,
      type: label(s.submission?.type),
      status: label(meta?.spanStatus),
      outcome: label(s.outcome),
      task: id(s.task?.id),
      tool: label(s.tool?.name),
      call: label(s.tool?.call_id),
      revision: label(s.skill?.revision),
      category: FAILURE_TYPES.includes(s.failure?.type) ? s.failure.type : undefined,
      error: meta?.spanStatus === "error" || Boolean(s.error?.name) || s.outcome === "faulted",
      resumed: s.resumed === true,
    };
    // Pi Durable adds the caller first for input/continue. Later links can be steering.
    if (span.name === "pi.durable.submit" && ["input", "continue"].includes(span.type)) {
      const caller = s.link?.[0];
      span.callerTrace = label(caller?.trace_id);
      span.callerSpan = label(caller?.span_id);
    }
    if (s.name === "pi.ai.request") {
      const usage = s.usage,
        u = amount(usage?.input),
        o = amount(usage?.output),
        cache = amount(usage?.cache_read),
        write = amount(usage?.cache_write);
      const model =
        modelLabel(
          s.model?.id ??
            s.model ??
            s.response?.model ??
            s.request?.model ??
            s.gen_ai?.request?.model,
        ) ?? "unknown";
      const provider = label(s.provider ?? s.gen_ai?.system) ?? "unknown";
      const stopReason = label(s.stop?.reason ?? s.stop ?? s.stop_reason ?? meta?.spanStatus);
      const raw = s.cost?.total ?? usage?.cost?.total;
      span.model = {
        kind: "model",
        ts,
        durationMs,
        provider,
        model,
        stopReason,
        inTok: u,
        outTok: o,
        cacheRead: cache,
        cacheWrite: write,
        totalTokens: amount(usage?.total_tokens) || u + o + cache + write,
        costUsd: Number.isFinite(raw) && raw >= 0 ? raw : null,
        failed: span.error || stopReason === "error",
        unattributed: model === "unknown" || model === "unset",
      };
    }
    spans.push(span);
  }
  return spans;
}

// Group by exact trace. Numeric IDs are local to a Durable Object: never join across traces by ID or timestamp.
export function reconstructTurns(spans, options = {}) {
  const groups = new Map();
  const callers = new Map();
  for (const span of spans) {
    if (options.traceId && span.traceId !== options.traceId) continue;
    if (!groups.has(span.traceId)) groups.set(span.traceId, []);
    groups.get(span.traceId).push(span);
    if (span.spanId) {
      const key = span.traceId + "|" + span.spanId;
      callers.set(key, callers.has(key) ? null : span);
    }
  }
  // An alarm may start a new root. Attach only a uniquely identified settlement
  // to one admission on the very same DO, never by a local submission ID alone.
  const admissions = new Map();
  const key = (s, submission) =>
    s.session && submission ? JSON.stringify([s.session, submission]) : null;
  for (const s of spans)
    if (s.name === "pi.durable.submit" && groups.has(s.traceId)) {
      const k = key(s, s.submission);
      if (k)
        admissions.set(k, admissions.has(k) && admissions.get(k) !== s.traceId ? null : s.traceId);
    }
  for (const [tid, group] of groups) {
    if (group.some((s) => s.name === "pi.durable.submit")) continue;
    const owners = unique(
      group.flatMap((s) => s.settlements.map((x) => admissions.get(key(s, x.submission)))),
    );
    const target = groups.get(owners[0]);
    if (
      target &&
      owners.length === 1 &&
      unique(group.map((s) => s.session)).length === 1 &&
      unique(group.flatMap((s) => [s.submission, ...s.settlements.map((x) => x.submission)]))
        .length === 1
    ) {
      target.push(...group);
      groups.delete(tid);
    }
  }
  const runs = [];
  for (const [traceId, group] of groups) {
    const seen = new Set();
    const rows = group
      .filter(
        (s) =>
          !s.spanId ||
          (!seen.has(s.traceId + "|" + s.spanId) && seen.add(s.traceId + "|" + s.spanId)),
      )
      .sort((a, b) => a.ts - b.ts);
    // A link describes the caller, not ownership of any other span or settlement.
    const traceIds = unique(rows.map((s) => s.traceId));
    const linkedSubmissions = [];
    let nested = false;
    for (const s of rows) {
      if (!s.callerSpan || !s.callerTrace || !s.session || !s.submission || !s.conversation)
        continue;
      const caller = callers.get(s.callerTrace + "|" + s.callerSpan);
      if (caller?.name !== "pi.durable.phase" || !caller.tool || caller.session !== s.session)
        continue;
      // Even when the outer admission was not sampled, a caller in this envelope
      // prevents attributing the whole trace to the nested submission.
      if (traceIds.includes(caller.traceId)) nested = true;
      else if (options.conversationId != null || options.submissionId != null) continue;
      linkedSubmissions.push({
        submissionId: s.submission,
        conversationId: s.conversation,
        callerTraceId: caller.traceId,
        tool: caller.tool,
        taskId: caller.task,
      });
    }
    const settlements = rows.flatMap((s) => s.settlements);
    const submissions = unique([...rows, ...settlements].map((x) => x.submission));
    const conversations = unique([...rows, ...settlements].map((x) => x.conversation));
    const sessions = unique(rows.map((x) => x.session));
    const answers = unique(settlements.map((x) => x.answer));
    const statuses = unique(settlements.map((x) => x.status));
    const ambiguous =
      nested ||
      [submissions, conversations, sessions, answers, statuses].some(
        (values) => values.length > 1,
      ) ||
      settlements.some((x) => !x.submission) ||
      (statuses[0] === "unanswered" && answers.length > 0);
    const submissionId = ambiguous ? null : (submissions[0] ?? null);
    const conversationId = ambiguous ? null : (conversations[0] ?? null);
    if (options.conversationId != null && options.conversationId !== conversationId) continue;
    if (options.submissionId != null && options.submissionId !== submissionId) continue;
    const settlementStatus = ambiguous ? null : (statuses[0] ?? null);
    const answerEntryId = ambiguous ? null : (answers[0] ?? null);
    const firstTs = rows[0].ts,
      lastTs = Math.max(...rows.map((x) => x.ts + x.durationMs));
    const steps = [],
      tools = new Map(),
      anomalies = [];
    let cost = 0,
      priced = 0,
      estimated = 0,
      missing = 0,
      modelCalls = 0,
      unattributedModelCalls = 0,
      inputTokens = 0,
      cacheReadTokens = 0,
      cacheWriteTokens = 0,
      outputTokens = 0,
      totalTokens = 0;
    for (const s of rows) {
      const { ts, durationMs } = s;
      if (s.model) {
        const step = { ...s.model };
        if (step.unattributed) unattributedModelCalls++;
        else modelCalls++;
        if (step.costUsd !== null) priced++;
        else {
          const estimate =
            !step.unattributed && step.totalTokens > 0 ? options.estimateCost?.(step) : undefined;
          if (Number.isFinite(estimate) && estimate >= 0) {
            step.costUsd = money(estimate);
            step.costEstimated = true;
            estimated++;
          } else missing++;
        }
        cost += step.costUsd ?? 0;
        inputTokens += step.inTok;
        cacheReadTokens += step.cacheRead;
        cacheWriteTokens += step.cacheWrite;
        outputTokens += step.outTok;
        totalTokens += step.totalTokens;
        if (step.failed)
          anomalies.push({
            ts,
            kind: "model_error",
            category: s.category,
            model: step.provider + ":" + step.model,
            durationMs,
          });
        steps.push(step);
      } else if (s.name === "pi.durable.submit" && s.error) {
        anomalies.push({ ts, kind: "submit_fault", category: s.category, durationMs });
      } else if (s.name === "pi.durable.phase") {
        if (s.error)
          anomalies.push({
            ts,
            category: s.category,
            kind: s.tool ? "tool_fault" : "phase_fault",
            tool: s.tool ?? "phase",
            durationMs,
          });
        if (!s.tool) continue;
        // A single Pi task may park, resume and finish across multiple phases.
        const identity = s.task ?? s.call;
        const key = identity == null ? null : JSON.stringify([s.session, s.tool, identity]);
        const prior = key != null ? tools.get(key) : null;
        if (prior) {
          prior.durationMs += durationMs;
          prior.phases++;
          prior.status = s.status;
          prior.outcome = s.outcome;
          prior.failed = s.error;
          prior.revision ??= s.revision;
        } else {
          const step = {
            kind: "tool",
            ts,
            durationMs,
            tool: s.tool,
            taskId: s.task,
            callId: s.call,
            revision: s.revision,
            outcome: s.outcome,
            status: s.status,
            failed: s.error,
            phases: 1,
          };
          if (key != null) tools.set(key, step);
          steps.push(step);
        }
      }
    }
    let prev = 0;
    for (const step of steps)
      if (step.kind === "model") {
        if (!ambiguous && prev > 20000 && step.cacheRead < prev * 0.6 && step.inTok > 10000)
          anomalies.push({ ts: step.ts, kind: "prompt_cache_drop" });
        prev = step.cacheRead;
      }
    const admitted = rows.some(
      (s) =>
        s.name === "pi.durable.submit" && s.submission === submissionId && submissionId != null,
    );
    const outcome = settlementStatus === "done" ? "completed" : (settlementStatus ?? "unknown");
    const complete =
      admitted &&
      !!conversationId &&
      !!settlementStatus &&
      !!modelCalls &&
      rows.every((s) => s.timingKnown) &&
      (outcome !== "completed" || answerEntryId != null) &&
      !steps.some(
        (step) => step.unattributed || (step.kind === "tool" && !step.taskId && !step.callId),
      );
    runs.push({
      traceId,
      traceIds,
      submissionId,
      conversationId,
      settlementStatus,
      answerEntryId,
      outcome,
      ambiguous,
      coverage: complete ? "complete" : "partial",
      admitted,
      session: sessions.length === 1 ? sessions[0] : undefined,
      versions: unique(rows.map((s) => s.version)),
      compaction: rows.some((s) => s.compaction),
      resumed: rows.some((s) => s.resumed),
      firstTs,
      lastTs,
      durationMs: lastTs - firstTs,
      spans: rows.length,
      linkedSubmissions: linkedSubmissions.slice(0, 8),
      linkedSubmissionsTruncated: linkedSubmissions.length > 8,
      steps,
      anomalies,
      modelCalls,
      unattributedModelCalls,
      toolCalls: steps.filter((x) => x.kind === "tool").length,
      inputTokens,
      cacheReadTokens,
      cacheWriteTokens,
      outputTokens,
      totalTokens,
      ...cacheMetrics(inputTokens, cacheReadTokens, cacheWriteTokens),
      costTotalUsd: money(cost),
      pricedCalls: priced,
      estimatedCalls: estimated,
      unpricedCalls: missing,
    });
  }
  return runs.sort((a, b) => b.firstTs - a.firstTs);
}
