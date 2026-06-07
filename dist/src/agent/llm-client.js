import { randomUUID } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { getLlmConfig } from "../config/env.js";
import { normalizeLlmError } from "./llm-error.js";
import { logEvent } from "./logger.js";
function createAnthropicClient() {
    const config = getLlmConfig();
    return new Anthropic({
        apiKey: config.apiKey,
        baseURL: config.baseUrl,
    });
}
function safeJsonParse(rawInput) {
    if (!rawInput) {
        return {};
    }
    try {
        const parsed = JSON.parse(rawInput);
        return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    }
    catch {
        return {};
    }
}
function normalizeOpenAiBaseUrl(baseUrl) {
    const trimmed = (baseUrl ?? "https://api.openai.com").replace(/\/+$/u, "");
    return trimmed.endsWith("/v1") ? trimmed : `${trimmed}/v1`;
}
function getLlmRequestTimeoutMs() {
    const raw = process.env.LLM_TIMEOUT_MS?.trim();
    const parsed = raw ? Number(raw) : Number.NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 25000;
}
function toAnthropicTool(tool) {
    return {
        name: tool.name,
        description: tool.description,
        input_schema: tool.inputSchema,
    };
}
function toAnthropicContentBlocks(blocks) {
    const contentBlocks = [];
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
function toAnthropicMessages(messages) {
    return messages.map((message) => ({
        role: message.role,
        content: typeof message.content === "string"
            ? message.content
            : toAnthropicContentBlocks(message.content),
    }));
}
function toOpenAiTools(tools) {
    if (!tools?.length) {
        return undefined;
    }
    return tools.map((tool) => ({
        type: "function",
        function: {
            name: tool.name,
            description: tool.description,
            parameters: tool.inputSchema,
        },
    }));
}
function toOpenAiMessages(system, messages) {
    const openAiMessages = [{ role: "system", content: system }];
    for (const message of messages) {
        if (typeof message.content === "string") {
            openAiMessages.push({
                role: message.role,
                content: message.content,
            });
            continue;
        }
        if (message.role === "assistant") {
            const textBlocks = message.content.filter((block) => block.type === "text");
            const toolCallBlocks = message.content.filter((block) => block.type === "tool_call");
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
        const textBlocks = message.content.filter((block) => block.type === "text");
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
async function callAnthropicLlm(params) {
    const client = createAnthropicClient();
    const config = getLlmConfig();
    const response = await client.messages.create({
        model: config.model,
        system: params.system,
        messages: toAnthropicMessages(params.messages),
        tools: params.tools?.map(toAnthropicTool),
        max_tokens: params.maxTokens ?? 1200,
    });
    const content = [];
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
                input: block.input,
            });
        }
    }
    const text = content
        .filter((block) => block.type === "text")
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
async function callOpenAiLlm(params) {
    const config = getLlmConfig();
    const endpoint = `${normalizeOpenAiBaseUrl(config.baseUrl)}/chat/completions`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(new Error(`LLM request timeout after ${getLlmRequestTimeoutMs()}ms`)), getLlmRequestTimeoutMs());
    let response;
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
    }
    finally {
        clearTimeout(timeout);
    }
    if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`OpenAI-compatible LLM request failed: ${response.status} ${errorText}`);
    }
    const payload = (await response.json());
    const choice = payload.choices?.[0];
    const message = choice?.message;
    const content = [];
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
function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
async function executeWithLlmRetry(params) {
    const maxAttempts = 3;
    const retryWaitsMs = [300, 800];
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        try {
            return await params.execute();
        }
        catch (error) {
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
export async function callLlm(params) {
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
export function getConfiguredLlmProvider() {
    return getLlmConfig().provider;
}
