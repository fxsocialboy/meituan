import { confirmPlan } from "../agent/executor.js";
import { getLifecycleStatusByRequestId } from "../agent/lifecycle-service.js";
import { savePlanningReview, savePlans } from "../agent/plan-store.js";
import { formatExecutionPresentation, formatLifecyclePresentation, formatPlanPresentation } from "../cli/presenters.js";
import { planJudgementSchema } from "../domain/plan-judgement.js";
import { planningCycleRecordSchema } from "../domain/planning-cycle.js";
import { buildDemoScenario, type DemoScenarioName } from "./scenarios.js";

function printDivider(title: string) {
  console.log(`\n=== ${title} ===`);
}

async function runScenario(name: DemoScenarioName) {
  const scenario = buildDemoScenario(name);
  savePlans(scenario.intent, scenario.plans);

  const primaryPlan = scenario.plans[0];
  if (!primaryPlan) {
    throw new Error(`No primary plan available for ${name} demo.`);
  }

  savePlanningReview(
    scenario.intent.request.requestId,
    planningCycleRecordSchema.parse({
      cycleId: `demo-cycle-${scenario.intent.request.requestId}`,
      requestId: scenario.intent.request.requestId,
      round: 1,
      status: "approved",
      candidatePlanIds: scenario.plans.map((plan) => plan.planId),
      approvedPlanId: primaryPlan.planId,
      judgeSummary: `approved ${primaryPlan.planId}`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }),
    scenario.plans.map((plan) =>
      planJudgementSchema.parse({
        planId: plan.planId,
        decision: plan.planId === primaryPlan.planId ? "pass" : "revise",
        totalScore: plan.planId === primaryPlan.planId ? 85 : 70,
        scoreBand: plan.planId === primaryPlan.planId ? "good" : "borderline",
        confidence: 0.9,
        dimensionScores: [
          {
            key: "constraint_satisfaction",
            label: "Constraint Satisfaction",
            score: plan.planId === primaryPlan.planId ? 85 : 70,
            weightedScore: plan.planId === primaryPlan.planId ? 85 : 70,
            weight: 1,
            reasons: [],
            blocking: plan.planId !== primaryPlan.planId,
          },
        ],
        blockingIssues: [],
        warnings: [],
        strengths: [],
        plannerFeedback: {
          summary: plan.planId === primaryPlan.planId ? "keep plan" : "revise plan",
          instructions: [],
          keep: [],
          change: [],
          avoid: [],
        },
        shouldRetryPlanning: plan.planId !== primaryPlan.planId,
      }),
    ),
  );

  printDivider(`${name} demo 路 plan`);
  console.log(formatPlanPresentation(scenario.intent, scenario.plans));

  printDivider(`${name} demo 路 confirm`);
  const summary = await confirmPlan(primaryPlan.planId, scenario.selectedAddOns);
  console.log(formatExecutionPresentation(summary));

  printDivider(`${name} demo 路 status`);
  const aggregate = getLifecycleStatusByRequestId(scenario.intent.request.requestId);
  console.log(formatLifecyclePresentation(aggregate));
}

const scenarioName = process.argv[2] as DemoScenarioName | undefined;

if (!scenarioName || !["family", "friends"].includes(scenarioName)) {
  console.error("Usage: tsx src/demo/run-demo.ts <family|friends>");
  process.exit(1);
}

await runScenario(scenarioName);
