import { type ParsedIntent } from "../domain/intent.js";

export type ResolvedTimeBudget = {
  mode: "strict" | "approximate";
  targetMinutes?: number;
  minAcceptableMinutes?: number;
  maxAcceptableMinutes?: number;
};

export function resolveRequestedTimeBudget(intent: ParsedIntent): ResolvedTimeBudget {
  const durationHours = intent.request.durationHours;
  if (durationHours === undefined) {
    return {
      mode: intent.request.durationConstraintMode,
    };
  }

  const targetMinutes = Math.round(durationHours * 60);
  const mode = intent.request.durationConstraintMode;
  const toleranceMinutes = Math.round((intent.request.durationToleranceHours ?? 0) * 60);

  if (mode === "approximate") {
    return {
      mode,
      targetMinutes,
      minAcceptableMinutes: Math.max(60, targetMinutes - toleranceMinutes),
      maxAcceptableMinutes: targetMinutes + toleranceMinutes,
    };
  }

  return {
    mode: "strict",
    targetMinutes,
    minAcceptableMinutes: targetMinutes,
    maxAcceptableMinutes: targetMinutes,
  };
}
