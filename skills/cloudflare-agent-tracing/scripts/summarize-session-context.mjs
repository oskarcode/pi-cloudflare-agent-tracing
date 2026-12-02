#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const path = process.argv[2];
  if (!path) {
    console.error(
      "Usage: node .pi/agent-tracing/scripts/summarize-session-context.mjs <session-context.json>",
    );
    process.exitCode = 2;
  } else {
    const input = JSON.parse(await readFile(path, "utf8"));
    console.log(JSON.stringify(summarizeSessionContext(input), null, 2));
  }
}

export function summarizeSessionContext(input) {
  const entries = Array.isArray(input?.contextEntries) ? input.contextEntries : [];
  return {
    query: contentFreeQuery(input?.query),
    entriesScanned: finiteNumber(input?.entriesScanned),
    historyPagesLoaded: finiteNumber(input?.historyPagesLoaded),
    entries: entries.map(summarizeEntry),
  };
}

function summarizeEntry(entry) {
  const messages = Array.isArray(entry?.model) ? entry.model : [];
  return {
    id: finiteNumber(entry?.id),
    kind: safeString(entry?.kind),
    byTaskId: finiteNumber(entry?.byTaskId),
    messages: messages.map(summarizeMessage).filter(Boolean),
  };
}

function summarizeMessage(message) {
  if (!message || typeof message !== "object") return undefined;
  const base = { role: safeString(message.role) };
  if (message.role === "assistant") {
    const content = Array.isArray(message.content) ? message.content : [];
    return {
      ...base,
      stopReason: safeString(message.stopReason),
      usage: summarizeUsage(message.usage),
      toolCalls: content
        .filter((item) => item && typeof item === "object" && item.type === "toolCall")
        .map((item) => ({ id: safeString(item.id), name: safeString(item.name) })),
      textBlocks: content.filter((item) => item?.type === "text").length,
      thinkingBlocks: content.filter((item) => item?.type === "thinking").length,
    };
  }
  if (message.role === "toolResult") {
    return {
      ...base,
      toolCallId: safeString(message.toolCallId),
      toolName: safeString(message.toolName),
      isError: message.isError === true,
    };
  }
  return base;
}

function summarizeUsage(usage) {
  if (!usage || typeof usage !== "object") return undefined;
  return {
    input: finiteNumber(usage.input),
    output: finiteNumber(usage.output),
    cacheRead: finiteNumber(usage.cacheRead),
    cacheWrite: finiteNumber(usage.cacheWrite),
    costTotal: finiteNumber(usage.cost?.total),
  };
}

function contentFreeQuery(query) {
  if (!query || typeof query !== "object") return undefined;
  return {
    workspaceId: safeString(query.workspaceId),
    conversationId: finiteNumber(query.conversationId),
    taskId: finiteNumber(query.taskId),
    callId: safeString(query.callId),
  };
}

function safeString(value) {
  return typeof value === "string" ? value.slice(0, 200) : undefined;
}

function finiteNumber(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}
