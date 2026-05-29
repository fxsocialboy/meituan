import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

import { Command } from "commander";

import { getCurrentConversation } from "../agent/plan-store.js";
import { confirmPlan } from "../agent/executor.js";
import {
  getLifecycleStatusByPlanId,
  getLifecycleStatusByRequestId,
  recordFeedback,
  selectPlan,
  trackTripEvent,
} from "../agent/lifecycle-service.js";
import { buildLogReport } from "../agent/log-viewer.js";
import { logEvent } from "../agent/logger.js";
import { generatePlans } from "../agent/planner.js";
import { type BudgetFit, type PacingFit, type SimpleFit, type TripEventType } from "../domain/lifecycle.js";
import { parseIntent } from "../tools/parse-intent.js";
import { handleChatTurn } from "../chat/router.js";
import { createChatSessionState } from "../chat/session.js";
import {
  formatChatWelcome,
  formatExecutionPresentation,
  formatLifecyclePresentation,
  formatPlanPresentation,
} from "./presenters.js";

const program = new Command();

// 把命令行里传入的字符串数组转成扁平化的字符串列表。
// 这里主要服务于 feedback 命令，因为 liked/disliked/signal 既支持：
// 1. 多次传参
// 2. 单次传入逗号分隔值
// 例如 ["a,b", "c"] -> ["a", "b", "c"]
function parseCsvList(values?: string[]): string[] {
  return (values ?? []).flatMap((value) => value.split(",")).map((value) => value.trim()).filter(Boolean);
} 

// 把命令行中的字符串布尔值转成真正的 boolean。
// 当前约定只有 "true" 会被当成 true，其余非 undefined 输入都会变成 false。
// 这样可以让 commander 收到的字符串参数和业务层期待的布尔值对齐。
function parseBoolean(value?: string): boolean | undefined {
  if (value === undefined) {
    return undefined;
  }

  return value === "true";
}

// 统一把结构化结果按美观格式打印成 JSON。
// 多个命令都支持 --json，这个函数是它们共同的输出入口。
function printJson(value: unknown) {
  console.log(JSON.stringify(value, null, 2));
}

// 统一输出纯文本内容。
// 主要用于 presenter 已经格式化好的用户可读文本。
function printText(value: string) {
  console.log(value);
}

// 把可选的字符串数字转成 number。
// 用于 logs --limit 这类命令：如果用户没传，返回 undefined；
// 如果传了但不是合法数字，也返回 undefined，交给后续逻辑处理。
function parseOptionalNumber(value?: string): number | undefined {
  if (!value) {
    return undefined;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

// 进入聊天模式。
// 这里做的事很简单：
// 1. 初始化会话状态
// 2. 打印欢迎语
// 3. 循环读取用户输入
// 4. 每轮交给 chat/router 处理
// 5. 收到 shouldExit 后退出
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
  // plan 命令：从一句自然语言需求生成结构化出游方案。
  // 它是整个系统“规划阶段”的命令入口：
  // 用户输入 request -> parseIntent -> generatePlans -> 输出文本或 JSON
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

      const intent = await parseIntent(options.request);
      const plans = await generatePlans(intent);

      const output = {
        requestId: intent.request.requestId,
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

      printText(formatPlanPresentation(intent, plans));
    } catch (error) {
      console.error(error instanceof Error ? error.message : "Planning failed.");
      process.exitCode = 1;
    }
  });

program
  .command("confirm")
  .requiredOption("-p, --plan-id <planId>", "Generated plan identifier")
  .option("-a, --addon <addon...>", "Optional add-ons such as cake or flowers")
  .option("--json", "Print machine-readable JSON")
  // confirm 命令：确认某个 plan，并触发执行阶段。
  // 它会进入 executor，尝试完成预订、排队、加购、分享等动作，
  // 最终返回 ExecutionSummary。
  .action(async (options: { planId: string; addon?: string[]; json?: boolean }) => {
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
  });

program
  .command("select")
  .requiredOption("-p, --plan-id <planId>", "Generated plan identifier")
  // select 命令：只负责“选择方案”，不执行预订动作。
  // 它会更新 lifecycle 中的 selectedPlanId，方便后续 confirm 或 status 查询。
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
  // status 命令：查询当前 request 或 plan 的生命周期聚合状态。
  // 支持两种查询方式：
  // 1. 按 requestId 查整次出游请求
  // 2. 按 planId 反查所属 request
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

      printText(formatLifecyclePresentation(aggregate));
      return;
    }

    if (options.planId) {
      const aggregate = getLifecycleStatusByPlanId(options.planId);
      if (options.json) {
        printJson(aggregate);
        return;
      }

      printText(formatLifecyclePresentation(aggregate));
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
  // track 命令：记录行程中的动态事件。
  // 比如“出发了 / 到了 / 开始活动 / 开始吃饭 / 完成了”。
  // 它不仅会追加 trip event，还可能推动 lifecycle 进入 in_trip 或 consumed。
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
  // feedback 命令：记录一次出游完成后的用户反馈。
  // 这个命令会把命令行字符串参数整理成 TripFeedback 结构，
  // 然后交给 lifecycle-service 持久化，并顺带沉淀偏好快照。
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
  // logs 命令：读取本地事件日志，并按条件过滤输出。
  // 它不是查业务状态，而是查系统运行过程里的可观测性数据，
  // 比如 planner/provider/lifecycle/cli 都做了什么。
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

// 程序主入口。
// 这里负责区分两种工作模式：
// 1. 没带任何参数 -> 聊天模式
// 2. 带了命令行参数 -> commander 解析命令
async function main() {
  if (process.argv.slice(2).length === 0) {
    await runChatMode();
    return;
  }

  await program.parseAsync();
}

// 启动程序，并做最后一层兜底异常处理。
// 如果某个命令执行时抛出未捕获异常，这里会统一打印错误信息并设置退出码。
main().catch((error) => {
  console.error(error instanceof Error ? error.message : "CLI execution failed.");
  process.exitCode = 1;
});
