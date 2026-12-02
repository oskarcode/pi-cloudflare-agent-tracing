import assert from "node:assert/strict";
import test from "node:test";
import { summarizeSessionContext } from "./summarize-session-context.mjs";

test("removes prompts, answers, tool arguments, and tool results", () => {
  const summary = summarizeSessionContext({
    query: { workspaceId: "space-1", conversationId: 2, taskId: 3 },
    entriesScanned: 4,
    historyPagesLoaded: 1,
    contextEntries: [
      {
        id: 8,
        kind: "pi.assistant",
        byTaskId: 3,
        model: [
          {
            role: "assistant",
            stopReason: "toolUse",
            usage: { input: 10, output: 2, cost: { total: 0.01 } },
            content: [
              { type: "text", text: "private answer" },
              { type: "thinking", thinking: "private reasoning" },
              { type: "toolCall", id: "call-1", name: "search", arguments: { secret: "x" } },
            ],
          },
          {
            role: "toolResult",
            toolCallId: "call-1",
            toolName: "search",
            isError: false,
            content: [{ type: "text", text: "private result" }],
          },
        ],
      },
    ],
  });

  const encoded = JSON.stringify(summary);
  assert.equal(encoded.includes("private"), false);
  assert.equal(encoded.includes("secret"), false);
  assert.deepEqual(summary.entries[0].messages[0].toolCalls, [
    { id: "call-1", name: "search" },
  ]);
  assert.equal(summary.entries[0].messages[0].textBlocks, 1);
  assert.equal(summary.entries[0].messages[1].isError, false);
});
