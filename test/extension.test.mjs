import assert from "node:assert/strict";
import test from "node:test";
import extension, {
  cloudflareExecuteIsReadOnly,
  command,
} from "../extensions/cloudflare-agent-tracing.ts";

function load() {
  const state = { servers: [], commands: new Map(), handlers: new Map(), messages: [] };
  const pi = {
    registerMcpServer(name, config) {
      state.servers.push({ name, config });
    },
    registerCommand(name, options) {
      state.commands.set(name, options);
    },
    sendUserMessage(content, options) {
      state.messages.push({ content, options });
    },
    on(name, handler) {
      state.handlers.set(name, handler);
      return () => state.handlers.delete(name);
    },
  };
  extension(pi);
  return state;
}

test("registers the Cloudflare MCP and one Pi trace command", () => {
  const state = load();
  assert.equal(state.servers[0].name, "cloudflare");
  assert.equal(state.servers[0].config.url, "https://mcp.cloudflare.com/mcp");
  assert.deepEqual([...state.commands.keys()], [command.name]);
});

test("expands a command through the portable tracing skill", async () => {
  const state = load();
  await state.commands.get("pi-trace").handler("worker last 5m --html", {
    isIdle: () => true,
    ui: { notify() {} },
  });
  assert.deepEqual(state.messages[0], {
    content: "/skill:cloudflare-agent-tracing worker last 5m --html",
    options: { expandPromptTemplates: true },
  });
});

test("queues investigations behind active work", async () => {
  const state = load();
  let notification;
  await state.commands.get("pi-trace").handler("", {
    isIdle: () => false,
    ui: { notify: (...args) => (notification = args) },
  });
  assert.equal(state.messages[0].options.deliverAs, "followUp");
  assert.equal(
    state.messages[0].content,
    "/skill:cloudflare-agent-tracing the current project during the last 30 minutes",
  );
  assert.deepEqual(notification, ["pi-trace queued", "info"]);
});

test("permits explicit GET-only execute code", () => {
  assert.equal(
    cloudflareExecuteIsReadOnly(
      'async () => cloudflare.request({ method: "GET", path: "/accounts" })',
    ),
    true,
  );
  assert.equal(
    cloudflareExecuteIsReadOnly(
      'async () => { await cloudflare.request({ method: "GET", path: "/a" }); return cloudflare.request({ method: `GET`, path: "/b" }); }',
    ),
    true,
  );
});

test("fails closed for mutations, dynamic methods, and unrelated code", () => {
  assert.equal(
    cloudflareExecuteIsReadOnly(
      'async () => cloudflare.request({ method: "DELETE", path: "/resource" })',
    ),
    false,
  );
  assert.equal(
    cloudflareExecuteIsReadOnly(
      'async () => cloudflare.request({ method: selectedMethod, path: "/resource" })',
    ),
    false,
  );
  assert.equal(cloudflareExecuteIsReadOnly("async () => ({ ok: true })"), false);

  const state = load();
  const gate = state.handlers.get("tool_call");
  assert.deepEqual(
    gate({
      toolName: "mcp__cloudflare__cloudflare_execute",
      input: { code: 'async () => cloudflare.request({ method: "POST", path: "/resource" })' },
    }),
    {
      block: true,
      reason:
        "Cloudflare Agent Tracing is read-only. cloudflare_execute requires explicit GET requests only.",
    },
  );
});
