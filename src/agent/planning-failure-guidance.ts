const NO_FEASIBLE_PLAN_PATTERNS = [
  /No feasible nearby plan was available after tool-backed planning\./i,
  /no feasible nearby plan/i,
  /no feasible plan/i,
];

export function isNoFeasiblePlanError(message: string): boolean {
  const normalized = message.trim();
  return NO_FEASIBLE_PLAN_PATTERNS.some((pattern) => pattern.test(normalized));
}

export function formatNoFeasiblePlanGuidance(): string[] {
  return [
    "当前这组条件下，没有找到可稳定执行的附近方案。",
    "更可能的原因是时间窗口太紧、地点附近供给不足，或者活动限制过强。",
    "你可以继续改时间、换地点、扩大范围，或放宽活动偏好后再试，我会基于当前会话继续规划。",
  ];
}
