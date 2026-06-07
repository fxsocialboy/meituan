export type LlmErrorCategory =
  | "transient_network"
  | "upstream_service"
  | "request_invalid"
  | "auth_or_quota"
  | "unknown";

export type NormalizedLlmError = {
  category: LlmErrorCategory;
  retryable: boolean;
  displayMessage: string;
  debugMessage: string;
};

function extractMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error ?? "Unknown LLM error");
}

function hasAny(text: string, patterns: RegExp[]): boolean {
  return patterns.some((pattern) => pattern.test(text));
}

export function normalizeLlmError(error: unknown): NormalizedLlmError {
  const debugMessage = extractMessage(error);

  if (hasAny(debugMessage, [/fetch failed/iu, /aborterror/iu, /timeout/iu, /econnreset/iu, /enotfound/iu, /socket hang up/iu])) {
    return {
      category: "transient_network",
      retryable: true,
      displayMessage: "LLM upstream temporarily unavailable",
      debugMessage,
    };
  }

  if (hasAny(debugMessage, [/upstream_error/iu, /\b502\b/u, /\b503\b/u, /\b504\b/u, /\b5\d\d\b/u])) {
    return {
      category: "upstream_service",
      retryable: true,
      displayMessage: "LLM upstream temporarily unavailable",
      debugMessage,
    };
  }

  if (hasAny(debugMessage, [/\b401\b/u, /\b403\b/u, /\b429\b/u, /quota/iu, /rate limit/iu, /insufficient/i])) {
    return {
      category: "auth_or_quota",
      retryable: false,
      displayMessage: "LLM service authentication or quota issue",
      debugMessage,
    };
  }

  if (hasAny(debugMessage, [/\b400\b/u, /invalid request/iu, /bad request/iu])) {
    return {
      category: "request_invalid",
      retryable: false,
      displayMessage: "LLM request was rejected",
      debugMessage,
    };
  }

  return {
    category: "unknown",
    retryable: false,
    displayMessage: "LLM request failed",
    debugMessage,
  };
}
