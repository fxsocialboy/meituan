import { randomUUID } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { getAnthropicConfig } from "../config/env.js";
import { logEvent } from "./logger.js";
function createClient() {
    const config = getAnthropicConfig();
    return new Anthropic({
        apiKey: config.apiKey,
        baseURL: config.baseUrl,
    });
}
export async function callLlm(params) {
    const client = createClient();
    const config = getAnthropicConfig();
    const traceId = randomUUID();
    logEvent({
        component: "llm-client",
        eventType: "llm.request",
        traceId,
        payload: {
            model: config.model,
            baseUrl: config.baseUrl,
            system: params.system,
            messages: params.messages,
            tools: params.tools,
            maxTokens: params.maxTokens ?? 1200,
        },
    });
    const response = await client.messages.create({
        model: config.model,
        system: params.system,
        messages: params.messages,
        tools: params.tools,
        max_tokens: params.maxTokens ?? 1200,
    });
    const text = response.content
        .filter((block) => block.type === "text")
        .map((block) => block.text)
        .join("\n")
        .trim();
    logEvent({
        component: "llm-client",
        eventType: "llm.response",
        traceId,
        payload: {
            stopReason: response.stop_reason,
            content: response.content,
            text,
        },
    });
    return {
        text,
        stopReason: response.stop_reason,
        content: response.content,
        traceId,
    };
}
