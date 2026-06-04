import { type RequestLifecycleAggregate } from "../domain/lifecycle.js";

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

function formatActivePlanReview(aggregate: RequestLifecycleAggregate, activePlanId?: string): string | undefined {
  if (!activePlanId) {
    return undefined;
  }

  if (aggregate.planningCycle?.approvedPlanId === activePlanId) {
    return `当前方案 ${activePlanId}：已批准，可确认执行`;
  }

  if (aggregate.planningCycle?.status === "failed_after_max_rounds") {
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

  const activePlanId = aggregate.confirmedPlanId ?? aggregate.selectedPlanId ?? aggregate.plans[0]?.planId;
  const lines = [
    planningCycle ? `规划状态：${formatPlanningCycleStatus(planningCycle.status) ?? planningCycle.status}` : undefined,
    planningCycle ? `规划评审轮次：第 ${planningCycle.round} 轮` : undefined,
    planningCycle?.approvedPlanId ? `已批准方案：${planningCycle.approvedPlanId}` : undefined,
    formatActivePlanReview(aggregate, activePlanId),
    planningCycle?.judgeSummary ? `评审摘要：${planningCycle.judgeSummary}` : undefined,
  ].filter(Boolean);

  return lines.length ? lines.join("\n") : undefined;
}
