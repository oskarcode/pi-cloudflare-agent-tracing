interface CommandContext {
  isIdle(): boolean;
  ui: { notify(message: string, level: "info" | "warning" | "error"): void };
}

interface ToolCallEvent {
  toolName: string;
  input: Record<string, unknown>;
}

interface PiExtensionApi {
  registerMcpServer(name: string, config: Record<string, unknown>): void;
  registerCommand(
    name: string,
    options: {
      description: string;
      handler(args: string, context: CommandContext): Promise<void> | void;
    },
  ): void;
  sendUserMessage(
    content: string,
    options?: { deliverAs?: "steer" | "followUp"; expandPromptTemplates?: boolean },
  ): void;
  on(
    event: "tool_call",
    handler: (event: ToolCallEvent) => { block: true; reason: string } | undefined,
  ): () => void;
}

const SKILL = "cloudflare-agent-tracing";
const CLOUDFLARE_EXECUTE_SUFFIX = "cloudflare_execute";
const REQUEST_CALL = "cloudflare.request";
const PROPERTY_LITERAL = (name: string) =>
  new RegExp(`\\b${name}\\s*:\\s*(["'\\x60])([^"'\\x60]+)\\1`, "iu");
const READ_ONLY_OBSERVABILITY_POST =
  /^\/accounts\/(?:[a-f\d]{32}|\$\{[^}]+\})\/workers\/observability\/telemetry\/(keys|query|values)$/iu;
const MAX_OBSERVABILITY_LIMIT = 500;
const MAX_OBSERVABILITY_WINDOW_MS = 7 * 24 * 60 * 60 * 1_000;

export const command = {
  name: "pi-trace",
  description: "Trace Pi agent behavior, skills, models, tools, effects, fulfillment, and recovery",
  fallback: "the current project during the last 30 minutes",
} as const;

const extractRequestArguments = (code: string): string[] | undefined => {
  const requests: string[] = [];
  let searchFrom = 0;
  while (true) {
    const callAt = code.indexOf(REQUEST_CALL, searchFrom);
    if (callAt < 0) break;
    let cursor = callAt + REQUEST_CALL.length;
    while (/\s/u.test(code[cursor] ?? "")) cursor += 1;
    if (code[cursor] !== "(") return undefined;

    const argumentStart = cursor + 1;
    let depth = 1;
    let quote: string | undefined;
    let escaped = false;
    for (cursor = argumentStart; cursor < code.length; cursor += 1) {
      const character = code[cursor];
      if (quote) {
        if (escaped) escaped = false;
        else if (character === "\\") escaped = true;
        else if (character === quote) quote = undefined;
        continue;
      }
      if (character === '"' || character === "'" || character === "`") {
        quote = character;
        continue;
      }
      if (character === "(") depth += 1;
      if (character === ")") depth -= 1;
      if (depth === 0) break;
    }
    if (depth !== 0) return undefined;
    requests.push(code.slice(argumentStart, cursor));
    searchFrom = cursor + 1;
  }
  return requests.length > 0 ? requests : undefined;
};

const numericProperty = (request: string, name: string): number | undefined => {
  const value = new RegExp(`\\b${name}\\s*:\\s*(\\d{10,13})\\b`, "u").exec(request)?.[1];
  return value ? Number(value) : undefined;
};

const telemetryPostIsBounded = (request: string, endpoint: string): boolean => {
  if (!/\bbody\s*:\s*\{/u.test(request)) return false;
  if (!/\bdatasets\s*:/u.test(request) || !/\bfilters\s*:/u.test(request)) return false;
  if (!request.includes('"$metadata.service"') && !request.includes("'$metadata.service'")) {
    return false;
  }

  const from = numericProperty(request, "from");
  const to = numericProperty(request, "to");
  const limits = [...request.matchAll(/\blimit\s*:\s*(\d+)\b/gu)].map((match) =>
    Number(match[1]),
  );
  if (!from || !to || to <= from || to - from > MAX_OBSERVABILITY_WINDOW_MS) return false;
  if (limits.length === 0 || limits.some((limit) => limit < 1 || limit > MAX_OBSERVABILITY_LIMIT)) {
    return false;
  }
  if ((endpoint === "query" || endpoint === "values") && !/\btimeframe\s*:/u.test(request)) {
    return false;
  }
  return endpoint !== "query" || /\bdry\s*:\s*true\b/u.test(request);
};

const requestIsReadOnly = (request: string): boolean => {
  const methods = [...request.matchAll(/\bmethod\s*:/giu)];
  const paths = [...request.matchAll(/\bpath\s*:/giu)];
  if (methods.length !== 1 || paths.length !== 1) return false;

  const method = PROPERTY_LITERAL("method").exec(request)?.[2]?.toUpperCase();
  const path = PROPERTY_LITERAL("path").exec(request)?.[2];
  if (!method || !path) return false;
  if (method === "GET") return true;
  const endpoint = READ_ONLY_OBSERVABILITY_POST.exec(path)?.[1]?.toLowerCase();
  return method === "POST" && Boolean(endpoint && telemetryPostIsBounded(request, endpoint));
};

export const cloudflareExecuteIsReadOnly = (code: unknown): boolean => {
  if (typeof code !== "string") return false;
  const requests = extractRequestArguments(code);
  return Boolean(requests?.every(requestIsReadOnly));
};

export default function cloudflareAgentTracing(pi: PiExtensionApi): void {
  pi.registerMcpServer("cloudflare", {
    url: "https://mcp.cloudflare.com/mcp",
    exposure: "codemode",
    timeout: 90,
    description:
      "Read Cloudflare configuration, Workers observability, deployments, traces, and documentation.",
  });

  // The package is an investigator, not a deployment or repair tool. Fail closed unless
  // each request is an explicit GET or one of Cloudflare's read-only telemetry POST queries.
  pi.on("tool_call", (event) => {
    if (!event.toolName.endsWith(CLOUDFLARE_EXECUTE_SUFFIX)) return undefined;
    if (cloudflareExecuteIsReadOnly(event.input.code)) return undefined;
    return {
      block: true,
      reason:
        "Cloudflare Agent Tracing is read-only. Use explicit GET requests or bounded, dry-run Workers Observability telemetry queries with an exact service filter.",
    };
  });

  pi.registerCommand(command.name, {
    description: command.description,
    handler: (args, context) => {
      const target = args.trim() || command.fallback;
      pi.sendUserMessage(`/skill:${SKILL} ${target}`, {
        ...(context.isIdle() ? {} : { deliverAs: "followUp" as const }),
        expandPromptTemplates: true,
      });
      if (!context.isIdle()) context.ui.notify(`${command.name} queued`, "info");
    },
  });
}
