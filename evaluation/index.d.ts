export { investigateWindow, investigationDetails } from "./investigation.js";
export const FAILURE_TYPES: readonly [
  "resource_not_found",
  "invalid_request",
  "edit_failed",
  "deployment_failed",
  "provider_error",
  "task_failed",
  "task_orphaned",
  "task_faulted",
];
export interface ModelStep {
  kind: "model";
  ts: number;
  durationMs: number;
  model: string;
  provider: string;
  inTok: number;
  outTok: number;
  cacheRead: number;
  cacheWrite: number;
  totalTokens: number;
  costUsd: number | null;
  costEstimated?: boolean;
  unattributed: boolean;
  stopReason?: string;
  failed: boolean;
}
export interface ToolStep {
  kind: "tool";
  ts: number;
  durationMs: number;
  tool: string;
  phases: number;
  failed: boolean;
  taskId: number | null;
  callId?: string;
  status?: string;
  outcome?: string;
  revision?: string;
}
export function cacheMetrics(
  input: number,
  cacheRead: number,
  cacheWrite: number,
): {
  cacheHitRatePct: number;
  cacheReadSharePct: number;
};
export interface TraceRun {
  traceId: string;
  traceIds: string[];
  submissionId: number | null;
  conversationId: number | null;
  settlementStatus: "done" | "unanswered" | null;
  answerEntryId: number | null;
  outcome: "completed" | "unanswered" | "unknown";
  ambiguous: boolean;
  coverage: "complete" | "partial";
  admitted: boolean;
  session?: string;
  versions: string[];
  compaction: boolean;
  resumed: boolean;
  firstTs: number;
  lastTs: number;
  durationMs: number;
  spans: number;
  linkedSubmissions: {
    submissionId: number;
    conversationId: number;
    callerTraceId: string;
    tool: string;
    taskId: number | null;
  }[];
  linkedSubmissionsTruncated: boolean;
  steps: (ModelStep | ToolStep)[];
  anomalies: {
    ts: number;
    kind: string;
    category?: (typeof FAILURE_TYPES)[number];
    model?: string;
    tool?: string;
    durationMs?: number;
  }[];
  modelCalls: number;
  unattributedModelCalls: number;
  toolCalls: number;
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  totalTokens: number;
  cacheHitRatePct: number;
  cacheReadSharePct: number;
  costTotalUsd: number;
  pricedCalls: number;
  estimatedCalls: number;
  unpricedCalls: number;
}
export interface Finding {
  rule: string;
  classification: "candidate" | "observed";
  occurrences: number;
  scope: "root" | "turn";
  affectedRoots: number;
  affectedTurns: number;
  evidenceRefs: string[];
}
export interface Evaluation {
  schemaVersion: 1;
  versions: string[];
  coverage: { observed: number; complete: number; partial: number; truncated: boolean };
  metrics: {
    completed: number;
    unanswered: number;
    unknown: number;
    medianDurationMs: number | null;
    p95DurationMs: number | null;
    meanToolCalls: number | null;
    meanModelCalls: number | null;
    meanCostUsd: number | null;
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    totalTokens: number;
    cacheHitRatePct: number;
    cacheReadSharePct: number;
    costTotalUsd: number | null;
    pricedCalls: number;
    unattributedModelCalls: number;
    estimatedCalls: number;
    unpricedCalls: number;
  };
  findings: Finding[];
  limitations: string[];
}
export function normalizeEvidence(events: readonly unknown[]): readonly object[];
export function reconstructTurns(
  spans: ReturnType<typeof normalizeEvidence>,
  options?: {
    traceId?: string;
    conversationId?: number;
    submissionId?: number;
    estimateCost?: (step: ModelStep) => number | undefined;
  },
): TraceRun[];
export function evaluateRuns(
  runs: readonly TraceRun[],
  options?: {
    truncated?: boolean;
    toolKinds?: Readonly<Record<string, "remote" | "local">>;
    requiredTools?: readonly string[];
    discoveryTools?: readonly string[];
    readTools?: readonly string[];
  },
): Evaluation;
export function compareEvaluations(
  before: Evaluation,
  after: Evaluation,
): {
  comparable: boolean;
  delta: Partial<Record<keyof Evaluation["metrics"], number>>;
  notice: string;
};
export function evaluate(evidence: {
  submissionStatus?: string;
  finalAnswerPresent?: boolean;
  requiredTools?: { name: string; required: boolean; status: string }[];
  requiredEffects?: { name: string; required: boolean; status: string }[];
  constraints?: { name: string; status: string }[];
  terminalFailures?: unknown[];
  semanticJudge?: { verdict: string; score: number };
}): {
  verdict: string;
  score: number;
  deterministicScore: number;
  semanticEvidence: string;
  checks: { name: string; passed: boolean }[];
  limitations: string[];
};
