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

const serviceFilter =
  'filters: [{ key: "$metadata.service", operation: "eq", type: "string", value: "agent-worker" }]';
const timeframe = "timeframe: { from: 1796238748057, to: 1796240548057 }";

test("permits only bounded read-only Workers Observability POST endpoints", () => {
  const requests = {
    keys: `body: { datasets: [], from: 1796238748057, to: 1796240548057, limit: 100, ${serviceFilter} }`,
    values: `body: { datasets: ["otel"], ${timeframe}, limit: 100, ${serviceFilter}, key: "name", type: "string" }`,
    query: `body: { datasets: ["otel"], ${timeframe}, limit: 100, dry: true, ${serviceFilter} }`,
  };
  for (const [endpoint, body] of Object.entries(requests)) {
    assert.equal(
      cloudflareExecuteIsReadOnly(
        `async () => cloudflare.request({ method: "POST", path: \`/accounts/\${accountId}/workers/observability/telemetry/${endpoint}\`, ${body} })`,
      ),
      true,
    );
  }
  assert.equal(
    cloudflareExecuteIsReadOnly(
      `async () => { await cloudflare.request({ method: "GET", path: "/accounts" }); return cloudflare.request({ method: "POST", path: "/accounts/0123456789abcdef0123456789abcdef/workers/observability/telemetry/query", body: { datasets: ["otel"], ${timeframe}, limit: 200, dry: true, ${serviceFilter} } }); }`,
    ),
    true,
  );
});

test("fails closed for mutations, dynamic requests, and unbounded telemetry queries", () => {
  const boundedQuery = `body: { datasets: ["otel"], ${timeframe}, limit: 100, dry: true, ${serviceFilter} }`;
  for (const code of [
    'async () => cloudflare.request({ method: "DELETE", path: "/resource" })',
    'async () => cloudflare.request({ method: selectedMethod, path: "/resource" })',
    'async () => cloudflare.request({ method: "POST", path: "/resource" })',
    'async () => cloudflare.request({ method: "POST", path: endpoint })',
    'async () => cloudflare.request({ method: "POST", path: "/accounts/0123456789abcdef0123456789abcdef/workers/observability/telemetry/query/saved" })',
    'async () => cloudflare.request({ method: "POST", path: "/accounts/0123456789abcdef0123456789abcdef/workers/observability/telemetry/query", body: {} })',
    `async () => cloudflare.request({ method: "POST", path: "/accounts/0123456789abcdef0123456789abcdef/workers/observability/telemetry/query", body: { datasets: ["otel"], ${timeframe}, limit: 501, dry: true, ${serviceFilter} } })`,
    `async () => cloudflare.request({ method: "POST", path: "/accounts/0123456789abcdef0123456789abcdef/workers/observability/telemetry/query", body: { datasets: ["otel"], timeframe: { from: 1795630000000, to: 1796240548057 }, limit: 100, dry: true, ${serviceFilter} } })`,
    `async () => cloudflare.request({ method: "POST", path: "/accounts/0123456789abcdef0123456789abcdef/workers/observability/telemetry/query", body: { datasets: ["otel"], ${timeframe}, limit: 100, ${serviceFilter} } })`,
    `async () => cloudflare.request({ method: "POST", path: "/accounts/0123456789abcdef0123456789abcdef/workers/observability/telemetry/query", body: { datasets: ["otel"], ${timeframe}, limit: 100, dry: true, filters: [] } })`,
    `async () => cloudflare.request({ method: "POST", path: "/accounts/0123456789abcdef0123456789abcdef/workers/observability/telemetry/query", ${boundedQuery.replace("body: {", "body: queryBody /* {")} })`,
    'async () => { await cloudflare.request({ method: "GET", path: "/accounts" }); return cloudflare.request({ method: selectedMethod, path: "/resource" }); }',
    "async () => ({ ok: true })",
  ]) {
    assert.equal(cloudflareExecuteIsReadOnly(code), false, code);
  }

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
        "Cloudflare Agent Tracing is read-only. Use explicit GET requests or bounded, dry-run Workers Observability telemetry queries with an exact service filter.",
    },
  );
});
