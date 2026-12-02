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

export const command = {
  name: "pi-trace",
  description: "Trace Pi agent behavior, skills, models, tools, effects, fulfillment, and recovery",
  fallback: "the current project during the last 30 minutes",
} as const;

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
