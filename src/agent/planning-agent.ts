import { buildShareMessage } from "./share-message.js";
import { logEvent } from "./logger.js";
import { buildPreferencePromptBlock } from "./preference-engine.js";
import { applyWeatherActivityBias } from "./activity-weather-ranking.js";
import { type PlanStructureDecision } from "./plan-structure.js";
import {
  callLlm,
  type LlmContentBlock,
  type LlmMessage,
  type LlmTool,
  type LlmToolCallBlock,
  type LlmToolResultBlock,
} from "./llm-client.js";
import { type ActivityPlanningBias } from "./weather-activity-bias.js";
import { type WeatherPlanningContext } from "../tools/get-weather.js";
import { type ParsedIntent } from "../domain/intent.js";
import { type PreferenceSummary } from "../domain/lifecycle.js";
import { type PlannerFeedback } from "../domain/plan-judgement.js";
import { planningAgentResultSchema, type PlanningAgentResult } from "../domain/planning-agent.js";
import { getOutingProvider } from "../providers/index.js";
import { checkActivityAvailability, checkRestaurantAvailability } from "../tools/check-availability.js";
import { checkActivityFit, checkRestaurantFit } from "../tools/check-fit.js";
import { checkQueue } from "../tools/check-queue.js";
import { searchActivities } from "../tools/search-activities.js";
import { searchRestaurants } from "../tools/search-restaurants.js";

const MAX_TURNS = 6;

const planningSystemPrompt = [
  "You are an outing planning agent.",
  "Use the provided tools to inspect candidates and feasibility before proposing plans.",
  "Nearby search is already grounded on a resolved geographic anchor in the parsed intent.",
  "Prefer plans that stay close to the resolved anchor and keep the activity-to-meal transfer short.",
  "Treat explicit user food preferences as hard constraints unless no matching restaurant candidates exist.",
  "Do not use coffee shops, dessert shops, or drink-only venues as the main meal when the user clearly wants dinner, supper, BBQ, hotpot, or another substantive meal.",
  "Choose meal pacing that matches the venue type: coffee and dessert stops are shorter than full meals.",
  "Return JSON only when you give the final answer.",
  "Each final plan must include at least one activity step and exactly one main meal step.",
  "Default to exactly one main activity step and exactly one main meal step unless the structure very clearly requires a richer outing.",
  "When the request explicitly asks for movie, ktv, exhibition, museum, walk, or citywalk, make that activity the mainline anchor instead of replacing it with a generic fallback stop.",
  "Prefer a stable core plan over a richer but fragile plan.",
  "When the planning structure requires a richer outing, you may return two activity steps around the meal, but do not add them by default.",
  "Never invent target IDs. Only use IDs returned by the tools.",
  "Return at most 2 plans, ordered best-first.",
].join(" ");

const planningRepairPrompt = [
  "Return corrected JSON only.",
  "The JSON must match this shape:",
  '{"plans":[{"title":"string","steps":[{"stepType":"activity","targetId":"string","startTime":"HH:MM","endTime":"HH:MM","notes":["..."]},{"stepType":"activity","targetId":"optional second activity id","startTime":"HH:MM","endTime":"HH:MM","notes":["..."]},{"stepType":"meal","targetId":"string","startTime":"HH:MM","endTime":"HH:MM","notes":["..."]}],"notes":["..."],"shareMessage":"optional string","reservationNeeded":true,"suitabilityScore":85}]}',
  "Do not wrap the JSON in markdown fences.",
].join(" ");

const planningTools: LlmTool[] = [
  {
    name: "search_activities",
    description: "List nearby activities that fit the parsed group type and distance constraints.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "search_restaurants",
    description: "List nearby restaurants that fit the parsed group profile and distance constraints.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "check_activity_fit",
    description: "Check whether a specific activity matches the outing request.",
    inputSchema: {
      type: "object",
      properties: {
        activityId: { type: "string" },
      },
      required: ["activityId"],
    },
  },
  {
    name: "check_restaurant_fit",
    description: "Check whether a specific restaurant matches the outing request.",
    inputSchema: {
      type: "object",
      properties: {
        restaurantId: { type: "string" },
      },
      required: ["restaurantId"],
    },
  },
  {
    name: "check_activity_availability",
    description: "Look up whether a specific activity is currently available.",
    inputSchema: {
      type: "object",
      properties: {
        activityId: { type: "string" },
      },
      required: ["activityId"],
    },
  },
  {
    name: "check_restaurant_availability",
    description: "Look up whether a specific restaurant currently has availability and queue requirements.",
    inputSchema: {
      type: "object",
      properties: {
        restaurantId: { type: "string" },
      },
      required: ["restaurantId"],
    },
  },
  {
    name: "check_queue",
    description: "Summarize queue guidance for a specific restaurant.",
    inputSchema: {
      type: "object",
      properties: {
        restaurantId: { type: "string" },
      },
      required: ["restaurantId"],
    },
  },
];

function toAssistantContent(content: LlmContentBlock[]): LlmContentBlock[] {
  return content;
}

function extractJson(text: string): unknown {
  const trimmed = text.trim();

  if (!trimmed) {
    throw new Error("Planner returned an empty response.");
  }

  if (trimmed.startsWith("```") && trimmed.endsWith("```")) {
    const withoutFence = trimmed.replace(/^```(?:json)?\s*/u, "").replace(/\s*```$/u, "");
    return JSON.parse(withoutFence);
  }

  return JSON.parse(trimmed);
}

function parsePlanningResult(text: string): PlanningAgentResult {
  return planningAgentResultSchema.parse(extractJson(text));
}

function buildPlanningUserPrompt(
  intent: ParsedIntent,
  preferenceSummary?: PreferenceSummary,
  weatherContext?: WeatherPlanningContext,
  activityPlanningBias?: ActivityPlanningBias,
  structureDecision?: PlanStructureDecision,
): string {
  const preferenceBlock = buildPreferencePromptBlock(preferenceSummary);
  const weatherBlock = weatherContext
    ? [
      "Weather planning context:",
      JSON.stringify(weatherContext, null, 2),
      activityPlanningBias ? `Activity planning bias: ${JSON.stringify(activityPlanningBias, null, 2)}` : undefined,
      "Respect explicit user indoor/outdoor preference first. When the request is flexible, use the weather planning bias to prefer safer activity types.",
    ].join("\n")
    : undefined;
  const structureBlock = structureDecision
    ? [
      "Planning structure decision:",
      JSON.stringify(structureDecision, null, 2),
      `Use the ${structureDecision.template} structure for this planning pass.`,
      structureDecision.wantsMultipleActivities
        ? "The user explicitly wants a richer plan with multiple activity moments when feasible."
        : "Do not force extra activities unless the chosen structure clearly requires them.",
      structureDecision.primaryActivityStrategy === "pair_with_second_activity"
        ? "Do not force-stretch the main activity. Pair it with a second activity if the chosen structure needs it."
        : structureDecision.primaryActivityStrategy === "stretch"
          ? "Let the main activity absorb more time when the chosen structure calls for a long-activity plan."
          : "Keep the main activity close to its natural duration.",
    ].join("\n")
    : undefined;

  return [
    "Plan a nearby outing that matches the parsed time window and meal/activity structure.",
    "Use tools before choosing venues.",
    "Honor the current request first; use prior preferences only as a tiebreaker when the new request is underspecified.",
    "If the parsed intent includes explicit mealCategories, keep the meal aligned with them.",
    "Avoid light beverage venues as the main meal unless the user explicitly asked for coffee, tea, dessert, or drinks.",
    "Prioritize a stable base plan first: one main activity plus one main meal.",
    "Do not proactively add a second activity just because there is extra time unless the request strongly requires it.",
    "If the user explicitly requested movie, KTV, exhibition, museum, walk, or citywalk, that activity should be the mainline anchor.",
    weatherBlock,
    structureBlock,
    preferenceBlock,
    "Parsed intent:",
    JSON.stringify(intent, null, 2),
    "Return JSON only for the final answer.",
  ]
    .filter(Boolean)
    .join("\n");
}

function buildReplanPromptBlock(feedback?: PlannerFeedback, currentRound?: number): string | undefined {
  if (!feedback) {
    return currentRound && currentRound > 1 ? `Planning round: ${currentRound}` : undefined;
  }

  return [
    `Planning round: ${currentRound ?? 1}`,
    "This is a replanning pass. Preserve strong parts and repair the failed parts.",
    "Judge feedback summary:",
    feedback.summary,
    `Keep: ${feedback.keep.join("; ") || "none"}`,
    `Change: ${feedback.change.join("; ") || "none"}`,
    `Avoid: ${feedback.avoid.join("; ") || "none"}`,
    `Instructions: ${feedback.instructions.join("; ") || "none"}`,
  ].join("\n");
}

function buildRepairMessage(intent: ParsedIntent, rawText: string, errorMessage: string): string {
  return [
    "The previous planner response was invalid.",
    `Validation error: ${errorMessage}`,
    "Parsed intent:",
    JSON.stringify(intent, null, 2),
    "Previous response:",
    rawText,
  ].join("\n");
}

async function getActivityById(activityId: string) {
  const activity = await getOutingProvider().getActivity(activityId);

  if (!activity) {
    throw new Error(`Unknown activityId: ${activityId}`);
  }

  return activity;
}

async function getRestaurantById(restaurantId: string) {
  const restaurant = await getOutingProvider().getRestaurant(restaurantId);

  if (!restaurant) {
    throw new Error(`Unknown restaurantId: ${restaurantId}`);
  }

  return restaurant;
}

async function tryGetActivityById(activityId: string) {
  return getOutingProvider().getActivity(activityId).catch(() => undefined);
}

async function tryGetRestaurantById(restaurantId: string) {
  return getOutingProvider().getRestaurant(restaurantId).catch(() => undefined);
}

function asObject(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return {};
  }

  return input as Record<string, unknown>;
}

function buildToolResult(toolUseId: string, result: unknown, isError = false): LlmToolResultBlock {
  return {
    type: "tool_result",
    toolUseId,
    content: JSON.stringify(result, null, 2),
    isError,
  };
}

function logToolResult(intent: ParsedIntent, toolUse: LlmToolCallBlock, result: LlmToolResultBlock): LlmToolResultBlock {
  logEvent({
    component: "planning-agent",
    eventType: "agent.tool_result",
    requestId: intent.request.requestId,
    payload: {
      toolUseId: toolUse.id,
      toolName: toolUse.name,
      result,
    },
  });

  return result;
}

async function handleToolUse(
  intent: ParsedIntent,
  toolUse: LlmToolCallBlock,
  activityPlanningBias?: ActivityPlanningBias,
): Promise<LlmToolResultBlock> {
  const input = asObject(toolUse.input);

  logEvent({
    component: "planning-agent",
    eventType: "agent.tool_call",
    requestId: intent.request.requestId,
    payload: {
      toolUseId: toolUse.id,
      toolName: toolUse.name,
      input,
    },
  });

  try {
    switch (toolUse.name) {
      case "search_activities":
        return logToolResult(
          intent,
          toolUse,
          buildToolResult(toolUse.id, applyWeatherActivityBias(await searchActivities(intent), activityPlanningBias ?? {
            mode: "neutral",
            penalizeOutdoor: false,
            promoteOutdoor: false,
            explicitPreferenceApplied: false,
            reason: "no activity planning bias applied",
          })),
        );
      case "search_restaurants":
        return logToolResult(intent, toolUse, buildToolResult(toolUse.id, await searchRestaurants(intent)));
      case "check_activity_fit": {
        const activity = await getActivityById(String(input.activityId ?? ""));
        return logToolResult(intent, toolUse, buildToolResult(toolUse.id, checkActivityFit(intent, activity)));
      }
      case "check_restaurant_fit": {
        const restaurant = await getRestaurantById(String(input.restaurantId ?? ""));
        return logToolResult(intent, toolUse, buildToolResult(toolUse.id, checkRestaurantFit(intent, restaurant)));
      }
      case "check_activity_availability":
        return logToolResult(
          intent,
          toolUse,
          buildToolResult(toolUse.id, (await checkActivityAvailability(String(input.activityId ?? ""))) ?? null),
        );
      case "check_restaurant_availability":
        return logToolResult(
          intent,
          toolUse,
          buildToolResult(toolUse.id, (await checkRestaurantAvailability(String(input.restaurantId ?? ""))) ?? null),
        );
      case "check_queue": {
        const restaurant = await getRestaurantById(String(input.restaurantId ?? ""));
        const availability = await checkRestaurantAvailability(restaurant.restaurantId);
        return logToolResult(
          intent,
          toolUse,
          buildToolResult(toolUse.id, checkQueue(restaurant.queueMinutes, availability?.queueRequired)),
        );
      }
      default:
        return logToolResult(intent, toolUse, buildToolResult(toolUse.id, { error: `Unsupported tool: ${toolUse.name}` }, true));
    }
  } catch (error) {
    return logToolResult(
      intent,
      toolUse,
      buildToolResult(toolUse.id, { error: error instanceof Error ? error.message : "Unknown tool error." }, true),
    );
  }
}

async function repairPlanningResult(intent: ParsedIntent, rawText: string, errorMessage: string): Promise<PlanningAgentResult> {
  logEvent({
    component: "planning-agent",
    eventType: "llm.repair_attempt",
    requestId: intent.request.requestId,
    payload: {
      rawText,
      errorMessage,
    },
  });

  const response = await callLlm({
    system: planningRepairPrompt,
    messages: [{ role: "user", content: buildRepairMessage(intent, rawText, errorMessage) }],
    maxTokens: 1400,
  });

  return planningAgentResultSchema.parse(extractJson(response.text));
}

export async function runPlanningAgent(
  intent: ParsedIntent,
  preferenceSummary?: PreferenceSummary,
  options?: {
    feedback?: PlannerFeedback;
    currentRound?: number;
    weatherContext?: WeatherPlanningContext;
    activityPlanningBias?: ActivityPlanningBias;
    structureDecision?: PlanStructureDecision;
  },
): Promise<PlanningAgentResult> {
  const replanBlock = buildReplanPromptBlock(options?.feedback, options?.currentRound);
  const messages: LlmMessage[] = [
    {
      role: "user",
      content: [
        buildPlanningUserPrompt(
          intent,
          preferenceSummary,
          options?.weatherContext,
          options?.activityPlanningBias,
          options?.structureDecision,
        ),
        replanBlock,
      ].filter(Boolean).join("\n\n"),
    },
  ];

  for (let turn = 0; turn < MAX_TURNS; turn += 1) {
    const response = await callLlm({
      system: planningSystemPrompt,
      messages,
      tools: planningTools,
      maxTokens: 1800,
    });

    const assistantContent = toAssistantContent(response.content);
    if (assistantContent.length) {
      messages.push({ role: "assistant", content: assistantContent });
    }

    const toolUses = response.content.filter((block): block is LlmToolCallBlock => block.type === "tool_call");
    if (toolUses.length) {
      messages.push({
        role: "user",
        content: await Promise.all(toolUses.map((toolUse) => handleToolUse(intent, toolUse, options?.activityPlanningBias))),
      });
      continue;
    }

    try {
      const result = parsePlanningResult(response.text);
      return {
        plans: await Promise.all(
          result.plans.map(async (plan) => {
            const activityId = plan.steps.find((step) => step.stepType === "activity")?.targetId;
            const restaurantId = plan.steps.find((step) => step.stepType === "meal")?.targetId;
            const [activity, restaurant] = await Promise.all([
              activityId ? tryGetActivityById(activityId) : Promise.resolve(undefined),
              restaurantId ? tryGetRestaurantById(restaurantId) : Promise.resolve(undefined),
            ]);
            const shareMessage =
              plan.shareMessage || !activity || !restaurant
                ? plan.shareMessage
                : buildShareMessage(
                    intent,
                    activity.name,
                    restaurant.name,
                  );

            return {
              ...plan,
              shareMessage,
            };
          }),
        ),
      };
    } catch (error) {
      logEvent({
        component: "planning-agent",
        eventType: "llm.validation_error",
        requestId: intent.request.requestId,
        traceId: response.traceId,
        payload: {
          responseText: response.text,
          errorMessage: error instanceof Error ? error.message : "Planner output did not match the schema.",
        },
      });

      if (turn !== MAX_TURNS - 1) {
        return repairPlanningResult(
          intent,
          response.text,
          error instanceof Error ? error.message : "Planner output did not match the schema.",
        );
      }

      throw new Error("Planner returned invalid structured output. Please retry.");
    }
  }

  throw new Error("Planner exhausted its tool-calling budget without producing a final plan.");
}
