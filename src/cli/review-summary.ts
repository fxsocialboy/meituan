import { type RequestLifecycleAggregate } from "../domain/lifecycle.js";
import { type PlanJudgement } from "../domain/plan-judgement.js";
import { isConfirmableDegradedPlan } from "../agent/execution-gate.js";

type FailureGuidance = {
  headline: string;
  reasons: string[];
  nextSteps: string[];
};

function collectJudgementText(judgement?: PlanJudgement): string {
  if (!judgement) {
    return "";
  }

  const issueTexts = [...judgement.blockingIssues, ...judgement.warnings]
    .flatMap((issue) => [issue.code, issue.message, issue.fixHint].filter(Boolean));

  return [
    judgement.plannerFeedback.summary,
    ...judgement.plannerFeedback.instructions,
    ...judgement.plannerFeedback.change,
    ...judgement.plannerFeedback.avoid,
    ...issueTexts,
  ].join(" | ");
}

function resolveActiveJudgement(aggregate: RequestLifecycleAggregate): PlanJudgement | undefined {
  const activePlanId = aggregate.confirmedPlanId ?? aggregate.selectedPlanId ?? aggregate.plans[0]?.planId;
  if (activePlanId) {
    const exact = aggregate.planJudgements.find((item) => item.planId === activePlanId);
    if (exact) {
      return exact;
    }
  }

  return [...aggregate.planJudgements].sort((left, right) => right.totalScore - left.totalScore)[0];
}

function buildFailureGuidance(aggregate: RequestLifecycleAggregate): FailureGuidance | undefined {
  if (aggregate.planningCycle?.status !== "failed_after_max_rounds") {
    return undefined;
  }

  const judgement = resolveActiveJudgement(aggregate);
  const combined = `${aggregate.planningCycle?.judgeSummary ?? ""} | ${collectJudgementText(judgement)}`;

  if (/degraded review|judge_output_unstable|结构化输出未稳定完成/iu.test(combined)) {
    return {
      headline: "本轮评审输出有部分不稳定，系统已保留 best-effort 结果供你参考。",
      reasons: ["当前不是已审通过方案，因此暂时不能直接确认。"],
      nextSteps: [
        "可以直接重试一次，看看是否能得到更稳定的评审结果。",
        "如果反复不稳定，优先把需求改得更简单些，比如缩小地点范围或减少强限制。",
      ],
    };
  }

  if (/time_window|timing|schedule|duration|时间窗|时间窗口|时长|太赶|超时|overrun/iu.test(combined)) {
    return {
      headline: "当前需求的时间窗口比较紧，计划很难稳定满足。",
      reasons: ["活动时长、用餐和转场安排之间存在明显时间冲突。"],
      nextSteps: [
        "可以延长可玩时长，比如多留 1 到 2 小时。",
        "也可以减少一个活动，或放宽先玩后吃 / 先吃后玩的限制。",
      ],
    };
  }

  if (/unavailable|availability|nearby|no feasible nearby plan|供给|附近没有|名额|锁定失败|餐厅不可用|活动不可用/iu.test(combined)) {
    return {
      headline: "当前地点附近的可用供给不足，计划难以稳定成立。",
      reasons: ["目标活动、餐饮或可执行组合在当前范围内不够稳定。"],
      nextSteps: [
        "可以换一个地点附近重新搜。",
        "也可以适当扩大范围，或者改成更容易满足的活动类型。",
      ],
    };
  }

  if (judgement) {
    return {
      headline: "当前需求的限制条件较多，这一轮还没有形成稳定可确认方案。",
      reasons: [judgement.plannerFeedback.summary],
      nextSteps: [
        "可以先改时间、地点、人数或偏好中的一项后再试。",
        "如果有多个强限制，建议先放宽其中一项再重新规划。",
      ],
    };
  }

  return {
    headline: "当前需求这一轮还没有形成稳定可确认方案。",
    reasons: ["系统已保留最后一轮 best-effort 结果供你参考。"],
    nextSteps: [
      "可以继续改时间、地点、人数或偏好后重试。",
    ],
  };
}

function formatPlanningCycleStatus(status?: string): string | undefined {
  switch (status) {
    case "draft_generated":
      return "已生成候选方案";
    case "under_review":
      return "评审中";
    case "needs_replan":
      return "评审未通过，正在重规划";
    case "approved":
      return "已评审通过";
    case "failed_after_max_rounds":
      return "已达到最大重规划轮次，仅有 best-effort 结果";
    default:
      return undefined;
  }
}

function formatJudgeSummary(judgeSummary?: string): string | undefined {
  if (!judgeSummary) {
    return undefined;
  }

  if (/degraded review/iu.test(judgeSummary)) {
    return `${judgeSummary}；本轮评审有部分结构化输出未稳定完成，系统已按 best-effort 兜底。`;
  }

  return judgeSummary;
}

function formatActivePlanReview(aggregate: RequestLifecycleAggregate, activePlanId?: string): string | undefined {
  if (!activePlanId) {
    return undefined;
  }

  if (aggregate.planningCycle?.approvedPlanId === activePlanId) {
    return `当前方案 ${activePlanId}：已批准，可确认执行`;
  }

  if (aggregate.planningCycle?.status === "failed_after_max_rounds") {
    if (isConfirmableDegradedPlan(aggregate, activePlanId)) {
      return `当前方案 ${activePlanId}：best-effort，但可继续确认执行`;
    }

    return `当前方案 ${activePlanId}：best-effort，仅供参考，不可确认`;
  }

  const judgement = aggregate.planJudgements.find((item) => item.planId === activePlanId);
  if (!judgement) {
    return undefined;
  }

  return `当前方案 ${activePlanId}：评审 ${judgement.decision}，总分 ${judgement.totalScore}`;
}

export function formatPlanningReviewSummary(aggregate: RequestLifecycleAggregate): string | undefined {
  const planningCycle = aggregate.planningCycle;
  if (!planningCycle && aggregate.planJudgements.length === 0) {
    return undefined;
  }

  if (planningCycle?.status === "failed_after_max_rounds") {
    return undefined;
  }

  const activePlanId = aggregate.confirmedPlanId ?? aggregate.selectedPlanId ?? aggregate.plans[0]?.planId;
  const lines = [
    planningCycle ? `规划状态：${formatPlanningCycleStatus(planningCycle.status) ?? planningCycle.status}` : undefined,
    planningCycle ? `规划评审轮次：第 ${planningCycle.round} 轮` : undefined,
    planningCycle?.approvedPlanId ? `已批准方案：${planningCycle.approvedPlanId}` : undefined,
    formatActivePlanReview(aggregate, activePlanId),
    formatJudgeSummary(planningCycle?.judgeSummary) ? `评审摘要：${formatJudgeSummary(planningCycle?.judgeSummary)}` : undefined,
  ].filter(Boolean);
  const failureGuidance = buildFailureGuidance(aggregate);

  if (failureGuidance) {
    lines.push(`失败说明：${failureGuidance.headline}`);
    for (const reason of failureGuidance.reasons) {
      lines.push(`- 原因：${reason}`);
    }
    for (const nextStep of failureGuidance.nextSteps) {
      lines.push(`- 建议：${nextStep}`);
    }
  }

  return lines.length ? lines.join("\n") : undefined;
}
