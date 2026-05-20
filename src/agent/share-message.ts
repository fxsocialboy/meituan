import { type ParsedIntent } from "../domain/intent.js";

function getAudience(intent: ParsedIntent): string {
  switch (intent.groupProfile.groupType) {
    case "family":
      return "家人";
    case "friends":
      return "朋友们";
    case "couple":
      return "对方";
    case "mixed_group":
      return "大家";
  }
}

function buildFitNote(intent: ParsedIntent): string {
  const notes: string[] = [];

  if (intent.request.weatherPreference !== "flexible") {
    notes.push(intent.request.weatherPreference === "indoor" ? "按室内方案安排" : "按户外方案安排");
  }

  if (intent.request.budgetLevel !== "medium") {
    notes.push(intent.request.budgetLevel === "low" ? "控制预算" : "适合提高一点预算");
  }

  if (intent.request.celebrationType !== "none") {
    notes.push(`适合${intent.request.celebrationType === "birthday" ? "生日" : "纪念日"}`);
  }

  if (intent.groupProfile.groupType === "family" && intent.groupProfile.children > 0) {
    notes.push("照顾孩子节奏");
  }

  if (intent.groupProfile.groupType === "couple") {
    notes.push("整体更有约会氛围");
  }

  if (intent.groupProfile.groupType === "mixed_group") {
    notes.push("兼顾不同年龄层");
  }

  return notes.length ? `，${notes.join("，")}` : "";
}

export function buildShareMessage(intent: ParsedIntent, activityName: string, restaurantName: string): string {
  const audience = getAudience(intent);
  const departureTime = intent.request.preferredStartTime ?? "待定时间";

  return `搞定了，下午 ${departureTime} 出发，先去${activityName}，然后去${restaurantName}${buildFitNote(intent)}，发给${audience}确认就行。`;
}
