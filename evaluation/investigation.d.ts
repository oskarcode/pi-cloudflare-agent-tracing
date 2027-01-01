import type { TraceRun } from "./index.js";
/** Each read must cover [from, to) in milliseconds and use aliases stable across this investigation only. */
export function investigateWindow<T>(
  from: number,
  to: number,
  read: (from: number, to: number) => Promise<{ events: readonly T[]; truncated: boolean }>,
): Promise<{
  events: T[];
  truncated: boolean;
  retrieval: {
    queries: number;
    intervals: { from: number; to: number; events: number; truncated: boolean }[];
  };
}>;

export function investigationDetails(runs: readonly TraceRun[]): {
  resumedRoots: number;
  modelSpans: number;
  toolCalls: number;
  largeContextCalls: number;
  longestModels: {
    traceId: string;
    provider: string;
    model: string;
    durationMs: number;
    inputSideTokens: number;
    outputTokens: number;
    unattributed: boolean;
  }[];
  longestTools: { traceId: string; tool: string; durationMs: number; rootResumed: boolean }[];
  faults: {
    traceId: string;
    kind: string;
    category?: string;
    tool?: string;
    model?: string;
    durationMs?: number;
  }[];
  faultsTruncated: boolean;
  callerLinks: { traceId: string; callerTraceId: string; tool: string }[];
  callerLinksTruncated: boolean;
};
