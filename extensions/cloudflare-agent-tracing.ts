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
const METHOD_LITERAL = /\bmethod\s*:\s*["'`](GET|POST|PUT|PATCH|DELETE)["'`]/giu;

export const commands = [
  {
    name: "agent-trace",
    description: "Trace one Cloudflare agent request or bounded time window",
    mode: "trace",
    fallback: "the current project during the last 30 minutes",
  },
  {
    name: "agent-health",
    description: "Report Cloudflare agent health, errors, recovery, and latency",
    mode: "health",
    fallback: "the current project during the last 60 minutes",
  },
  {
    name: "agent-cost",
    description: "Analyze provider- or Pi-reported model usage and cost evidence",
    mode: "cost",
    fallback: "the current project during the last 24 hours",
  },
  {
    name: "agent-eval",
    description: "Evaluate whether an agent fulfilled a request",
    mode: "evaluate",
    fallback: "the target described in the current conversation",
  },
  {
    name: "agent-incident",
    description: "Produce an evidence-linked Cloudflare agent incident report",
    mode: "incident",
    fallback: "the current project during the last 30 minutes",
  },
] as const;

export const cloudflareExecuteIsReadOnly = (code: unknown): boolean => {
  if (typeof code !== "string" || !code.includes("cloudflare.request")) return false;
  const methods = [...code.matchAll(METHOD_LITERAL)].map((match) => match[1]?.toUpperCase());
  return methods.length > 0 && methods.every((method) => method === "GET");
};

export default function cloudflareAgentTracing(pi: PiExtensionApi): void {
  pi.registerMcpServer("cloudflare", {
    url: "https://mcp.cloudflare.com/mcp",
    exposure: "codemode",
    timeout: 90,
    description:
      "Read Cloudflare configuration, Workers observability, deployments, traces, and documentation.",
  });

  // The package is an investigator, not a deployment or repair tool. Fail closed for
  // cloudflare_execute unless every statically visible API request is an explicit GET.
  pi.on("tool_call", (event) => {
    if (!event.toolName.endsWith(CLOUDFLARE_EXECUTE_SUFFIX)) return undefined;
    if (cloudflareExecuteIsReadOnly(event.input.code)) return undefined;
    return {
      block: true,
      reason:
        "Cloudflare Agent Tracing is read-only. cloudflare_execute requires explicit GET requests only.",
    };
  });

  for (const command of commands) {
    pi.registerCommand(command.name, {
      description: command.description,
      handler: (args, context) => {
        const target = args.trim() || command.fallback;
        pi.sendUserMessage(`/skill:${SKILL} ${command.mode} ${target}`, {
          ...(context.isIdle() ? {} : { deliverAs: "followUp" as const }),
          expandPromptTemplates: true,
        });
        if (!context.isIdle()) context.ui.notify(`${command.name} queued`, "info");
      },
    });
  }
}
