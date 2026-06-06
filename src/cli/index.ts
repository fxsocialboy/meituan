import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

import { Command } from "commander";

import { getCurrentConversation } from "../agent/plan-store.js";
import { analyzePlanningInput } from "../agent/input-gateway.js";
import { ExecutionGateError } from "../agent/execution-gate.js";
import { confirmPlan } from "../agent/executor.js";
import { judgePlans } from "../agent/plan-judge.js";
import {
  getLifecycleStatusByPlanId,
  getLifecycleStatusByRequestId,
  recordFeedback,
  selectPlan,
  trackTripEvent,
} from "../agent/lifecycle-service.js";
import { buildLogReport } from "../agent/log-viewer.js";
import { logEvent } from "../agent/logger.js";
import { formatNoFeasiblePlanGuidance, isNoFeasiblePlanError } from "../agent/planning-failure-guidance.js";
import { runPlanningCycle } from "../agent/planning-orchestrator.js";
import { buildPreJudgeEvidenceBatch } from "../agent/plan-prejudge.js";
import { generatePlans } from "../agent/planner.js";
import { type BudgetFit, type PacingFit, type SimpleFit, type TripEventType } from "../domain/lifecycle.js";
import { handleChatTurn } from "../chat/router.js";
import { createChatSessionState } from "../chat/session.js";
import {
  formatChatWelcome,
  formatExecutionPresentation,
  formatLifecyclePresentation,
  formatPlanPresentation,
} from "./presenters.js";
import { formatPlanningReviewSummary } from "./review-summary.js";

const program = new Command();

function parseCsvList(values?: string[]): string[] {
  return (values ?? []).flatMap((value) => value.split(",")).map((value) => value.trim()).filter(Boolean);
}

function parseBoolean(value?: string): boolean | undefined {
  if (value === undefined) {
    return undefined;
  }

  return value === "true";
}

function printJson(value: unknown) {
  console.log(JSON.stringify(value, null, 2));
}

function printText(value: string) {
  console.log(value);
}

function parseOptionalNumber(value?: string): number | undefined {
  if (!value) {
    return undefined;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

async function runChatMode() {
  const session = createChatSessionState();
  printText(formatChatWelcome(Boolean(getCurrentConversation()?.requestId)));

  const rl = createInterface({ input, output });
  try {
    while (true) {
      const line = await rl.question("> ");
      const reply = await handleChatTurn(line, session);
      printText(reply.text);
      if (reply.shouldExit) {
        break;
      }
    }
  } finally {
    rl.close();
  }
}

program
  .name("outing-agent")
  .description("Local outing planning and execution demo")
  .version("0.1.0");

program
  .command("plan")
  .requiredOption("-r, --request <text>", "Natural-language outing request")
  .option("--json", "Print machine-readable JSON")
  .action(async (options: { request: string; json?: boolean }) => {
    try {
      logEvent({
        component: "cli",
        eventType: "cli.command",
        payload: {
          command: "plan",
          request: options.request,
        },
      });

      const inputResult = await analyzePlanningInput(options.request);
      if (inputResult.status === "out_of_scope") {
        const output = {
          status: inputResult.status,
          message: inputResult.message,
          suggestions: inputResult.suggestions,
        };

        if (options.json) {
          printJson(output);
          return;
        }

        printText([inputResult.message, ...inputResult.suggestions.map((item) => `- ${item}`)].join("\n"));
        return;
      }

      if (inputResult.status === "needs_clarification") {
        const output = {
          status: inputResult.status,
          question: inputResult.question,
          missingFields: inputResult.missingFields,
          reason: inputResult.reason,
        };

        if (options.json) {
          printJson(output);
          return;
        }

        printText(inputResult.question);
        return;
      }

      const intent = inputResult.intent;
      const planningCycle = await runPlanningCycle({
        rawUserInput: options.request,
        normalizedUserInputs: [intent.request.rawText],
        intent,
      });
      const plans = planningCycle.candidatePlans;

      const output = {
        requestId: intent.request.requestId,
        reviewStatus: planningCycle.status,
        reviewRound: planningCycle.round,
        approvedPlanId: planningCycle.approvedPlanId,
        bestPlanId: planningCycle.bestPlanId,
        judgeSummary: planningCycle.judgeSummary,
        planJudgements: planningCycle.planJudgements,
        planningCycle: planningCycle.planningCycle,
        intentSummary: {
          outingMode: intent.outingMode,
          budgetLevel: intent.request.budgetLevel,
          weatherPreference: intent.request.weatherPreference,
          celebrationType: intent.request.celebrationType,
          mobilityNeeds: intent.request.mobilityNeeds,
        },
        plans: plans.map((plan) => ({
          planId: plan.planId,
          title: plan.title,
          fallbackLevel: plan.fallbackLevel,
          suitabilityScore: plan.suitabilityScore,
          reservationNeeded: plan.reservationNeeded,
          rationale: plan.rationale,
          fitSummary: plan.fitSummary,
          recommendedAddOns: plan.recommendedAddOns,
          executionPreview: plan.executionPreview,
          executionReminders: plan.executionReminders,
          operationalRiskLevel: plan.operationalRiskLevel,
          fallbackStrategySummary: plan.fallbackStrategySummary,
          readyToGoChecklist: plan.readyToGoChecklist,
          executionPolicySummary: plan.executionPolicySummary,
          shareMessage: plan.shareMessage,
          notes: plan.notes,
          steps: plan.steps,
        })),
      };

      if (options.json) {
        printJson(output);
        return;
      }

      const reviewPrefix =
        planningCycle.status === "approved"
          ? `已完成 ${planningCycle.round} 轮规划评审，以下为已审通过方案：`
          : `已完成 ${planningCycle.round} 轮规划评审，下面为你生成了 ${plans.length} 条可执行方案。你可以先查看并选择；如果想更贴合你的想法，也可以继续调整时间、地点、人数或偏好后重新生成。`;
      const reviewSummary = formatPlanningReviewSummary({
        requestId: intent.request.requestId,
        intent,
        lifecycleState: "planned",
        plans,
        planJudgements: planningCycle.planJudgements,
        planningCycle: planningCycle.planningCycle,
        selectedPlanId: undefined,
        securedReservationRefs: [],
        tripEvents: [],
        createdAt: planningCycle.planningCycle.createdAt,
        updatedAt: planningCycle.planningCycle.updatedAt,
      });
      printText([reviewPrefix, reviewSummary, formatPlanPresentation(intent, plans)].filter(Boolean).join("\n\n"));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Planning failed.";
      if (isNoFeasiblePlanError(message)) {
        console.error(formatNoFeasiblePlanGuidance().join("\n"));
      } else {
        console.error(message);
      }
      process.exitCode = 1;
    }
  });

program
  .command("judge")
  .requiredOption("-r, --request <text>", "Natural-language outing request")
  .option("--current-round <number>", "Current planning round", "1")
  .option("--max-rounds <number>", "Maximum planning rounds", "1")
  .option("--json", "Print machine-readable JSON")
  .action(async (options: { request: string; currentRound?: string; maxRounds?: string; json?: boolean }) => {
    try {
      logEvent({
        component: "cli",
        eventType: "cli.command",
        payload: {
          command: "judge",
          request: options.request,
          currentRound: parseOptionalNumber(options.currentRound),
          maxRounds: parseOptionalNumber(options.maxRounds),
        },
      });

      const inputResult = await analyzePlanningInput(options.request);
      if (inputResult.status !== "ready") {
        const output =
          inputResult.status === "out_of_scope"
            ? {
                status: inputResult.status,
                message: inputResult.message,
                suggestions: inputResult.suggestions,
              }
            : {
                status: inputResult.status,
                question: inputResult.question,
                missingFields: inputResult.missingFields,
                reason: inputResult.reason,
              };

        if (options.json) {
          printJson(output);
          return;
        }

        printText(
          inputResult.status === "out_of_scope"
            ? [inputResult.message, ...inputResult.suggestions.map((item) => `- ${item}`)].join("\n")
            : inputResult.question,
        );
        return;
      }

      const intent = inputResult.intent;
      const plans = await generatePlans(intent);
      const planningEvidence = await buildPreJudgeEvidenceBatch(intent, plans);
      const judgeResult = await judgePlans({
        rawUserInput: options.request,
        normalizedUserInputs: [intent.request.rawText],
        intent,
        plans,
        planningEvidence,
        currentRound: parseOptionalNumber(options.currentRound) ?? 1,
        maxRounds: parseOptionalNumber(options.maxRounds) ?? 1,
      });

      const output = {
        requestId: intent.request.requestId,
        finalDecision: judgeResult.finalDecision,
        approvedPlanId: judgeResult.approvedPlanId,
        bestPlanId: judgeResult.bestPlanId,
        feedbackForPlanner: judgeResult.feedbackForPlanner,
        planJudgements: judgeResult.planJudgements,
      };

      if (options.json) {
        printJson(output);
        return;
      }

      printText(JSON.stringify(output, null, 2));
    } catch (error) {
      console.error(error instanceof Error ? error.message : "Judge execution failed.");
      process.exitCode = 1;
    }
  });

program
  .command("confirm")
  .requiredOption("-p, --plan-id <planId>", "Generated plan identifier")
  .option("-a, --addon <addon...>", "Optional add-ons such as cake or flowers")
  .option("--json", "Print machine-readable JSON")
  .action(async (options: { planId: string; addon?: string[]; json?: boolean }) => {
    try {
      logEvent({
        component: "cli",
        eventType: "cli.command",
        planId: options.planId,
        payload: {
          command: "confirm",
          addon: options.addon ?? [],
        },
      });

      const summary = await confirmPlan(options.planId, options.addon ?? []);

      if (options.json) {
        printJson(summary);
        return;
      }

      printText(formatExecutionPresentation(summary));
    } catch (error) {
      if (error instanceof ExecutionGateError) {
        console.error(error.message);
        process.exitCode = 1;
        return;
      }
      throw error;
    }
  });

program
  .command("select")
  .requiredOption("-p, --plan-id <planId>", "Generated plan identifier")
  .action((options: { planId: string }) => {
    logEvent({
      component: "cli",
      eventType: "cli.command",
      planId: options.planId,
      payload: {
        command: "select",
      },
    });

    printJson(selectPlan(options.planId));
  });

program
  .command("status")
  .option("-r, --request-id <requestId>", "Request identifier")
  .option("-p, --plan-id <planId>", "Generated plan identifier")
  .option("--json", "Print machine-readable JSON")
  .action((options: { requestId?: string; planId?: string; json?: boolean }) => {
    logEvent({
      component: "cli",
      eventType: "cli.command",
      requestId: options.requestId,
      planId: options.planId,
      payload: {
        command: "status",
      },
    });

      if (options.requestId) {
        const aggregate = getLifecycleStatusByRequestId(options.requestId);
        if (options.json) {
          printJson(aggregate);
          return;
        }

        const reviewSummary = formatPlanningReviewSummary(aggregate);
        printText([reviewSummary, formatLifecyclePresentation(aggregate)].filter(Boolean).join("\n"));
        return;
      }

      if (options.planId) {
        const aggregate = getLifecycleStatusByPlanId(options.planId);
        if (options.json) {
          printJson(aggregate);
          return;
        }

        const reviewSummary = formatPlanningReviewSummary(aggregate);
        printText([reviewSummary, formatLifecyclePresentation(aggregate)].filter(Boolean).join("\n"));
        return;
      }

    throw new Error("Please provide either --request-id or --plan-id.");
  });

program
  .command("track")
  .requiredOption("-r, --request-id <requestId>", "Request identifier")
  .requiredOption("-e, --event <event>", "Trip event type")
  .option("-s, --step-id <stepId>", "Optional step identifier")
  .option("-n, --note <note>", "Optional note")
  .action((options: { requestId: string; event: string; stepId?: string; note?: string }) => {
    logEvent({
      component: "cli",
      eventType: "cli.command",
      requestId: options.requestId,
      payload: {
        command: "track",
        event: options.event,
        stepId: options.stepId,
        note: options.note ?? "",
      },
    });

    printJson(trackTripEvent(options.requestId, options.event as TripEventType, options.note ?? "", options.stepId));
  });

program
  .command("feedback")
  .requiredOption("-r, --request-id <requestId>", "Request identifier")
  .requiredOption("--rating <rating>", "Overall rating from 1 to 5")
  .option("-p, --plan-id <planId>", "Optional plan identifier")
  .option("--would-reuse <boolean>", "Whether the user would reuse this outing style")
  .option("--liked <values...>", "Comma-separated or repeated liked signals")
  .option("--disliked <values...>", "Comma-separated or repeated disliked signals")
  .option("--budget-fit <fit>", "Budget fit: under, good, over")
  .option("--pacing-fit <fit>", "Pacing fit: too_short, good, too_long")
  .option("--weather-fit <fit>", "Weather fit: good, bad")
  .option("--mobility-fit <fit>", "Mobility fit: good, bad")
  .option("--signal <values...>", "Normalized signals to persist")
  .option("-n, --note <note>", "Freeform feedback note")
  .action(
    (options: {
      requestId: string;
      rating: string;
      planId?: string;
      wouldReuse?: string;
      liked?: string[];
      disliked?: string[];
      budgetFit?: string;
      pacingFit?: string;
      weatherFit?: string;
      mobilityFit?: string;
      signal?: string[];
      note?: string;
    }) => {
      logEvent({
        component: "cli",
        eventType: "cli.command",
        requestId: options.requestId,
        planId: options.planId,
        payload: {
          command: "feedback",
          rating: Number(options.rating),
          wouldReuse: parseBoolean(options.wouldReuse),
          liked: parseCsvList(options.liked),
          disliked: parseCsvList(options.disliked),
          budgetFit: options.budgetFit,
          pacingFit: options.pacingFit,
          weatherFit: options.weatherFit,
          mobilityFit: options.mobilityFit,
          normalizedSignals: parseCsvList(options.signal),
          note: options.note ?? "",
        },
      });

      printJson(
        recordFeedback(options.requestId, {
          requestId: options.requestId,
          planId: options.planId,
          overallRating: Number(options.rating),
          wouldReuse: parseBoolean(options.wouldReuse),
          liked: parseCsvList(options.liked),
          disliked: parseCsvList(options.disliked),
          stepFeedback: [],
          budgetFit: options.budgetFit as BudgetFit | undefined,
          pacingFit: options.pacingFit as PacingFit | undefined,
          weatherFit: options.weatherFit as SimpleFit | undefined,
          mobilityFit: options.mobilityFit as SimpleFit | undefined,
          addOnFeedback: [],
          freeformNotes: options.note ?? "",
          normalizedSignals: parseCsvList(options.signal),
        }),
      );
    },
  );

program
  .command("logs")
  .option("-r, --request-id <requestId>", "Filter by request identifier")
  .option("-p, --plan-id <planId>", "Filter by plan identifier")
  .option("-e, --event-type <eventType>", "Filter by event type")
  .option("-c, --component <component>", "Filter by component")
  .option("-l, --limit <limit>", "Only keep the last N matched events")
  .action(
    (options: {
      requestId?: string;
      planId?: string;
      eventType?: string;
      component?: string;
      limit?: string;
    }) => {
      logEvent({
        component: "cli",
        eventType: "cli.command",
        requestId: options.requestId,
        planId: options.planId,
        payload: {
          command: "logs",
          eventType: options.eventType,
          component: options.component,
          limit: parseOptionalNumber(options.limit),
        },
      });

      printJson(
        buildLogReport({
          requestId: options.requestId,
          planId: options.planId,
          eventType: options.eventType,
          component: options.component,
          limit: parseOptionalNumber(options.limit),
        }),
      );
    },
  );

async function main() {
  if (process.argv.slice(2).length === 0) {
    await runChatMode();
    return;
  }

  await program.parseAsync();
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "CLI execution failed.");
  process.exitCode = 1;
});
