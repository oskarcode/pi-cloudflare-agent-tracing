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
  setAttributes(attributes: Record<string, string | number | boolean | undefined>): this;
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

export declare function createCloudflareTelemetryContext(
  tracing: CloudflareTracing,
  options?: CloudflareTelemetryOptions,
): TelemetryContext;
