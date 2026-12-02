export type AttributeValue =
  | string
  | number
  | boolean
  | readonly string[]
  | readonly number[]
  | readonly boolean[];

export interface SpanAttributes {
  [name: string]: AttributeValue | undefined;
}

export type TelemetryStatus =
  | { status: "ok" }
  | { status: "error"; error?: { name: string; message: string } };

export interface TelemetryLink {
  context: TelemetryContext;
  attributes?: SpanAttributes;
}

export interface TelemetryContext {
  startSpan<T>(
    options: { name: string; attributes?: SpanAttributes; links?: readonly TelemetryLink[] },
    callback: (span: TelemetrySpan) => T | Promise<T>,
  ): Promise<T>;
}

export interface TelemetrySpan extends TelemetryContext {
  addLink(link: TelemetryLink): void;
  addEvent(name: string, attributes?: SpanAttributes): void;
  setAttributes(attributes: SpanAttributes): void;
  setStatus(status: TelemetryStatus): void;
}

export interface CloudflareSpan {
  setAttribute(key: string, value: string | number | boolean): this;
  setAttributes(
    attributes: Record<string, string | number | boolean | undefined>,
  ): this;
  setStatus(status: { code: "unset" | "ok" | "error"; message?: string }): this;
  spanContext(): { traceId: string; spanId: string; traceFlags: number };
}

export interface CloudflareTracing {
  enterSpan<T>(name: string, callback: (span: CloudflareSpan) => T): T;
}

export interface CloudflareTelemetryOptions {
  /** Error messages can contain user/provider content and are redacted by default. */
  includeErrorMessages?: boolean;
  /** Events are encoded as bounded attributes because Workers custom spans have no event API. */
  maxEventsPerSpan?: number;
  maxLinksPerSpan?: number;
}

const DEFAULT_MAX_EVENTS = 32;
const DEFAULT_MAX_LINKS = 16;
const MAX_ERROR_MESSAGE = 500;

export function createCloudflareTelemetryContext(
  tracing: CloudflareTracing,
  options: CloudflareTelemetryOptions = {},
): TelemetryContext {
  return new CloudflareTelemetryContext(tracing, {
    includeErrorMessages: options.includeErrorMessages ?? false,
    maxEventsPerSpan: options.maxEventsPerSpan ?? DEFAULT_MAX_EVENTS,
    maxLinksPerSpan: options.maxLinksPerSpan ?? DEFAULT_MAX_LINKS,
  });
}

interface ResolvedOptions {
  includeErrorMessages: boolean;
  maxEventsPerSpan: number;
  maxLinksPerSpan: number;
}

class CloudflareTelemetryContext implements TelemetryContext {
  private readonly tracing: CloudflareTracing;
  private readonly options: ResolvedOptions;

  constructor(tracing: CloudflareTracing, options: ResolvedOptions) {
    this.tracing = tracing;
    this.options = options;
  }

  async startSpan<T>(
    options: { name: string; attributes?: SpanAttributes; links?: readonly TelemetryLink[] },
    callback: (span: TelemetrySpan) => T | Promise<T>,
  ): Promise<T> {
    return await this.tracing.enterSpan(options.name, (nativeSpan) => {
      const span = new CloudflareTelemetrySpan(this.tracing, nativeSpan, this.options);
      if (options.attributes) span.setAttributes(options.attributes);
      for (const link of options.links ?? []) span.addLink(link);

      let result: T | Promise<T>;
      try {
        result = callback(span);
      } catch (error) {
        span.finishError(error);
        return Promise.reject(error);
      }

      return Promise.resolve(result).then(
        (value) => {
          span.finishSuccess();
          return value;
        },
        (error: unknown) => {
          span.finishError(error);
          throw error;
        },
      );
    });
  }
}

class CloudflareTelemetrySpan implements TelemetrySpan {
  private settled = false;
  private explicitStatus = false;
  private eventCount = 0;
  private linkCount = 0;
  private readonly tracing: CloudflareTracing;
  private readonly nativeSpan: CloudflareSpan;
  private readonly options: ResolvedOptions;

  constructor(
    tracing: CloudflareTracing,
    nativeSpan: CloudflareSpan,
    options: ResolvedOptions,
  ) {
    this.tracing = tracing;
    this.nativeSpan = nativeSpan;
    this.options = options;
  }

  startSpan<T>(
    options: { name: string; attributes?: SpanAttributes; links?: readonly TelemetryLink[] },
    callback: (span: TelemetrySpan) => T | Promise<T>,
  ): Promise<T> {
    return new CloudflareTelemetryContext(this.tracing, this.options).startSpan(options, callback);
  }

  addLink(link: TelemetryLink): void {
    if (this.settled || this.linkCount >= this.options.maxLinksPerSpan) return;
    if (!(link.context instanceof CloudflareTelemetrySpan)) return;

    const index = this.linkCount++;
    const context = link.context.nativeSpan.spanContext();
    this.nativeSpan.setAttributes({
      [`link.${index}.trace_id`]: context.traceId,
      [`link.${index}.span_id`]: context.spanId,
      ...prefixAttributes(`link.${index}.attribute.`, link.attributes),
    });
  }

  addEvent(name: string, attributes?: SpanAttributes): void {
    if (this.settled || this.eventCount >= this.options.maxEventsPerSpan) return;
    const index = this.eventCount++;
    this.nativeSpan.setAttributes({
      [`event.${index}.name`]: name,
      ...prefixAttributes(`event.${index}.attribute.`, attributes),
    });
  }

  setAttributes(attributes: SpanAttributes): void {
    if (this.settled) return;
    this.nativeSpan.setAttributes(normalizeAttributes(attributes));
  }

  setStatus(status: TelemetryStatus): void {
    if (this.settled) return;
    this.explicitStatus = true;
    if (status.status === "ok") {
      this.nativeSpan.setStatus({ code: "ok" });
      return;
    }

    const message = this.options.includeErrorMessages
      ? status.error?.message.slice(0, MAX_ERROR_MESSAGE)
      : undefined;
    this.nativeSpan.setAttributes({ "error.name": status.error?.name });
    this.nativeSpan.setStatus({ code: "error", ...(message ? { message } : {}) });
  }

  finishSuccess(): void {
    if (this.settled) return;
    if (!this.explicitStatus) this.nativeSpan.setStatus({ code: "ok" });
    this.settled = true;
  }

  finishError(error: unknown): void {
    if (this.settled) return;
    const name = error instanceof Error ? error.name : "UnknownError";
    const message =
      this.options.includeErrorMessages && error instanceof Error
        ? error.message.slice(0, MAX_ERROR_MESSAGE)
        : undefined;
    this.nativeSpan.setAttributes({ "error.name": name });
    this.nativeSpan.setStatus({ code: "error", ...(message ? { message } : {}) });
    this.settled = true;
  }
}

function normalizeAttributes(
  attributes: SpanAttributes | undefined,
): Record<string, string | number | boolean | undefined> {
  const normalized: Record<string, string | number | boolean | undefined> = {};
  for (const [name, value] of Object.entries(attributes ?? {})) {
    normalized[name] =
      value !== undefined && typeof value === "object" ? JSON.stringify(value) : value;
  }
  return normalized;
}

function prefixAttributes(
  prefix: string,
  attributes: SpanAttributes | undefined,
): Record<string, string | number | boolean | undefined> {
  const prefixed: Record<string, string | number | boolean | undefined> = {};
  for (const [name, value] of Object.entries(normalizeAttributes(attributes))) {
    prefixed[`${prefix}${name}`] = value;
  }
  return prefixed;
}
