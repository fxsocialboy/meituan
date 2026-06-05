import { randomUUID } from "node:crypto";

import Anthropic from "@anthropic-ai/sdk";
import type {
  ContentBlockParam,
  MessageParam as AnthropicMessageParam,
  Tool as AnthropicTool,
} from "@anthropic-ai/sdk/resources/messages/messages";

import { getLlmConfig, type LlmProvider } from "../config/env.js";
import { normalizeLlmError } from "./llm-error.js";
import { logEvent } from "./logger.js";

export type LlmTextBlock = {
  type: "text";
  text: string;
  citations?: unknown[] | null;
};

export type LlmToolCallBlock = {
  type: "tool_call";
  id: string;
  name: string;
  input: Record<string, unknown>;
};

export type LlmToolResultBlock = {
  type: "tool_result";
  toolUseId: string;
  content: string;
  isError?: boolean;
};

export type LlmContentBlock = LlmTextBlock | LlmToolCallBlock;
export type LlmInputBlock = LlmTextBlock | LlmToolCallBlock | LlmToolResultBlock;

export type LlmMessage = {
  role: "user" | "assistant";
  content: string | LlmInputBlock[];
};

export type LlmTool = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};

export type LlmResponse = {
  text: string;
  stopReason: string | null;
  content: LlmContentBlock[];
  traceId?: string;
};

type OpenAiToolCall = {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
};

type OpenAiMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content?: string | null;
  tool_calls?: OpenAiToolCall[];
  tool_call_id?: string;
};

function createAnthropicClient() {
  const config = getLlmConfig();

  return new Anthropic({
    apiKey: config.apiKey,
    baseURL: config.baseUrl,
  });
}

function safeJsonParse(rawInput: string | undefined): Record<string, unknown> {
  if (!rawInput) {
    return {};
  }

  try {
    const parsed = JSON.parse(rawInput);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function normalizeOpenAiBaseUrl(baseUrl?: string): string {
  const trimmed = (baseUrl ?? "https://api.openai.com").replace(/\/+$/u, "");
  return trimmed.endsWith("/v1") ? trimmed : `${trimmed}/v1`;
}

function getLlmRequestTimeoutMs(): number {
  const raw = process.env.LLM_TIMEOUT_MS?.trim();
  const parsed = raw ? Number(raw) : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 25000;
}

function toAnthropicTool(tool: LlmTool): AnthropicTool {
  return {
    name: tool.name,
    description: tool.description,
    input_schema: tool.inputSchema as AnthropicTool["input_schema"],
  };
}

function toAnthropicContentBlocks(blocks: LlmInputBlock[]): ContentBlockParam[] {
  const contentBlocks: ContentBlockParam[] = [];

  for (const block of blocks) {
    switch (block.type) {
      case "text":
        contentBlocks.push({ type: "text", text: block.text });
        break;
      case "tool_call":
        contentBlocks.push({ type: "tool_use", id: block.id, name: block.name, input: block.input });
        break;
      case "tool_result":
        contentBlocks.push({
          type: "tool_result",
          tool_use_id: block.toolUseId,
          content: block.content,
          is_error: block.isError,
        });
        break;
    }
  }

  return contentBlocks;
}

function toAnthropicMessages(messages: LlmMessage[]): AnthropicMessageParam[] {
  return messages.map((message) => ({
    role: message.role,
    content:
      typeof message.content === "string"
        ? message.content
        : toAnthropicContentBlocks(message.content),
  }));
}

function toOpenAiTools(tools?: LlmTool[]) {
  if (!tools?.length) {
    return undefined;
  }

  return tools.map((tool) => ({
    type: "function" as const,
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.inputSchema,
    },
  }));
}

function toOpenAiMessages(system: string, messages: LlmMessage[]): OpenAiMessage[] {
  const openAiMessages: OpenAiMessage[] = [{ role: "system", content: system }];

  for (const message of messages) {
    if (typeof message.content === "string") {
      openAiMessages.push({
        role: message.role,
        content: message.content,
      });
      continue;
    }

    if (message.role === "assistant") {
      const textBlocks = message.content.filter((block): block is LlmTextBlock => block.type === "text");
      const toolCallBlocks = message.content.filter((block): block is LlmToolCallBlock => block.type === "tool_call");

      openAiMessages.push({
        role: "assistant",
        content: textBlocks.map((block) => block.text).join("\n") || null,
        tool_calls: toolCallBlocks.length
          ? toolCallBlocks.map((block) => ({
              id: block.id,
              type: "function",
              function: {
                name: block.name,
                arguments: JSON.stringify(block.input),
              },
            }))
          : undefined,
      });
      continue;
    }

    const textBlocks = message.content.filter((block): block is LlmTextBlock => block.type === "text");
    if (textBlocks.length) {
      openAiMessages.push({
        role: "user",
        content: textBlocks.map((block) => block.text).join("\n"),
      });
    }

    for (const block of message.content) {
      if (block.type !== "tool_result") {
        continue;
      }

      openAiMessages.push({
        role: "tool",
        tool_call_id: block.toolUseId,
        content: block.content,
      });
    }
  }

  return openAiMessages;
}

async function callAnthropicLlm(params: {
  system: string;
  messages: LlmMessage[];
  tools?: LlmTool[];
  maxTokens?: number;
  traceId: string;
}): Promise<LlmResponse> {
  const client = createAnthropicClient();
  const config = getLlmConfig();

  const response = await client.messages.create({
    model: config.model,
    system: params.system,
    messages: toAnthropicMessages(params.messages),
    tools: params.tools?.map(toAnthropicTool),
    max_tokens: params.maxTokens ?? 1200,
  });

  const content: LlmContentBlock[] = [];

  for (const block of response.content) {
    if (block.type === "text") {
      content.push({ type: "text", text: block.text, citations: block.citations });
      continue;
    }

    if (block.type === "tool_use") {
      content.push({
        type: "tool_call",
        id: block.id,
        name: block.name,
        input: block.input as Record<string, unknown>,
      });
    }
  }

  const text = content
    .filter((block): block is LlmTextBlock => block.type === "text")
    .map((block) => block.text)
    .join("\n")
    .trim();

  logEvent({
    component: "llm-client",
    eventType: "llm.response",
    traceId: params.traceId,
    payload: {
      provider: config.provider,
      stopReason: response.stop_reason,
      content,
      text,
    },
  });

  return {
    text,
    stopReason: response.stop_reason,
    content,
    traceId: params.traceId,
  };
}

async function callOpenAiLlm(params: {
  system: string;
  messages: LlmMessage[];
  tools?: LlmTool[];
  maxTokens?: number;
  traceId: string;
}): Promise<LlmResponse> {
  const config = getLlmConfig();
  const endpoint = `${normalizeOpenAiBaseUrl(config.baseUrl)}/chat/completions`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new Error(`LLM request timeout after ${getLlmRequestTimeoutMs()}ms`)), getLlmRequestTimeoutMs());
  let response: Response;

  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: config.model,
        messages: toOpenAiMessages(params.system, params.messages),
        tools: toOpenAiTools(params.tools),
        tool_choice: params.tools?.length ? "auto" : undefined,
        max_tokens: params.maxTokens ?? 1200,
      }),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`OpenAI-compatible LLM request failed: ${response.status} ${errorText}`);
  }

  const payload = (await response.json()) as {
    choices?: Array<{
      finish_reason?: string | null;
      message?: {
        content?: string | null;
        tool_calls?: OpenAiToolCall[];
      };
    }>;
  };
  const choice = payload.choices?.[0];
  const message = choice?.message;
  const content: LlmContentBlock[] = [];

  const text = message?.content?.trim() ?? "";
  if (text) {
    content.push({ type: "text", text });
  }

  for (const toolCall of message?.tool_calls ?? []) {
    content.push({
      type: "tool_call",
      id: toolCall.id,
      name: toolCall.function.name,
      input: safeJsonParse(toolCall.function.arguments),
    });
  }

  logEvent({
    component: "llm-client",
    eventType: "llm.response",
    traceId: params.traceId,
    payload: {
      provider: config.provider,
      stopReason: choice?.finish_reason ?? null,
      content,
      text,
    },
  });

  return {
    text,
    stopReason: choice?.finish_reason ?? null,
    content,
    traceId: params.traceId,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function executeWithLlmRetry(params: {
  traceId: string;
  provider: LlmProvider;
  model: string;
  execute: () => Promise<LlmResponse>;
}): Promise<LlmResponse> {
  const maxAttempts = 3;
  const retryWaitsMs = [300, 800];

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await params.execute();
    } catch (error) {
      const normalized = normalizeLlmError(error);

      logEvent({
        component: "llm-client",
        eventType: "llm.error",
        traceId: params.traceId,
        payload: {
          provider: params.provider,
          model: params.model,
          attempt,
          maxAttempts,
          category: normalized.category,
          retryable: normalized.retryable,
          message: normalized.debugMessage,
        },
      });

      if (!normalized.retryable || attempt >= maxAttempts) {
        throw new Error(`${normalized.displayMessage} (${normalized.category})`);
      }

      const waitMs = retryWaitsMs[attempt - 1] ?? retryWaitsMs[retryWaitsMs.length - 1] ?? 300;
      logEvent({
        component: "llm-client",
        eventType: "llm.retry",
        traceId: params.traceId,
        payload: {
          provider: params.provider,
          model: params.model,
          attempt,
          nextAttempt: attempt + 1,
          maxAttempts,
          waitMs,
          category: normalized.category,
        },
      });
      await sleep(waitMs);
    }
  }

  throw new Error("LLM upstream temporarily unavailable (unknown)");
}

export async function callLlm(params: {
  system: string;
  messages: LlmMessage[];
  tools?: LlmTool[];
  maxTokens?: number;
}): Promise<LlmResponse> {
  const config = getLlmConfig();
  const traceId = randomUUID();

  logEvent({
    component: "llm-client",
    eventType: "llm.request",
    traceId,
    payload: {
      provider: config.provider,
      model: config.model,
      baseUrl: config.baseUrl,
      system: params.system,
      messages: params.messages,
      tools: params.tools,
      maxTokens: params.maxTokens ?? 1200,
    },
  });

  if (config.provider === "anthropic") {
    return executeWithLlmRetry({
      traceId,
      provider: config.provider,
      model: config.model,
      execute: () => callAnthropicLlm({ ...params, traceId }),
    });
  }

  return executeWithLlmRetry({
    traceId,
    provider: config.provider,
    model: config.model,
    execute: () => callOpenAiLlm({ ...params, traceId }),
  });
}

export function getConfiguredLlmProvider(): LlmProvider {
  return getLlmConfig().provider;
}
