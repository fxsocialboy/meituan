import { type ParsedIntent, parsedIntentSchema } from "../domain/intent.js";
import { type PlanCandidate, planCandidateSchema } from "../domain/itinerary.js";

export type DemoScenarioName = "family" | "friends";

export type DemoScenario = {
  name: DemoScenarioName;
  intent: ParsedIntent;
  plans: PlanCandidate[];
  selectedAddOns: Array<"cake" | "flowers" | "balloons" | "gift">;
};

function buildIds(name: DemoScenarioName) {
  const suffix = Date.now().toString(36);
  return {
    requestId: `demo-${name}-${suffix}`,
    primaryPlanId: `demo_${name}_primary_${suffix}`,
    fallbackPlanId: `demo_${name}_fallback_${suffix}`,
  };
}

function buildFamilyScenario(): DemoScenario {
  const ids = buildIds("family");
  const intent = parsedIntentSchema.parse({
    request: {
      requestId: ids.requestId,
      rawText: "今天下午想带老婆和 5 岁孩子出去玩 4-5 小时，别太远，室内一点，吃饭清淡些。",
      scenarioHint: "family",
      preferredStartTime: "14:00",
      durationHours: 5,
      maxDistanceKm: 5,
      budgetLevel: "medium",
      weatherPreference: "indoor",
      celebrationType: "none",
      mobilityNeeds: ["stroller-friendly"],
      arrivalBufferMinutes: 15,
      mealBufferMinutes: 20,
      queueTolerance: "low",
      transitPreference: "flexible",
      status: "received",
    },
    outingMode: "family",
    groupProfile: {
      groupType: "family",
      adults: 2,
      children: 1,
      childAges: [5],
      dietaryNotes: ["dieting-friendly"],
      socialNotes: ["near home"],
    },
    keywords: ["家庭", "亲子", "5岁孩子"],
    optionalAddOns: ["cake"],
    needsReview: false,
  });

  const plans = [
    planCandidateSchema.parse({
      planId: ids.primaryPlanId,
      title: "室内乐园 + 轻食晚餐",
      suitabilityScore: 94,
      fallbackLevel: "primary",
      reservationNeeded: false,
      shareMessage: "搞定了，下午 14:00 出发，先去 Sunshine Indoor Playground 放电，再去 Green Bowl Light Kitchen 吃轻食，整体都在家附近。",
      rationale: "family outing · medium budget · indoor preference · child-friendly pacing · short transfer between play and meal",
      fitSummary: ["comfortable for a 5-year-old child", "light meal works for dieting-friendly dinner", "low-friction nearby family route"],
      recommendedAddOns: ["cake"],
      executionPreview: ["reserve Green Bowl Light Kitchen if needed", "keep Sunshine Indoor Playground as the first stop", "prepare add-ons: cake", "send share message after confirmation"],
      executionReminders: ["建议最晚在 14:00 前 30 分钟完成确认。", "本方案按室内节奏设计，临时改户外可能影响整体体验。"],
      operationalRiskLevel: "low",
      fallbackStrategySummary: ["If the playground gets crowded, switch the outing step to Mini Ocean Discovery Hall."],
      readyToGoChecklist: ["Secure a table for Green Bowl Light Kitchen.", "Keep Sunshine Indoor Playground as the confirmed first stop.", "Optional extras can be arranged after core bookings: cake."],
      executionPolicySummary: ["Green Bowl Light Kitchen is the primary blocker step for departure readiness.", "Sunshine Indoor Playground is walk-in friendly, so it only degrades the plan if it changes."],
      notes: ["child-friendly", "dieting-friendly"],
      steps: [
        {
          stepId: "step-activity",
          stepType: "activity",
          targetId: "activity_family_playground",
          targetName: "Sunshine Indoor Playground",
          startTime: "14:00",
          endTime: "15:30",
          durationMinutes: 90,
          bufferAfterMinutes: 20,
          executionPolicy: "recommended",
          failureImpact: "degrade",
          notes: ["playground", "walk-in friendly"],
        },
        {
          stepId: "step-transit",
          stepType: "transit",
          targetId: "transit_activity_family_playground_restaurant_family_lightmeal",
          targetName: "Transit to Green Bowl Light Kitchen",
          startTime: "15:50",
          endTime: "16:05",
          durationMinutes: 15,
          travelMinutesFromPrevious: 15,
          dependencyStepId: "step-activity",
          executionPolicy: "recommended",
          failureImpact: "degrade",
          notes: ["family-friendly transfer"],
        },
        {
          stepId: "step-meal",
          stepType: "meal",
          targetId: "restaurant_family_lightmeal",
          targetName: "Green Bowl Light Kitchen",
          startTime: "16:20",
          endTime: "17:35",
          durationMinutes: 75,
          bufferBeforeMinutes: 15,
          dependencyStepId: "step-transit",
          executionPolicy: "required",
          failureImpact: "blocker",
          notes: ["light_meal", "no advance queue needed"],
        },
      ],
    }),
    planCandidateSchema.parse({
      planId: ids.fallbackPlanId,
      title: "海洋馆 + 咖啡简餐",
      suitabilityScore: 86,
      fallbackLevel: "fallback",
      reservationNeeded: true,
      shareMessage: "备选也准备好了，下午先去 Mini Ocean Discovery Hall，再去 Near Home Garden Cafe，节奏更稳。",
      rationale: "family outing · indoor preference · backup choice with lower execution risk",
      fitSummary: ["indoor backup for rainy-day family flow", "quick cafe handoff keeps the outing close to home"],
      recommendedAddOns: ["cake"],
      executionPreview: ["book Mini Ocean Discovery Hall", "reserve Near Home Garden Cafe", "send share message after confirmation"],
      executionReminders: ["活动侧存在预约压力，建议确认后立即锁定名额。"],
      operationalRiskLevel: "medium",
      fallbackStrategySummary: ["Keep Green Bowl Light Kitchen as the easier dinner backup if timing changes."],
      readyToGoChecklist: ["Lock the activity booking for Mini Ocean Discovery Hall.", "Secure a table for Near Home Garden Cafe."],
      executionPolicySummary: ["Mini Ocean Discovery Hall also needs a confirmed booking before leaving."],
      notes: ["backup"],
      steps: [
        {
          stepId: "step-activity",
          stepType: "activity",
          targetId: "activity_family_aquarium",
          targetName: "Mini Ocean Discovery Hall",
          startTime: "14:00",
          endTime: "15:20",
          durationMinutes: 80,
          executionPolicy: "required",
          failureImpact: "blocker",
          notes: ["exhibition", "booking recommended before departure"],
        },
        {
          stepId: "step-transit",
          stepType: "transit",
          targetId: "transit_activity_family_aquarium_restaurant_shared_cafe",
          targetName: "Transit to Near Home Garden Cafe",
          startTime: "15:40",
          endTime: "15:55",
          durationMinutes: 15,
          travelMinutesFromPrevious: 15,
          dependencyStepId: "step-activity",
          executionPolicy: "recommended",
          failureImpact: "degrade",
          notes: ["family-friendly transfer"],
        },
        {
          stepId: "step-meal",
          stepType: "meal",
          targetId: "restaurant_shared_cafe",
          targetName: "Near Home Garden Cafe",
          startTime: "16:10",
          endTime: "17:25",
          durationMinutes: 75,
          bufferBeforeMinutes: 15,
          dependencyStepId: "step-transit",
          executionPolicy: "required",
          failureImpact: "blocker",
          notes: ["cafe", "no advance queue needed"],
        },
      ],
    }),
  ];

  return {
    name: "family",
    intent,
    plans,
    selectedAddOns: ["cake"],
  };
}

function buildFriendsScenario(): DemoScenario {
  const ids = buildIds("friends");
  const intent = parsedIntentSchema.parse({
    request: {
      requestId: ids.requestId,
      rawText: "今天下午和 4 个朋友出去玩 4-5 小时，别太远，先看展再吃饭，别排太久。",
      scenarioHint: "friends",
      preferredStartTime: "14:30",
      durationHours: 5,
      maxDistanceKm: 5,
      budgetLevel: "medium",
      weatherPreference: "flexible",
      celebrationType: "none",
      mobilityNeeds: [],
      arrivalBufferMinutes: 15,
      mealBufferMinutes: 20,
      queueTolerance: "low",
      transitPreference: "flexible",
      status: "received",
    },
    outingMode: "friends",
    groupProfile: {
      groupType: "friends",
      adults: 4,
      children: 0,
      childAges: [],
      dietaryNotes: [],
      socialNotes: ["4 adults", "2 men", "2 women"],
    },
    keywords: ["朋友", "4个人", "看展"],
    optionalAddOns: ["flowers"],
    needsReview: false,
  });

  const plans = [
    planCandidateSchema.parse({
      planId: ids.primaryPlanId,
      title: "展览 + 小酒馆聚餐",
      suitabilityScore: 90,
      fallbackLevel: "primary",
      reservationNeeded: true,
      shareMessage: "搞定了，下午 14:30 出发，先去 West Bund Photo Gallery 看展，再去 Lane 8 Social Bistro 聚餐，我这边会先把队排上。",
      rationale: "friends outing · medium budget · flexible weather plan · artsy stop suits a 4-person friend group · suggested add-ons: flowers",
      fitSummary: ["quiet gallery works for a short friend outing", "bistro setup fits a 4-person group", "route stays within a nearby afternoon radius"],
      recommendedAddOns: ["flowers"],
      executionPreview: ["reserve Lane 8 Social Bistro", "join queue or hold booking if needed", "book West Bund Photo Gallery", "send share message after confirmation"],
      executionReminders: ["建议最晚在 14:30 前 30 分钟完成确认。", "活动侧存在预约压力，建议确认后立即锁定名额。"],
      operationalRiskLevel: "medium",
      fallbackStrategySummary: ["If the dinner queue spikes, switch the meal step to Near Home Garden Cafe."],
      readyToGoChecklist: ["Secure a queue number for Lane 8 Social Bistro.", "Lock the activity booking for West Bund Photo Gallery.", "Optional extras can be arranged after core bookings: flowers."],
      executionPolicySummary: ["Lane 8 Social Bistro is the primary blocker step for departure readiness.", "West Bund Photo Gallery also needs a confirmed booking before leaving."],
      notes: ["queue-aware", "short outing"],
      steps: [
        {
          stepId: "step-activity",
          stepType: "activity",
          targetId: "activity_friends_gallery",
          targetName: "West Bund Photo Gallery",
          startTime: "14:30",
          endTime: "16:10",
          durationMinutes: 100,
          executionPolicy: "required",
          failureImpact: "blocker",
          notes: ["exhibition", "booking recommended before departure"],
        },
        {
          stepId: "step-transit",
          stepType: "transit",
          targetId: "transit_activity_friends_gallery_restaurant_friends_bistro",
          targetName: "Transit to Lane 8 Social Bistro",
          startTime: "16:30",
          endTime: "16:45",
          durationMinutes: 15,
          travelMinutesFromPrevious: 15,
          dependencyStepId: "step-activity",
          executionPolicy: "recommended",
          failureImpact: "degrade",
          notes: ["short transfer"],
        },
        {
          stepId: "step-meal",
          stepType: "meal",
          targetId: "restaurant_friends_bistro",
          targetName: "Lane 8 Social Bistro",
          startTime: "17:00",
          endTime: "18:35",
          durationMinutes: 95,
          bufferBeforeMinutes: 15,
          dependencyStepId: "step-transit",
          executionPolicy: "required",
          failureImpact: "blocker",
          notes: ["bistro", "queue about 15 minutes", "advance queue recommended"],
        },
      ],
    }),
    planCandidateSchema.parse({
      planId: ids.fallbackPlanId,
      title: "展览 + 咖啡馆收尾",
      suitabilityScore: 85,
      fallbackLevel: "fallback",
      reservationNeeded: false,
      shareMessage: "备选也有了，先看展，再去 Near Home Garden Cafe 收尾，节奏更轻松。",
      rationale: "friends outing · backup choice with lower execution risk",
      fitSummary: ["cafe ending reduces queue risk", "still keeps the gallery as the outing anchor"],
      recommendedAddOns: [],
      executionPreview: ["reserve Near Home Garden Cafe", "book West Bund Photo Gallery", "send share message after confirmation"],
      executionReminders: ["如果想压缩总时长，可以直接切到这条更稳的方案。"],
      operationalRiskLevel: "low",
      fallbackStrategySummary: ["Use this option when the bistro queue becomes unpredictable."],
      readyToGoChecklist: ["Lock the activity booking for West Bund Photo Gallery.", "Secure a table for Near Home Garden Cafe."],
      executionPolicySummary: ["Near Home Garden Cafe is the lower-friction dinner choice for this request."],
      notes: ["fallback"],
      steps: [
        {
          stepId: "step-activity",
          stepType: "activity",
          targetId: "activity_friends_gallery",
          targetName: "West Bund Photo Gallery",
          startTime: "14:30",
          endTime: "16:10",
          durationMinutes: 100,
          executionPolicy: "required",
          failureImpact: "blocker",
          notes: ["exhibition", "booking recommended before departure"],
        },
        {
          stepId: "step-transit",
          stepType: "transit",
          targetId: "transit_activity_friends_gallery_restaurant_shared_cafe",
          targetName: "Transit to Near Home Garden Cafe",
          startTime: "16:30",
          endTime: "16:42",
          durationMinutes: 12,
          travelMinutesFromPrevious: 12,
          dependencyStepId: "step-activity",
          executionPolicy: "recommended",
          failureImpact: "degrade",
          notes: ["short transfer"],
        },
        {
          stepId: "step-meal",
          stepType: "meal",
          targetId: "restaurant_shared_cafe",
          targetName: "Near Home Garden Cafe",
          startTime: "16:57",
          endTime: "18:12",
          durationMinutes: 75,
          bufferBeforeMinutes: 15,
          dependencyStepId: "step-transit",
          executionPolicy: "required",
          failureImpact: "blocker",
          notes: ["cafe", "no advance queue needed"],
        },
      ],
    }),
  ];

  return {
    name: "friends",
    intent,
    plans,
    selectedAddOns: ["flowers"],
  };
}

export function buildDemoScenario(name: DemoScenarioName): DemoScenario {
  switch (name) {
    case "family":
      return buildFamilyScenario();
    case "friends":
      return buildFriendsScenario();
  }
}
