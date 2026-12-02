const DEFAULT_MAX_EVENTS = 32;
const DEFAULT_MAX_LINKS = 16;
const MAX_ERROR_MESSAGE = 500;
const SUBMISSION_SETTLEMENT_EVENT = "pi.durable.submission";

export function createCloudflareTelemetryContext(tracing, options = {}) {
  return new CloudflareTelemetryContext(tracing, {
    includeErrorMessages: options.includeErrorMessages ?? false,
    maxEventsPerSpan: options.maxEventsPerSpan ?? DEFAULT_MAX_EVENTS,
    maxLinksPerSpan: options.maxLinksPerSpan ?? DEFAULT_MAX_LINKS,
  });
}

class CloudflareTelemetryContext {
  constructor(tracing, options) {
    this.tracing = tracing;
    this.options = options;
  }

  async startSpan(options, callback) {
    return await this.tracing.enterSpan(options.name, (nativeSpan) => {
      const span = new CloudflareTelemetrySpan(this.tracing, nativeSpan, this.options);
      if (options.attributes) span.setAttributes(options.attributes);
      for (const link of options.links ?? []) span.addLink(link);

      let result;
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
        (error) => {
          span.finishError(error);
          throw error;
        },
      );
    });
  }
}

class CloudflareTelemetrySpan {
  settled = false;
  explicitStatus = false;
  eventCount = 0;
  linkCount = 0;

  constructor(tracing, nativeSpan, options) {
    this.tracing = tracing;
    this.nativeSpan = nativeSpan;
    this.options = options;
  }

  startSpan(options, callback) {
    return new CloudflareTelemetryContext(this.tracing, this.options).startSpan(options, callback);
  }

  addLink(link) {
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

  addEvent(name, attributes) {
    if (this.settled) return;
    if (name === SUBMISSION_SETTLEMENT_EVENT) {
      this.nativeSpan.setAttributes(settlementAttributes(attributes));
    }
    if (this.eventCount >= this.options.maxEventsPerSpan) return;
    const index = this.eventCount++;
    this.nativeSpan.setAttributes({
      [`event.${index}.name`]: name,
      ...prefixAttributes(`event.${index}.attribute.`, attributes),
    });
  }

  setAttributes(attributes) {
    if (this.settled) return;
    this.nativeSpan.setAttributes(normalizeAttributes(attributes));
  }

  setStatus(status) {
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

  finishSuccess() {
    if (this.settled) return;
    if (!this.explicitStatus) this.nativeSpan.setStatus({ code: "ok" });
    this.settled = true;
  }

  finishError(error) {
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

function settlementAttributes(attributes) {
  const answerEntryId = attributes?.["answer.entry_id"] ?? attributes?.["answer.entry.id"];
  return normalizeAttributes({
    "settlement.observed": true,
    "settlement.submission_id": attributes?.["submission.id"],
    "settlement.conversation_id": attributes?.["conversation.id"],
    "settlement.task_id": attributes?.["task.id"],
    "settlement.status": attributes?.status,
    "settlement.answer_entry_id": answerEntryId,
  });
}

function normalizeAttributes(attributes) {
  const normalized = {};
  for (const [name, value] of Object.entries(attributes ?? {})) {
    normalized[name] =
      value !== undefined && typeof value === "object" ? JSON.stringify(value) : value;
  }
  return normalized;
}

function prefixAttributes(prefix, attributes) {
  const prefixed = {};
  for (const [name, value] of Object.entries(normalizeAttributes(attributes))) {
    prefixed[`${prefix}${name}`] = value;
  }
  return prefixed;
}
